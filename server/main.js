// Point d'entrée. Options : --open ouvre le navigateur, --sync-only met à jour les données puis s'arrête.

import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { APP_NAME, createApp } from './app.js';
import { createSync } from './sync.js';

const port = Number(process.env.PORT ?? 4280);
const url = `http://localhost:${port}`;
const dir = process.env.NBA_DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url));
const wants = (option) => process.argv.includes(option);

function openBrowser() {
  if (!wants('--open')) return;
  const [command, args] = { win32: ['cmd', ['/c', 'start', '', url]], darwin: ['open', [url]] }[process.platform] ?? ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => console.log(`Ouvre ${url} dans ton navigateur.`)).unref();
}

function report() {
  const { seasonLabel, sources, ready } = sync.status();
  for (const s of sources) if (s.error) console.warn(`Attention, ${s.label} : ${s.error}`);
  console.log(ready ? `Données de la saison ${seasonLabel} prêtes.` : 'Aucune donnée disponible pour le moment.');
}

async function alreadyRunning() {
  try {
    const response = await fetch(`${url}/api/status`, { signal: AbortSignal.timeout(2000) });
    return (await response.json()).app === APP_NAME;
  } catch { return false; }
}

const sync = createSync({ dir });

if (wants('--sync-only')) {
  await sync.load();
  await sync.run({ force: true });
  report();
  process.exitCode = sync.status().sources.some((s) => s.required && s.error) ? 1 : 0;
} else {
  const server = http.createServer(createApp({ sync, tailscaleLogin: process.env.NBA_TAILSCALE_LOGIN || null }));
  server.on('error', async (error) => {
    if (error.code === 'EADDRINUSE' && await alreadyRunning()) {
      console.log(`L'application tourne déjà : ${url}`);
      openBrowser();
      return;
    }
    console.error(error.code === 'EADDRINUSE' ? `Le port ${port} est pris par un autre programme. Choisis-en un autre avec la variable PORT.` : error.message);
    process.exitCode = 1;
  });
  await sync.load();
  server.listen(port, '127.0.0.1', () => {
    console.log(`Application prête : ${url}\nLaisse cette fenêtre ouverte. Ctrl+C pour arrêter.`);
    openBrowser();
    sync.run().then(report, (error) => console.error(error.message));
  });
}
