import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, createCsvReader } from '../server/csv.js';
import { normalizeLogs, normalizeSchedule, normalizeRosters, normalizeTimes, createInjuryReducer } from '../server/normalize.js';
import { LOGS, SCHEDULE, ROSTERS, TIMES, INJURIES } from './csv-fixture.js';

test('le CSV gère guillemets, virgules, retours à la ligne et CRLF', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, ""y""","1\n2"\r\n'), [{ a: 'x, "y"', b: '1\n2' }]);
  assert.deepEqual(parseCsv('\uFEFFa\n1'), [{ a: '1' }]);
});

test('le lecteur par morceaux donne le même résultat quel que soit le découpage', () => {
  const text = 'a,b\n"é, ""q""",2\r\n3,"4\n5"\n';
  for (let size = 1; size < text.length; size += 1) {
    const rows = [];
    const reader = createCsvReader((r) => rows.push(r));
    for (let i = 0; i < text.length; i += size) reader.push(text.slice(i, i + size));
    reader.end();
    assert.deepEqual(rows, parseCsv(text), `taille ${size}`);
  }
});

test('une ligne tronquée est refusée', () => {
  assert.throws(() => parseCsv('a,b,c\n1,2,3\n4,5'), /incomplète/);
  assert.throws(() => parseCsv('a,b\n1,"2'), /incomplète/);
});

test('les performances gardent les zéros initiaux et les tirs réussis', () => {
  const { logs, names } = normalizeLogs(parseCsv(LOGS), 2027);
  assert.deepEqual(logs[0], { gameId: '0022600001', playerId: '201', teamId: '11', min: 31, pts: 25, reb: 7, ast: 5, fg3m: 2, blk: 1, stl: 3 });
  assert.equal(names['201'], 'Élan Test');
});

test('une minute arrondie à zéro reste une apparition, une valeur vide reste inconnue', () => {
  const { logs } = normalizeLogs(parseCsv(LOGS), 2027);
  const short = logs.find((l) => l.playerId === '202');
  assert.deepEqual([short.min, short.ast, short.blk], [0, 0, null]);
});

test('doublons et lignes TOT ne sont pas importés', () => {
  const [head, first] = LOGS.split('\n');
  const doubled = [head, first, first.replace(',5,3,1,', ',6,3,1,'), first.replace(',11,CHI,', ',0,TOT,')].join('\n');
  const { logs } = normalizeLogs(parseCsv(doubled), 2027);
  assert.deepEqual(logs.map((l) => l.ast), [6], 'la correction la plus récente gagne');
});

test('un fichier d’une autre saison ou sans les bonnes colonnes est refusé', () => {
  assert.throws(() => normalizeLogs(parseCsv(LOGS), 2028), /saison/);
  assert.throws(() => normalizeSchedule(parseCsv(SCHEDULE), 2028), /saison/);
  assert.throws(() => normalizeRosters(parseCsv(ROSTERS), 2028), /saison/);
  assert.throws(() => normalizeLogs(parseCsv(LOGS.replace('fg3m', 'autre')), 2027), /fg3m/);
  assert.throws(() => normalizeLogs([], 2027), /vide/);
});

test('le calendrier déduit la phase de l’identifiant', () => {
  const { games, teams } = normalizeSchedule(parseCsv(SCHEDULE), 2027);
  assert.deepEqual(games.map((g) => [g.id, g.phase, g.final]), [
    ['0022600001', 'regular', true], ['0022600002', 'regular', false], ['0062600001', 'cup', true],
    ['0052600001', 'playin', false], ['0042600001', 'playoffs', false],
  ], 'présaison et All-Star absents');
  assert.deepEqual(teams['11'], { abbr: 'CHI', name: 'Chicago Test' });
});

test('les horaires sont en UTC, regroupés par date de New York', () => {
  const times = normalizeTimes(parseCsv(TIMES));
  assert.deepEqual(times[0], { key: '2026-12-25|CHI|NYK', tip: '2026-12-26T01:00:00Z', state: 'scheduled' });
  assert.equal(times[1].state, 'postponed');
  assert.equal(times[2].tip, null, 'heure non confirmée');
});

test('seul le dernier rapport de chaque équipe compte', () => {
  const reducer = createInjuryReducer();
  for (const row of parseCsv(INJURIES)) reducer.push(row);
  assert.deepEqual(reducer.result(), [
    { gameId: '0022600002', playerId: '201', status: 'uncertain', detail: 'Questionable', reason: 'Genou', reportedAt: '2026-12-25T22:30:00Z' },
    { gameId: '0022600002', playerId: '301', status: 'out', detail: 'Out', reason: 'Repos', reportedAt: '2026-12-25T18:00:00Z' },
  ]);
});
