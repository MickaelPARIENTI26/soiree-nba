import test from 'node:test';
import assert from 'node:assert/strict';
import { createModel } from '../public/lib/model.js';
import { parseThreshold, STAT_KEYS } from '../public/lib/stats.js';
import { makeDataset, completeSheets, game, log, dayBefore, CHI, MIA, BOS, NYK, DEN, TARGET, OTHER, DATE, NOW } from './fixture.js';

const T = parseThreshold;
const build = (change = () => {}, now = NOW) => { const d = makeDataset(); change(d); return createModel(completeSheets(d), now); };
const partial = (change) => { const d = completeSheets(makeDataset()); change(d); return createModel(d, NOW); };
// Les joueurs neutres du jeu fictif n'ont pas de nom : ils ne servent qu'à compléter les feuilles.
const list = (model, options = {}) => {
  const view = model.evening({ date: DATE, ...options });
  return { ...view, rows: view.rows.filter((r) => r.name !== r.playerId) };
};
const ids = (view) => view.rows.map((r) => r.playerId).sort().join('');
const card = (model, stat, threshold, extra = {}) => model.card({ playerId: 'A', gameId: TARGET, stat, threshold: T(threshold), ...extra });
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} ≈ ${b}`);

for (const [stat, limit, avg, season, avg10, last10, miami, versus] of [
  ['ast', '2,5', 3, 8, 3.1, 7, [2, 6, 3], 2],
  ['pts', '24,5', 25.83, 7, 26.3, 6, [31, 22, 21], 1],
]) {
  test(`acceptation : joueur A, ${stat} > ${limit}`, () => {
    const c = card(build(), stat, limit);
    near(c.season.avg, avg);
    assert.deepEqual([c.season.hits, c.season.observed], [season, 12]);
    near(c.last10.summary.avg, avg10);
    assert.deepEqual([c.last10.summary.hits, c.last10.summary.observed], [last10, 10]);
    assert.deepEqual(c.versus.logs.map((l) => l[stat]), miami);
    assert.deepEqual([c.versus.summary.hits, c.versus.summary.observed], [versus, 3]);
    assert.equal(c.opponentId, MIA);
  });
}

test('passes > 4,5 : la fiche reste ouverte, la liste retire le joueur', () => {
  const m = build();
  const c = card(m, 'ast', '4,5');
  assert.deepEqual([c.last10.summary.hits, c.versus.summary.hits, c.versus.summary.observed], [2, 1, 3]);
  assert.ok(!ids(list(m, { stat: 'ast', threshold: T('4,5') })).includes('A'));
});

test('la liste retient cinq réussites sur les dix derniers matchs, même avec une moyenne sous le seuil', () => {
  const view = list(build(), { stat: 'pts', threshold: T('26,5') });
  const a = view.rows.find((r) => r.playerId === 'A');
  assert.deepEqual([a.last10.hits, a.last10.observed], [5, 10]);
  assert.ok(a.season.avg < 26.5);
});

test('une moyenne au-dessus du seuil ne suffit pas sans cinq réussites', () => {
  const m = build((d) => {
    d.players.M = 'Moyenne Trompeuse'; d.rosters[0].entries.push(['M', CHI]);
    for (let i = 0; i < 10; i += 1) { d.games.push(game(`M${i}`, dayBefore(30 + i), CHI, DEN)); d.logs.push(log(`M${i}`, 'M', CHI, { pts: i < 4 ? 60 : 10 })); }
  });
  const options = { stat: 'pts', threshold: T('26,5') };
  assert.ok(!ids(list(m, options)).includes('M'));
  assert.ok(ids(list(m, { ...options, minHits: 4 })).includes('M'));
});

test('sans minimum, tous les joueurs restent visibles avec leur bilan', () => {
  assert.equal(ids(list(build(), { stat: 'ast', threshold: T('2,5'), minHits: 0 })), 'ABCZ');
});

test('sélectionner Chicago – Miami exclut C, toute la soirée le rétablit', () => {
  const m = build();
  const options = { stat: 'ast', threshold: T('2,5') };
  assert.equal(ids(list(m, { ...options, gameId: TARGET })), 'A');
  assert.equal(ids(list(m, options)), 'AC');
});

test('sans filtre, un joueur sans apparition reste visible sans moyenne', () => {
  const m = build();
  const z = list(m).rows.find((r) => r.playerId === 'Z');
  assert.equal(z.games, 0);
  assert.equal(z.averages.ast.avg, null);
  for (const stat of STAT_KEYS) assert.ok(!ids(list(m, { stat, threshold: T('0') })).includes('Z'));
});

test('la régularité demande un nombre de réussites, pas un pourcentage', () => {
  const m = build((d) => {
    d.players.S = 'Sept Matchs'; d.rosters[0].entries.push(['S', CHI]);
    for (let i = 0; i < 7; i += 1) { d.games.push(game(`S${i}`, dayBefore(30 + i), CHI, DEN)); d.logs.push(log(`S${i}`, 'S', CHI, { ast: 9 })); }
  });
  const at = (minHits) => ids(list(m, { stat: 'ast', threshold: T('2,5'), minHits }));
  assert.ok(at(7).includes('S'));
  assert.ok(!at(8).includes('S'));
  assert.ok(at(7).includes('A') && !at(8).includes('A'));
});

test('avec six matchs, le bilan porte sur six', () => {
  const m = build((d) => { d.logs = d.logs.filter((l) => l.playerId !== 'A' || Number(l.gameId.slice(1)) <= 6); });
  assert.equal(card(m, 'ast', '2,5').last10.summary.observed, 6);
});

test('un transféré garde tous ses matchs et peut affronter son ancienne équipe', () => {
  const m = build((d) => {
    d.players.X = 'Transféré'; d.rosters.push({ date: '2027-01-10', entries: [['X', CHI], ['A', CHI], ['B', MIA], ['C', BOS]] });
    d.games.push(game('X1', '2026-11-01', MIA, CHI), game('X2', '2026-12-01', MIA, BOS), game('X3', '2027-01-15', CHI, MIA));
    d.logs.push(log('X1', 'X', MIA, { ast: 4 }), log('X2', 'X', MIA, { ast: 5 }), log('X3', 'X', CHI, { ast: 6 }));
  });
  const c = m.card({ playerId: 'X', gameId: TARGET, stat: 'ast', threshold: T('2,5') });
  assert.equal(c.season.observed, 3);
  assert.deepEqual(c.last10.logs.map((l) => [l.teamId, l.opponentId]), [[CHI, MIA], [MIA, BOS], [MIA, CHI]]);
  assert.deepEqual(c.versus.logs.map((l) => l.gameId), ['X3'], 'le match contre Chicago ne compte pas face à Miami');
});

test('les doublons et les lignes sans équipe du match sont ignorés', () => {
  const m = build((d) => { d.logs.push({ ...d.logs[0] }, log('A01', 'A', 'TOT', { ast: 99 })); });
  assert.deepEqual([card(m, 'ast', '2,5').season.observed, card(m, 'ast', '2,5').season.sum], [12, 36]);
});

test('aucune confrontation avec un historique complet', () => {
  const m = build((d) => { d.logs = d.logs.filter((l) => !['A02', 'A08', 'A12'].includes(l.gameId) || l.playerId !== 'A'); d.logs.push(log('A02', 'Q', MIA), log('A08', 'Q', MIA), log('A12', 'Q', MIA)); });
  const c = card(m, 'ast', '2,5');
  assert.deepEqual([c.versus.logs.length, c.versus.gaps.length, c.versus.duels], [0, 0, 3]);
});

test('une valeur manquante est inconnue, pas un échec', () => {
  const m = build((d) => { d.logs.find((l) => l.gameId === 'A01').ast = null; });
  const { summary, logs } = card(m, 'ast', '2,5').last10;
  assert.deepEqual([summary.games, summary.observed, summary.missing, summary.hits], [10, 9, 1, 6]);
  assert.equal(logs[0].hit, null);
});

test('une entrée de quelques secondes compte comme apparition', () => {
  const m = build((d) => { d.games.push(game('SEC', dayBefore(1), CHI, BOS)); d.logs.push(log('SEC', 'A', CHI, { min: 0 })); });
  const c = card(m, 'ast', '2,5');
  assert.equal(c.season.observed, 13);
  assert.equal(c.last10.logs[0].gameId, 'SEC');
});

test('un match terminé mais non publié est signalé sans modifier le bilan', () => {
  const m = build((d) => { d.games.push(game('TROU', dayBefore(1), CHI, MIA, { state: 'scheduled' })); });
  const c = card(m, 'ast', '2,5');
  assert.deepEqual([c.last10.summary.hits, c.last10.summary.observed], [7, 10]);
  assert.deepEqual(c.gaps.map((g) => g.id), ['TROU', 'LIVE'], 'la rencontre en cours manque aussi');
  assert.deepEqual(c.versus.gaps.map((g) => g.id), ['TROU']);
});

test('un report ou une annulation n’est ni actif ni une lacune', () => {
  const m = build((d) => {
    d.games.push(game('REP', dayBefore(1), CHI, MIA, { state: 'postponed' }));
    d.games.find((g) => g.id === OTHER).state = 'postponed';
  });
  const view = list(m);
  assert.ok(!ids(view).includes('C'));
  assert.equal(view.games.find((g) => g.id === OTHER).state, 'postponed');
  assert.ok(!card(m, 'ast', '2,5').gaps.some((g) => g.id === 'REP'));
});

test('une rencontre passée reste une analyse d’avant-match', () => {
  const c = build().card({ playerId: 'A', gameId: 'A02', stat: 'ast', threshold: T('2,5') });
  assert.equal(c.season.observed, 10, 'rangs 3 à 12');
  assert.deepEqual(c.versus.logs.map((l) => l.ast), [6, 3]);
});

test('présaison et All-Star sont exclus, les phases restent séparées', () => {
  const m = build((d) => {
    const add = (id, phase, ast) => { d.games.push(game(id, dayBefore(1), CHI, MIA, { phase })); d.logs.push(log(id, 'A', CHI, { ast })); };
    add('PRE', 'preseason', 50); add('STAR', 'allstar', 50); add('PO', 'playoffs', 7);
  });
  const c = card(m, 'ast', '2,5');
  assert.equal(c.season.sum, 36);
  assert.equal(card(m, 'ast', '2,5', { phase: 'playoffs' }).season.sum, 7);
  assert.deepEqual(c.versus.phases.map((p) => [p.phase, p.summary.observed]), [['regular', 3], ['playoffs', 1]]);
  assert.equal(c.versus.summary.observed, 4);
  assert.deepEqual(m.phases, ['regular', 'playoffs']);
});

test('les effectifs suivent le dernier relevé connu à la date', () => {
  const m = build((d) => { d.rosters.push({ date: '2027-01-19', entries: [['A', BOS], ['B', MIA], ['C', CHI]] }); });
  assert.equal(list(m).rosterSource, 'snapshot');
  assert.equal(list(m).rows.find((r) => r.playerId === 'C').opponentId, MIA);
  assert.equal(list(m).rows.find((r) => r.playerId === 'A').opponentId, NYK);
});

test('sans relevé d’époque, l’effectif est reconstitué et signalé', () => {
  const m = build((d) => { d.rosters = [{ date: '2027-01-25', entries: [['A', DEN], ['B', MIA], ['C', BOS], ['Z', MIA]] }]; });
  const view = list(m);
  assert.equal(view.rosterSource, 'rebuilt');
  assert.equal(view.rows.find((r) => r.playerId === 'A').teamId, CHI);
  assert.equal(view.rows.find((r) => r.playerId === 'Z').teamId, MIA);
});

test('la disponibilité vient du rapport du match, sinon elle est inconnue', () => {
  const m = build((d) => { d.availability.push({ gameId: TARGET, playerId: 'A', status: 'out', detail: 'Out', reason: '', reportedAt: '2027-01-20T17:00:00Z' }); });
  const view = list(m);
  assert.equal(view.rows.find((r) => r.playerId === 'A').availability.status, 'out');
  assert.equal(view.rows.find((r) => r.playerId === 'B').availability, null);
  assert.equal(ids(list(m, { hideOut: true })), 'BCZ');
});

test('la soirée résume le rapport : heure, absents, équipes en attente', () => {
  const at = '2027-01-20T17:00:00Z';
  const m = build((d) => {
    d.availability.push({ gameId: TARGET, playerId: 'A', status: 'out', reportedAt: at }, { gameId: TARGET, playerId: 'B', status: 'uncertain', reportedAt: at });
    d.reports = [{ gameId: TARGET, teamId: CHI, submitted: true, reportedAt: at, url: 'https://nba.test/r.pdf' }, { gameId: TARGET, teamId: MIA, submitted: false, reportedAt: at, url: 'https://nba.test/r.pdf' }];
  });
  const expected = { reportedAt: at, url: 'https://nba.test/r.pdf', out: 1, uncertain: 1, pending: [MIA], teams: 2 };
  assert.deepEqual(list(m, { gameId: TARGET }).report, expected);
  assert.deepEqual(list(m, { gameId: TARGET, hideOut: true, search: 'zzz' }).report, expected, 'les filtres ne changent pas le résumé');
  assert.deepEqual(card(m, 'pts', '24,5').report, { submitted: true, reportedAt: at });
});

test('sans rapport, la soirée ne prétend rien ; l’autre source donne aussi son heure', () => {
  assert.deepEqual(list(build()).report, { reportedAt: null, url: null, out: 0, uncertain: 0, pending: [], teams: 0 });
  assert.equal(card(build(), 'pts', '24,5').report, null);
  const m = build((d) => { d.availability.push({ gameId: TARGET, playerId: 'A', status: 'out', reportedAt: '2027-01-20T12:00:00Z' }, { gameId: OTHER, playerId: 'Z', status: 'out', reportedAt: '2027-01-20T17:00:00Z' }); });
  assert.equal(list(m).report.reportedAt, '2027-01-20T12:00:00Z', 'le plus ancien des deux matchs : jamais annoncé plus frais qu’il n’est');
});

test('un relevé d’effectif ancien cède devant un match joué depuis', () => {
  const m = build((d) => {
    d.players.X = 'Échangé'; d.players.Y = 'Recruté';
    d.rosters = [{ date: '2026-12-24', entries: [['A', CHI], ['X', CHI]] }];
    d.games.push(game('X1', '2027-01-10', BOS, DEN)); d.logs.push(log('X1', 'X', BOS), log('X1', 'Y', BOS));
  });
  const row = (id) => list(m).rows.find((r) => r.playerId === id);
  assert.deepEqual([row('X').teamId, row('X').opponentId], [BOS, NYK]);
  assert.equal(row('Y').teamId, BOS);
  assert.equal(row('A').teamId, CHI);
});

test('une feuille partielle ou sans résultat final est une lacune', () => {
  const oneTeam = partial((d) => { d.games.push(game('P', dayBefore(1), CHI, BOS)); d.logs.push(log('P', 'A', CHI, { ast: 3 })); });
  assert.ok(card(oneTeam, 'ast', '2,5').gaps.some((g) => g.id === 'P'));
  assert.ok(card(build(), 'ast', '2,5').gaps.some((g) => g.id === 'LIVE'));
});

test('la liste signale les joueurs au bilan incomplet', () => {
  const rows = (m) => Object.fromEntries(list(m, { stat: 'ast' }).rows.map((r) => [r.playerId, r.incomplete]));
  const calm = (d) => { d.games = d.games.filter((g) => g.id !== 'LIVE'); };
  assert.deepEqual(rows(build(calm)), { A: false, B: false, C: false, Z: false });
  assert.equal(rows(build()).A, true);
  assert.equal(rows(build((d) => { calm(d); d.logs.find((l) => l.gameId === 'A03').ast = null; })).A, true);
});

test('la recherche ignore les accents et la casse', () => {
  assert.equal(ids(list(build(), { search: 'jose celik' })), 'C');
});

test('le tri est numérique et place les valeurs absentes à la fin', () => {
  const m = build();
  const order = (dir) => list(m, { sort: { key: 'ast', dir } }).rows.map((r) => r.playerId).join('');
  assert.equal(order('desc'), 'ACBZ');
  assert.equal(order('asc'), 'BCAZ');
});

test('avec un seuil, les plus réguliers viennent en premier', () => {
  const m = build((d) => {
    d.players.S = 'Sept Matchs'; d.rosters[0].entries.push(['S', CHI]);
    for (let i = 0; i < 7; i += 1) { d.games.push(game(`S${i}`, dayBefore(30 + i), CHI, DEN)); d.logs.push(log(`S${i}`, 'S', CHI, { ast: 9 })); }
  });
  const view = list(m, { stat: 'ast', threshold: T('2,5'), minHits: 0 });
  assert.equal(view.sort.key, 'hits');
  // C 10/10 ; S 7/7 devant A 7/10 à réussites égales ; B 1/2 ; Z n'a pas joué.
  assert.equal(view.rows.map((r) => r.playerId).join(''), 'CSABZ');
  assert.equal(list(m, { stat: 'ast' }).sort.key, 'season');
  assert.equal(list(m).sort.key, 'pts');
});

test('à réussites égales, la meilleure moyenne récente passe devant', () => {
  const m = build((d) => {
    d.players.D = 'Aaron Dix'; d.rosters[0].entries.push(['D', CHI]);
    d.players.E = 'Zoé Dix'; d.rosters[0].entries.push(['E', CHI]);
    for (let i = 0; i < 10; i += 1) {
      d.games.push(game(`D${i}`, dayBefore(30 + i), CHI, DEN));
      d.logs.push(log(`D${i}`, 'D', CHI, { reb: 8 }), log(`D${i}`, 'E', CHI, { reb: 12 }));
    }
  });
  assert.equal(list(m, { stat: 'reb', threshold: T('7,5') }).rows.map((r) => r.playerId).join(''), 'ED');
});

test('la liste fournit la régularité et le bilan contre l’adversaire', () => {
  const a = list(build(), { stat: 'ast', threshold: T('2,5') }).rows.find((r) => r.playerId === 'A');
  assert.deepEqual([a.last10.hits, a.last10.observed, a.versus.hits, a.versus.observed, a.lastVersus], [7, 10, 2, 3, 2]);
});

test('les rencontres sont triées par heure, les heures inconnues à la fin', () => {
  const m = build((d) => { d.games.push(game('NUL', DATE, DEN, '6', { state: 'scheduled', tip: null })); d.teams['6'] = { abbr: 'X', name: 'X' }; });
  assert.deepEqual(list(m).games.map((g) => g.id), [OTHER, TARGET, 'NUL']);
});

test('une journée vide propose la prochaine soirée active', () => {
  const m = build((d) => { d.games.push(game('F1', '2027-01-23', CHI, BOS, { state: 'postponed' }), game('F2', '2027-01-24', CHI, BOS, { state: 'scheduled' })); });
  assert.equal(m.nextEvening('2027-01-21'), '2027-01-24');
  assert.equal(m.nextEvening('2027-01-24'), null);
});
