// Lecteur CSV par morceaux : le rapport des blessures dépasse 20 Mo, on ne le garde pas en mémoire.

const QUOTE = 34, COMMA = 44, LF = 10, CR = 13;

export function createCsvReader(onRow) {
  let header = null;
  let cells = [];
  let cell = '';
  let quoted = false;
  let closing = false; // guillemet vu dans un champ cité : fin du champ, ou premier d'une paire
  let first = true;

  function endRow() {
    cells.push(cell);
    cell = '';
    const row = cells;
    cells = [];
    if (row.length === 1 && row[0] === '') return;
    if (!header) { header = row; return; }
    if (row.length !== header.length) throw new Error('Fichier CSV avec une ligne incomplète');
    onRow(Object.fromEntries(header.map((name, i) => [name, row[i]])));
  }

  return {
    push(chunk) {
      let text = chunk;
      if (first && text.length) { first = false; if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); }
      let start = 0;
      for (let i = 0; i < text.length; i += 1) {
        const c = text.charCodeAt(i);
        if (quoted) {
          if (closing) {
            closing = false;
            if (c === QUOTE) { start = i; continue; } // paire : garde un guillemet
            quoted = false;
            start = i;
          } else {
            if (c === QUOTE) { cell += text.slice(start, i); closing = true; start = i + 1; }
            continue;
          }
        }
        if (c === QUOTE) { cell += text.slice(start, i); quoted = true; start = i + 1; }
        else if (c === COMMA) { cells.push(cell + text.slice(start, i)); cell = ''; start = i + 1; }
        else if (c === LF) { cell += text.slice(start, i); start = i + 1; endRow(); }
        else if (c === CR) { cell += text.slice(start, i); start = i + 1; }
      }
      if (!closing) cell += text.slice(start);
    },
    end() {
      if (quoted && !closing) throw new Error('Fichier CSV avec une ligne incomplète');
      if (cell !== '' || cells.length) endRow();
    },
  };
}

export function parseCsv(text) {
  const rows = [];
  const reader = createCsvReader((row) => rows.push(row));
  reader.push(text);
  reader.end();
  return rows;
}
