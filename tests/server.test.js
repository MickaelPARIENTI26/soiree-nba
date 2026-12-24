import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/app.js';

const DATA = { season: 2027, logs: [{ gameId: '0022600001' }] };

async function start(t, { data = DATA, ...options } = {}) {
  const calls = [];
  const sync = { dataset: () => data, status: () => ({ ready: Boolean(data), version: 1 }), run: async (o) => { calls.push(o); } };
  const server = http.createServer(createApp({ sync, ...options }));
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => server.close());
  const { port } = server.address();
  // http.request plutôt que fetch : il laisse choisir l'en-tête Host et envoie le chemin tel quel.
  const call = (path, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `localhost:${port}`, ...headers } }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (x) => { body += x; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
    });
    request.on('error', reject);
    request.end();
  });
  return { call, calls, port };
}

test('la page et ses modules sont servis avec le bon type', async (t) => {
  const { call } = await start(t);
  const page = await call('/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-type'], /text\/html/);
  assert.match(page.headers['content-security-policy'], /default-src 'self'/);
  assert.match((await call('/lib/stats.js')).headers['content-type'], /javascript/);
});

test('rien n’est lisible hors du dossier public', async (t) => {
  const { call } = await start(t);
  for (const path of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json', '/lib/../../data/state.json', '/..%5cpackage.json', '/%00', '/%', '/lib']) {
    const { status, body } = await call(path);
    assert.ok(status === 404 || status === 400, `${path} → ${status}`);
    assert.ok(!body.includes('nba-analytics"'), path);
  }
});

test('le jeu de données est servi et revalidé sans être renvoyé', async (t) => {
  const { call } = await start(t);
  const first = await call('/api/dataset');
  assert.deepEqual(JSON.parse(first.body), DATA);
  assert.equal((await call('/api/dataset', { headers: { 'if-none-match': first.headers.etag } })).status, 304);
});

test('sans données, la réponse le dit au lieu d’un jeu vide', async (t) => {
  const { call } = await start(t, { data: null });
  assert.equal((await call('/api/dataset')).status, 503);
  assert.equal(JSON.parse((await call('/api/status')).body).ready, false);
});

test('un autre nom d’hôte est refusé', async (t) => {
  const { call, port } = await start(t);
  for (const host of ['evil.example', 'localhost.evil.example', 'pc.tailnet.ts.net']) {
    assert.equal((await call('/api/dataset', { headers: { host } })).status, 403, host);
  }
  assert.equal((await call('/', { headers: { host: `127.0.0.1:${port}` } })).status, 200);
});

test('Tailscale n’est accepté que pour l’identité configurée', async (t) => {
  const { call } = await start(t, { tailscaleLogin: 'moi@example.com' });
  const as = (login) => call('/', { headers: { host: 'pc.tailnet.ts.net', ...(login && { 'tailscale-user-login': login }) } });
  assert.equal((await as('moi@example.com')).status, 200);
  assert.equal((await as('autre@example.com')).status, 403);
  assert.equal((await as()).status, 403);
  for (const headers of [{ 'tailscale-user-login': 'autre@example.com' }, { 'x-forwarded-for': '100.64.0.9' }]) {
    assert.equal((await call('/', { headers })).status, 403, 'un relais ne peut pas se faire passer pour l’ordinateur');
  }
});

test('seule la page elle-même peut lancer une actualisation', async (t) => {
  const { call, calls, port } = await start(t);
  assert.equal((await call('/api/sync', { method: 'POST', headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call('/api/sync')).status, 405);
  assert.equal(calls.length, 0);
  assert.equal((await call('/api/sync', { method: 'POST', headers: { origin: `http://localhost:${port}` } })).status, 200);
  await call('/api/sync?auto=1', { method: 'POST' });
  assert.deepEqual(calls, [{ force: true }, { force: false }]);
});
