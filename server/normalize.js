// Convertit les fichiers SportsDataverse vers le format de l'application.

const PHASE_BY_PREFIX = { '002': 'regular', '004': 'playoffs', '005': 'playin', '006': 'cup' };
// ESPN n'utilise pas partout les abréviations NBA.
const NBA_ABBR = { GS: 'GSW', NO: 'NOP', NY: 'NYK', SA: 'SAS', UTAH: 'UTA', WSH: 'WAS' };
const nbaAbbr = (abbr) => NBA_ABBR[abbr] ?? abbr;

function check(rows, columns, endYear) {
  if (!rows.length) throw new Error('Fichier vide');
  const missing = columns.filter((c) => !(c in rows[0]));
  if (missing.length) throw new Error(`Colonnes absentes : ${missing.join(', ')}`);
  if (endYear && rows.some((r) => Number(r.season) !== endYear)) throw new Error(`Le fichier ne correspond pas à la saison ${endYear}`);
}

const number = (text) => {
  if (text === '' || text === 'NA') return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) throw new Error(`Valeur numérique invalide : ${text}`);
  return value;
};

export function normalizeLogs(rows, endYear) {
  check(rows, ['player_id', 'player_name', 'team_id', 'game_id', 'min', 'pts', 'reb', 'ast', 'fg3m', 'blk', 'stl', 'wl', 'season'], endYear);
  const logs = new Map();
  const names = {};
  const finished = new Set();
  for (const r of rows) {
    if (r.team_abbreviation === 'TOT' || !Number(r.team_id)) continue;
    names[r.player_id] = r.player_name;
    if (r.wl === 'W' || r.wl === 'L') finished.add(r.game_id);
    logs.set(`${r.game_id}|${r.player_id}`, {
      gameId: r.game_id, playerId: r.player_id, teamId: r.team_id, min: number(r.min),
      pts: number(r.pts), reb: number(r.reb), ast: number(r.ast), fg3m: number(r.fg3m), blk: number(r.blk), stl: number(r.stl),
    });
  }
  return { logs: [...logs.values()], names, finished: [...finished] };
}

export function normalizeSchedule(rows, endYear) {
  check(rows, ['game_id', 'game_date', 'home_team_id', 'home_team_abbreviation', 'home_team_name', 'home_wl', 'away_team_id', 'away_team_abbreviation', 'away_team_name', 'season'], endYear);
  const teams = {};
  const games = [];
  for (const r of rows) {
    const phase = PHASE_BY_PREFIX[r.game_id.slice(0, 3)];
    if (!phase || !Number(r.home_team_id) || !Number(r.away_team_id)) continue;
    teams[r.home_team_id] = { abbr: r.home_team_abbreviation, name: r.home_team_name };
    teams[r.away_team_id] = { abbr: r.away_team_abbreviation, name: r.away_team_name };
    games.push({ id: r.game_id, date: r.game_date, phase, homeId: r.home_team_id, awayId: r.away_team_id, final: r.home_wl === 'W' || r.home_wl === 'L' });
  }
  return { games, teams };
}

export function normalizeRosters(rows, endYear) {
  check(rows, ['team_id', 'season', 'player', 'player_id'], endYear);
  return {
    entries: [...new Map(rows.map((r) => [r.player_id, r.team_id]))],
    names: Object.fromEntries(rows.map((r) => [r.player_id, r.player])),
  };
}

const newYork = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
const newYorkParts = (instant) => {
  const p = Object.fromEntries(newYork.formatToParts(instant).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, clock: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` };
};
export const newYorkDate = (instant) => newYorkParts(instant).date;
export const newYorkClock = (instant) => newYorkParts(instant).clock;

export const iso = (date) => date.toISOString().replace('.000Z', 'Z');

function newYorkToUtc(text) {
  const clock = text.slice(0, 16);
  for (const hours of [5, 4]) {
    const instant = new Date(new Date(`${clock}:00Z`).getTime() + hours * 3600000);
    if (newYorkParts(instant).clock === clock) return iso(instant);
  }
  return null;
}

const STATES = { STATUS_POSTPONED: 'postponed', STATUS_CANCELED: 'canceled' };

export function normalizeTimes(rows) {
  check(rows, ['date', 'time_valid', 'status_type_name', 'home_abbreviation', 'away_abbreviation']);
  return rows.map((r) => {
    const instant = new Date(r.date);
    return {
      key: `${newYorkDate(instant)}|${nbaAbbr(r.home_abbreviation)}|${nbaAbbr(r.away_abbreviation)}`,
      tip: r.time_valid === 'true' ? iso(instant) : null,
      state: STATES[r.status_type_name] ?? 'scheduled',
    };
  });
}

export const AVAILABILITY_STATUS = { Out: 'out', Questionable: 'uncertain', Doubtful: 'uncertain', Probable: 'uncertain', Available: 'confirmed' };

// Ne garde que le dernier rapport de chaque équipe pour chaque match.
export function createInjuryReducer() {
  const latest = new Map();
  let seen = false;
  return {
    push(r) {
      if (!seen) { check([r], ['report_datetime', 'game_id', 'team_id', 'person_id', 'current_status', 'reason']); seen = true; }
      if (!r.game_id || !r.team_id) return;
      const key = `${r.game_id}|${r.team_id}`;
      let report = latest.get(key);
      if (!report || r.report_datetime > report.at) latest.set(key, report = { at: r.report_datetime, gameId: r.game_id, players: new Map() });
      if (r.report_datetime < report.at) return;
      if (r.person_id && AVAILABILITY_STATUS[r.current_status]) report.players.set(r.person_id, { status: AVAILABILITY_STATUS[r.current_status], detail: r.current_status, reason: r.reason });
    },
    result() {
      if (!seen) throw new Error('Fichier vide');
      return [...latest.values()].flatMap(({ at, gameId, players }) => {
        const reportedAt = newYorkToUtc(at);
        return [...players].map(([playerId, p]) => ({ gameId, playerId, ...p, reportedAt }));
      });
    },
  };
}
