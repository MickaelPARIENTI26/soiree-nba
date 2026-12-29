// Lit le rapport officiel des blessés de la NBA : un PDF republié tous les quarts d'heure.
// Au moindre doute, le rapport est refusé et le dernier valide reste en place.

import { inflateSync } from 'node:zlib';
import { iso, newYorkClock } from './normalize.js';

const BASE = 'https://ak-static.cms.nba.com/referee/injury';
const QUARTER_MS = 15 * 60000;
const COLUMNS = { date: 'Game', time: 'Game', matchup: 'Matchup', team: 'Team', player: 'Player', status: 'Current', reason: 'Reason' };
const STATUSES = new Set(['Out', 'Doubtful', 'Questionable', 'Probable', 'Available']);

// Les rapports possibles, du plus récent au plus ancien.
export function reportSlots(now, count) {
  const last = Math.floor(now.getTime() / QUARTER_MS) * QUARTER_MS;
  return Array.from({ length: count }, (_, i) => {
    const instant = new Date(last - i * QUARTER_MS);
    const at = newYorkClock(instant);
    const hour = Number(at.slice(11, 13));
    const clock = `${String(hour % 12 || 12).padStart(2, '0')}_${at.slice(14)}${hour < 12 ? 'AM' : 'PM'}`;
    return { at, instant: iso(instant), url: `${BASE}/Injury-Report_${at.slice(0, 10)}_${clock}.pdf` };
  });
}

const latin = new TextDecoder('windows-1252');
const unescape = (raw) => latin.decode(Buffer.from(raw.slice(1, -1)
  .replace(/\\([0-7]{1,3}|[\s\S])/g, (_, c) => (/^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : c)), 'latin1'));

// Chaque mot est placé par « x y Td (mot) Tj », en décalage depuis le mot précédent.
function readWords(content) {
  const words = [];
  let [x, y, text] = [0, 0, ''];
  const numbers = [];
  for (const [token] of content.matchAll(/\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\)|[^\s()]+/g)) {
    if (token[0] === '(') text = unescape(token);
    else if (token === 'BT') [x, y] = [0, 0];
    else if (token === 'Td') { y += numbers.pop(); x += numbers.pop(); } else if (token === 'Tj') words.push({ x, y, text });
    else numbers.push(Number(token));
  }
  return words;
}

function readPages(file) {
  const source = file.toString('latin1');
  if (!source.startsWith('%PDF')) throw new Error('Rapport illisible');
  const pages = [];
  for (const { 0: mark, index } of source.matchAll(/(?<!end)stream\r?\n/g)) {
    const start = index + mark.length;
    let content;
    try {
      content = inflateSync(file.subarray(start, source.indexOf('endstream', start)), { maxOutputLength: 5e6 }).toString('latin1');
    } catch { continue; } // image ou police
    if (/\bBT\b/.test(content)) pages.push(readWords(content));
  }
  return pages;
}

function linesOf(words) {
  const lines = new Map();
  for (const word of words) {
    const key = Math.round(word.y);
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push(word);
  }
  return [...lines].sort(([a], [b]) => a - b).map(([, line]) => line.sort((a, b) => a.x - b.x));
}
const join = (line) => line.map((w) => w.text).join(' ');

function readClock(title) {
  const m = /Injury Report: (\d\d)\/(\d\d)\/(\d\d) (\d\d):(\d\d) (AM|PM)/.exec(title);
  if (!m) throw new Error('Rapport sans heure lisible');
  return `20${m[3]}-${m[1]}-${m[2]}T${String((Number(m[4]) % 12) + (m[6] === 'PM' ? 12 : 0)).padStart(2, '0')}:${m[5]}`;
}

export function parseReport(file) {
  const pages = readPages(file).map(linesOf);
  const texts = pages.map((lines) => lines.map(join));
  if (!pages.length) throw new Error('Rapport illisible');
  const at = readClock(texts[0].join('\n'));
  const numbers = texts.map((page) => /^Page (\d+) of (\d+)$/m.exec(page.join('\n')) ?? []);
  if (numbers.some(([, n, total], i) => Number(n) !== i + 1 || Number(total) !== pages.length)) throw new Error('Rapport incomplet : il manque une page');

  const header = pages[0].find((line) => /^Game Date Game Time Matchup Team Player Name Current Status Reason$/.test(join(line)));
  if (!header) throw new Error('Rapport au format inconnu : colonnes introuvables');
  const starts = [];
  for (const [name, word] of Object.entries(COLUMNS)) starts.push([name, header.find((w) => w.text === word && w.x > (starts.at(-1)?.[1] ?? -1)).x]);
  const columnOf = (x) => starts.findLast(([, start]) => x >= start - 2)?.[0];

  const teams = [];
  let [date, matchup] = [null, null];
  for (const line of pages.flatMap((lines) => lines.filter((l) => l !== header))) {
    if (/^(Injury Report:|Page \d+ of )/.test(join(line))) continue;
    const cell = {};
    for (const { x, text } of line) { const name = columnOf(x); cell[name] = cell[name] ? `${cell[name]} ${text}` : text; }
    if (cell.date) {
      const m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(cell.date);
      if (!m) throw new Error(`Rapport au format inconnu : date « ${cell.date} »`);
      date = `${m[3]}-${m[1]}-${m[2]}`;
    }
    if (cell.matchup) {
      matchup = /^([A-Z]{3})@([A-Z]{3})$/.exec(cell.matchup);
      if (!matchup) throw new Error(`Rapport au format inconnu : affiche « ${cell.matchup} »`);
    }
    if (cell.team) {
      if (!date || !matchup) throw new Error('Rapport au format inconnu : équipe sans match');
      teams.push({ date, away: matchup[1], home: matchup[2], team: cell.team, submitted: cell.reason !== 'NOT YET SUBMITTED', players: [] });
    }
    if (cell.player || cell.status) {
      if (!teams.length) throw new Error('Rapport au format inconnu : joueur sans équipe');
      if (!cell.player || !STATUSES.has(cell.status)) throw new Error(`Rapport au format inconnu : statut « ${cell.status ?? ''} » pour « ${cell.player ?? ''} »`);
      teams.at(-1).players.push({ name: cell.player, status: cell.status });
    }
  }
  return { at, teams };
}
