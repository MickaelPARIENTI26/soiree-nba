import { emptyText } from '../lib/source.js';
import { STATS, formatAverage, formatHits, statOf } from '../lib/stats.js';
import { addDays, daysBetween, formatDate, formatDateLong, formatDateShort, formatInstant } from '../lib/time.js';
import { h } from './dom.js';
import { PHASE_LABELS, availabilityBadge, availabilityLabel, meaning, statPicker, tipText } from './shared.js';

const plural = (n, one, many) => `${n} ${n < 2 ? one : many}`;

export function dayButtons({ state, tonight, actions }) {
  const days = [['Hier', addDays(tonight, -1)], ['Ce soir', tonight], ['Demain', addDays(tonight, 1)]];
  return days.map(([label, date]) => h('button', { type: 'button', 'data-id': `day-${label}`, 'aria-pressed': String(date === state.date), onclick: () => actions.date(date) }, label));
}

export function freshness({ status, model, busy, actions }) {
  return [
    h('p', {},
      model?.lastCovered ? h('strong', {}, `Stats jusqu’au ${formatDate(model.lastCovered)}`) : emptyText({ loading: busy && !model, status }).short,
      status?.lastSuccessAt && h('span', {}, `Vérifié le ${formatInstant(status.lastSuccessAt)}`)),
    h('button', { type: 'button', class: 'refresh', 'data-id': 'refresh', disabled: busy, onclick: actions.refresh }, busy ? 'Mise à jour…' : 'Actualiser'),
  ];
}

export function alerts({ state, status, model, notice }) {
  const list = [];
  const failed = status?.sources.filter((s) => s.error) ?? [];
  if (failed.length) {
    list.push(h('div', { class: 'alert warn' }, h('strong', {}, 'Mise à jour incomplète. '),
      model ? 'Les dernières données valides restent affichées. ' : 'Vérifie ta connexion, puis actualise. ',
      failed.map((s) => `${s.label} : ${s.error}.`).join(' '),
      status.retryAt && ` Nouvel essai possible le ${formatInstant(status.retryAt)}.`));
  }
  const missing = model?.unpublishedBefore(state.date).filter((g) => g.phase !== 'cup') ?? [];
  if (missing.length) {
    const dates = [...new Set(missing.map((g) => formatDateShort(g.date)))];
    list.push(h('div', { class: 'alert' }, `Statistiques pas encore reçues pour ${plural(missing.length, 'match', 'matchs')} (${dates.slice(-3).join(', ')}). Les joueurs concernés portent la mention « bilan incomplet ».`));
  }
  if (notice) list.push(h('div', { class: 'alert info' }, notice));
  return list;
}

const STATE_LABELS = { postponed: 'Reporté', canceled: 'Annulé', final: 'Terminé' };

export function gamesRow({ state, view, model, now, tonight, actions }) {
  if (!view.games.length) {
    const next = model.nextEvening(state.date);
    return h('section', { class: 'empty' },
      h('h2', {}, state.date === tonight ? 'Aucun match ce soir' : `Aucun match le ${formatDateLong(state.date)}`),
      next ? [h('p', {}, `La prochaine soirée est le ${formatDateLong(next)}.`), h('button', { type: 'button', class: 'primary', 'data-id': 'next', onclick: () => actions.date(next) }, `Voir le ${formatDateLong(next)}`)]
        : h('p', {}, 'Aucune autre rencontre n’est publiée pour cette saison.'));
  }
  const count = view.games.filter((g) => g.state === 'scheduled' || g.state === 'final').length;
  return h('div', { class: 'games', role: 'group', 'aria-label': 'Rencontres', 'data-scroll': 'games' },
    h('button', { type: 'button', class: 'game', 'data-id': 'game-all', 'aria-pressed': String(!state.gameId), onclick: () => actions.game(null) },
      h('span', { class: 'game-teams' }, 'Toute la soirée'), h('span', { class: 'game-time' }, plural(count, 'match', 'matchs'))),
    view.games.map((g) => {
      const off = g.state === 'postponed' || g.state === 'canceled';
      const begun = g.state === 'scheduled' && g.tip && new Date(g.tip) <= now;
      const [home, away] = [model.teams[g.homeId], model.teams[g.awayId]];
      return h('button', {
        type: 'button', class: 'game', 'data-id': `game-${g.id}`, disabled: off, 'aria-pressed': String(state.gameId === g.id), title: `${home.name} – ${away.name}`,
        onclick: () => actions.game(state.gameId === g.id ? null : g.id),
      }, h('span', { class: 'game-teams' }, `${home.abbr} – ${away.abbr}`),
      h('span', { class: 'game-time' }, off ? STATE_LABELS[g.state] : [tipText(g), g.state === 'final' ? ' · Terminé' : begun ? ' · Commencé' : '']));
    }));
}

const minHitsLabel = (n) => (n === 0 ? 'Tous les joueurs' : n === 10 ? 'Réussi 10 fois' : `Réussi au moins ${n} fois`);

export function filters({ state, model, wide, actions }) {
  const scoped = Boolean(state.stat && state.threshold);
  const active = [state.search, state.hideOut, state.phase !== 'regular'].filter(Boolean).length;
  return h('section', { class: 'filters', 'aria-label': 'Filtres' },
    statPicker({ id: 'list', stat: state.stat, threshold: state.threshold, onStat: actions.stat, onThreshold: actions.threshold, optional: true }),
    scoped && h('div', { class: 'rule' },
      h('label', { class: 'rule-pick' }, h('span', {}, 'Sur les 10 derniers matchs'),
        h('select', { 'data-id': 'min-hits', onchange: (e) => actions.minHits(Number(e.target.value)) },
          Array.from({ length: 11 }, (_, n) => h('option', { value: String(n), selected: state.minHits === n }, minHitsLabel(n))))),
      meaning(state.stat, state.threshold)),
    h('details', { class: 'extra', open: wide || actions.isMoreOpen(), ontoggle: (e) => actions.moreOpen(e.target.open) },
      h('summary', { 'data-id': 'more', hidden: wide }, `Recherche, absents${active ? ` (${active} actif${active > 1 ? 's' : ''})` : ''}`),
    h('div', { class: 'more' },
      model.phases.length > 1 && h('label', { class: 'field' }, h('span', {}, 'Période'),
        h('select', { 'data-id': 'phase', onchange: (e) => actions.phase(e.target.value) },
          model.phases.map((p) => h('option', { value: p, selected: state.phase === p }, PHASE_LABELS[p])))),
      h('label', { class: 'field grow' }, h('span', {}, 'Joueur'),
        h('input', { type: 'search', 'data-id': 'search', placeholder: 'Rechercher un nom', autocomplete: 'off', value: state.search, oninput: (e) => actions.search(e.target.value) })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', 'data-id': 'hide-out', checked: state.hideOut, onchange: (e) => actions.hideOut(e.target.checked) }), 'Masquer les absents'),
      h('button', { type: 'button', class: 'quiet', 'data-id': 'reset', onclick: actions.reset }, 'Réinitialiser'))));
}

const minutes = (r) => (r.minutes === null ? '—' : Math.round(r.minutes));
const average = (s, threshold) => formatAverage(s.sum, s.observed, threshold);
const incomplete = (r) => r.incomplete && [' · ', h('span', { class: 'status uncertain', title: 'Un match ou une valeur manque : ouvre la fiche pour le détail' }, 'bilan incomplet')];
const place = (r, model) => `${r.home ? 'vs' : '@'} ${model.teams[r.opponentId].abbr}`;

function columns(state) {
  const base = [
    { key: 'games', label: 'MJ', title: 'Matchs joués', cell: (r) => r.games },
    { key: 'minutes', label: 'MIN', title: 'Minutes par match', cell: minutes },
    ...STATS.map((s) => ({ key: s.key, label: s.short, title: `${s.label} par match`, on: s.key === state.stat, cell: (r) => average(r.averages[s.key]) })),
  ];
  if (!state.stat) return base;
  const t = state.threshold;
  const focus = [
    t && { key: 'hits', label: 'Réussites', title: 'Réussites sur les dix derniers matchs', strong: true, cell: (r) => hitMeter(r.last10) },
    { key: 'last10', label: '10 dern.', title: 'Moyenne des dix derniers matchs', cell: (r) => average(r.last10, t) },
    { key: 'season', label: 'Saison', title: 'Moyenne de la saison', strong: !t, cell: (r) => average(r.season, t) },
    t && { key: 'versus', label: 'Contre adv.', title: 'Réussites contre l’adversaire du soir cette saison', cell: (r) => (r.versus.observed ? `${r.versus.hits}/${r.versus.observed}` : '—') },
    { key: 'lastVersus', label: 'Dernière', title: 'Dernière valeur contre cet adversaire', cell: (r) => r.lastVersus ?? (r.versus.games ? 'Inconnue' : '—') },
  ].filter(Boolean);
  return [...focus, ...base];
}

const hitMeter = (s) => (s.observed
  ? h('span', { class: 'meter' }, h('span', {}, formatHits(s.hits, s.observed)), h('span', { class: 'meter-bar', 'aria-hidden': 'true', vars: { '--fill': `${(100 * s.hits) / s.observed}%` } }))
  : '—');

function table({ state, view, model, actions }) {
  const cols = columns(state);
  const { key, dir } = view.sort;
  const header = (col, cls) => h('th', { scope: 'col', class: cls, 'aria-sort': key === col.key ? (dir === 'asc' ? 'ascending' : 'descending') : null },
    h('button', { type: 'button', 'data-id': `sort-${col.key}`, title: col.title, onclick: () => actions.sort(col.key) }, col.label, h('span', { class: 'arrow', 'aria-hidden': 'true' }, key === col.key ? (dir === 'asc' ? '▲' : '▼') : '')));
  return h('table', { class: 'players' },
    h('thead', {}, h('tr', {}, header({ key: 'name', label: 'Joueur' }, 'left'), h('th', { scope: 'col', class: 'left' }, 'Match'), cols.map((c) => header(c, c.on ? 'on' : null)))),
    h('tbody', {}, view.rows.map((r) => h('tr', { onclick: () => actions.open(r) },
      h('th', { scope: 'row', class: 'left' },
        h('button', { type: 'button', class: 'name', 'data-id': `player-${r.playerId}`, onclick: (e) => { e.stopPropagation(); actions.open(r); } }, r.name),
        h('span', { class: 'sub' }, model.teams[r.teamId].abbr, incomplete(r), r.availability && [' · ', h('span', { class: `status ${r.availability.status}` }, availabilityLabel(r.availability))])),
      h('td', { class: 'left' }, place(r, model), h('span', { class: 'sub' }, tipText(r))),
      cols.map((c) => h('td', { class: [c.on && 'on', c.strong && 'strong'].filter(Boolean).join(' ') || null }, c.cell(r)))))));
}

function compact({ state, view, model, actions }) {
  const cols = columns(state);
  const sorts = [{ key: 'name', title: 'Nom' }, ...cols];
  // La valeur mise en avant suit le tri, sauf quand la vue par défaut (réussites et moyenne récente) la montre déjà.
  const rated = Boolean(state.stat && state.threshold);
  const usual = rated ? ['hits', 'last10', 'name'] : state.stat ? ['season', 'name'] : ['name'];
  const shown = usual.includes(view.sort.key) ? null : cols.find((c) => c.key === view.sort.key);
  return [
    h('div', { class: 'sorter' },
      h('label', { class: 'field' }, h('span', {}, 'Trier par'),
        h('select', { 'data-id': 'sort-select', onchange: (e) => actions.sort(e.target.value) },
          sorts.map((c) => h('option', { value: c.key, selected: c.key === view.sort.key }, c.title)))),
      h('button', { type: 'button', class: 'quiet', 'data-id': 'sort-dir', onclick: () => actions.sort(view.sort.key) }, view.sort.dir === 'asc' ? 'Croissant ▲' : 'Décroissant ▼')),
    h('ul', { class: 'compact' }, view.rows.map((r) => {
      const open = actions.isExpanded(r.playerId);
      const main = shown ? shown.cell(r) : rated ? (r.last10.observed ? `${r.last10.hits}/${r.last10.observed}` : '—') : average(r.averages[state.stat ?? 'pts']);
      const side = shown?.label ?? (rated ? `Moyenne récente ${average(r.last10, state.threshold)}` : `${statOf(state.stat ?? 'pts').label} par match`);
      return h('li', { class: open ? 'open' : null },
        h('div', { class: 'line' },
          h('button', { type: 'button', class: 'who', 'data-id': `player-${r.playerId}`, onclick: () => actions.open(r) },
            h('span', { class: 'who-name' }, r.name, h('span', { class: 'sub' }, `${model.teams[r.teamId].abbr} ${place(r, model)} · ${tipText(r)}`, incomplete(r),
              r.availability && [' · ', h('span', { class: `status ${r.availability.status}` }, availabilityLabel(r.availability))])),
            h('span', { class: 'who-value' }, h('strong', {}, main), h('span', { class: 'sub' }, side))),
          h('button', { type: 'button', class: 'toggle', 'data-id': `more-${r.playerId}`, 'aria-expanded': String(open), 'aria-label': `Moyennes de ${r.name}`, onclick: () => actions.expand(r.playerId) }, open ? '−' : '+')),
        open && h('dl', { class: 'details' }, cols.map((c) => h('div', { class: c.on ? 'on' : null }, h('dt', { title: c.title }, c.label), h('dd', {}, c.cell(r))))),
        open && h('div', { class: 'details-status' }, availabilityBadge(r.availability)));
    })),
  ];
}

function reportLine({ reportedAt, url, out, uncertain, pending, teams }, names) {
  if (!reportedAt) return h('p', { class: 'report' }, h('strong', {}, 'Absents : aucun rapport publié pour ces matchs.'), ' Tous les statuts sont inconnus.');
  const nobody = teams > 0 && pending.length === teams;
  const text = [
    !nobody && `${plural(out, 'absent', 'absents')}, ${plural(uncertain, 'incertain', 'incertains')}.`,
    nobody ? 'Aucune équipe n’a encore rendu sa liste.'
      : pending.length > 3 ? `${pending.length} équipes n’ont pas encore rendu leur liste.`
        : pending.length > 0 && `Liste pas encore rendue : ${pending.map((id) => names[id].name).join(', ')}.`,
    'Sans mention, le statut est inconnu.',
  ].filter(Boolean).join(' ');
  const title = `du ${formatInstant(reportedAt)}`;
  return h('p', { class: 'report' },
    h('strong', {}, 'Absents : ', url ? h('a', { href: url, target: '_blank', rel: 'noreferrer' }, `rapport officiel NBA ${title}`) : `rapport NBA ${title}`),
    ` · ${text}`);
}

export function results(ctx) {
  const { state, view, model, wide, actions } = ctx;
  if (!view.games.length) return null;
  if (!view.total) return h('section', { class: 'empty' }, h('h2', {}, 'Aucune rencontre active'), h('p', {}, 'Les matchs de cette date sont reportés ou annulés.'));
  const notes = [
    view.rosterSource === 'rebuilt' && 'Effectif d’époque inconnu : il est reconstitué d’après les matchs joués avant cette date.',
    view.rosterSource === 'snapshot' && daysBetween(view.rosterDate, state.date) > 7 && `Effectif relevé le ${formatDate(view.rosterDate)} : un échange plus récent peut manquer.`,
  ].filter(Boolean);
  return [
    h('div', { class: 'summary' },
      h('h2', { role: 'status' }, view.rows.length === view.total ? plural(view.total, 'joueur', 'joueurs') : `${plural(view.rows.length, 'joueur', 'joueurs')} sur ${view.total}`),
      notes.length > 0 && h('p', {}, notes.join(' '))),
    reportLine(view.report, model.teams),
    view.rows.length ? (wide ? table(ctx) : compact(ctx))
      : h('section', { class: 'empty' }, h('h2', {}, 'Aucun joueur ne correspond'), h('p', {}, 'Baisse le seuil ou le nombre de réussites demandé, ou efface la recherche.'),
        h('button', { type: 'button', class: 'primary', 'data-id': 'empty-reset', onclick: actions.reset }, 'Réinitialiser les filtres')),
  ];
}
