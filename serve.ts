#!/usr/bin/env node
// Static + API-proxy server for wish-web (hardened per decisions 23 / task 7).
//   · compiled static files from ./dist (build with ./pnpmw build)
//   · /api/* → wish (WISH_UPSTREAM; default http://127.0.0.1:9780)
//   · server-side bearer injection: WISH_HTTP_TOKEN
// Hardening:
//   · explicit Host allowlist — DNS rebinding / foreign-Host requests
//     are rejected BEFORE any proxying or token injection;
//   · cross-origin mutations (Origin / Sec-Fetch-Site) rejected 403;
//   · upstream base path preserved; http/https only (others rejected);
//   · client disconnect destroys the upstream request (SSE release);
//   · errors never leak stack traces to clients.
// Usage: node serve.ts   (PORT=8790 by default)
import { createServer, request as httpRequest } from 'node:http';
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const PORT = Number(process.env.PORT || 8790);
const LISTEN_HOST = process.env.LISTEN_HOST || '127.0.0.1';
const sshMode = process.env.WISH_SSH_CLIENT === '1';
if (sshMode && (!['127.0.0.1', '::1'].includes(LISTEN_HOST) || process.env.ALLOWED_HOSTS?.trim()))
  throw new Error('WISH_SSH_CLIENT requires a loopback LISTEN_HOST and no extra ALLOWED_HOSTS');
const ssh = sshMode ? await import('./serve-ssh.ts') : undefined;
const ROOT = fileURLToPath(new URL('./dist', import.meta.url));
// Missing builds are a startup error, not an apparently healthy empty server.
await stat(join(ROOT, 'index.html'));

const BACKENDS = [
  {
    prefix: '/api',
    base: (ssh?.apiUrl.origin || process.env.WISH_UPSTREAM || 'http://127.0.0.1:9780').replace(/\/+$/, '') + '/api',
    token: ssh ? '' : process.env.WISH_HTTP_TOKEN || '',
  },
].map((backend) => {
  const url = new URL(backend.base);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`serve.ts: unsupported ${backend.prefix} protocol ${url.protocol} (http/https only)`);
  }
  return { ...backend, url, path: url.pathname.replace(/\/+$/, '') };
});
type Backend = (typeof BACKENDS)[number];

// Loopback by default; LAN access explicitly adds trusted HTTP authorities.
const HOSTS = new Set([
  `127.0.0.1:${PORT}`,
  `localhost:${PORT}`,
  `[::1]:${PORT}`,
  ...(PORT === 80 ? ['127.0.0.1', 'localhost', '[::1]'] : []),
  ...(process.env.ALLOWED_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
]);
const MUTATION = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const PREVIEW_READ = new Set(['GET', 'HEAD', 'OPTIONS']);
const ownOrigin = (origin: string | undefined, host: string) =>
  origin === `http://${host}` || origin === `https://${host}`;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function reject(res: ServerResponse, status: number, why: string): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ error: 'rejected', detail: why }));
}

// Labels come only from successful authenticated opens. In SSH mode each one keeps
// the exact session agent, never the credentials of another connected browser.
const views = new Map<string, { agent: ReturnType<NonNullable<typeof ssh>['proxyAgent']>; until: number }>();
ssh?.closedAgents.addEventListener('close', (event) => {
  for (const [label, view] of views) if (view.agent === (event as CustomEvent).detail) views.delete(label);
});
const COMPRESSIBLE =
  /^(?:application\/(?:json|javascript|xml|wasm|manifest\+json)|text\/(?!event-stream)|image\/svg\+xml)/i;
function acceptsGzip(req: IncomingMessage): boolean {
  const header = req.headers['accept-encoding'] ?? '';
  let wildcard = false;
  for (const part of header.split(',')) {
    const match = /^\s*(gzip|x-gzip|\*)(?:\s*;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(part);
    if (!match) continue;
    const allowed = match[2] === undefined || Number(match[2]) > 0;
    if (match[1] !== '*') return allowed;
    wildcard = allowed;
  }
  return wildcard;
}
function addVary(headers: OutgoingHttpHeaders, token: string): void {
  const existing = headers.vary;
  if (!existing) {
    headers.vary = token;
    return;
  }
  const text = Array.isArray(existing) ? existing.join(', ') : String(existing);
  if (
    !text
      .toLowerCase()
      .split(/\s*,\s*/)
      .includes(token.toLowerCase())
  )
    headers.vary = `${text}, ${token}`;
}
async function sendStatic(
  req: IncomingMessage,
  res: ServerResponse,
  file: string,
  size: number,
  contentType: string,
  cacheControl: string,
  extra: OutgoingHttpHeaders = {},
): Promise<void> {
  const headers: OutgoingHttpHeaders = { 'content-type': contentType, 'cache-control': cacheControl, ...extra };
  const compressible = size >= 1024 && COMPRESSIBLE.test(contentType);
  const gzip = compressible && acceptsGzip(req);
  if (compressible) addVary(headers, 'Accept-Encoding');
  if (gzip) headers['content-encoding'] = 'gzip';
  else headers['content-length'] = String(size);
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const source = createReadStream(file);
  if (gzip) await pipeline(source, createGzip(), res);
  else await pipeline(source, res);
}
const previewHostParts = (host: string) => /^(ws-[a-f0-9]{32})\.(.+)$/.exec(host);
const viewLabel = (host: string) => {
  const parts = previewHostParts(host);
  return parts && HOSTS.has(parts[2]!) ? parts[1] : undefined;
};
const server = createServer(async (req, res) => {
  try {
    // ── boundary checks (before any proxying / token injection) ──────────
    const host = String(req.headers.host || '').toLowerCase();
    if (req.headers['x-wish-site-hop']) return reject(res, 403, 'recursive website preview');
    const origin = req.headers.origin;
    const fetchSite = req.headers['sec-fetch-site'];
    if (previewHostParts(host)) {
      if (!viewLabel(host)) return reject(res, 421, 'unexpected host');
      const method = req.method ?? '';
      // A preview is a different origin. Navigation and assets can be embedded;
      // mutations must originate on that exact preview, not on a sibling or host UI.
      if (!PREVIEW_READ.has(method)) {
        const sameOrigin = origin === undefined ? fetchSite === 'same-origin' : ownOrigin(origin, host);
        if (!MUTATION.has(method) || !sameOrigin || (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none'))
          return reject(res, 403, 'cross-origin preview mutation');
      }
      return proxyApi(req, res, new URL(req.url || '/', 'http://preview.invalid'), BACKENDS[0]!, host);
    }
    if (!HOSTS.has(host)) return reject(res, 421, 'unexpected host');

    if (MUTATION.has(req.method ?? '')) {
      if (origin && !ownOrigin(origin, host)) return reject(res, 403, 'cross-origin mutation');
      if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none')
        return reject(res, 403, 'cross-site mutation');
    }

    const url = new URL(req.url ?? '/', `http://${host}`);
    if (ssh && url.pathname.startsWith('/ssh/')) return await ssh.handle(req, res, url.pathname);
    if (url.pathname === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
    const backend = BACKENDS.find((b) => url.pathname === b.prefix || url.pathname.startsWith(b.prefix + '/'));
    if (backend) return proxyApi(req, res, url, backend);

    // ── static ────────────────────────────────────────────────────────────
    let decoded: string;
    try {
      decoded = decodeURIComponent(url.pathname);
    } catch {
      return reject(res, 400, 'invalid path encoding');
    }
    let path = normalize(decoded).replace(/^(\.\.[/\\])+/, '');
    if (path === '/' || path === '') path = '/index.html';
    let file = join(ROOT, path);
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
      res.writeHead(403);
      return res.end('forbidden');
    }
    let info = await stat(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined;
      throw error;
    });
    if (!info?.isFile()) {
      if (extname(path)) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        return res.end('not found');
      }
      file = join(ROOT, 'index.html');
      info = await stat(file);
    }
    await sendStatic(
      req,
      res,
      file,
      info.size,
      MIME[extname(file)] || 'application/octet-stream',
      url.pathname.startsWith('/assets/') && file !== join(ROOT, 'index.html')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
      {
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-frame-options': 'DENY',
        'content-security-policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
      },
    );
  } catch (err) {
    if (res.destroyed) return;
    console.error('[serve]', (err as Error | undefined)?.message || err); // server-side log only
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'internal' }));
    } else {
      res.destroy();
    }
  }
});

function proxyApi(req: IncomingMessage, res: ServerResponse, url: URL, backend: Backend, previewHost?: string): void {
  const label = previewHost && viewLabel(previewHost);
  const view = label ? views.get(label) : undefined;
  if (previewHost && (!view || view.until < Date.now())) return reject(res, 410, 'Website preview expired');
  const agent = view?.agent ?? ssh?.proxyAgent(req);
  if (ssh && !agent) return reject(res, 401, 'SSH login required');
  const up = backend.url;
  const target = previewHost
    ? url.pathname + url.search
    : backend.path + url.pathname.slice(backend.prefix.length) + url.search;
  const headers: OutgoingHttpHeaders = { ...req.headers, host: previewHost || up.host };
  const streamRequest =
    /\btext\/event-stream\b/i.test(String(req.headers.accept || '')) || /\/(?:events|ask)$/.test(url.pathname);
  if (!previewHost && !streamRequest && acceptsGzip(req)) headers['accept-encoding'] = 'gzip';
  else delete headers['accept-encoding']; // avoid compressed SSE buffering
  // The main API uses bearer/session routing, not upstream browser cookies.
  // The SSH session has already been selected above; previews still need cookies.
  if (!previewHost) {
    delete headers.cookie;
    delete headers.cookie2;
  }
  delete headers.referer;
  if (!previewHost) delete headers.origin;
  delete headers['sec-fetch-site'];
  delete headers['sec-fetch-mode'];
  if (!previewHost) delete headers['sec-fetch-dest'];
  if (previewHost) {
    delete headers.authorization;
    delete headers['x-wish-api-contract'];
  } else if (backend.token) headers.authorization = `Bearer ${backend.token}`;

  const doRequest = up.protocol === 'https:' ? httpsRequest : httpRequest;
  const prox = doRequest(
    {
      agent,
      hostname: up.hostname,
      port: up.port || (up.protocol === 'https:' ? 443 : 80),
      path: target,
      method: req.method,
      headers,
    },
    (pr) => {
      const h = { ...pr.headers };
      if (
        !previewHost &&
        req.method === 'POST' &&
        /^\/api\/sessions\/[^/]+\/blobs\/[a-f0-9]{64}\/website$/.test(url.pathname) &&
        pr.statusCode === 200
      ) {
        const key = h['x-wish-site'];
        if (typeof key === 'string' && /^ws-[a-f0-9]{32}$/.test(key)) {
          for (const [id, view] of views) if (view.until < Date.now()) views.delete(id);
          views.set(key, { agent, until: Date.now() + 3600000 });
        }
      }
      if (!previewHost && req.method === 'DELETE' && pr.statusCode === 204) {
        const closed = /^\/api\/sessions\/[^/]+\/blobs\/[a-f0-9]{64}\/website\/(ws-[a-f0-9]{32})$/.exec(
          url.pathname,
        )?.[1];
        if (closed && views.get(closed)?.agent === agent) views.delete(closed);
      }
      if (!previewHost) {
        delete h['set-cookie'];
        delete h['set-cookie2'];
      }
      const contentType = String(h['content-type'] || '');
      const lengthHeader = h['content-length'];
      const contentLength = typeof lengthHeader === 'string' ? Number(lengthHeader) : Number.NaN;
      const mayNegotiate =
        !previewHost &&
        !streamRequest &&
        pr.statusCode === 200 &&
        !/\bno-transform\b/i.test(String(h['cache-control'] ?? '')) &&
        COMPRESSIBLE.test(contentType) &&
        (Number.isFinite(contentLength) ? contentLength >= 1024 : true);
      if (mayNegotiate) addVary(h, 'Accept-Encoding');
      const gzip = mayNegotiate && !h['content-encoding'] && acceptsGzip(req);
      if (gzip) {
        delete h['content-length'];
        h['content-encoding'] = 'gzip';
      }
      res.writeHead(pr.statusCode || 502, h);
      // Pipeline owns teardown in both directions, including a failed upstream
      // body or a browser closing mid-compression. SSE never enters gzip.
      const transfer = gzip && req.method !== 'HEAD' ? pipeline(pr, createGzip(), res) : pipeline(pr, res);
      void transfer.catch((error) => {
        if (error?.code !== 'ERR_STREAM_PREMATURE_CLOSE' && !req.aborted)
          console.error('[serve:proxy body]', error?.message || error);
      });
    },
  );

  // Browser disconnected (SSE closed, tab killed) → release the upstream
  // connection immediately instead of pinning daemon streams.
  const killUpstream = () => prox.destroy();
  res.once('close', () => {
    if (!res.writableFinished) killUpstream();
  });
  req.once('aborted', killUpstream);
  req.once('error', killUpstream);
  prox.on('error', (err) => {
    console.error('[serve:proxy]', err?.message || err);
    if (res.destroyed) return;
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'upstream_unreachable' }));
    } else {
      res.destroy();
    }
  });
  req.pipe(prox);
}

// A dedicated unbuffered tunnel for the authenticated, single-use PTY ticket.
server.on('upgrade', (req, socket, head) => {
  const refuse = (status: number) => {
    if (!socket.destroyed && socket.writable)
      socket.end(`HTTP/1.1 ${status} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () =>
        socket.destroy(),
      );
    else socket.destroy();
  };
  const host = String(req.headers.host || '').toLowerCase();
  const label = viewLabel(host),
    view = label ? views.get(label) : undefined;
  if (req.headers['x-wish-site-hop'] || (label ? !view || view.until < Date.now() : !HOSTS.has(host)))
    return refuse(421);
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  if ((origin && !ownOrigin(origin, host)) || (site && site !== 'same-origin' && site !== 'none')) return refuse(403);
  let url: URL;
  try {
    url = new URL(req.url || '/', `http://${host}`);
  } catch {
    return refuse(400);
  }
  if (!view && !/^\/api\/sessions\/[^/]+\/(?:terminal|browser)\/socket$/.test(url.pathname)) return refuse(404);
  const backend = view ? BACKENDS[0] : BACKENDS.find((item) => url.pathname.startsWith(item.prefix + '/'));
  if (!backend) return refuse(404);
  const agent = view?.agent ?? ssh?.proxyAgent(req);
  if (ssh && !agent) return refuse(401);
  const headers: OutgoingHttpHeaders = { ...req.headers, host: view ? host : backend.url.host };
  if (!view) {
    delete headers.cookie;
    delete headers.cookie2;
    delete headers.origin;
  } else {
    delete headers.authorization;
    delete headers['x-wish-api-contract'];
  }
  delete headers['sec-fetch-site'];
  const request = (backend.url.protocol === 'https:' ? httpsRequest : httpRequest)({
    agent,
    hostname: backend.url.hostname,
    port: backend.url.port || (backend.url.protocol === 'https:' ? 443 : 80),
    path: view ? url.pathname + url.search : backend.path + url.pathname.slice(backend.prefix.length) + url.search,
    headers,
  });
  let pending = true;
  function finishHandshake() {
    if (!pending) return false;
    pending = false;
    clearTimeout(upgradeTimeout);
    return true;
  }
  function failHandshake(status: number) {
    if (!finishHandshake()) return;
    refuse(status);
    request.destroy();
  }
  const upgradeTimeout = setTimeout(() => failHandshake(504), 10_000);
  request.once('close', () => failHandshake(502));
  request.once('error', () => failHandshake(502));
  const clientGone = () => {
    if (finishHandshake()) request.destroy();
  };
  socket.once('close', clientGone);
  socket.once('error', clientGone);
  if (socket instanceof Socket) socket.setNoDelay(true);
  request.on('upgrade', (response, upstream, upstreamHead) => {
    if (!finishHandshake() || socket.destroyed || !socket.writable) {
      upstream.destroy();
      return;
    }
    upstream.setTimeout(0);
    upstream.setNoDelay(true);
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\n${Object.entries(response.headers)
        .flatMap(([key, value]) =>
          value == null || (!view && (key === 'set-cookie' || key === 'set-cookie2'))
            ? []
            : (Array.isArray(value) ? value : [value]).map((item) => `${key}: ${item}`),
        )
        .join('\r\n')}\r\n\r\n`,
    );
    if (head.length) upstream.write(head);
    if (upstreamHead.length) socket.write(upstreamHead);
    socket.pipe(upstream);
    upstream.pipe(socket);
    socket.on('close', () => upstream.destroy());
    upstream.on('close', () => socket.destroy());
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });
  request.on('response', (response) => {
    failHandshake(response.statusCode || 502);
    response.destroy();
  });
  request.end();
});

server.listen(PORT, LISTEN_HOST, () => {
  console.log(`wish-web listening on ${LISTEN_HOST}:${PORT}; wish API routes enabled`);
});
