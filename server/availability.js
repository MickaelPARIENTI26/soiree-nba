// Relie le rapport officiel aux joueurs et aux matchs, puis le combine avec le fichier de SportsDataverse.

import { AVAILABILITY_STATUS } from './normalize.js';

const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);
const LETTERS = { đ: 'd', ø: 'o', ł: 'l', ı: 'i', ß: 'ss', æ: 'ae' };
const words = (text) => text.toLowerCase().replace(/[đøłıßæ]/g, (c) => LETTERS[c]).normalize('NFD').replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean);

function keysOf(list) {
  return { full: list.join(''), short: list.filter((w) => !SUFFIXES.has(w)).join('') };
}

// « Udeh, Jr., Ernest » dans le rapport, « Ernest Udeh Jr. » dans les effectifs.
function reportName(name) {
  const parts = name.split(',').map((p) => p.replace(/-\s+/g, '-'));
  const first = words(parts.at(-1));
  const last = parts.slice(0, -1).flatMap(words);
  const family = last.filter((w) => !SUFFIXES.has(w));
  return { ...keysOf([...first, ...family, ...last.filter((w) => SUFFIXES.has(w))]), first: first.join(''), family: family.join('') };
}

// Un nom n'est attribué que s'il désigne un seul joueur : d'abord dans l'équipe, puis dans toute la ligue.
function createMatcher(players, entries) {
  const league = Object.entries(players).map(([id, name]) => ({ id, ...keysOf(words(name)) }));
  const teamOf = new Map(entries);
  const byTeam = new Map();
  for (const player of league) {
    const teamId = teamOf.get(player.id);
    if (!byTeam.has(teamId)) byTeam.set(teamId, []);
    byTeam.get(teamId).push(player);
  }
  const only = (list, test) => { const found = list.filter(test); return found.length === 1 ? found[0].id : null; };
  return (name, teamId) => {
    const wanted = reportName(name);
    if (!wanted.first || !wanted.family) return null;
    const team = byTeam.get(teamId) ?? [];
    const familyFirst = (p) => p.short === wanted.family + wanted.first; // Yang Hansen
    // « Claxton, Nic » pour Nicolas Claxton : même nom de famille, prénom abrégé ou allongé.
    const nickname = (p) => {
      if (!p.short.endsWith(wanted.family)) return false;
      const first = p.short.slice(0, -wanted.family.length);
      return first !== '' && (first.startsWith(wanted.first) || wanted.first.startsWith(first));
    };
    return only(team, (p) => p.full === wanted.full) ?? only(team, (p) => p.short === wanted.short)
      ?? only(league, (p) => p.full === wanted.full) ?? only(league, (p) => p.short === wanted.short) ?? only(team, familyFirst) ?? only(team, nickname);
  };
}

export function mergeAvailability({ teams, games, players, entries, report, injuries }) {
  const gameByKey = new Map(games.map((g) => [`${g.date}|${teams[g.awayId].abbr}|${teams[g.homeId].abbr}`, g]));
  const match = createMatcher(players, entries);
  const official = { availability: [], reports: [], unmatched: [] };
  for (const t of report?.data.teams ?? []) {
    const game = gameByKey.get(`${t.date}|${t.away}|${t.home}`);
    const teamId = [game?.homeId, game?.awayId].find((id) => id && teams[id].name === t.team);
    if (!teamId) continue;
    const { submitted, reportedAt, url } = t;
    official.reports.push({ gameId: game.id, teamId, submitted, reportedAt, url });
    for (const p of t.players) {
      const playerId = match(p.name, teamId);
      if (playerId) official.availability.push({ gameId: game.id, playerId, status: AVAILABILITY_STATUS[p.status], detail: p.status, reportedAt });
      else official.unmatched.push(`${p.name} (${t.team})`);
    }
  }

  // Match par match, le rapport le plus récent l'emporte, d'où qu'il vienne.
  const latest = (list) => list.reduce((map, a) => (a.reportedAt > (map.get(a.gameId) ?? '') ? map.set(a.gameId, a.reportedAt) : map), new Map());
  const [ours, theirs] = [latest(official.reports), latest(injuries?.data ?? [])];
  const isOfficial = (gameId) => ours.has(gameId) && ours.get(gameId) >= (theirs.get(gameId) ?? '');
  return {
    availability: [...(injuries?.data ?? []).filter((a) => !isOfficial(a.gameId)), ...official.availability.filter((a) => isOfficial(a.gameId))],
    reports: official.reports.filter((r) => isOfficial(r.gameId)),
    unmatched: official.unmatched,
  };
}
