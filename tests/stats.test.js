import test from 'node:test';
import assert from 'node:assert/strict';
import { STATS, parseThreshold, exceeds, minToExceed, summarize, formatAverage, formatHits, describeThreshold, parseMinHits } from '../public/lib/stats.js';

const t = (text) => parseThreshold(text);

test('les six statistiques proposent les seuils du cahier des charges', () => {
  const quick = Object.fromEntries(STATS.map((s) => [s.key, s.quick]));
  assert.deepEqual(quick, {
    pts: ['9,5', '14,5', '19,5', '24,5', '29,5', '34,5', '39,5'],
    reb: ['0,5', '1,5', '2,5', '3,5', '4,5', '5,5', '6,5', '7,5', '8,5', '9,5', '10,5', '11,5', '12,5', '13,5', '14,5'],
    ast: ['2,5', '4,5', '6,5', '8,5', '10,5', '12,5'],
    fg3m: ['0,5', '1,5', '2,5', '3,5', '4,5', '5,5', '6,5'],
    blk: ['0,5', '1,5', '2,5', '3,5', '4,5'],
    stl: ['0,5', '1,5', '2,5', '3,5', '4,5'],
  });
});

test('un seuil accepte la virgule, le point et les espaces autour', () => {
  assert.equal(t('2,5').text, '2,5');
  assert.equal(t(' 2.5 ').text, '2,5');
  assert.equal(t('2,50').text, '2,5');
  assert.equal(t('0').text, '0');
  assert.equal(t('3').text, '3');
});

test('une saisie invalide est refusée', () => {
  for (const bad of ['', '  ', 'abc', '-1', '2,5,1', '1e3', 'Infinity', '2,12345', '10000', ',', null, undefined]) {
    assert.equal(t(bad), null, String(bad));
  }
});

test('la moyenne est comparée strictement et avant arrondi', () => {
  assert.equal(exceeds(5, t('2,5'), 2), false);
  assert.equal(exceeds(63, t('2,5'), 25), true);
  assert.equal(exceeds(2501, t('2,5'), 1000), true);
  assert.equal(exceeds(3, t('0,1'), 30), false, '3/30 vaut exactement 0,1');
});

test('chaque seuil rapide est strict pour les six statistiques', () => {
  for (const stat of STATS) for (const text of stat.quick) {
    const over = minToExceed(t(text));
    assert.equal(over, Math.ceil(Number(text.replace(',', '.'))), `${stat.key} ${text}`);
    assert.equal(exceeds(over, t(text)), true);
    assert.equal(exceeds(over - 1, t(text)), false);
  }
});

test('un seuil entier exige une unité de plus', () => {
  assert.equal(minToExceed(t('3')), 4);
  assert.equal(exceeds(3, t('3')), false);
  assert.equal(exceeds(4, t('3')), true);
  assert.equal(minToExceed(t('0')), 1);
});

test('la phrase d’équivalence accorde le nom de la statistique', () => {
  assert.equal(describeThreshold('ast', t('2,5')), 'Plus de 2,5 passes = 3 passes ou plus dans un match');
  assert.equal(describeThreshold('blk', t('0,5')), 'Plus de 0,5 contre = 1 contre ou plus dans un match');
});

test('le bilan compte les zéros et met les valeurs manquantes à part', () => {
  assert.deepEqual(summarize([0, 3, null, 5], t('2,5')), { games: 4, observed: 3, missing: 1, sum: 8, avg: 8 / 3, hits: 2 });
  assert.deepEqual(summarize([], t('2,5')), { games: 0, observed: 0, missing: 0, sum: 0, avg: null, hits: 0 });
  assert.equal(summarize([1, 2], null).hits, null);
});

test('la moyenne affichée ne contredit jamais le filtre', () => {
  assert.equal(formatAverage(36, 12), '3,00');
  assert.equal(formatAverage(310, 12), '25,83');
  assert.equal(formatAverage(0, 0), '—');
  assert.equal(formatAverage(2501, 1000, t('2,5')), '2,501');
  assert.equal(formatAverage(5, 2, t('2,5')), '2,50');
  assert.equal(formatAverage(2499, 1000, t('2,5')), '2,499');
});

test('les fractions gardent leur dénominateur réel', () => {
  assert.equal(formatHits(7, 10), '7/10 · 70 %');
  assert.equal(formatHits(2, 3), '2/3 · 67 %');
  assert.equal(formatHits(0, 0), '—');
  assert.equal(formatHits(299, 300), '299/300 · 99 %', 'jamais 100 % avec un échec');
  assert.equal(formatHits(1, 300), '1/300 · 1 %', 'jamais 0 % avec une réussite');
});

test('le minimum de réussites vaut 5, sauf choix valable entre 0 et 10', () => {
  for (const missing of [undefined, null, '', 'x', -1, 11, 2.5]) assert.equal(parseMinHits(missing), 5);
  for (const [input, expected] of [[0, 0], ['0', 0], [1, 1], ['7', 7], [10, 10]]) assert.equal(parseMinHits(input), expected);
});
