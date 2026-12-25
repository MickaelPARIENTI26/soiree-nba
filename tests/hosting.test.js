import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite } from '../server/build.js';
import { createSource, emptyText } from '../public/lib/source.js';

const DATA = { season: 2027, logs: [{ gameId: '0022600001', playerId: '7' }] };
const syncOf = (data) => ({ dataset: () => data, status: () => ({ ready: Boolean(data), running: true, due: true, version: 1, lastSuccessAt: '2026-12-25T15:00:00Z', sources: [] }) });

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'nba-site-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, 'dist');
}
const json = async (...path) => JSON.parse(await readFile(join(...path), 'utf8'));

test('la version hébergée contient la page, ses modules et les données', async (t) => {
  const out = await folder(t);
  await buildSite({ sync: syncOf(DATA), out });
  assert.deepEqual((await readdir(out)).sort(), ['app.js', 'data', 'icon.svg', 'index.html', 'lib', 'styles.css', 'ui']);
  assert.deepEqual(await json(out, 'data', 'dataset.json'), DATA);
  const status = await json(out, 'data', 'status.json');
  assert.equal(status.ready, true);
  assert.equal(status.lastSuccessAt, '2026-12-25T15:00:00Z');
  assert.deepEqual([status.running, status.due], [false, false], 'aucune mise à jour à attendre côté page');
});

test('la page hébergée marche dans un sous-dossier et garde ses protections', async (t) => {
  const out = await folder(t);
  await buildSite({ sync: syncOf(DATA), out });
  const page = await readFile(join(out, 'index.html'), 'utf8');
  assert.doesNotMatch(page, /(src|href)="\//);
  assert.match(page, /<html lang="fr" data-hosted>/);
  assert.match(page, /http-equiv="Content-Security-Policy" content="default-src 'self';/);
  assert.match(page, /name="robots" content="noindex"/);
  assert.doesNotMatch(await readFile(new URL('../public/index.html', import.meta.url), 'utf8'), /data-hosted|noindex/);
});

test('la version publiée change seulement quand les données changent', async (t) => {
  const out = await folder(t);
  const versionOf = async (data) => { await buildSite({ sync: syncOf(data), out }); return (await json(out, 'data', 'status.json')).version; };
  const first = await versionOf(DATA);
  assert.equal(await versionOf(structuredClone(DATA)), first);
  assert.notEqual(await versionOf({ ...DATA, logs: [] }), first);
});

test('sans données, rien n’est construit et la version précédente reste en place', async (t) => {
  const out = await folder(t);
  await buildSite({ sync: syncOf(DATA), out });
  await writeFile(join(out, 'temoin.txt'), 'x');
  await assert.rejects(buildSite({ sync: syncOf(null), out }), /Aucune donnée/);
  assert.ok((await readdir(out)).includes('temoin.txt'));
});

function recorder(reply = { ok: true, status: 200, json: async () => ({ version: 'v2' }) }) {
  const calls = [];
  return { calls, fetch: async (url, options = {}) => { calls.push([url, options.method ?? 'GET', options.cache]); return reply; } };
}

test('en local, la page interroge le serveur et peut lancer une mise à jour', async () => {
  const { calls, fetch } = recorder();
  const source = createSource({ hosted: false, fetch });
  await source.status(); await source.dataset(3); await source.sync(); await source.sync({ auto: true });
  assert.deepEqual(calls.map(([url, method]) => [url, method]), [['api/status', 'GET'], ['api/dataset', 'GET'], ['api/sync', 'POST'], ['api/sync?auto=1', 'POST']]);
  assert.match(source.unreachable, /Relance/);
});

test('hébergée, la page relit les fichiers publiés sans jamais envoyer de demande', async () => {
  const { calls, fetch } = recorder();
  const source = createSource({ hosted: true, fetch });
  assert.deepEqual(await source.sync(), { version: 'v2' });
  await source.status(); await source.dataset('a b');
  assert.deepEqual(calls, [['data/status.json', 'GET', 'no-store'], ['data/status.json', 'GET', 'no-store'], ['data/dataset.json?v=a%20b', 'GET', undefined]]);
  assert.doesNotMatch(source.unreachable, /Relance/);
});

test('une réponse en erreur est signalée', async () => {
  const { fetch } = recorder({ ok: false, status: 503 });
  await assert.rejects(createSource({ hosted: true, fetch }).status(), /503/);
});

test('pendant le chargement, la page ne dit jamais que les données manquent', () => {
  for (const status of [null, { ready: true }, { ready: false }]) {
    const { title, text, short, retry } = emptyText({ loading: true, status });
    assert.doesNotMatch(`${title} ${text} ${short}`, /[Aa]ucune|connexion/);
    assert.equal(retry, false);
  }
  assert.equal(emptyText({ loading: true, status: null }).title, 'Chargement…');
  assert.match(emptyText({ loading: true, status: { ready: false } }).text, /Téléchargement de la saison/, 'premier lancement sur l’ordinateur');
});

test('sans données une fois le chargement fini, la page le dit et propose de réessayer', () => {
  const { title, short, retry } = emptyText({ loading: false, status: null });
  assert.deepEqual([title, short, retry], ['Aucune donnée disponible', 'Aucune statistique', true]);
});
