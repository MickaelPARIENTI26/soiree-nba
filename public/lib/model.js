// Transforme le jeu de données en deux vues : la soirée et la fiche joueur.
// Toute vue est une analyse d'avant-match : seuls comptent les matchs terminés
// dont la date NBA précède celle de la rencontre cible.

import { DEFAULT_MIN_HITS, STAT_KEYS, exceeds, summarize } from './stats.js';
import { eveningDate } from './time.js';

export const PHASES = ['regular', 'cup', 'playin', 'playoffs'];
const isActive = (game) => game.state === 'scheduled' || game.state === 'final';
const byTip = (a, b) => (a.tip ?? '9').localeCompare(b.tip ?? '9') || a.id.localeCompare(b.id);
const newestFirst = (a, b) => b.date.localeCompare(a.date) || b.gameId.localeCompare(a.gameId);
const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const push = (map, key, value) => (map.has(key) ? map.get(key).push(value) : map.set(key, [value]));

export function createModel(dataset, now = new Date()) {
  const { teams, players } = dataset;
  const games = dataset.games.filter((g) => PHASES.includes(g.phase));
  const gameById = new Map(games.map((g) => [g.id, g]));
  const rosters = [...dataset.rosters].sort((a, b) => a.date.localeCompare(b.date));
  const availability = new Map(dataset.availability.map((a) => [`${a.gameId}|${a.playerId}`, a]));
  const reports = new Map((dataset.reports ?? []).map((r) => [`${r.gameId}|${r.teamId}`, r]));
  const reportedAt = new Map(); // par match, l'heure du rapport utilisé
  for (const { gameId, reportedAt: at } of [...dataset.availability, ...reports.values()]) if (at > (reportedAt.get(gameId) ?? '')) reportedAt.set(gameId, at);

  // Une seule ligne par match et par joueur ; l'adversaire vient des deux équipes du match.
  const rows = new Map();
  const sheets = new Map(); // équipes présentes dans chaque feuille de match
  for (const l of dataset.logs) {
    const game = gameById.get(l.gameId);
    if (!game || (l.teamId !== game.homeId && l.teamId !== game.awayId)) continue;
    if (!sheets.has(game.id)) sheets.set(game.id, new Set());
    sheets.get(game.id).add(l.teamId);
    const absent = l.min === null && STAT_KEYS.every((key) => l[key] === null);
    if (absent || game.state !== 'final') continue;
    const home = l.teamId === game.homeId;
    rows.set(`${l.gameId}|${l.playerId}`, { ...l, date: game.date, phase: game.phase, home, opponentId: home ? game.awayId : game.homeId });
  }
  const logsByPlayer = new Map();
  for (const row of rows.values()) push(logsByPlayer, row.playerId, row);
  for (const logs of logsByPlayer.values()) logs.sort(newestFirst);
  const logsOf = (playerId) => logsByPlayer.get(playerId) ?? [];

  const today = eveningDate(now);
  const started = (game) => (game.tip ? new Date(game.tip) <= now : game.date < today);
  const isPublished = (game) => game.state === 'final' && sheets.get(game.id)?.size === 2;
  const unpublished = games.filter((g) => isActive(g) && !isPublished(g) && started(g)).sort((a, b) => a.date.localeCompare(b.date));

  const latestTeam = new Map(rosters.at(-1)?.entries ?? []);
  function teamAt(playerId, date) {
    const logs = logsOf(playerId);
    if (logs.length && date > logs[0].date) return latestTeam.get(playerId) ?? logs[0].teamId;
    return (logs.find((l) => l.date <= date) ?? logs.at(-1))?.teamId ?? latestTeam.get(playerId);
  }

  const before = (playerId, date) => logsOf(playerId).filter((l) => l.date < date);
  const gapsBefore = (playerId, date) => unpublished.filter((g) => {
    if (g.date >= date) return false;
    const teamId = teamAt(playerId, g.date);
    return teamId === g.homeId || teamId === g.awayId;
  });

  function rosterAt(date) {
    const snapshot = rosters.findLast((r) => r.date <= date);
    if (snapshot) {
      // Un match joué depuis le relevé en dit plus que lui : échange, ou joueur recruté entre-temps.
      const current = new Map(snapshot.entries);
      for (const [id, logs] of logsByPlayer) {
        const last = logs.find((l) => l.date < date);
        if (last && last.date >= snapshot.date) current.set(id, last.teamId);
      }
      return { source: 'snapshot', date: snapshot.date, entries: [...current] };
    }
    const first = new Map(rosters[0]?.entries ?? []);
    const known = new Set([...first.keys(), ...logsByPlayer.keys()]);
    const entries = [...known]
      .map((id) => [id, logsOf(id).find((l) => l.date < date)?.teamId ?? first.get(id)])
      .filter(([, teamId]) => teamId);
    return { source: 'rebuilt', date: null, entries };
  }

  const values = (logs, stat) => logs.map((l) => l[stat]);

  function buildRow(playerId, teamId, game, { stat, threshold, phase }) {
    const prior = before(playerId, game.date);
    const scoped = prior.filter((l) => l.phase === phase);
    const home = teamId === game.homeId;
    const opponentId = home ? game.awayId : game.homeId;
    const row = {
      playerId, teamId, opponentId, home, gameId: game.id, tip: game.tip, date: game.date,
      name: players[playerId] ?? playerId,
      games: scoped.length,
      minutes: summarize(values(scoped, 'min')).avg,
      averages: Object.fromEntries(STAT_KEYS.map((key) => [key, summarize(values(scoped, key))])),
      availability: availability.get(`${game.id}|${playerId}`) ?? null,
    };
    const shown = stat ? [stat] : STAT_KEYS;
    row.incomplete = shown.some((key) => row.averages[key].missing > 0) || gapsBefore(playerId, game.date).some((g) => g.phase === phase);
    if (stat) {
      const versus = prior.filter((l) => l.opponentId === opponentId);
      row.season = summarize(values(scoped, stat), threshold);
      row.last10 = summarize(values(scoped.slice(0, 10), stat), threshold);
      row.versus = summarize(values(versus, stat), threshold);
      row.lastVersus = versus.length ? versus[0][stat] : null;
    }
    return row;
  }

  // Ce que l'on sait des absents de la soirée, quels que soient les filtres. L'heure est celle du rapport le plus ancien utilisé.
  function reportSummary(active, all) {
    const known = active.flatMap((g) => [reports.get(`${g.id}|${g.homeId}`), reports.get(`${g.id}|${g.awayId}`)]).filter(Boolean);
    const count = (status) => all.filter((r) => r.availability?.status === status).length;
    const at = active.map((g) => reportedAt.get(g.id)).filter(Boolean).sort()[0] ?? null;
    return {
      reportedAt: at,
      url: known.find((r) => r.reportedAt === at)?.url ?? null,
      out: count('out'),
      uncertain: count('uncertain'),
      pending: known.filter((r) => !r.submitted).map((r) => r.teamId),
      teams: known.length,
    };
  }

  const rate = (s) => (s?.observed && s.hits !== null ? s.hits / s.observed : null);
  const sortValue = {
    name: (r) => r.name,
    games: (r) => r.games,
    minutes: (r) => r.minutes,
    season: (r) => r.season?.avg ?? null,
    last10: (r) => r.last10?.avg ?? null,
    hits: (r) => (r.last10?.observed ? r.last10.hits : null),
    versus: (r) => rate(r.versus),
    lastVersus: (r) => r.lastVersus ?? null,
    ...Object.fromEntries(STAT_KEYS.map((key) => [key, (r) => r.averages[key].avg])),
  };

  // Beaucoup de joueurs ont le même nombre de réussites : le pourcentage puis la moyenne récente les départagent.
  const byForm = (a, b) => rate(a.last10) - rate(b.last10) || a.last10.avg - b.last10.avg;

  function sortRows(list, { key, dir }) {
    const read = sortValue[key] ?? sortValue.pts;
    const sign = dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      const x = read(a);
      const y = read(b);
      if (x === null || y === null) return (x === null) - (y === null) || a.name.localeCompare(b.name, 'fr');
      const order = typeof x === 'string' ? x.localeCompare(y, 'fr') : x - y || (key === 'hits' ? byForm(a, b) : 0);
      return order * sign || a.name.localeCompare(b.name, 'fr');
    });
  }

  function evening(options) {
    const { date, gameId = null, stat = null, threshold = null, minHits = DEFAULT_MIN_HITS, search = '', hideOut = false } = options;
    const phase = options.phase ?? 'regular';
    const tonight = games.filter((g) => g.date === date).sort(byTip);
    const active = tonight.filter((g) => isActive(g) && (!gameId || g.id === gameId));
    const roster = rosterAt(date);
    const all = [];
    for (const [playerId, teamId] of roster.entries) {
      const game = active.find((g) => g.homeId === teamId || g.awayId === teamId);
      if (game) all.push(buildRow(playerId, teamId, game, { stat, threshold, phase }));
    }
    const wanted = plain(search);
    const kept = all.filter((r) => {
      if (wanted && !plain(r.name).includes(wanted)) return false;
      if (hideOut && r.availability?.status === 'out') return false;
      return !stat || !threshold || r.last10.hits >= minHits;
    });
    const sort = options.sort ?? { key: !stat ? 'pts' : threshold ? 'hits' : 'season', dir: 'desc' };
    return { games: tonight, rows: sortRows(kept, sort), total: all.length, report: reportSummary(active, all), sort, rosterSource: roster.source, rosterDate: roster.date };
  }

  function card({ playerId, gameId, stat, threshold, phase = 'regular' }) {
    const game = gameById.get(gameId);
    const entry = rosterAt(game.date).entries.find(([id, team]) => id === playerId && (team === game.homeId || team === game.awayId));
    const teamId = entry?.[1] ?? teamAt(playerId, game.date);
    const home = teamId === game.homeId;
    const opponentId = home ? game.awayId : game.homeId;
    const mark = (l) => ({ ...l, hit: l[stat] === null ? null : exceeds(l[stat], threshold) });
    const prior = before(playerId, game.date).map(mark);
    const scoped = prior.filter((l) => l.phase === phase);
    const last10 = scoped.slice(0, 10);
    const versus = prior.filter((l) => l.opponentId === opponentId);
    const gaps = gapsBefore(playerId, game.date);
    const between = (g, a, b) => (g.homeId === a && g.awayId === b) || (g.homeId === b && g.awayId === a);
    const total = (logs) => summarize(values(logs, stat), threshold);
    const report = reports.get(`${gameId}|${teamId}`);
    return {
      playerId, gameId, game, teamId, opponentId, home,
      name: players[playerId] ?? playerId,
      availability: availability.get(`${gameId}|${playerId}`) ?? null,
      report: report ? { submitted: report.submitted, reportedAt: report.reportedAt } : null,
      season: total(scoped),
      last10: { summary: total(last10), logs: last10 },
      versus: {
        summary: total(versus),
        logs: versus,
        phases: PHASES.map((p) => ({ phase: p, logs: versus.filter((l) => l.phase === p) }))
          .filter((p) => p.logs.length)
          .map((p) => ({ ...p, summary: total(p.logs) })),
        duels: games.filter((g) => g.date < game.date && g.state === 'final' && between(g, teamId, opponentId)).length,
        gaps: gaps.filter((g) => g.homeId === opponentId || g.awayId === opponentId),
      },
      gaps: gaps.filter((g) => g.phase === phase),
    };
  }

  const playedPhases = new Set([...rows.values()].map((r) => r.phase));
  const dates = [...new Set(games.filter(isActive).map((g) => g.date))].sort();

  return {
    teams, evening, card,
    game: (id) => gameById.get(id),
    phases: PHASES.filter((p) => p === 'regular' || playedPhases.has(p)),
    firstDate: dates[0] ?? null,
    lastDate: dates.at(-1) ?? null,
    lastCovered: [...rows.values()].reduce((max, r) => (r.date > max ? r.date : max), '') || null,
    nextEvening: (date) => dates.find((d) => d > date) ?? null,
    unpublishedBefore: (date) => unpublished.filter((g) => g.date < date),
  };
}
