// Construit la version hébergée dans dist/ : la page et les données, en simples fichiers, sans serveur.

import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSync } from './sync.js';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

// Un hébergeur de fichiers ne permet pas de choisir les en-têtes : les protections passent dans la page.
const HEAD = `<head>
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; base-uri 'none'; form-action 'self'">
  <meta name="referrer" content="no-referrer">
  <meta name="robots" content="noindex">`;

export async function buildSite({ sync, out }) {
  const dataset = sync.dataset();
  if (!dataset) throw new Error('Aucune donnée : le site n’est pas reconstruit');
  const body = JSON.stringify(dataset);
  const version = createHash('sha1').update(body).digest('hex').slice(0, 12);
  const page = (await readFile(at('../public/index.html'), 'utf8'))
    .replace('<html lang="fr">', '<html lang="fr" data-hosted>')
    .replace('<head>', HEAD);

  await rm(out, { recursive: true, force: true });
  await cp(at('../public'), out, { recursive: true, filter: (path) => !path.endsWith('.DS_Store') });
  await mkdir(join(out, 'data'));
  await writeFile(join(out, 'index.html'), page);
  await writeFile(join(out, 'data', 'dataset.json'), body);
  await writeFile(join(out, 'data', 'status.json'), JSON.stringify({ ...sync.status(), version, running: false, due: false }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sync = createSync({ dir: process.env.NBA_DATA_DIR ?? at('../data') });
  await sync.load();
  await sync.run({ force: true });
  const { seasonLabel, sources } = sync.status();
  for (const s of sources) if (s.error) console.warn(`Attention, ${s.label} : ${s.error}`);
  await buildSite({ sync, out: at('../dist') });
  console.log(`Site construit dans dist/, saison ${seasonLabel}, ${sync.dataset().logs.length} lignes de statistiques.`);
}
