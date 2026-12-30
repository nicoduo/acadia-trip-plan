'use strict';

// Minimal zero-dependency server: games home at /, La Palabra Asesina at /game,
// El Impostor at /impostor, Contame Una at /contame, the Acadia trip plan at /acadia.
// Railway (and most PaaS) inject PORT; default to 3000 for local runs.

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PORT = process.env.PORT || 3000;
const game = require('./game/game.js');
const impostor = require('./impostor/impostor.js');
const contame = require('./contame/contame.js');
// Static pages, read once at boot and pre-gzipped.
function page(file) {
  const html = fs.readFileSync(path.join(__dirname, file));
  return {
    html,
    gzipped: zlib.gzipSync(html, { level: zlib.constants.Z_BEST_COMPRESSION }),
    etag: '"' + require('crypto').createHash('sha1').update(html).digest('hex').slice(0, 16) + '"',
  };
}
const HOME = page('home/index.html');
const ACADIA = page('index.html');
// The shared look of the games (see estilo/README.md).
const ASSETS = {
  '/estilo/figurita.css': { ...page('estilo/figurita.css'), type: 'text/css; charset=utf-8' },
  '/estilo/figurita.js': { ...page('estilo/figurita.js'), type: 'text/javascript; charset=utf-8' },
};

const server = http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];

  if (url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }

  // The party game lives at /game (page) and /api/game (JSON API).
  if (await game.handle(req, res)) return;
  // El Impostor: /impostor (page) and /api/impostor (JSON API).
  if (await impostor.handle(req, res)) return;
  // Contame Una: /contame (page) and /api/contame (JSON API).
  if (await contame.handle(req, res)) return;

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }

  // / is the games home; /acadia is the trip plan (its old home, before the games moved in).
  let p;
  if (url === '/' || url === '/index.html') p = HOME;
  else if (Object.hasOwn(ASSETS, url)) p = ASSETS[url];
  else if (url === '/acadia' || url === '/acadia/') p = ACADIA;
  else {
    res.writeHead(302, { Location: '/' });
    return res.end();
  }

  if (req.headers['if-none-match'] === p.etag) {
    res.writeHead(304);
    return res.end();
  }

  const acceptsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const body = acceptsGzip ? p.gzipped : p.html;

  const headers = {
    'Content-Type': p.type || 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'public, max-age=300',
    ETag: p.etag,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
  if (acceptsGzip) headers['Content-Encoding'] = 'gzip';

  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  res.end(body);
});

server.listen(PORT, () => {
  console.log(`Juegos Nico listening on :${PORT}`);
});

// Railway sends SIGTERM on redeploy; exit cleanly so there's no dropped request.
process.on('SIGTERM', () => server.close(() => process.exit(0)));
