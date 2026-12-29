// Télécharge, valide et enregistre chaque source. Une source en échec garde sa dernière version valide.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCsvReader } from './csv.js';
import { buildDataset } from './dataset.js';
import { createInjuryReducer, newYorkDate, normalizeLogs, normalizeRosters, normalizeSchedule, normalizeTimes } from './normalize.js';
import { parseReport, reportSlots } from './report.js';
import { addDays, seasonCandidates, seasonLabel } from '../public/lib/time.js';

const BASE = 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download';
const STALE_MS = 60 * 60000;
const MIN_INTERVAL_MS = 60000;
const TIMEOUT_MS = 5 * 60000;
const DAY_MS = 24 * 60 * 60000;
const REPORT_TRIES = 8; // deux heures de rapports
const REPORT_TIMEOUT_MS = 20000; // un petit fichier : inutile de retenir le reste
const REPORT_DAYS = 7;

const collect = (normalize) => () => {
  const rows = [];
  return { push: (row) => rows.push(row), result: (year) => normalize(rows, year) };
};

const SOURCES = [
  { key: 'schedule', label: 'Calendrier', required: true, url: (y) => `${BASE}/nba_stats_schedules/nba_schedule_${y}.csv.gz`, reader: collect(normalizeSchedule), size: (d) => d.games.length },
  { key: 'logs', label: 'Statistiques des joueurs', required: true, url: (y) => `${BASE}/nba_stats_player_game_logs/player_game_logs_${y}.csv`, reader: collect(normalizeLogs), size: (d) => d.logs.length },
  { key: 'rosters', label: 'Effectifs', required: true, url: (y) => `${BASE}/nba_stats_rosters/rosters_${y}.csv`, reader: collect(normalizeRosters), size: (d) => d.entries.length },
  { key: 'times', label: 'Horaires', required: false, url: (y) => `${BASE}/espn_nba_schedules/nba_schedule_${y}.csv`, reader: collect(normalizeTimes), size: (d) => d.length },
  { key: 'injuries', label: 'Disponibilités', required: false, url: (y) => `${BASE}/nba_stats_injury_report/injury_report_${y}.csv`, reader: createInjuryReducer, size: () => 0 },
];
const REPORT = { key: 'report', label: 'Rapport NBA des absents', required: false };
const STATUS_SOURCES = [...SOURCES, REPORT];
const PIECES = [...STATUS_SOURCES.map((s) => s.key), 'rosterHistory'];

class HttpError extends Error {
  constructor(status, retryAfter) {
    super(status === 429 ? 'Trop de demandes, la source impose une pause' : `La source répond ${status}`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function retryDelay(header) {
  const seconds = Number(header);
  if (header && Number.isFinite(seconds)) return seconds * 1000;
  const date = Date.parse(header ?? '');
  return Number.isNaN(date) ? 15 * 60000 : Math.max(0, date - Date.now());
}

async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; }
}

async function writeJson(path, value) {
  const temporary = `${path}.tmp`;
  await writeFile(temporary, JSON.stringify(value));
  await rename(temporary, path);
}

export function createSync({ dir, fetch = globalThis.fetch, now = () => new Date(), wait = (ms) => new Promise((r) => { setTimeout(r, ms); }) }) {
  let state = { season: null, lastCheckAt: null, lastSuccessAt: null, retryAt: null, reportRetryAt: null, errors: {} };
  let pieces = {};
  let dataset = null;
  let version = 0;
  let running = null;

  const folder = (season) => join(dir, String(season));
  const rebuild = () => { dataset = state.season ? buildDataset(state.season, pieces) : null; version += 1; };

  async function loadPieces(season) {
    const loaded = {};
    for (const key of PIECES) {
      const piece = await readJson(join(folder(season), `${key}.json`));
      if (piece?.data) loaded[key] = piece;
    }
    return loaded;
  }

  async function load() {
    state = { ...state, ...(await readJson(join(dir, 'state.json'))) };
    if (state.season) pieces = await loadPieces(state.season);
    rebuild();
  }

  async function request(url, etag, timeout = TIMEOUT_MS) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const response = await fetch(url, { headers: etag ? { 'If-None-Match': etag } : {}, signal: AbortSignal.timeout(timeout) });
        if (response.status === 304 || response.ok) return response;
        response.body?.cancel().catch(() => {}); // sans attendre : la libération peut ne jamais aboutir
        throw new HttpError(response.status, response.headers.get('retry-after'));
      } catch (error) {
        const temporary = !(error instanceof HttpError) || error.status >= 500;
        if (!temporary || attempt >= 1) throw error;
        await wait(1500);
      }
    }
  }

  // Renvoie la pièce à utiliser : l'ancienne si rien n'a changé, sinon la nouvelle, validée.
  async function fetchPiece(source, season, previous) {
    const response = await request(source.url(season), previous?.etag);
    if (response.status === 304) return { ...previous, checkedAt: now().toISOString() };
    let body = response.body;
    if (source.url(season).endsWith('.gz')) body = body?.pipeThrough(new DecompressionStream('gzip'));
    const reader = source.reader();
    const csv = createCsvReader(reader.push);
    if (body) for await (const text of body.pipeThrough(new TextDecoderStream())) csv.push(text);
    csv.end();
    const data = reader.result(season);
    if (previous && source.size(data) < 0.9 * source.size(previous.data)) throw new Error('Fichier nettement plus court que le précédent');
    const modified = Date.parse(response.headers.get('last-modified') ?? '');
    return {
      etag: response.headers.get('etag'),
      publishedAt: Number.isNaN(modified) ? null : new Date(modified).toISOString(),
      checkedAt: now().toISOString(),
      data,
    };
  }

  // Le dernier rapport officiel publié. Le plus récent quart d'heure répond 403 tant qu'il n'est pas en ligne.
  async function fetchReport(target) {
    const previous = target.report;
    const today = newYorkDate(now());
    const plays = (date) => target.schedule.data.games.some((g) => g.date === date);
    if (!plays(today) && !plays(addDays(today, 1))) return null;
    const slots = reportSlots(now(), REPORT_TRIES);
    const known = previous && previous.publishedAt <= slots[0].instant ? previous.data.at : ''; // un rapport du futur vient d'une horloge fausse
    for (const { at, url, instant } of slots) {
      if (at <= known) return null;
      let response;
      try { response = await request(url, null, REPORT_TIMEOUT_MS); } catch (error) {
        if (error.status === 403 || error.status === 404) continue;
        throw error;
      }
      const report = parseReport(Buffer.from(await response.arrayBuffer()));
      if (report.at !== at) throw new Error('Rapport daté d’une autre heure que prévu');
      // Une équipe sans absent disparaît du rapport : il remplace donc tout ce que l'on savait des dates qu'il couvre.
      const covered = new Set(report.teams.map((t) => t.date));
      const kept = (previous?.data.teams ?? []).filter((t) => t.date >= addDays(today, -REPORT_DAYS) && !covered.has(t.date));
      return {
        publishedAt: instant,
        checkedAt: now().toISOString(),
        data: { at, teams: [...kept, ...report.teams.map((t) => ({ ...t, reportedAt: instant, url }))] },
      };
    }
    if (plays(today)) throw new Error('Aucun rapport publié depuis deux heures');
    return null;
  }

  const pauseEnd = (error) => new Date(now().getTime() + Math.min(retryDelay(error.retryAfter), DAY_MS)).toISOString();
  // Une date de pause incohérente (horloge corrigée) est ignorée.
  function pauseLeft(until) {
    const left = until ? new Date(until) - now() : 0;
    return left > 0 && left <= DAY_MS;
  }

  const describe = (error) => {
    if (error instanceof HttpError) return error.message;
    if (error.name === 'TimeoutError') return 'La source ne répond pas à temps';
    if (error.message === 'fetch failed') return 'Connexion à la source impossible';
    return error.message;
  };

  async function save(season, target, key, piece) {
    await mkdir(folder(season), { recursive: true });
    await writeJson(join(folder(season), `${key}.json`), piece);
    target[key] = piece;
  }

  function nextHistory(target, piece) {
    const history = target.rosterHistory?.data ?? [];
    const { entries } = piece.data;
    if (JSON.stringify(history.at(-1)?.entries) === JSON.stringify(entries)) return null;
    const date = newYorkDate(new Date(piece.publishedAt ?? now()));
    return { data: [...history.filter((h) => h.date < date), { date, entries }] };
  }

  // Met à jour une saison sans toucher à celle qui est affichée : execute() décide ensuite laquelle servir.
  async function syncSeason(season) {
    const target = season === state.season ? { ...pieces } : await loadPieces(season);
    const errors = {};
    let retryAt = null;

    async function syncReport() {
      if (pauseLeft(state.reportRetryAt)) { errors.report = describe(new HttpError(429)); return; }
      try {
        const piece = await fetchReport(target);
        if (piece) await save(season, target, 'report', piece);
        state.reportRetryAt = null;
      } catch (error) {
        errors.report = describe(error);
        if (error.status === 429) state.reportRetryAt = pauseEnd(error); // la pause ne concerne que la NBA
      }
    }

    async function syncSource(source) {
      try {
        const piece = await fetchPiece(source, season, target[source.key]);
        if (source.key === 'schedule' && !piece.data.games.length) throw new Error('Calendrier sans rencontre');
        if (source.key === 'rosters') {
          const history = nextHistory(target, piece);
          if (history) await save(season, target, 'rosterHistory', history);
        }
        await save(season, target, source.key, piece);
      } catch (error) {
        const notStarted = source.key === 'logs' && error.status === 404 && !target.logs && !target.schedule.data.games.some((g) => g.final);
        if (notStarted) {
          await save(season, target, 'logs', { etag: null, publishedAt: null, checkedAt: now().toISOString(), data: { logs: [], names: {}, finished: [] } });
          return;
        }
        errors[source.key] = describe(error);
        if (error.status === 429) retryAt = pauseEnd(error);
      }
    }

    const [schedule, ...others] = SOURCES;
    await syncSource(schedule);
    if (target.schedule && !retryAt) await Promise.all([...others.map(syncSource), syncReport()]);
    return { season, pieces: target, errors, retryAt, usable: buildDataset(season, target) !== null };
  }

  // La saison la plus récente dont calendrier, effectifs et statistiques sont valides ; sinon la précédente, sous son vrai nom.
  async function execute() {
    let result;
    for (const season of seasonCandidates(now())) {
      result = await syncSeason(season);
      if (result.usable) break;
    }
    if (result.usable) {
      state.season = result.season;
      pieces = result.pieces;
    }
    const checkedAt = now().toISOString();
    const complete = result.usable && SOURCES.every((s) => !s.required || !result.errors[s.key]);
    state = { ...state, errors: result.errors, retryAt: result.retryAt, lastCheckAt: checkedAt, lastSuccessAt: complete ? checkedAt : state.lastSuccessAt };
    await mkdir(dir, { recursive: true });
    await writeJson(join(dir, 'state.json'), state);
    rebuild();
  }

  // Une date de vérification incohérente (horloge corrigée) est ignorée.
  function due(force) {
    if (pauseLeft(state.retryAt)) return false;
    const age = state.lastCheckAt ? now() - new Date(state.lastCheckAt) : -1;
    if (!dataset || age < 0) return true;
    return age >= (force || Object.keys(state.errors).length ? MIN_INTERVAL_MS : STALE_MS);
  }

  function run({ force = false } = {}) {
    if (running) return running;
    if (!due(force)) return Promise.resolve();
    running = execute().finally(() => { running = null; });
    return running;
  }

  return {
    load,
    run,
    dataset: () => dataset,
    status: () => ({
      running: Boolean(running),
      ready: Boolean(dataset),
      due: due(false),
      version,
      season: state.season,
      seasonLabel: state.season ? seasonLabel(state.season) : null,
      lastCheckAt: state.lastCheckAt,
      lastSuccessAt: state.lastSuccessAt,
      retryAt: state.retryAt,
      sources: STATUS_SOURCES.map(({ key, label, required }) => ({ key, label, required, publishedAt: pieces[key]?.publishedAt ?? null, error: state.errors[key] ?? null })),
    }),
  };
}
