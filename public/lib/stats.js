// Règles de calcul. Un seuil est un entier et une échelle (2,5 = 25/10) :
// les comparaisons restent exactes, sans arrondi.

const halves = (from, to, step) => {
  const out = [];
  for (let v = from; v <= to; v += step) out.push(v.toFixed(1).replace('.', ','));
  return out;
};

export const STATS = [
  { key: 'pts', label: 'Points', short: 'PTS', one: 'point', many: 'points', quick: halves(9.5, 39.5, 5), fallback: '19,5' },
  { key: 'reb', label: 'Rebonds', short: 'REB', one: 'rebond', many: 'rebonds', quick: halves(0.5, 14.5, 1), fallback: '5,5' },
  { key: 'ast', label: 'Passes', short: 'PAS', one: 'passe', many: 'passes', quick: halves(2.5, 12.5, 2), fallback: '2,5' },
  { key: 'fg3m', label: '3 points', short: '3PTS', one: 'tir à 3 points réussi', many: 'tirs à 3 points réussis', quick: halves(0.5, 6.5, 1), fallback: '1,5' },
  { key: 'blk', label: 'Contres', short: 'CTR', one: 'contre', many: 'contres', quick: halves(0.5, 4.5, 1), fallback: '0,5' },
  { key: 'stl', label: 'Interceptions', short: 'INT', one: 'interception', many: 'interceptions', quick: halves(0.5, 4.5, 1), fallback: '0,5' },
];

export const STAT_KEYS = STATS.map((s) => s.key);
export const statOf = (key) => STATS.find((s) => s.key === key);

export function parseThreshold(input) {
  const match = /^(\d{1,3})(?:[.,](\d{1,4}))?$/.exec(String(input ?? '').trim());
  if (!match) return null;
  const whole = String(Number(match[1]));
  const decimals = (match[2] ?? '').replace(/0+$/, '');
  return {
    num: Number(whole + decimals),
    scale: 10 ** decimals.length,
    text: decimals ? `${whole},${decimals}` : whole,
  };
}

// Nombre de réussites demandé sur les dix derniers matchs. 0 : tous les joueurs.
export const DEFAULT_MIN_HITS = 5;
export const parseMinHits = (input) => (/^(\d|10)$/.test(String(input ?? '')) ? Number(input) : DEFAULT_MIN_HITS);

const gap = (sum, threshold, n) => sum * threshold.scale - threshold.num * n;

export const exceeds = (sum, threshold, n = 1) => gap(sum, threshold, n) > 0;

export const minToExceed = (threshold) => Math.floor(threshold.num / threshold.scale) + 1;

export function describeThreshold(key, threshold) {
  const { one, many } = statOf(key);
  const need = minToExceed(threshold);
  const noun = (value) => (value < 2 ? one : many);
  return `Plus de ${threshold.text} ${noun(threshold.num / threshold.scale)} = ${need} ${noun(need)} ou plus dans un match`;
}

export function summarize(values, threshold) {
  const known = values.filter((v) => v !== null);
  const sum = known.reduce((a, b) => a + b, 0);
  return {
    games: values.length,
    observed: known.length,
    missing: values.length - known.length,
    sum,
    avg: known.length ? sum / known.length : null,
    hits: threshold ? known.filter((v) => exceeds(v, threshold)).length : null,
  };
}

// Ajoute des décimales tant que l'arrondi ferait croire l'inverse du calcul exact.
export function formatAverage(sum, n, threshold) {
  if (!n) return '—';
  const avg = sum / n;
  let text = avg.toFixed(2);
  if (threshold) {
    const exact = Math.sign(gap(sum, threshold, n));
    const limit = threshold.num / threshold.scale;
    for (let d = 3; d <= 6 && Math.sign(Number(text) - limit) !== exact; d += 1) text = avg.toFixed(d);
  }
  return text.replace('.', ',');
}

export function percent(hits, n) {
  const rounded = Math.round((100 * hits) / n);
  if (hits < n && rounded === 100) return 99;
  if (hits > 0 && rounded === 0) return 1;
  return rounded;
}

export const formatHits = (hits, n) => (n ? `${hits}/${n} · ${percent(hits, n)} %` : '—');
