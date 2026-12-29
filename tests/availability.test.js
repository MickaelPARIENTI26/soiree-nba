import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeAvailability } from '../server/availability.js';

const teams = { 1: { abbr: 'CHI', name: 'Chicago Bulls' }, 2: { abbr: 'NYK', name: 'New York Knicks' } };
const players = { a: 'Luka Dončić', b: 'Karl-Anthony Towns', c: 'Ernest Udeh Jr.', d: 'Nicolas Claxton', e: 'Jalen Smith', f: 'Jaylen Smith', g: 'Yang Hansen' };
const entries = [['a', '1'], ['b', '1'], ['c', '1'], ['d', '1'], ['e', '1'], ['f', '1'], ['g', '1']];
const report = (names, extra = {}) => ({ data: { teams: [
  { date: '2026-12-25', away: 'NYK', home: 'CHI', team: 'Chicago Bulls', submitted: true, reportedAt: '2026-12-25T17:00:00Z', url: 'https://nba.test/12h.pdf', players: names.map((name) => ({ name, status: 'Out' })), ...extra },
  { date: '2026-12-25', away: 'NYK', home: 'CHI', team: 'New York Knicks', submitted: false, reportedAt: '2026-12-25T17:00:00Z', url: 'https://nba.test/12h.pdf', players: [] },
] } });
const merge = (pieces) => mergeAvailability({ teams, games: [{ id: 'G', date: '2026-12-25', homeId: '1', awayId: '2' }], players, entries, ...pieces });
const idsOf = (names) => merge({ report: report(names) }).availability.map((a) => a.playerId).join('');

test('les noms du rapport retrouvent leur joueur malgré accents, traits d’union et suffixes', () => {
  assert.equal(idsOf(['Doncic, Luka', 'Towns, Karl- Anthony', 'Udeh, Jr., Ernest', 'Udeh, Ernest', 'Claxton, Nic', 'Yang, Hansen', 'Don č i ć, Luka']), 'abccdga');
});

test('un nom ambigu ou inconnu est signalé, jamais attribué au hasard', () => {
  const { availability, unmatched } = merge({ report: report(['Smith, J.', 'Personne, Inconnu', 'Smith, Jalen']) });
  assert.deepEqual(availability.map((a) => a.playerId), ['e']);
  assert.deepEqual(unmatched, ['Smith, J. (Chicago Bulls)', 'Personne, Inconnu (Chicago Bulls)']);
});

test('chaque équipe indique si son rapport est rendu, à quelle heure et où le lire', () => {
  const url = 'https://nba.test/12h.pdf';
  assert.deepEqual(merge({ report: report([]) }).reports, [
    { gameId: 'G', teamId: '1', submitted: true, reportedAt: '2026-12-25T17:00:00Z', url },
    { gameId: 'G', teamId: '2', submitted: false, reportedAt: '2026-12-25T17:00:00Z', url }]);
});

test('pour un même match, le rapport le plus récent l’emporte sur l’autre source', () => {
  const injuries = (reportedAt) => ({ data: [{ gameId: 'G', playerId: 'e', status: 'uncertain', detail: 'Questionable', reason: '', reportedAt }, { gameId: 'VIEUX', playerId: 'b', status: 'out', detail: 'Out', reason: '', reportedAt }] });
  const seen = (at) => merge({ report: report(['Doncic, Luka']), injuries: injuries(at) }).availability.map((a) => `${a.gameId}${a.playerId}${a.status}`).sort();
  assert.deepEqual(seen('2026-12-25T05:00:00Z'), ['Gaout', 'VIEUXbout']);
  assert.deepEqual(seen('2026-12-25T20:00:00Z'), ['Geuncertain', 'VIEUXbout']);
});

test('sans rapport officiel, l’autre source suffit ; un match inconnu est ignoré', () => {
  assert.deepEqual(merge({}), { availability: [], reports: [], unmatched: [] });
  assert.deepEqual(merge({ report: report(['Doncic, Luka'], { date: '2027-01-01' }) }).availability, []);
});
