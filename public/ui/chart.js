import { STATS, statOf } from '../lib/stats.js';
import { formatDate, formatDateShort } from '../lib/time.js';
import { h } from './dom.js';

const RESULT = { true: ['hit', '✓', 'seuil dépassé'], false: ['miss', '✕', 'seuil non dépassé'], null: ['unknown', '?', 'valeur inconnue'] };

// Une barre par apparition, de la plus ancienne à la plus récente. Chaque barre est un bouton : souris, toucher et clavier.
export function chart({ logs, stat, threshold, teams }) {
  const { one, many, label } = statOf(stat);
  const limit = threshold.num / threshold.scale;
  const top = Math.max(1, limit, ...logs.map((l) => l[stat] ?? 0)) * 1.08;
  const detail = h('p', { class: 'chart-detail', role: 'status' }, 'Touche une barre pour voir le détail du match.');
  const ordered = [...logs].reverse();

  const describe = (l) => {
    const line = STATS.map((s) => `${l[s.key] ?? '—'} ${s.short}`).join(' · ');
    return `${formatDate(l.date)}, ${l.home ? 'à domicile contre' : 'à l’extérieur chez'} ${teams[l.opponentId].name}, ${l.min ?? '—'} min : ${line}`;
  };

  const bars = ordered.map((l) => {
    const [cls, icon, words] = RESULT[l.hit];
    const value = l[stat];
    const text = value === null ? 'valeur inconnue' : `${value} ${value < 2 ? one : many}`;
    const button = h('button', {
      type: 'button', class: `bar ${cls}`, 'data-id': `bar-${l.gameId}`, 'aria-pressed': 'false', 'aria-label': `${formatDate(l.date)} contre ${teams[l.opponentId].name} : ${text}, ${words}`,
      onclick: () => {
        for (const other of bars) other.setAttribute('aria-pressed', String(other === button));
        detail.textContent = describe(l);
      },
    },
    h('span', { class: 'plot' }, h('span', { class: 'fill', vars: { '--h': `${((value ?? 0) / top) * 100}%` } }, h('span', { class: 'bar-value' }, value ?? '?'))),
    h('span', { class: 'bar-mark', 'aria-hidden': 'true' }, icon),
    h('span', { class: 'bar-team', 'aria-hidden': 'true' }, teams[l.opponentId].abbr),
    h('span', { class: 'bar-date', 'aria-hidden': 'true' }, formatDateShort(l.date)));
    return button;
  });

  return h('figure', { class: 'chart' },
    h('figcaption', { class: 'chart-key' }, `${label} par match, du plus ancien au plus récent`,
      h('span', {}, h('i', { class: 'key hit' }), '✓ au-dessus'), h('span', {}, h('i', { class: 'key miss' }), '✕ en dessous ou égal'), h('span', {}, h('i', { class: 'key dashed' }), `Seuil ${threshold.text}`)),
    h('div', { class: 'bars', vars: { '--limit': limit / top } }, bars, h('div', { class: 'limit-line', 'aria-hidden': 'true' }, h('span', {}, `Seuil ${threshold.text}`))),
    detail);
}
