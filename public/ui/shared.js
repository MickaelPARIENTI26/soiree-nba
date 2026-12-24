import { STATS, parseThreshold, statOf, describeThreshold } from '../lib/stats.js';
import { formatTip } from '../lib/time.js';
import { h } from './dom.js';

export const PHASE_LABELS = { regular: 'Saison régulière', cup: 'Finale de NBA Cup', playin: 'Play-in', playoffs: 'Playoffs' };

const AVAILABILITY = { out: ['Absent', '✕'], uncertain: ['Incertain', '?'], confirmed: ['Confirmé', '✓'] };
export const availabilityLabel = (a) => (a ? AVAILABILITY[a.status][0] : 'Statut inconnu');
export function availabilityBadge(a) {
  if (!a) return h('span', { class: 'badge unknown' }, 'Statut inconnu');
  const [label, icon] = AVAILABILITY[a.status];
  return h('span', { class: `badge ${a.status}` }, h('span', { 'aria-hidden': 'true' }, `${icon} `), label);
}

export function tipText(game) {
  const { time, offset } = formatTip(game.tip, game.date);
  if (!time) return 'Heure à confirmer';
  return offset > 0 ? `${time} +${offset}` : time;
}

// Statistiques, seuils rapides et seuil libre : le même bloc sert à la liste et à la fiche.
export const meaning = (stat, threshold) => h('p', { class: 'meaning' }, describeThreshold(stat, threshold));

export function statPicker({ id, stat, threshold, onStat, onThreshold, optional }) {
  const current = stat ? statOf(stat) : null;
  const custom = threshold && !current.quick.includes(threshold.text);
  const error = h('p', { class: 'field-error', id: `${id}-error`, role: 'alert' });
  const input = h('input', {
    class: `custom${custom ? ' active' : ''}`, id: `${id}-custom`, 'data-id': `${id}-custom`, inputmode: 'decimal', autocomplete: 'off',
    placeholder: 'ex. 7,5', value: custom ? threshold.text : '', 'aria-describedby': `${id}-error`,
  });
  const apply = () => {
    if (!input.value.trim()) { error.textContent = ''; if (custom && optional) onThreshold(null); return; }
    const parsed = parseThreshold(input.value);
    if (!parsed) {
      error.textContent = 'Entre un nombre positif ou nul, par exemple 7,5. Le seuil précédent reste actif.';
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    if (parsed.text !== threshold?.text) onThreshold(parsed);
  };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('change', apply);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });

  return h('div', { class: 'picker' },
    h('div', { class: 'stats', role: 'group', 'aria-label': 'Statistique', 'data-scroll': `${id}-stats` },
      STATS.map((s) => h('button', {
        type: 'button', class: 'stat', 'data-id': `${id}-stat-${s.key}`, 'aria-pressed': String(s.key === stat),
        onclick: () => { if (s.key !== stat) onStat(s.key); }, // le choix est mémorisé : le retoucher ne doit pas l'effacer
      }, s.label))),
    current && h('div', { class: 'limits', role: 'group', 'aria-label': `Seuil de ${current.many}`, 'data-scroll': `${id}-limits` },
      h('span', { class: 'limits-label' }, 'Plus de'),
      current.quick.map((text) => h('button', {
        type: 'button', class: 'limit', 'data-id': `${id}-limit-${text}`, 'aria-pressed': String(threshold?.text === text),
        onclick: () => onThreshold(parseThreshold(text)),
      }, text)),
      h('label', { class: 'custom-label', for: `${id}-custom` }, 'Autre'), input,
      optional && threshold && h('button', { type: 'button', class: 'limit quiet', 'data-id': `${id}-no-limit`, onclick: () => onThreshold(null) }, 'Sans seuil')),
    current && error);
}
