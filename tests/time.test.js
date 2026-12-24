import test from 'node:test';
import assert from 'node:assert/strict';
import { eveningDate, addDays, formatTip, seasonCandidates, seasonLabel, formatDate } from '../public/lib/time.js';

const at = (iso) => new Date(iso);

test('entre minuit et 8 h à Jérusalem, la soirée reste celle de la veille', () => {
  assert.equal(eveningDate(at('2026-12-24T23:00:00Z')), '2026-12-24', '1 h le 25');
  assert.equal(eveningDate(at('2026-12-25T05:59:00Z')), '2026-12-24', '7 h 59 le 25');
  assert.equal(eveningDate(at('2026-12-25T06:00:00Z')), '2026-12-25', '8 h le 25');
  assert.equal(eveningDate(at('2026-12-25T18:00:00Z')), '2026-12-25');
});

test('la bascule de 8 h suit l’heure d’été israélienne', () => {
  assert.equal(eveningDate(at('2027-04-10T04:59:00Z')), '2027-04-09', '7 h 59 en été');
  assert.equal(eveningDate(at('2027-04-10T05:00:00Z')), '2027-04-10', '8 h en été');
});

test('les jours passent les mois, l’année et le changement d’heure', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(addDays('2027-03-13', 1), '2027-03-14');
  assert.equal(addDays('2027-03-26', 1), '2027-03-27');
});

test('l’heure est affichée à Jérusalem avec +1 après minuit', () => {
  assert.deepEqual(formatTip('2026-12-25T00:00:00Z', '2026-12-24'), { time: '02:00', offset: 1 });
  assert.deepEqual(formatTip('2026-12-25T17:00:00Z', '2026-12-25'), { time: '19:00', offset: 0 });
  assert.deepEqual(formatTip(null, '2026-12-25'), { time: null, offset: 0 });
});

test('le décalage change quand seul New York est passé à l’heure d’été', () => {
  assert.deepEqual(formatTip('2027-03-13T00:00:00Z', '2027-03-12'), { time: '02:00', offset: 1 });
  assert.deepEqual(formatTip('2027-03-15T23:00:00Z', '2027-03-15'), { time: '01:00', offset: 1 });
});

test('le 1er janvier ne change pas de saison', () => {
  assert.deepEqual(seasonCandidates(at('2026-12-31T18:00:00Z')), [2027]);
  assert.deepEqual(seasonCandidates(at('2027-01-01T18:00:00Z')), [2027]);
  assert.deepEqual(seasonCandidates(at('2027-06-15T18:00:00Z')), [2027]);
  assert.deepEqual(seasonCandidates(at('2027-08-15T18:00:00Z')), [2028, 2027]);
  assert.deepEqual(seasonCandidates(at('2026-10-05T18:00:00Z')), [2027, 2026], 'calendrier peut-être pas encore publié');
  assert.deepEqual(seasonCandidates(at('2026-11-05T18:00:00Z')), [2027]);
  assert.equal(seasonLabel(2027), '2026-27');
  assert.equal(seasonLabel(2000), '1999-00');
});

test('une date NBA est affichée sans décalage', () => {
  assert.equal(formatDate('2026-12-25'), 'ven. 25 déc.');
});
