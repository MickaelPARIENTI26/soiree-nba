import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSync } from '../server/sync.js';
import { LOGS, SCHEDULE, ROSTERS, TIMES, INJURIES } from './csv-fixture.js';
import { makeReport, REPORT_ROWS } from './report-fixture.js';

const PUBLISHED = 'Fri, 25 Dec 2026 14:40:00 GMT';
const FILES = { player_game_logs: LOGS, rosters: ROSTERS, 'nba_stats_schedules/nba_schedule': SCHEDULE, 'espn_nba_schedules/nba_schedule': TIMES, injury_report: INJURIES.replaceAll('2026-12-25T1', '2026-12-25T0'), 'Injury-Report': (url) => reportAt(url) };

// Le rapport demandé porte l'heure de son adresse : Injury-Report_2026-12-25_10_00AM.pdf → 12/25/26 10:00 AM.
function reportAt(url, rows = REPORT_ROWS) {
  const [, year, month, day, hour, minute, half] = /_20(\d\d)-(\d\d)-(\d\d)_(\d\d)_(\d\d)(AM|PM)/.exec(url);
  return new Response(makeReport({ title: `${month}/${day}/${year} ${hour}:${minute} ${half}`, pages: [rows] }));
}

async function setup(t, { files = {}, now = '2026-12-25T15:00:00Z' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'nba-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const world = { files: { ...FILES, ...files }, now: new Date(now), calls: [], season: 2027, dir };
  world.fetch = async (url, options) => {
    world.calls.push(url);
    const key = Object.keys(world.files).find((k) => url.includes(`${k}_`));
    const answer = world.files[key];
    if (typeof answer === 'function') return answer(url);
    if (answer instanceof Response) return answer.clone();
    if (answer instanceof Error) throw answer;
    if (!url.includes(`_${world.season}.`)) return new Response('', { status: 404 });
    const etag = `"${answer.length}-${answer.slice(-40).replace(/[^\x20-\x7e]|"/g, '')}"`;
    if (options.headers['If-None-Match'] === etag) return new Response(null, { status: 304 });
    const body = url.endsWith('.gz') ? gzipSync(answer) : answer;
    return new Response(body, { headers: { etag, 'last-modified': PUBLISHED } });
  };
  world.open = () => createSync({ dir, fetch: world.fetch, now: () => world.now, wait: async () => {} });
  world.later = (minutes) => { world.now = new Date(world.now.getTime() + minutes * 60000); };
  return world;
}
const errorsOf = (sync) => sync.status().sources.filter((s) => s.error).map((s) => s.key);

test('la première synchronisation construit un jeu complet', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load();
  assert.equal(sync.dataset(), null);
  await sync.run();
  const d = sync.dataset();
  assert.equal(d.season, 2027);
  assert.equal(d.logs.length, 3);
  assert.deepEqual(d.games.find((g) => g.id === '0022600002'), { id: '0022600002', date: '2026-12-25', phase: 'regular', homeId: '11', awayId: '13', tip: '2026-12-26T01:00:00Z', state: 'scheduled' });
  assert.equal(d.games.find((g) => g.id === '0022600001').state, 'final');
  assert.deepEqual(d.rosters, [{ date: '2026-12-25', entries: [['201', '11'], ['202', '11'], ['301', '12']] }]);
  assert.equal(d.players['201'], 'Élan Test');
  assert.deepEqual(d.availability.map((a) => [a.playerId, a.status, a.reportedAt]), [['201', 'out', '2026-12-25T15:00:00Z'], ['202', 'uncertain', '2026-12-25T15:00:00Z']]);
  assert.deepEqual(d.reports.map((r) => [r.teamId, r.submitted]), [['13', false], ['11', true]]);
  assert.match(d.reports[0].url, /^https:\/\/ak-static\.cms\.nba\.com\/referee\/injury\/Injury-Report_2026-12-25_10_00AM\.pdf$/);
  assert.deepEqual(errorsOf(sync), []);
  assert.equal(sync.status().sources.find((s) => s.key === 'logs').publishedAt, '2026-12-25T14:40:00.000Z');
});

test('une deuxième synchronisation ne crée aucun doublon et survit au redémarrage', async (t) => {
  const world = await setup(t);
  const first = world.open();
  await first.load(); await first.run();
  const expected = first.dataset();
  world.later(5);
  await first.run({ force: true });
  assert.deepEqual(first.dataset(), expected);
  const second = world.open();
  await second.load();
  assert.deepEqual(second.dataset(), expected);
});

test('une statistique corrigée remplace l’ancienne valeur', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  world.files.player_game_logs = LOGS.replace(',7,5,3,1,25,', ',7,6,3,1,25,').replace('Miami Test,12', 'Miami Testé,12') + '\n';
  world.later(5);
  await sync.run({ force: true });
  assert.equal(sync.dataset().logs.find((l) => l.playerId === '201').ast, 6);
  assert.equal(sync.dataset().logs.length, 3);
});

test('un fichier tronqué, vide ou très réduit ne remplace pas les données valides', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  const expected = sync.dataset();
  world.files['Injury-Report'] = new Response('', { status: 403 }); // pas de nouveau rapport entre-temps
  for (const bad of [LOGS.slice(0, -30), '', LOGS.split('\n').slice(0, 2).join('\n'), LOGS.replaceAll(',2027,', ',2026,')]) {
    world.files.player_game_logs = bad;
    world.later(5);
    await sync.run({ force: true });
    assert.deepEqual(sync.dataset(), expected);
    assert.deepEqual(errorsOf(sync), ['logs']);
  }
  assert.ok((await readdir(join(world.dir, '2027'))).every((f) => !f.endsWith('.tmp')));
});

test('la panne d’une source garde les autres à jour et reste signalée', async (t) => {
  const world = await setup(t, { files: { injury_report: new Error('réseau coupé'), 'Injury-Report': new Error('réseau coupé') } });
  const sync = world.open();
  await sync.load(); await sync.run();
  assert.equal(sync.dataset().availability.length, 0);
  assert.deepEqual(errorsOf(sync), ['injuries', 'report']);
  assert.ok(sync.status().lastSuccessAt, 'les sources obligatoires ont réussi');
});

test('sans réseau, les données déjà présentes restent servies', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  const expected = sync.dataset();
  const success = sync.status().lastSuccessAt;
  for (const key of Object.keys(world.files)) world.files[key] = new Error('hors ligne');
  world.later(120);
  const restarted = world.open();
  await restarted.load(); await restarted.run();
  assert.deepEqual(restarted.dataset(), expected);
  assert.equal(restarted.status().lastSuccessAt, success);
  assert.ok(errorsOf(restarted).includes('schedule'));
});

test('une réponse 429 est respectée jusqu’au délai demandé', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  world.files.player_game_logs = new Response('', { status: 429, headers: { 'retry-after': '1800' } });
  world.later(5);
  await sync.run({ force: true });
  assert.equal(sync.status().retryAt, '2026-12-25T15:35:00.000Z');
  const calls = world.calls.length;
  world.later(10);
  await sync.run({ force: true });
  assert.equal(world.calls.length, calls, 'aucun appel avant la fin du délai');
  world.files.player_game_logs = LOGS;
  world.later(25);
  await sync.run({ force: true });
  assert.ok(world.calls.length > calls);
  assert.deepEqual(errorsOf(sync), []);
});

test('les actualisations rapprochées et simultanées ne multiplient pas les appels', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load();
  await Promise.all([sync.run(), sync.run({ force: true })]);
  assert.equal(world.calls.length, 6);
  await sync.run({ force: true });
  assert.equal(world.calls.length, 6, 'moins d’une minute');
  world.later(30);
  await sync.run();
  assert.equal(world.calls.length, 6, 'données vérifiées il y a moins d’une heure');
  world.later(40);
  await sync.run();
  assert.equal(world.calls.length, 12);
});

test('en été, sans nouveau calendrier, la saison garde son vrai nom', async (t) => {
  const world = await setup(t, { now: '2027-08-10T12:00:00Z' });
  const sync = world.open();
  await sync.load(); await sync.run();
  assert.equal(sync.dataset().season, 2027);
  assert.equal(sync.status().seasonLabel, '2026-27');
});

test('avant le premier match, une saison sans performances est valide', async (t) => {
  const upcoming = SCHEDULE.split('\n').filter((l) => !l.includes(',W,')).join('\n');
  const world = await setup(t, { files: { 'nba_stats_schedules/nba_schedule': upcoming, player_game_logs: new Response('', { status: 404 }) } });
  const sync = world.open();
  await sync.load(); await sync.run();
  assert.deepEqual(sync.dataset().logs, []);
  assert.deepEqual(errorsOf(sync), []);
});

test('un changement d’effectif ajoute un relevé daté sans effacer l’ancien', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  world.files.rosters = new Response(ROSTERS.replace('12,2027,00,Miami', '11,2027,00,Miami'), { headers: { 'last-modified': 'Sun, 27 Dec 2026 14:40:00 GMT' } });
  world.later(60 * 48);
  await sync.run();
  assert.deepEqual(sync.dataset().rosters.map((r) => [r.date, r.entries.at(-1)]), [['2026-12-25', ['301', '12']], ['2026-12-27', ['301', '11']]]);
});

test('un historique d’effectifs abîmé n’empêche pas de démarrer', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  const expected = sync.dataset();
  await writeFile(join(world.dir, '2027', 'rosterHistory.json'), '');
  const restarted = world.open();
  await restarted.load();
  assert.deepEqual(restarted.dataset(), expected);
});

test('une nouvelle saison sans effectifs laisse la précédente en place', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  const calendar = gzipSync(SCHEDULE.replaceAll(',2027,', ',2028,').replaceAll(',W,', ',,').replaceAll(',L\n', ',\n').replace(/,L$/, ','));
  const base = world.fetch;
  const next = { schedules: true };
  const answer = async (url, options) => {
    if (url.endsWith('nba_stats_schedules/nba_schedule_2028.csv.gz') && next.schedules) return new Response(calendar);
    if (url.endsWith('rosters_2028.csv') && next.rosters) return new Response(ROSTERS.replaceAll(',2027,', ',2028,'));
    return base(url, options);
  };
  world.now = new Date('2027-08-20T12:00:00Z');
  const later = createSync({ dir: world.dir, fetch: answer, now: () => world.now, wait: async () => {} });
  await later.load(); await later.run();
  assert.equal(later.dataset().season, 2027);
  assert.equal(later.dataset().logs.length, 3);
  next.rosters = true;
  world.later(120);
  await later.run();
  assert.equal(later.dataset().season, 2028);
  assert.deepEqual(later.dataset().logs, []);
});

test('après un échec, un redémarrage réessaie sans attendre une heure', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  const files = { ...world.files };
  for (const key of Object.keys(files)) world.files[key] = new Error('hors ligne');
  world.later(120);
  await sync.run();
  world.files = { ...files };
  world.later(10);
  const restarted = world.open();
  await restarted.load();
  assert.ok(errorsOf(restarted).length > 0, 'l’échec reste affiché');
  assert.equal(restarted.status().due, true);
  await restarted.run();
  assert.deepEqual(errorsOf(restarted), []);
  assert.equal(restarted.status().due, false);
});

test('la pause demandée par une source survit au redémarrage', async (t) => {
  const world = await setup(t, { files: { player_game_logs: new Response('', { status: 429, headers: { 'retry-after': '7200' } }) } });
  const sync = world.open();
  await sync.load(); await sync.run();
  const calls = world.calls.length;
  world.later(5);
  const restarted = world.open();
  await restarted.load(); await restarted.run({ force: true });
  assert.equal(world.calls.length, calls);
  assert.equal(restarted.status().retryAt, '2026-12-25T17:00:00.000Z');
});

test('une horloge corrigée vers le passé ne bloque pas les mises à jour', async (t) => {
  const world = await setup(t, { now: '2027-01-25T15:00:00Z' });
  const sync = world.open();
  await sync.load(); await sync.run();
  const calls = world.calls.length;
  world.now = new Date('2026-12-25T15:00:00Z');
  await sync.run({ force: true });
  assert.ok(world.calls.length > calls);
});

test('un cache local abîmé est ignoré puis reconstruit', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  await writeFile(join(world.dir, '2027', 'logs.json'), '{"oups');
  world.later(120);
  const restarted = world.open();
  await restarted.load();
  assert.equal(restarted.dataset(), null);
  await restarted.run();
  assert.equal(restarted.dataset().logs.length, 3);
});

test('un quart d’heure pas encore publié fait lire le rapport précédent', async (t) => {
  const missing = new Response('', { status: 403 });
  const world = await setup(t, { files: { 'Injury-Report': (url) => (url.includes('10_00AM') ? missing.clone() : reportAt(url)) } });
  const sync = world.open();
  await sync.load(); await sync.run();
  assert.equal(sync.status().sources.find((s) => s.key === 'report').publishedAt, '2026-12-25T14:45:00Z');
  const calls = world.calls.filter((u) => u.includes('Injury-Report')).length;
  world.later(5);
  await sync.run({ force: true });
  assert.equal(world.calls.filter((u) => u.includes('Injury-Report')).length, calls + 1, 'le rapport déjà lu n’est pas repris');
  assert.deepEqual(errorsOf(sync), []);
});

test('un nouveau rapport remplace l’ancien, un rapport illisible non', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  world.files['Injury-Report'] = (url) => reportAt(url, [REPORT_ROWS[0], ['', '', '', 'Chicago Test', 'Test, Bref', 'Out', 'Rest']]);
  world.later(20);
  await sync.run({ force: true });
  const expected = [['202', 'out']];
  assert.deepEqual(sync.dataset().availability.map((a) => [a.playerId, a.status]), expected);
  world.files['Injury-Report'] = new Response('<html>');
  world.later(20);
  await sync.run({ force: true });
  assert.deepEqual(sync.dataset().availability.map((a) => [a.playerId, a.status]), expected);
  assert.deepEqual(errorsOf(sync), ['report']);
});

test('sans aucun rapport un jour de match, la page est prévenue ; un jour sans match, non', async (t) => {
  const none = { 'Injury-Report': new Response('', { status: 403 }) };
  const game = await setup(t, { files: none });
  const sync = game.open();
  await sync.load(); await sync.run();
  assert.deepEqual(errorsOf(sync), ['report']);
  for (const now of ['2026-12-24T15:00:00Z', '2026-12-28T15:00:00Z']) {
    const quiet = await setup(t, { files: none, now });
    const other = quiet.open();
    await other.load(); await other.run();
    assert.deepEqual(errorsOf(other), [], now);
  }
});

test('le lendemain, les absences de la veille restent connues', async (t) => {
  const world = await setup(t, { files: { injury_report: INJURIES.split('\n').slice(0, 1).join('') + '\n2027,2026-12-20T13:00:00.000000,2026-12-20,0022600001,12,301,"Test, Miami",Out,Repos' } });
  const sync = world.open();
  await sync.load(); await sync.run();
  world.files['Injury-Report'] = (url) => reportAt(url, [['12/26/2026', '08:00 (ET)', 'CHI@MIA', 'Miami Test', 'Test, Miami', 'Out', 'Rest']]);
  world.later(60 * 16);
  await sync.run();
  assert.deepEqual(sync.dataset().availability.filter((a) => a.gameId === '0022600002').map((a) => a.playerId), ['201', '202']);
});

test('un rapport daté du futur (horloge corrigée) n’empêche pas de lire le bon', async (t) => {
  const world = await setup(t, { now: '2026-12-25T20:00:00Z' });
  const sync = world.open();
  await sync.load(); await sync.run();
  world.now = new Date('2026-12-25T15:00:00Z');
  await sync.run({ force: true });
  assert.equal(sync.status().sources.find((s) => s.key === 'report').publishedAt, '2026-12-25T15:00:00Z');
});

test('une équipe retirée du rapport du jour ne garde pas ses anciens absents', async (t) => {
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  world.files['Injury-Report'] = (url) => reportAt(url, [['12/25/2026', '08:00 (ET)', 'NYK@CHI', 'New York Test', '', '', 'NOT YET SUBMITTED']]);
  world.later(20);
  await sync.run({ force: true });
  assert.deepEqual(sync.dataset().availability, []);
  assert.deepEqual(sync.dataset().reports.map((r) => r.teamId), ['13']);
});

test('une pause demandée par la NBA ne bloque que son rapport, même après un redémarrage', async (t) => {
  const world = await setup(t, { files: { 'Injury-Report': new Response('', { status: 429, headers: { 'retry-after': '7200' } }) } });
  const sync = world.open();
  await sync.load(); await sync.run();
  assert.equal(sync.status().retryAt, null);
  const asked = () => [world.calls.filter((u) => u.includes('Injury-Report')).length, world.calls.length];
  assert.deepEqual(asked(), [1, 6]);
  world.later(30);
  const restarted = world.open();
  await restarted.load(); await restarted.run({ force: true });
  assert.deepEqual(asked(), [1, 11], 'les autres sources continuent');
  assert.deepEqual(errorsOf(restarted), ['report']);
  world.files['Injury-Report'] = (url) => reportAt(url);
  world.later(100);
  await restarted.run({ force: true });
  assert.deepEqual(errorsOf(restarted), []);
});

test('un serveur NBA muet est abandonné vite', async (t) => {
  const delays = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => { delays.push(ms); return new AbortController().signal; });
  const world = await setup(t);
  const sync = world.open();
  await sync.load(); await sync.run();
  assert.deepEqual(delays.filter((ms) => ms <= 20000), [20000], 'seul le rapport a un délai court');
});

test('au passage à l’heure d’hiver, l’heure du rapport reste exacte', async (t) => {
  // Le 1er novembre 2026, 1 h 45 existe deux fois à New York : 5 h 45 puis 6 h 45 UTC.
  const files = { 'nba_stats_schedules/nba_schedule': SCHEDULE.replace('2026-12-25', '2026-11-01') };
  const world = await setup(t, { files, now: '2026-11-01T05:50:00Z' });
  const sync = world.open();
  await sync.load(); await sync.run();
  const published = () => sync.status().sources.find((s) => s.key === 'report').publishedAt;
  assert.equal(published(), '2026-11-01T05:45:00Z');
  world.later(15);
  await sync.run({ force: true });
  assert.equal(published(), '2026-11-01T05:45:00Z', 'le fichier de 1 h, plus ancien, n’est pas repris');
  world.later(60);
  await sync.run({ force: true });
  assert.equal(published(), '2026-11-01T07:00:00Z');
});
