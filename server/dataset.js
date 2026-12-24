// Assemble les sources enregistrées en un seul jeu de données pour la page.

import { newYorkDate } from './normalize.js';

export function buildDataset(season, pieces) {
  const { schedule, logs, rosters, rosterHistory, times, injuries } = pieces;
  if (!schedule || !logs || !rosters) return null;
  const finished = new Set(logs.data.finished);
  const timeByKey = new Map();
  for (const t of times?.data ?? []) {
    const known = timeByKey.get(t.key);
    if (!known || known.state !== 'scheduled') timeByKey.set(t.key, t);
  }
  const { teams } = schedule.data;
  const games = schedule.data.games.map(({ final, ...game }) => {
    const time = timeByKey.get(`${game.date}|${teams[game.homeId].abbr}|${teams[game.awayId].abbr}`);
    return { ...game, tip: time?.tip ?? null, state: final || finished.has(game.id) ? 'final' : time?.state ?? 'scheduled' };
  });
  return {
    season,
    teams,
    games,
    players: { ...logs.data.names, ...rosters.data.names },
    rosters: rosterHistory?.data ?? [{ date: newYorkDate(new Date(rosters.publishedAt ?? rosters.checkedAt)), entries: rosters.data.entries }],
    logs: logs.data.logs,
    availability: injuries?.data ?? [],
  };
}
