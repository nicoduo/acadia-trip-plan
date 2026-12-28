'use strict';

// El Impostor: a party game for phones. UI strings are Spanish. Zero dependencies.
//
// One round:
//   words   (only with "own words") everyone writes 3 words, each for a category drawn at random
//           when the category is shown
//   vote    everyone gets the same word; the impostors only see that they are impostors;
//           two laps of clues out loud, in the order people sit (the phones don't
//           track turns); then everyone secretly picks as many suspects as there are impostors,
//           or, with "voice vote", the host marks who the table threw out
//   result  1 point to each innocent per impostor caught, 2 to each impostor who got away
//
// view() is the only thing sent to phones. It must never tell a player who the
// impostors are, or tell an impostor the word, before the result.
//
// State lives in memory and is mirrored to DATA_DIR/impostor.json.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const WORDS = require('./words.js');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'impostor.json');
const GAME_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const HOST_AWAY_MS = 45 * 1000;
const MAX_PLAYERS = 30;
const OWN_WORDS = 3;
const CATEGORIES = Object.keys(WORDS);
const BUILT_IN = Object.entries(WORDS).flatMap(([category, list]) => list.map(word => ({ word, category })));

// Impostors must always be a minority: 3 players for 1, 5 for 2, 7 for 3.
const minPlayers = impostors => impostors * 2 + 1;

const games = new Map();

// ---------- persistence ----------

function sweep() {
  const now = Date.now();
  for (const [code, g] of games) if (now - g.updatedAt > GAME_TTL_MS) games.delete(code);
}

function load() {
  try {
    for (const g of JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).games || []) {
      if (g.phase === 'reveal') g.phase = 'vote'; // a phase that no longer exists
      if (g.phase === 'words') for (const p of g.players) if (!p.slots) prepareWords(g, p);
      games.set(g.code, g);
    }
    sweep();
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('impostor: could not load state:', e.message);
  }
}

let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify({ games: [...games.values()] }));
      fs.renameSync(DATA_FILE + '.tmp', DATA_FILE);
    } catch (e) {
      console.error('impostor: could not save state:', e.message);
    }
  }, 250);
}
setInterval(() => { sweep(); scheduleSave(); }, 60 * 60 * 1000).unref();

// Every change bumps rev, so phones can ignore answers that arrive out of order.
function touch(g) { g.rev += 1; g.updatedAt = Date.now(); scheduleSave(); }

// ---------- helpers ----------

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = msg => new HttpError(400, msg);

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O: they read as 1 and 0
function newCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    const code = Array.from({ length: 4 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');
    if (!games.has(code)) return code;
  }
  throw new Error('could not allocate a game code');
}

const token = (n = 18) => crypto.randomBytes(n).toString('base64url');
const clean = (s, max) => (typeof s === 'string' ? s : '').replace(/\s+/g, ' ').trim().slice(0, max);
const same = (a, b) => a.toLocaleLowerCase('es') === b.toLocaleLowerCase('es');

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- the round ----------

function toLobby(g, notice = null) {
  g.phase = 'lobby';
  g.round = null;
  g.notice = notice;
}

// Each of a player's words gets a category at random (null when the category is off).
// Words left over from earlier rounds stay as a draft, with the category they were written for.
function prepareWords(g, p) {
  p.ready = false;
  if (!g.settings.category) { p.slots = Array(OWN_WORDS).fill(null); return; }
  p.words = p.words.filter(w => CATEGORIES.includes(w.category));
  const kept = p.words.map(w => w.category);
  const fresh = shuffle(CATEGORIES.filter(c => !kept.includes(c)));
  p.slots = [...kept, ...fresh].slice(0, OWN_WORDS);
}

function begin(g) {
  const need = minPlayers(g.settings.impostors);
  if (g.players.length < need) throw bad(`Con esa cantidad de impostores hacen falta al menos ${need} jugadores`);
  g.notice = null;
  g.round = null;
  if (g.settings.ownWords) {
    g.phase = 'words';
    for (const p of g.players) prepareWords(g, p);
  } else deal(g);
}

function pickWord(g, impostors) {
  if (g.settings.ownWords) {
    const pool = g.players.filter(p => p.ready).flatMap(p => p.words.map(w => ({ ...w, by: p.id })));
    // An impostor who wrote the word would recognise it from the first clue.
    const theirs = pool.filter(w => impostors.includes(w.by));
    const fair = pool.filter(w => !theirs.some(t => same(t.word, w.word)));
    const from = fair.length ? fair : pool;
    return from[crypto.randomInt(from.length)];
  }
  let left = BUILT_IN.filter(w => !g.used.includes(w.word));
  if (!left.length) { g.used = []; left = BUILT_IN; }
  // Category first, so that long lists don't come up more often.
  const cats = [...new Set(left.map(w => w.category))];
  const cat = cats[crypto.randomInt(cats.length)];
  left = left.filter(w => w.category === cat);
  const w = left[crypto.randomInt(left.length)];
  g.used.push(w.word);
  return { ...w, by: null };
}

function deal(g) {
  const ids = g.players.map(p => p.id);
  const impostors = shuffle(ids).slice(0, g.settings.impostors);
  const { word, category, by } = pickWord(g, impostors);
  const order = shuffle(ids);
  g.number += 1;
  g.phase = 'vote';
  g.round = {
    impostors, word, by,
    category: g.settings.category ? category : null,
    order,
    votes: {},
    result: null,
  };
  // A word that was played is gone; the others stay as a draft for the next round.
  for (const p of g.players) p.words = p.words.filter(w => !same(w.word, word));
}

// The most voted are caught, as many as there are impostors. If a tie leaves
// more names than places, nobody in the tie is caught.
function tally(round) {
  const counts = Object.fromEntries(round.order.map(id => [id, 0]));
  for (const picks of Object.values(round.votes)) for (const id of picks) counts[id] += 1;
  const places = round.impostors.length;
  const accused = [];
  let tied = [];
  for (const n of [...new Set(Object.values(counts))].filter(Boolean).sort((a, b) => b - a)) {
    const group = round.order.filter(id => counts[id] === n);
    if (accused.length + group.length > places) { if (accused.length < places) tied = group; break; }
    accused.push(...group);
  }
  return { counts, accused, tied };
}

// `marked` is who the host says the table threw out; without it, the phones' votes decide.
function finish(g, marked = null) {
  const r = g.round;
  const { counts, accused, tied } = marked ? { counts: {}, accused: marked, tied: [] } : tally(r);
  const caught = r.impostors.filter(id => accused.includes(id));
  const points = {};
  for (const id of r.order) {
    points[id] = r.impostors.includes(id) ? (caught.includes(id) ? 0 : 2) : caught.length;
    const p = g.players.find(x => x.id === id);
    if (p) p.score += points[id];
  }
  r.result = { counts, accused, tied, caught, points, names: Object.fromEntries(g.players.map(p => [p.id, p.name])) };
  g.phase = 'result';
}

// Move on when nobody is left to wait for.
function advance(g) {
  const r = g.round;
  if (g.phase === 'words' && g.players.every(p => p.ready)) deal(g);
  else if (g.phase === 'vote' && r.order.every(id => r.votes[id])) finish(g);
}

function removePlayer(g, id) {
  const gone = g.players.find(p => p.id === id);
  if (!gone) return;
  g.players = g.players.filter(p => p.id !== id);
  if (!g.players.length) { games.delete(g.code); return; }
  if (g.hostId === id) g.hostId = g.players[0].id;

  const need = minPlayers(g.settings.impostors);
  if (g.phase === 'words') {
    if (g.players.length < need) return toLobby(g, `Salió ${gone.name} y no alcanzan los jugadores.`);
    return advance(g);
  }
  const r = g.round;
  if (!r || g.phase === 'result' || !r.order.includes(id)) return;
  if (r.impostors.includes(id)) return toLobby(g, `Salió ${gone.name}, que era impostor. La ronda se anula.`);
  if (r.order.length - 1 < need) return toLobby(g, `Salió ${gone.name} y no alcanzan los jugadores. La ronda se anula.`);
  r.order = r.order.filter(x => x !== id);
  delete r.votes[id];
  for (const [voter, picks] of Object.entries(r.votes)) if (picks.includes(id)) delete r.votes[voter];
  advance(g);
}

// ---------- what each phone gets ----------

function view(g, me) {
  const r = g.round;
  const host = g.players.find(p => p.id === g.hostId);
  const out = {
    code: g.code, rev: g.rev, phase: g.phase, number: g.number, settings: g.settings, notice: g.notice,
    min: minPlayers(g.settings.impostors),
    players: g.players.map(p => ({
      id: p.id, name: p.name, score: p.score, host: p.id === g.hostId,
      playing: r ? r.order.includes(p.id) : true,
      done: g.phase === 'words' ? p.ready
        : g.phase === 'vote' ? !!r.votes[p.id] : false,
    })),
    me: null,
  };
  if (r) {
    out.order = r.order;
    if (g.phase === 'result') {
      out.result = { ...r.result, impostors: r.impostors, word: r.word, category: r.category, votes: r.votes, by: r.by };
    }
  }
  if (me) {
    out.me = { id: me.id, name: me.name, isHost: me.id === g.hostId };
    if (me.id !== g.hostId && host && Date.now() - host.seenAt > HOST_AWAY_MS) out.hostAway = host.name;
    if (g.phase === 'words') { out.me.words = me.words; out.me.slots = me.slots; out.me.ready = me.ready; }
    if (r && r.order.includes(me.id)) {
      const impostor = r.impostors.includes(me.id);
      out.me.role = impostor ? { impostor: true, category: r.category } : { impostor: false, category: r.category, word: r.word };
      out.me.vote = r.votes[me.id] || null;
    }
  }
  return out;
}

// ---------- actions ----------

function addPlayer(g, rawName, key) {
  const name = clean(rawName, 20);
  if (!name) throw bad('Escribí tu nombre');
  if (g.players.some(p => same(p.name, name))) throw bad('Ya hay alguien con ese nombre, agregá una inicial');
  if (g.players.length >= MAX_PLAYERS) throw bad('La sala está llena');
  const p = { id: token(6), token: token(), name, score: 0, joinKey: clean(key, 64) || null, words: [], ready: false, seenAt: Date.now() };
  if (g.phase === 'words') prepareWords(g, p);
  g.players.push(p);
  return p;
}

const need = (g, ...phases) => { if (!phases.includes(g.phase)) throw new HttpError(409, 'La partida ya avanzó'); };
const inRound = (g, me) => { if (!g.round.order.includes(me.id)) throw bad('Entrás en la próxima ronda'); };

const playerActions = {
  words(g, me, body) {
    need(g, 'words');
    const list = (Array.isArray(body.words) ? body.words : []).slice(0, OWN_WORDS).map((w, i) => ({
      word: clean(w && w.word, 40),
      category: me.slots[i],
    }));
    if (list.length < OWN_WORDS || list.some(w => !w.word)) throw bad(`Escribí ${OWN_WORDS} palabras`);
    if (list.some((w, i) => list.slice(0, i).some(o => same(o.word, w.word)))) throw bad('Repetiste una palabra');
    me.words = list;
    me.ready = true;
    advance(g);
  },
  vote(g, me, body) {
    need(g, 'vote'); inRound(g, me);
    if (g.settings.voiceVote) throw bad('Esta ronda se vota a viva voz');
    const picks = [...new Set(Array.isArray(body.picks) ? body.picks : [])];
    const n = g.round.impostors.length;
    if (picks.length !== n || picks.some(id => id === me.id || !g.round.order.includes(id))) {
      throw bad(n === 1 ? 'Elegí a una persona' : `Elegí a ${n} personas`);
    }
    g.round.votes[me.id] = picks;
    advance(g);
  },
  leave(g, me) { removePlayer(g, me.id); },
  takeover(g, me) {
    const host = g.players.find(p => p.id === g.hostId);
    if (Date.now() - host.seenAt <= HOST_AWAY_MS) throw bad(`${host.name} ya volvió`);
    g.hostId = me.id;
  },
};

const hostActions = {
  settings(g, me, body) {
    need(g, 'lobby');
    if ([1, 2, 3].includes(body.impostors)) g.settings.impostors = body.impostors;
    for (const k of ['category', 'ownWords', 'voiceVote']) if (typeof body[k] === 'boolean') g.settings[k] = body[k];
  },
  start(g) { need(g, 'lobby', 'result'); begin(g); },
  // Go on without whoever is missing.
  force(g, me, body) {
    if (body.phase !== g.phase) return;
    if (g.phase === 'words') {
      if (!g.players.some(p => p.ready)) throw bad('Todavía nadie escribió sus palabras');
      deal(g);
    } else if (g.phase === 'vote') {
      if (!Object.keys(g.round.votes).length) throw bad('Todavía no votó nadie');
      finish(g);
    }
  },
  // Voice vote: who the table threw out. Fewer than the impostors, or nobody, is fine.
  mark(g, me, body) {
    need(g, 'vote');
    if (!g.settings.voiceVote) throw bad('Esta ronda se vota en el celular');
    const picks = [...new Set(Array.isArray(body.picks) ? body.picks : [])];
    if (picks.length > g.round.impostors.length || picks.some(id => !g.round.order.includes(id))) throw bad('Revisá a quién marcaste');
    finish(g, picks);
  },
  lobby(g) { toLobby(g); },
  reset(g) { need(g, 'lobby'); g.number = 0; for (const p of g.players) p.score = 0; },
  kick(g, me, body) {
    if (body.playerId === me.id) throw bad('No podés sacarte a vos');
    removePlayer(g, body.playerId);
  },
};

function route(method, parts, bearer, body) {
  if (!parts.length) {
    if (method !== 'POST') throw new HttpError(405, 'Solo POST');
    sweep();
    const g = {
      code: newCode(), rev: 0, phase: 'lobby', number: 0, notice: null, hostId: null, players: [], used: [], round: null,
      settings: { impostors: 1, category: false, ownWords: false, voiceVote: false }, updatedAt: Date.now(),
    };
    const me = addPlayer(g, body.name);
    g.hostId = me.id;
    games.set(g.code, g);
    touch(g);
    return { token: me.token, view: view(g, me) };
  }

  const g = games.get(parts[0].toUpperCase());
  if (!g) throw new HttpError(404, 'No hay ninguna sala con ese código');
  let me = (bearer && g.players.find(p => p.token === bearer)) || null;
  if (me) me.seenAt = Date.now();

  if (method === 'GET' && parts.length === 1) return { view: view(g, me) };
  if (method !== 'POST' || parts.length !== 2) throw new HttpError(405, 'Método no permitido');

  const action = parts[1];
  if (action === 'join') {
    const key = clean(body.key, 64);
    if (!me && key) me = g.players.find(p => p.joinKey === key) || null; // a retry
    if (!me) { me = addPlayer(g, body.name, key); touch(g); }
    return { token: me.token, view: view(g, me) };
  }
  if (!me) throw new HttpError(403, 'Ya no estás en esta sala');
  if (Object.hasOwn(playerActions, action)) playerActions[action](g, me, body);
  else if (Object.hasOwn(hostActions, action)) {
    if (me.id !== g.hostId) throw new HttpError(403, 'Solo lo puede hacer quien organiza');
    hostActions[action](g, me, body);
  } else throw new HttpError(404, 'Acción desconocida');
  touch(g);
  return { view: view(g, g.players.includes(me) ? me : null) };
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
  if (p === '/impostor' || p.startsWith('/impostor/')) { servePage(req, res); return true; }
  if (p !== '/api/impostor' && !p.startsWith('/api/impostor/')) return false;
  try {
    const parts = p.split('/').filter(Boolean).slice(2);
    const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
    const body = req.method === 'POST' ? await readJson(req) : {};
    send(res, 200, route(req.method, parts, bearer, body));
  } catch (e) {
    if (!e.status) console.error('impostor:', e);
    send(res, e.status || 500, { error: e.status ? e.message : 'Error del servidor' });
  }
  return true;
}

load();

module.exports = { handle, route, tally, games, BUILT_IN, CATEGORIES };
