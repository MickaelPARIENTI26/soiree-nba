import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReport, reportSlots } from '../server/report.js';
import { makeReport, REPORT_ROWS } from './report-fixture.js';

test('le rapport donne l’heure, les équipes, les joueurs et leur statut', () => {
  assert.deepEqual(parseReport(makeReport({ pages: [REPORT_ROWS] })), {
    at: '2026-12-25T09:45',
    teams: [
      { date: '2026-12-25', away: 'NYK', home: 'CHI', team: 'New York Test', submitted: false, players: [] },
      { date: '2026-12-25', away: 'NYK', home: 'CHI', team: 'Chicago Test', submitted: true, players: [{ name: 'Test, Élan', status: 'Out' }, { name: 'Test, Bref', status: 'Probable' }] },
    ],
  });
});

test('une équipe coupée par un saut de page garde tous ses joueurs', () => {
  const { teams } = parseReport(makeReport({ pages: [REPORT_ROWS.slice(0, 2), [['', '', '', '', 'Test, Bref', 'Available', 'Rest']]] }));
  assert.deepEqual(teams[1].players.map((p) => p.status), ['Out', 'Available']);
});

test('plusieurs matchs et plusieurs dates restent séparés', () => {
  const { teams } = parseReport(makeReport({ pages: [[
    ...REPORT_ROWS,
    ['', '09:00 (ET)', 'MIA@BOS', 'Miami Test', 'Un, Joueur', 'Doubtful', 'Rest'],
    ['12/26/2026', '07:00 (ET)', 'CHI@MIA', 'Chicago Test', 'Test, Élan', 'Questionable', 'Rest'],
  ]] }));
  assert.deepEqual(teams.map((t) => `${t.date} ${t.away}@${t.home} ${t.team} ${t.players.length}`), [
    '2026-12-25 NYK@CHI New York Test 0', '2026-12-25 NYK@CHI Chicago Test 2', '2026-12-25 MIA@BOS Miami Test 1', '2026-12-26 CHI@MIA Chicago Test 1']);
});

test('midi et minuit sont lus correctement', () => {
  const at = (title) => parseReport(makeReport({ title, pages: [REPORT_ROWS] })).at;
  assert.equal(at('12/25/26 12:00 AM'), '2026-12-25T00:00');
  assert.equal(at('12/25/26 12:15 PM'), '2026-12-25T12:15');
  assert.equal(at('12/25/26 05:30 PM'), '2026-12-25T17:30');
});

test('un rapport incomplet ou au format inconnu est refusé, jamais deviné', () => {
  assert.throws(() => parseReport(Buffer.from('<html>Access Denied</html>')), /illisible/);
  assert.throws(() => parseReport(makeReport({ pages: [REPORT_ROWS], total: 2 })), /page/);
  assert.throws(() => parseReport(makeReport({ pages: [[...REPORT_ROWS, ['', '', '', '', 'Nouveau, Statut', 'Suspended', 'Rest']]] })), /statut/i);
  assert.throws(() => parseReport(makeReport({ pages: [[['', '', '', '', 'Sans, Équipe', 'Out', 'Rest']]] })), /équipe/);
  assert.throws(() => parseReport(makeReport({ title: 'bientôt', pages: [REPORT_ROWS] })), /heure/);
});

test('les adresses remontent de quart d’heure en quart d’heure, à l’heure de New York', () => {
  assert.deepEqual(reportSlots(new Date('2026-12-25T17:07:00Z'), 3).map((s) => [s.at, s.url.split('/').at(-1)]), [
    ['2026-12-25T12:00', 'Injury-Report_2026-12-25_12_00PM.pdf'],
    ['2026-12-25T11:45', 'Injury-Report_2026-12-25_11_45AM.pdf'],
    ['2026-12-25T11:30', 'Injury-Report_2026-12-25_11_30AM.pdf']]);
  assert.deepEqual(reportSlots(new Date('2026-12-26T05:10:00Z'), 2).map((s) => s.url.split('_').slice(1).join('_')), ['2026-12-26_12_00AM.pdf', '2026-12-25_11_45PM.pdf']);
});
