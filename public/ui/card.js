import { STATS, formatAverage, formatHits, statOf } from '../lib/stats.js';
import { formatDate, formatDateShort, formatInstant } from '../lib/time.js';
import { chart } from './chart.js';
import { h } from './dom.js';
import { PHASE_LABELS, availabilityBadge, meaning, statPicker, tipText } from './shared.js';

const plural = (n, one, many) => `${n} ${n < 2 ? one : many}`;
const show = (value) => value ?? '—';

function tile(title, summary, threshold, note) {
  return h('div', { class: 'tile' },
    h('h3', {}, title),
    h('p', { class: 'tile-main' }, formatHits(summary.hits, summary.observed)),
    h('p', { class: 'tile-avg' }, 'Moyenne ', h('strong', {}, formatAverage(summary.sum, summary.observed, threshold))),
    h('p', { class: 'sub' }, note));
}

const missingNote = (s) => (s.missing ? `, ${plural(s.missing, 'valeur manquante', 'valeurs manquantes')}` : '');
const gapDates = (gaps) => gaps.map((g) => (g.phase === 'cup' ? `${formatDateShort(g.date)} (${PHASE_LABELS.cup})` : formatDateShort(g.date))).join(', ');

export function outcome(log) {
  if (log.hit === null) return h('span', { class: 'mark unknown', title: 'Valeur inconnue' }, '?');
  return h('span', { class: `mark ${log.hit ? 'hit' : 'miss'}`, title: log.hit ? 'Seuil dépassé' : 'Seuil non dépassé' },
    h('span', { 'aria-hidden': 'true' }, log.hit ? '✓' : '✕'), h('span', { class: 'sr' }, log.hit ? 'Réussi' : 'Manqué'));
}

function logTable({ logs, stat, teams, teamId, caption }) {
  return h('table', { class: 'logs' },
    h('caption', { class: 'sr' }, caption),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col', class: 'left' }, 'Date'), h('th', { scope: 'col', class: 'left' }, 'Adv.'), h('th', { scope: 'col' }, 'MIN'),
      STATS.map((s) => h('th', { scope: 'col', title: s.label, class: s.key === stat ? 'on' : null }, s.short)), h('th', { scope: 'col' }, h('span', { class: 'sr' }, 'Résultat au seuil')))),
    h('tbody', {}, logs.map((l) => h('tr', {},
      h('th', { scope: 'row', class: 'left', title: formatDate(l.date) }, formatDateShort(l.date)),
      h('td', { class: 'left' }, h('span', { title: l.home ? 'À domicile' : 'À l’extérieur' }, `${l.home ? 'vs' : '@'} ${teams[l.opponentId].abbr}`),
        l.teamId !== teamId && h('span', { class: 'sub' }, `avec ${teams[l.teamId].abbr}`)),
      h('td', {}, show(l.min)),
      STATS.map((s) => h('td', { class: s.key === stat ? 'on' : null }, show(l[s.key]))),
      h('td', {}, outcome(l))))));
}

function versusSection({ card, stat, threshold, teams }) {
  const { versus } = card;
  const opponent = teams[card.opponentId];
  const { many } = statOf(stat);
  const complete = !versus.gaps.length;
  const duels = `${plural(versus.duels, 'duel terminé', 'duels terminés')} entre ${teams[card.teamId].abbr} et ${opponent.abbr} cette saison, ${plural(versus.logs.length, 'match joué', 'matchs joués')} par ${card.name} contre ${opponent.abbr}.`;
  return h('section', {},
    h('h3', { class: 'section-title' }, `Face à ${opponent.name}`),
    !versus.logs.length
      ? h('p', { class: 'nothing' }, complete ? 'Aucune confrontation jouée cette saison' : 'Aucune confrontation connue, mais l’historique est incomplet')
      : h('p', { class: 'last-duel' }, 'Dernière confrontation : ', h('strong', {}, `${show(versus.logs[0][stat])} ${many}`), ` le ${formatDate(versus.logs[0].date)} `, outcome(versus.logs[0])),
    versus.logs.length > 0 && h('p', {}, h('strong', {}, formatHits(versus.summary.hits, versus.summary.observed)), ' · moyenne ', h('strong', {}, formatAverage(versus.summary.sum, versus.summary.observed, threshold)), missingNote(versus.summary)),
    h('p', { class: 'sub' }, duels),
    !complete && h('p', { class: 'gap' }, `Statistiques manquantes contre cette équipe : ${gapDates(versus.gaps)}. Le bilan est incomplet.`),
    versus.phases.map((p) => [
      versus.phases.length > 1 && h('h4', {}, `${PHASE_LABELS[p.phase]} : ${formatHits(p.summary.hits, p.summary.observed)}, moyenne ${formatAverage(p.summary.sum, p.summary.observed, threshold)}`),
      logTable({ logs: p.logs, stat, teams, teamId: card.teamId, caption: `Matchs contre ${opponent.name}, ${PHASE_LABELS[p.phase]}` }),
    ]));
}

export function cardView({ card, state, model, actions }) {
  const { stat, threshold, phase } = state;
  const { teams } = model;
  const { game, season, last10 } = card;
  const opponent = teams[card.opponentId];
  const phases = game.phase === 'playin' || game.phase === 'playoffs' ? ['regular', 'playin', 'playoffs'] : model.phases;
  return [
    h('header', { class: 'card-top' },
      h('div', { class: 'card-title' },
        h('div', {},
          h('h2', { id: 'card-name' }, card.name),
          h('p', { class: 'sub' }, `${teams[card.teamId].name}, ${card.home ? 'à domicile face à' : 'à l’extérieur chez'} ${opponent.name}`),
          h('p', { class: 'sub' }, `${formatDate(game.date)}, ${tipText(game)} `, availabilityBadge(card.availability),
            card.availability ? ` rapport du ${formatInstant(card.availability.reportedAt)}`
              : card.report && ` ${card.report.submitted ? 'non cité dans le rapport' : 'liste de l’équipe pas encore rendue au rapport'} du ${formatInstant(card.report.reportedAt)}`)),
        h('button', { type: 'button', class: 'close', 'data-id': 'close', 'aria-label': 'Fermer la fiche', onclick: actions.close }, '✕')),
      statPicker({ id: 'card', stat, threshold, onStat: actions.stat, onThreshold: actions.threshold, optional: false })),
    h('div', { class: 'card-body' },
      meaning(stat, threshold),
      phases.length > 1 && h('label', { class: 'field' }, h('span', {}, 'Période'),
        h('select', { 'data-id': 'card-phase', onchange: (e) => actions.phase(e.target.value) }, phases.map((p) => h('option', { value: p, selected: p === phase }, PHASE_LABELS[p])))),
      h('section', { class: 'tiles', 'aria-label': 'Résumé' },
        tile(PHASE_LABELS[phase], season, threshold, `${plural(season.games, 'match joué', 'matchs joués')}${missingNote(season)}`),
        tile(last10.summary.games === 10 ? '10 derniers matchs' : 'Derniers matchs', last10.summary, threshold, `${plural(last10.summary.games, 'match joué', 'matchs joués')}${missingNote(last10.summary)}`),
        tile(`Contre ${opponent.abbr}`, card.versus.summary, threshold, `${plural(card.versus.summary.games, 'match joué', 'matchs joués')} cette saison${missingNote(card.versus.summary)}`)),
      card.gaps.length > 0 && h('p', { class: 'gap' }, `Statistiques manquantes pour ${plural(card.gaps.length, 'match', 'matchs')} de son équipe : ${gapDates(card.gaps)}. Les bilans sont incomplets.`),
      h('section', {},
        h('h3', { class: 'section-title' }, last10.logs.length ? `${plural(last10.logs.length, 'dernier match joué', 'derniers matchs joués')}` : 'Derniers matchs joués'),
        last10.logs.length
          ? [chart({ logs: last10.logs, stat, threshold, teams }), logTable({ logs: last10.logs, stat, teams, teamId: card.teamId, caption: 'Derniers matchs joués, du plus récent au plus ancien' })]
          : h('p', { class: 'nothing' }, 'Aucun match joué sur cette période')),
      versusSection({ card, stat, threshold, teams })),
  ];
}
