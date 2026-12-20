import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { decodeJson, info, MAX_FILE } from '../core/format.ts';
import type { Runtime } from '../core/session.ts';
import { root } from './paths.ts';
import { scanner } from './scanner.ts';
import type { Service } from './service.ts';

const types: Record<string, string> = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};
const csp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ');

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}
async function body(req: IncomingMessage) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_FILE) throw new Error('Body too large.');
    chunks.push(chunk);
  }
  return decodeJson(Buffer.concat(chunks).toString('utf8'));
}
function limit(count: number) {
  let start = 0;
  let used = 0;
  return () => {
    if (Date.now() - start >= 60_000) {
      start = Date.now();
      used = 0;
    }
    return ++used <= count;
  };
}

export function application(service: Service, mode: Runtime) {
  const session = randomBytes(24).toString('hex');
  let checking = false;
  const reads = limit(100),
    writes = limit(12),
    scans = limit(15);
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    const fail = (code: number, error: string) => json(res, code, { error });
    const host = `127.0.0.1:${req.socket.localPort}`;
    const origin = `http://${host}`;
    const url = req.url ?? '';
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== origin) ||
      (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
    )
      return fail(403, 'This vault is only available on its own local origin.');
    if (!['POST', 'GET'].includes(req.method ?? '')) return fail(405, 'Method not allowed.');
    if (url.startsWith('/api/')) {
      if (!reads()) return fail(429, 'Too many requests. Wait one minute.');
      if (req.method === 'GET' && url === '/api/state') {
        res.setHeader('X-PV-Session', session);
        return json(res, 200, await service.snapshot());
      }
      if (req.method !== 'POST') return fail(405, 'Method not allowed.');
      if (req.headers.origin !== origin || req.headers['x-pv-session'] !== session)
        return fail(403, 'Session changed. Refresh before continuing.');
      if (req.headers['content-type'] !== 'application/json') return fail(415, 'JSON required.');
      if (Number(req.headers['content-length']) > MAX_FILE) return fail(413, 'File too large.');
      if (url === '/api/example-blocks' && mode === 'fixture') {
        if (!scans() || checking) return fail(429, 'Check already running or rate limited.');
        if ((await body(req)) !== null) return fail(400, 'No parameters allowed.');
        checking = true;
        try {
          const result = await scanner('example');
          return json(res, 200, result);
        } catch (e) {
          if (e instanceof Error && e.message === 'Build the reader with npm run scanner first.')
            return fail(503, e.message);
          return fail(503, 'Block check unavailable.');
        } finally {
          checking = false;
        }
      }
      if (url === '/api/scan') {
        if (!scans()) return fail(429, 'Please wait before scanning again.');
        if ((await body(req)) !== null) return fail(400, 'Scan takes no parameters.');
        return json(res, 200, await service.snapshot(true));
      }
      if (mode === 'watch' || !['/api/seal', '/api/reveal'].includes(url))
        return fail(404, 'No such action.');
      if (!writes()) return fail(429, 'Too many changes. Wait one minute.');
      try {
        const input = await body(req);
        if (url === '/api/seal') await service.seal(input);
        else await service.publish(input);
        return json(res, 200, { accepted: true });
      } catch (e) {
        const text = info(e);
        const safe = /^[A-Za-z0-9 .,'()#-]{1,160}$/.test(text) && !('code' in Object(e));
        return fail(
          409,
          safe ? text : 'Unable to finish. Check the ledger, connection and local payer.',
        );
      }
    }
    if (req.method !== 'GET') return fail(405, 'Method not allowed.');
    if (mode === 'fixture' && /^\/examples\/(manifest|reveal|receipt)\.json$/.test(url)) {
      const sample = await readFile(join(root, url), 'utf8').catch(() => null);
      if (!sample) return fail(404, 'Example file not installed.');
      return json(res, 200, JSON.parse(sample));
    }
    const page = url === '/' ? '/index.html' : url;
    const type = types[extname(page)];
    if (!type || !/^\/(?:index\.html|mark\.svg|(?:assets|art)\/[A-Za-z0-9_-]+\.[a-z0-9]+)$/.test(page))
      return fail(404, 'Not found.');
    const content = await readFile(join(root, 'dist', page)).catch(() => null);
    if (!content) return fail(404, 'Run npm run build before serving.');
    res.writeHead(200, { 'Content-Type': type });
    res.end(content);
  }
  const server = createServer(
    { requestTimeout: 15_000, headersTimeout: 8_000, maxHeaderSize: 8192 },
    (req, res) => {
      handle(req, res).catch(() => {
        if (!res.headersSent) json(res, 500, { error: 'Vault unavailable. Check your local setup.' });
        else res.destroy();
      });
    },
  );
  server.maxConnections = 32;
  server.setTimeout(270_000);
  return server;
}
