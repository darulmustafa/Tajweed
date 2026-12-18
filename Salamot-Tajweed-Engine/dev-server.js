#!/usr/bin/env node
/**
 * STE development server.
 *
 *   node Salamot-Tajweed-Engine/dev-server.js [port]
 *
 * Why this exists instead of `python3 -m http.server`:
 *
 *  1. The repository root serves the Bengali landing page at `/`; its primary
 *     action opens the one-reader audio demo. The engine folder path still
 *     redirects to the test console.
 *  2. `http.server` guesses MIME types; `.json` served as text/plain breaks
 *     `fetch().json()` in some browsers. This maps the four types STE uses.
 *  3. Caching off, so editing a module and reloading actually shows the change.
 *
 * It binds 0.0.0.0 so it works behind a container/preview proxy, and it is a
 * *development* tool only: static, read-only, no uploads, no directory listing
 * for the repository root, and a hard guard against path traversal.
 *
 * No dependencies. Node 18+.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.argv[2] || process.env.PORT || 8100);
const HOST = process.env.HOST || '0.0.0.0';

// The repository root is the parent of this file's directory.
const ROOT = path.resolve(__dirname, '..');
const ENTRY = '/Salamot-Tajweed-Engine/ste-test.html';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

function log(...args) {
  console.log('[ste-dev]', ...args);
}

/**
 * Resolve a URL path to a file inside ROOT, or null if it should be refused.
 *
 * Two separate guards, because they stop different things:
 *   1. containment — the resolved path must stay inside ROOT, so `..` cannot
 *      walk out to /etc/passwd;
 *   2. no dot-segments — `.git/`, `.env`, `.netrc` and friends live *inside* the
 *      repository and so pass guard 1, but must never be served. A dev server
 *      that hands out `.git/config` can leak remote URLs and embedded
 *      credentials.
 */
function resolveSafe(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch (e) {
    return null; // malformed percent-encoding
  }
  if (decoded.includes('\0')) return null;

  const normalized = path.posix.normalize(decoded);

  // Guard 2: refuse any path segment that starts with a dot.
  const segments = normalized.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg.startsWith('.')) return null;
  }

  const resolved = path.resolve(ROOT, '.' + normalized);

  // Guard 1: must stay inside ROOT (guards ../../etc/passwd).
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) return null;
  return resolved;
}

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; connect-src 'self'; script-src 'self'; " +
    "style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; " +
    "media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({
    'Cache-Control': 'no-store, must-revalidate'
  }, SECURITY_HEADERS, headers || {}));
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'Method Not Allowed', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }

  let urlPath;
  try {
    urlPath = new URL(req.url, 'http://localhost').pathname;
  } catch (e) {
    send(res, 400, 'Bad Request', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }

  // Serve a real homepage at the root. The engine folder itself is a shortcut
  // to the interactive test console.
  if (urlPath === '/') {
    urlPath = '/index.html';
  } else if (urlPath === '/Salamot-Tajweed-Engine/' ||
      urlPath === '/Salamot-Tajweed-Engine') {
    send(res, 302, '', { Location: ENTRY });
    return;
  }

  const filePath = resolveSafe(urlPath);
  if (!filePath) {
    // Covers both refusals: an escaping path and a dot-segment like /.git/config.
    log('refused unsafe path:', urlPath);
    send(res, 400, 'Bad Request', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      log('404', urlPath);
      send(res, 404, 'Not Found: ' + urlPath, { 'Content-Type': 'text/plain; charset=utf-8' });
      return;
    }

    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, Object.assign({
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': 'no-store, must-revalidate'
    }, SECURITY_HEADERS));
    if (req.method === 'HEAD') { res.end(); return; }

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => { try { res.destroy(); } catch (e) { /* ignore */ } });
    stream.pipe(res);
  });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[ste-dev] port ${PORT} is already in use.`);
    console.error(`[ste-dev] Find the process:  ss -ltnp | grep :${PORT}`);
    console.error('[ste-dev] Or use another port:  node dev-server.js 8101');
    process.exit(1);
  }
  console.error('[ste-dev] server error:', err.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  log(`serving ${ROOT}`);
  log(`open    http://localhost:${PORT}${ENTRY}`);
  log(`root    http://localhost:${PORT}/  → Bengali homepage`);
  log('press Ctrl+C to stop');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    log('shutting down');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  });
}
