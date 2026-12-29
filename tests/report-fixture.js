// Fabrique un faux rapport des blessés au format des PDF de la NBA : mots placés un par un, colonnes fixes.
import { deflateSync } from 'node:zlib';

const X = { date: 23, time: 120, matchup: 200, team: 264, player: 425, status: 586, reason: 666 };
const escape = (text) => text.replace(/[\\()]/g, '\\$&').replace(/[\x80-\xff]/g, (c) => `\\${c.charCodeAt(0).toString(8)}`);

function text(x, y, words) {
  let left = x;
  const parts = words.split(' ').map((word, i) => { const move = i ? 20 : left; left += 20; return `${move} ${i ? 0 : y} Td (${escape(word)}) Tj`; });
  return `q\nBT\n0 g\n/F1 -10 Tf\n${parts.join('\n')}\nET\nQ`;
}

// rows : [date, heure, affiche, équipe, joueur, statut, motif], les cases vides reprennent la ligne du dessus.
export function makeReport({ title = '12/25/26 09:45 AM', pages, total = pages.length }) {
  const streams = pages.map((rows, i) => [
    text(288, 62, `Injury Report: ${title}`), text(398, 545, `Page ${i + 1} of ${total}`),
    ...(i ? [] : [text(X.date, 115, 'Game Date'), text(X.time, 115, 'Game Time'), text(X.matchup, 115, 'Matchup'), text(X.team, 115, 'Team'), text(X.player, 115, 'Player Name'), text(X.status, 115, 'Current Status'), text(X.reason, 115, 'Reason')]),
    ...rows.flatMap((row, r) => row.map((cell, c) => cell && text(Object.values(X)[c], 136 + 21 * r, cell)).filter(Boolean)),
  ].join('\n'));
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n'),
    ...streams.flatMap((s, i) => { const body = deflateSync(Buffer.from(s, 'latin1')); return [Buffer.from(`${i + 1} 0 obj\n<<\n/Length ${body.length}\n/Filter/FlateDecode\n>>\nstream\n`), body, Buffer.from('\nendstream\nendobj\n')]; }),
    Buffer.from('%%EOF'),
  ]);
}

// Correspond au calendrier de csv-fixture.js : New York à Chicago le 25 décembre.
export const REPORT_ROWS = [
  ['12/25/2026', '08:00 (ET)', 'NYK@CHI', 'New York Test', '', '', 'NOT YET SUBMITTED'],
  ['', '', '', 'Chicago Test', 'Test, Élan', 'Out', 'Injury/Illness - Left (Ankle)'],
  ['', '', '', '', 'Test, Bref', 'Probable', 'Rest'],
];
