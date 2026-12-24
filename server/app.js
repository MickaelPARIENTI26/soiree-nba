// Serveur HTTP local : les fichiers de public/ et trois adresses d'API.

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

export const APP_NAME = 'nba-analytics';
const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
};
const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-cache',
};
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

const etagOf = (body) => `"${createHash('sha1').update(body).digest('base64url')}"`;

export function createApp({ sync, tailscaleLogin = null }) {
  let packed = null;

  // Refuser les autres noms d'hôte empêche un site visité d'atteindre l'application par un DNS détourné.
  function allowed(request) {
    const host = (request.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
    const { 'tailscale-user-login': login, 'x-forwarded-for': relayed } = request.headers;
    if (LOCAL.has(host) && !login && !relayed) return true;
    return Boolean(tailscaleLogin) && login === tailscaleLogin && (LOCAL.has(host) || host.endsWith('.ts.net'));
  }

  function sameOrigin(request) {
    const { origin, host } = request.headers;
    if (!origin) return true;
    try { return new URL(origin).host === host; } catch { return false; }
  }

  function send(request, response, status, type, body, { etag = etagOf(body), encoding } = {}) {
    const fresh = status === 200 && request.headers['if-none-match'] === etag;
    response.writeHead(fresh ? 304 : status, { ...SECURITY, 'Content-Type': type, ETag: etag, ...(encoding && { 'Content-Encoding': encoding, Vary: 'Accept-Encoding' }) });
    response.end(fresh || request.method === 'HEAD' ? undefined : body);
  }
  const json = (request, response, status, value) => send(request, response, status, 'application/json', JSON.stringify(value));

  function sendDataset(request, response) {
    const dataset = sync.dataset();
    if (!dataset) return json(request, response, 503, { error: 'Aucune donnée synchronisée' });
    if (packed?.dataset !== dataset) {
      const body = JSON.stringify(dataset);
      packed = { dataset, body, gzip: gzipSync(body), etag: etagOf(body) };
    }
    const zip = /\bgzip\b/.test(request.headers['accept-encoding'] ?? '');
    return send(request, response, 200, 'application/json', zip ? packed.gzip : packed.body, { etag: packed.etag, encoding: zip ? 'gzip' : undefined });
  }

  async function sendFile(request, response, path) {
    const notFound = () => send(request, response, 404, 'text/plain; charset=utf-8', 'Introuvable');
    let decoded;
    try { decoded = decodeURIComponent(path); } catch { return notFound(); }
    const file = normalize(join(PUBLIC, decoded === '/' ? 'index.html' : decoded));
    const type = TYPES[extname(file)];
    if (!type || decoded.includes('\0') || decoded.includes('\\') || !file.startsWith(PUBLIC + sep)) return notFound();
    try { return send(request, response, 200, type, await readFile(file)); } catch { return notFound(); }
  }

  async function route(request, response) {
    const [path, query] = request.url.split('?');
    if (!allowed(request)) return send(request, response, 403, 'text/plain; charset=utf-8', 'Accès refusé');
    if (path === '/api/sync') {
      if (request.method !== 'POST') return json(request, response, 405, { error: 'Méthode refusée' });
      if (!sameOrigin(request)) return json(request, response, 403, { error: 'Origine refusée' });
      await sync.run({ force: query !== 'auto=1' });
      return json(request, response, 200, sync.status());
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return json(request, response, 405, { error: 'Méthode refusée' });
    if (path === '/api/status') return json(request, response, 200, { app: APP_NAME, ...sync.status() });
    if (path === '/api/dataset') return sendDataset(request, response);
    return sendFile(request, response, path);
  }

  return (request, response) => {
    route(request, response).catch((error) => {
      console.error(error);
      if (!response.headersSent) response.writeHead(500, SECURITY);
      response.end();
    });
  };
}
