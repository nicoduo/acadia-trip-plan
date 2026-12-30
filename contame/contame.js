'use strict';

// Contame Una: question cards for a family, passing a single phone around the table.
// UI strings are Spanish. Zero dependencies.
//
// Every card has a reader, who has the phone, and someone they ask; cards of the group
// "mesa" are for the whole table. There are no points and no rooms: the phone keeps the
// game (players, whose turn it is, cards already seen) and asks this server for one card
// at a time, so that the private deck is never sent whole.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const MAX_PLAYERS = 20;
const GROUPS = ['verso', 'conoces', 'mesa', 'retos', 'frente', 'fotos'];
const GROUP_MIN = { mesa: 3 };
const TYPES = ['verso', 'adivinen', 'senalen', 'mesa', 'reto', 'contar'];
const ROLES = ['padres', 'hijos', 'otro'];
const DEEP_AFTER = 6; // "frente" cards wait until the table has warmed up

// ---------- the deck ----------

// The full deck is private (this repository is public), so it comes from the server's
// settings: CONTAME_CARTAS (the JSON, gzipped, in base64) or DATA_DIR/contame-cartas.json.
function loadDeck() {
  const check = cards => {
    if (!Array.isArray(cards) || !cards.length) throw new Error('empty deck');
    const ids = new Set();
    for (const c of cards) {
      if (!c.id || ids.has(c.id) || !c.x || !GROUPS.includes(c.g) || !TYPES.includes(c.t)) throw new Error('bad card ' + c.id);
      ids.add(c.id);
    }
    return cards;
  };
  try {
    if (process.env.CONTAME_CARTAS) return check(JSON.parse(zlib.gunzipSync(Buffer.from(process.env.CONTAME_CARTAS, 'base64'))));
    return check(JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'contame-cartas.json'), 'utf8')));
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('contame: could not load the deck:', e.message);
    return require('./muestra.js');
  }
}
const DECK = loadDeck();
const DECKS = Object.fromEntries(GROUPS.map(k => [k, { n: DECK.filter(c => c.g === k).length, min: GROUP_MIN[k] || 2 }]));

// ---------- helpers ----------

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = msg => new HttpError(400, msg);
const pick = arr => arr[crypto.randomInt(arr.length)];

// ---------- choosing a card ----------

// Many cards say "you" and "me": `rel` says who can ask whom.
//   sube: a child asks a parent   baja: a parent asks a child   gen: either way
function canAsk(card, reader, other) {
  if (!card.rel) return true;
  const up = reader.role === 'hijos' && other.role === 'padres';
  const down = reader.role === 'padres' && other.role === 'hijos';
  return card.rel === 'sube' ? up : card.rel === 'baja' ? down : up || down;
}

// players: [{ role, reads, turns }] in the order they sit; used: ids already seen;
// number: cards played so far; keep: index of the reader to stay with, after a pass;
// closing: asks for a card to end with. Returns null when there is none.
function draw({ players, groups, used = [], number = 0, keep = null, closing = false }) {
  const on = GROUPS.filter(k => groups.includes(k) && players.length >= (GROUP_MIN[k] || 2));
  const deck = DECK.filter(c => on.includes(c.g) && !!c.cierre === closing);
  const all = players.map((p, i) => ({ ...p, i }));
  // The phone goes to whoever has read the least, in the order they sit.
  const line = [...all].sort((a, b) => (b.i === keep) - (a.i === keep) || a.reads - b.reads);
  const last = DECK.find(c => c.id === used.at(-1))?.g;

  for (const seen of [used, used.slice(-1)]) { // every card was played: start over
    for (const reader of line) {
      const others = (c, age) => all.filter(p => p !== reader && canAsk(c, reader, p) && !(age && c.adulto && p.role === 'hijos'));
      const fresh = deck.filter(c => !seen.includes(c.id));
      // Each step gives up one nicety when nothing is left.
      const warm = c => c.g !== 'frente' || number >= DEEP_AFTER;
      let age = true;
      let pool = fresh.filter(c => warm(c) && others(c, true).length);
      if (!pool.length) pool = fresh.filter(c => others(c, true).length);
      if (!pool.length) { age = false; pool = fresh.filter(c => others(c, false).length); }
      if (!pool.length) continue;
      // Group first, so that long decks don't come up more often, and not twice in a row.
      let kinds = [...new Set(pool.map(c => c.g))];
      if (kinds.length > 1) kinds = kinds.filter(k => k !== last);
      const kind = pick(kinds);
      const list = pool.filter(c => c.g === kind);
      // Cards with `orden` are read in order: only the first one left can come up.
      const ordered = list.filter(c => c.orden).sort((a, b) => a.orden - b.orden);
      const loose = list.filter(c => !c.orden);
      const card = ordered.length && (!loose.length || crypto.randomInt(2)) ? ordered[0] : pick(loose);
      const able = others(card, age), least = Math.min(...able.map(p => p.turns));
      return {
        card: { id: card.id, x: card.x, g: card.g, t: card.t },
        reader: reader.i,
        asked: card.g === 'mesa' ? null : pick(able.filter(p => p.turns === least)).i,
        restart: seen !== used,
      };
    }
  }
  return null;
}

function request(body) {
  const count = n => (Number.isInteger(n) && n >= 0 ? n : 0);
  const players = (Array.isArray(body.players) ? body.players : []).map(p => ({ role: p?.role, reads: count(p?.reads), turns: count(p?.turns) }));
  if (players.length < 2) throw bad('Hacen falta al menos 2 jugadores');
  if (players.length > MAX_PLAYERS || players.some(p => !ROLES.includes(p.role))) throw bad('Revisá los jugadores');
  const closing = body.closing === true;
  const found = draw({
    players, closing,
    groups: Array.isArray(body.groups) ? body.groups : [],
    used: Array.isArray(body.used) ? body.used : [],
    number: count(body.number),
    keep: Number.isInteger(body.keep) ? body.keep : null,
  });
  if (!found && !closing) throw bad('No hay cartas para esta mesa con los mazos elegidos. Prueben sumar otro.');
  return found || { card: null };
}

// ---------- HTTP ----------

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(json);
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 16 * 1024) throw new HttpError(413, 'Mensaje demasiado grande');
    chunks.push(c);
  }
  if (!size) return {};
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw bad('JSON inválido'); }
  return body && typeof body === 'object' ? body : {};
}

const PAGE = fs.readFileSync(path.join(__dirname, 'index.html'));
const PAGE_ETAG = '"' + crypto.createHash('sha1').update(PAGE).digest('hex').slice(0, 16) + '"';

function servePage(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
  if (req.headers['if-none-match'] === PAGE_ETAG) { res.writeHead(304); return res.end(); }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': PAGE.length,
    'Cache-Control': 'no-cache',
    ETag: PAGE_ETAG,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(req.method === 'HEAD' ? undefined : PAGE);
}

// Returns true if the request was handled.
async function handle(req, res) {
  const p = (req.url || '/').split('?')[0];
  if (p === '/contame' || p.startsWith('/contame/')) { servePage(req, res); return true; }
  if (p !== '/api/contame' && !p.startsWith('/api/contame/')) return false;
  try {
    if (p === '/api/contame/mazos' && req.method === 'GET') send(res, 200, DECKS);
    else if (p === '/api/contame/carta' && req.method === 'POST') send(res, 200, request(await readJson(req)));
    else throw new HttpError(404, 'El juego cambió, recargá la página');
  } catch (e) {
    if (!e.status) console.error('contame:', e);
    send(res, e.status || 500, { error: e.status ? e.message : 'Error del servidor' });
  }
  return true;
}

module.exports = { handle, draw, request, DECK };
