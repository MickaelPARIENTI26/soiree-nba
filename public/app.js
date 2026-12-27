// État de la page et enchaînement des vues. Tous les calculs viennent de lib/model.js.

import { createModel } from './lib/model.js';
import { DEFAULT_MIN_HITS, parseMinHits, parseThreshold, statOf } from './lib/stats.js';
import { eveningDate, formatDateLong } from './lib/time.js';
import { createSource, emptyText } from './lib/source.js';
import { cardView } from './ui/card.js';
import { h, mount } from './ui/dom.js';
import { alerts, dayButtons, filters, freshness, gamesRow, results } from './ui/list.js';

const $ = (id) => document.getElementById(id);
const wideScreen = matchMedia('(min-width: 1200px)');
const dialog = $('card');

const read = (storage, key) => { try { return JSON.parse(storage.getItem(key)) ?? {}; } catch { return {}; } };
const write = (storage, key, value) => { try { storage.setItem(key, JSON.stringify(value)); } catch { /* stockage refusé : la page marche sans */ } };

const remembered = read(localStorage, 'seuils');
const saved = read(sessionStorage, 'filtres');
const blank = { stat: null, threshold: null, minHits: DEFAULT_MIN_HITS, search: '', sort: null, phase: 'regular', hideOut: false };

const source = createSource({ hosted: 'hosted' in document.documentElement.dataset });
let dataset = null;
let model = null;
let status = null;
let busy = true; // la page s'ouvre en chargeant : elle ne sait pas encore si des données existent
let notice = null;
let version = null;
let tonight = eveningDate(new Date());
let card = null;
let moreOpen = false;
const expanded = new Set();
const state = {
  ...blank, ...saved, date: tonight, gameId: null,
  stat: statOf(saved.stat) ? saved.stat : null,
  threshold: statOf(saved.stat) ? parseThreshold(saved.threshold) : null,
  minHits: parseMinHits(saved.minHits),
};

const recall = (stat) => parseThreshold(remembered[stat]);
const remember = (stat, threshold) => { remembered[stat] = threshold.text; write(localStorage, 'seuils', remembered); };

function context() {
  const now = new Date();
  const view = model?.evening(state);
  return { state, status, model, view, now, tonight, busy, notice, wide: wideScreen.matches, actions };
}

// Le champ de date reste en place : le recréer effacerait une date en cours de frappe.
const dayPick = $('day-pick');
dayPick.addEventListener('change', () => {
  const { value } = dayPick;
  if (model && value >= model.firstDate && value <= model.lastDate) actions.date(value);
});

function renderTop(ctx) {
  $('day').textContent = formatDateLong(state.date);
  mount($('day-buttons'), dayButtons(ctx));
  // Réécrire une valeur, même identique, interromprait la saisie.
  const wanted = { value: state.date, ...(model && { min: model.firstDate, max: model.lastDate }) };
  for (const [name, value] of Object.entries(wanted)) if (dayPick[name] !== value) dayPick[name] = value;
  mount($('freshness'), freshness(ctx));
  mount($('alerts'), alerts(ctx));
}

// Quitter un champ en cliquant ailleurs déclenche « change » avant le clic. Redessiner tout de suite
// retirerait l'élément visé : on attend que le clic soit passé.
let pressed = false;
addEventListener('mousedown', () => { pressed = true; }, true);
addEventListener('mouseup', () => { pressed = false; }, true);
function draw(paint) {
  if (pressed) addEventListener('mouseup', () => setTimeout(paint), { once: true });
  else paint();
}
function renderResults(ctx = context()) { if (model) mount($('results'), results(ctx)); }

function render() {
  write(sessionStorage, 'filtres', { ...state, threshold: state.threshold?.text ?? null, date: undefined, gameId: undefined });
  const ctx = context();
  renderTop(ctx);
  if (!model) {
    mount($('games')); mount($('filters'));
    const { title, text, retry } = emptyText({ loading: busy, status });
    mount($('results'), h('section', { class: 'empty' }, h('h2', {}, title), h('p', {}, text),
      retry && h('button', { type: 'button', class: 'primary', onclick: actions.refresh }, 'Actualiser')));
    return;
  }
  mount($('games'), gamesRow(ctx));
  mount($('filters'), ctx.view.games.length ? filters(ctx) : null);
  renderResults(ctx);
}

function update(change) { Object.assign(state, change); draw(render); }

const actions = {
  date: (date) => update({ date, gameId: null }),
  game: (gameId) => update({ gameId }),
  stat: (stat) => update({ stat, threshold: recall(stat), sort: null }),
  threshold: (threshold) => {
    if (threshold) remember(state.stat, threshold);
    update({ threshold });
  },
  minHits: (minHits) => update({ minHits }),
  phase: (phase) => update({ phase }),
  hideOut: (hideOut) => update({ hideOut }),
  search: (search) => { state.search = search; renderResults(); },
  reset: () => update({ ...blank, gameId: null }),
  sort: (key) => {
    const current = context().view.sort;
    const dir = current.key === key ? (current.dir === 'asc' ? 'desc' : 'asc') : key === 'name' ? 'asc' : 'desc';
    state.sort = { key, dir };
    render();
  },
  isMoreOpen: () => moreOpen,
  moreOpen: (open) => { if (!wideScreen.matches) moreOpen = open; },
  isExpanded: (id) => expanded.has(id),
  expand: (id) => { if (!expanded.delete(id)) expanded.add(id); renderResults(); },
  refresh,
  open: (row) => {
    const stat = state.stat ?? 'pts';
    card = { playerId: row.playerId, gameId: row.gameId, stat, threshold: state.threshold ?? recall(stat) ?? parseThreshold(statOf(stat).fallback), phase: state.phase };
    history.pushState({ card: true }, '');
    renderCard();
    dialog.showModal();
    dialog.scrollTop = 0;
  },
};

// La fiche a son propre seuil : la liste garde le sien.
const cardActions = {
  close: () => history.back(),
  stat: (stat) => { card = { ...card, stat, threshold: recall(stat) ?? parseThreshold(statOf(stat).fallback) }; draw(renderCard); },
  threshold: (threshold) => { remember(card.stat, threshold); card = { ...card, threshold }; draw(renderCard); },
  phase: (phase) => { card = { ...card, phase }; draw(renderCard); },
};

function renderCard() {
  if (!card) return;
  mount(dialog, h('div', { class: 'card' }, cardView({ card: model.card(card), state: card, model, actions: cardActions })));
}

function closeCard() {
  card = null;
  if (dialog.open) dialog.close();
  if (eveningDate(new Date()) !== tonight) resume();
}

history.scrollRestoration = 'manual';
if (history.state?.card) history.replaceState(null, '');
addEventListener('popstate', closeCard);
dialog.addEventListener('cancel', (e) => { e.preventDefault(); history.back(); });
dialog.addEventListener('click', (e) => { if (e.target === dialog && e.detail < 2) history.back(); }); // un double-clic sur un joueur ne referme pas sa fiche
wideScreen.addEventListener('change', render);

// Le modèle est refait à chaque passage : un match commencé depuis devient une lacune signalée.
async function loadData() {
  if (status.ready && status.version !== version) {
    dataset = await source.dataset(status.version);
    version = status.version;
  }
  if (!dataset) return;
  model = createModel(dataset, new Date());
  if (card && model.game(card.gameId)) renderCard();
}

// Affiche tout de suite les données locales, puis demande une mise à jour si elles datent.
async function follow() {
  try {
    status = await source.status();
    const updating = status.running || status.due;
    busy ||= updating;
    await loadData();
    busy = updating;
    render();
    if (busy) {
      status = await source.sync({ auto: true });
      await loadData();
    }
    if (notice === source.unreachable) notice = null;
  } catch {
    notice = source.unreachable;
  }
  busy = false;
  render();
}

async function refresh() {
  if (busy) return;
  busy = true;
  notice = null;
  render();
  const before = JSON.stringify(status?.sources.map((s) => s.publishedAt));
  try {
    status = await source.sync();
    await loadData();
    const failed = status.sources.some((s) => s.error);
    if (!failed) notice = JSON.stringify(status.sources.map((s) => s.publishedAt)) === before ? 'Rien de nouveau : tu as déjà les dernières données publiées.' : 'Nouvelles données chargées.';
  } catch {
    notice = source.unreachable;
  }
  busy = false;
  render();
}

// Une page laissée ouverte se remet à jour quand on y revient, et passe à la nouvelle soirée.
function resume() {
  const current = eveningDate(new Date());
  if (current !== tonight && !card) {
    if (state.date === tonight) Object.assign(state, { date: current, gameId: null });
    tonight = current;
  }
  if (!busy) follow();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });

render();
follow();
