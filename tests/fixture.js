// Jeu entièrement fictif. Rencontre cible : Chicago – Miami, le 20 janvier 2027.
export const CHI = '1', MIA = '2', BOS = '3', NYK = '4', DEN = '5';
export const TARGET = 'G-CIBLE', OTHER = 'G-AUTRE', DATE = '2027-01-20';
export const NOW = new Date('2027-01-20T18:00:00Z');

export const AST = [5, 2, 3, 1, 4, 0, 3, 6, 3, 4, 2, 3];
export const PTS = [25, 31, 18, 24, 27, 28, 30, 22, 24, 34, 26, 21];
const day = (n) => new Date(Date.UTC(2027, 0, 19) - n * 86400000).toISOString().slice(0, 10);
export const dayBefore = day;

export const game = (id, date, homeId, awayId, extra = {}) => ({
  id, date, homeId, awayId, phase: 'regular', state: 'final', tip: `${date}T23:59:00Z`, ...extra,
});
export const log = (gameId, playerId, teamId, stats = {}) => ({
  gameId, playerId, teamId, min: 30, pts: 0, reb: 0, ast: 0, fg3m: 0, blk: 0, stl: 0, ...stats,
});

// Une feuille de match publiée contient les deux équipes : ajoute un joueur neutre à celle qui manque.
export function completeSheets(d) {
  for (const g of d.games) {
    const present = new Set(d.logs.filter((l) => l.gameId === g.id).map((l) => l.teamId));
    if (present.size) for (const teamId of [g.homeId, g.awayId]) if (!present.has(teamId)) d.logs.push(log(g.id, `neutre-${teamId}`, teamId));
  }
  return d;
}

export function makeDataset() {
  const d = {
    season: 2027,
    teams: Object.fromEntries([[CHI, 'CHI', 'Chicago'], [MIA, 'MIA', 'Miami'], [BOS, 'BOS', 'Boston'], [NYK, 'NYK', 'New York'], [DEN, 'DEN', 'Denver']]
      .map(([id, abbr, name]) => [id, { abbr, name, color: null }])),
    players: { A: 'Joueur A', B: 'Joueur B', C: 'José Ćelik', Z: 'Sans Match' },
    rosters: [{ date: '2026-10-20', entries: [['A', CHI], ['B', MIA], ['C', BOS], ['Z', MIA]] }],
    games: [
      game(TARGET, DATE, CHI, MIA, { state: 'scheduled', tip: '2027-01-21T01:00:00Z' }),
      game(OTHER, DATE, BOS, NYK, { state: 'scheduled', tip: '2027-01-21T00:00:00Z' }),
    ],
    logs: [],
    availability: [],
  };
  // Douze apparitions de A, un jour sur deux ; rangs 2, 8 et 12 contre Miami.
  AST.forEach((ast, i) => {
    const vsMiami = [2, 8, 12].includes(i + 1);
    const id = `A${String(i + 1).padStart(2, '0')}`;
    d.games.push(game(id, day(2 * i + 2), i % 2 ? CHI : vsMiami ? MIA : DEN, i % 2 ? (vsMiami ? MIA : DEN) : CHI));
    d.logs.push(log(id, 'A', CHI, { ast, pts: PTS[i] }));
  });
  // Absence (DNP) entre les deux premières apparitions : le match existe, A n'a pas joué.
  d.games.push(game('DNP', day(3), CHI, NYK));
  d.logs.push(log('DNP', 'A', CHI, { min: null, pts: null, reb: null, ast: null, fg3m: null, blk: null, stl: null }));
  d.logs.push(log('DNP', 'N', NYK, { ast: 9 }));
  // Rencontre en cours aux chiffres élevés.
  d.games.push(game('LIVE', day(0), CHI, DEN, { state: 'scheduled' }));
  d.logs.push(log('LIVE', 'A', CHI, { ast: 20, pts: 60 }));
  // B : 5 passes en 2 matchs. C : 63 passes en 25 matchs.
  [2, 3].forEach((ast, i) => { d.games.push(game(`B${i}`, day(4 + i), MIA, DEN)); d.logs.push(log(`B${i}`, 'B', MIA, { ast })); });
  for (let i = 0; i < 25; i += 1) {
    d.games.push(game(`C${i}`, day(4 + 2 * i), BOS, DEN));
    d.logs.push(log(`C${i}`, 'C', BOS, { ast: i < 13 ? 3 : 2 }));
  }
  return d;
}
