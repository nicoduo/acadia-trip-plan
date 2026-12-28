'use strict';

// Palabra Secreta (Target Word) — a phone-first party game server. UI strings are Spanish. Zero dependencies.
//
// Rules implemented:
//   * The host creates a game and shares the join link / code.
//   * Players join on their phones with a name.
//   * On start, players are shuffled into a ring. Each player's target is the
//     next player in the ring, and each player gets a secret word.
//   * To eliminate your target you must get them to say your word. You then
//     file a claim; the target confirms (or disputes) on their phone. The host
//     can also eliminate anyone directly to settle disputes.
//   * When a player is eliminated, their hunter inherits their target AND
//     their word. Last player standing wins.
//
// State lives in memory and is mirrored to DATA_DIR/games.json so a restart
// doesn't wipe games mid-party. On Railway, mount a volume at DATA_DIR for
// that mirror to survive redeploys.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'games.json');
const GAME_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PLAYERS = 60;

const DEFAULT_WORDS = [
  'banana', 'obvio', 'clima', 'café', 'literal', 'pizza', 'elefante', 'protector solar',
  'langosta', 'alce', 'marea', 'caminata', 'arándano', 'posta', 'mañana', 'perfecto',
  'celular', 'batería', 'estacionamiento', 'desayuno', 'queso', 'mar', 'montaña', 'atardecer',
  'amanecer', 'cansado', 'hambre', 'frío', 'mapa', 'foto', 'cámara', 'en serio', 'genial',
  'agua', 'baño', 'zapatillas', 'campera', 'lluvia', 'viento', 'pasaje', 'aeropuerto', 'auto',
  'música', 'cumpleaños', 'cena', 'almuerzo', 'dormir', 'hermoso', 'increíble', 'básicamente',
  'igual', 'acordate', 'favorito', 'película', 'perro', 'gato', 'oso', 'árbol', 'piedra',
  'sendero', 'puente', 'isla', 'helado', 'pochoclo', 'ketchup', 'mate', 'dale', 'tipo', 'o sea',
  'mirá', 'bárbaro', 'tranqui', 'después', 'nunca', 'siempre', 'capaz', 'buenísimo', 'fiaca',
];

const games = new Map();

// ---------- persistence ----------

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    for (const g of raw.games || []) games.set(g.code, g);
    sweep();
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('game: could not load state:', e.message);
  }
}

let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = DATA_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ games: [...games.values()] }));
      fs.renameSync(tmp, DATA_FILE);
    } catch (e) {
      console.error('game: could not save state:', e.message);
    }
  }, 250);
}

function sweep() {
  const now = Date.now();
  for (const [code, g] of games) if (now - g.updatedAt > GAME_TTL_MS) games.delete(code);
}
setInterval(() => { sweep(); scheduleSave(); }, 60 * 60 * 1000).unref();

// ---------- helpers ----------

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O: they read as 1 and 0
function newCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    if (!games.has(code)) return code;
  }
  throw new Error('could not allocate a game code');
}

const token = (n = 18) => crypto.randomBytes(n).toString('base64url');

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function cleanName(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 24);
}

function cleanWord(w) {
  return String(w || '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function cleanWords(list) {
  const seen = new Set();
  const out = [];
  for (const w of Array.isArray(list) ? list : []) {
    const t = String(w || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const k = t.toLowerCase();
    if (t && !seen.has(k)) { seen.add(k); out.push(t); }
    if (out.length >= 500) break;
  }
  return out;
}

function touch(g) { g.updatedAt = Date.now(); scheduleSave(); }

function alive(g) { return g.players.filter(p => p.alive); }

function findByToken(g, t) { return t ? g.players.find(p => p.token === t) : null; }

// Assign a ring of targets and a word to every living player.
// The bowl holds every player's own word (alive or not) plus the host's extra
// words; defaults only top it up if the bowl is smaller than the table.
function assignRound(g) {
  const ring = shuffle(alive(g));
  const bowl = cleanWords([
    ...g.players.map(p => p.ownWord),
    ...g.words,
  ]);
  const filler = shuffle(DEFAULT_WORDS).filter(w => !bowl.some(b => b.toLowerCase() === w.toLowerCase()));
  while (bowl.length < ring.length && filler.length) bowl.push(filler.pop());

  // Try a few deals so nobody draws the word they wrote themselves.
  let deal = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    const d = shuffle(bowl).slice(0, ring.length);
    const clash = d.some((w, i) => ring[i].ownWord && w.toLowerCase() === ring[i].ownWord.toLowerCase());
    deal = d;
    if (!clash) break;
  }

  ring.forEach((p, i) => {
    p.targetId = ring[(i + 1) % ring.length].id;
    p.word = deal[i];
    p.inheritedFrom = null;
    p.kills = 0;
    p.eliminatedBy = null;
    p.eliminatedAt = null;
    p.eliminatedHow = null;
  });
  g.claims = [];
}

function finishIfOver(g) {
  const left = alive(g);
  if (left.length <= 1 && g.status === 'playing') {
    g.status = 'finished';
    g.winnerId = left.length ? left[0].id : null;
    g.finishedAt = Date.now();
  }
}

// Remove `victim` from the ring. Whoever was hunting the victim inherits the
// victim's target and word. `killer` only gets the credit (it is the hunter
// for a normal kill, the accuser for a correct accusation, null otherwise).
function eliminate(g, victim, killer, how, extra = {}) {
  if (!victim.alive) return;
  const hunter = g.players.find(p => p.alive && p.id !== victim.id && p.targetId === victim.id) || null;
  victim.alive = false;
  victim.eliminatedAt = Date.now();
  victim.eliminatedBy = killer ? killer.id : null;
  victim.eliminatedHow = how;
  if (killer && killer.alive) killer.kills = (killer.kills || 0) + 1;
  if (hunter && victim.targetId && victim.targetId !== hunter.id) {
    hunter.targetId = victim.targetId;
    hunter.word = victim.word;
    hunter.inheritedFrom = victim.name;
  }
  victim.targetId = null;
  g.claims = g.claims.filter(c => c.killerId !== victim.id && c.victimId !== victim.id);
  g.log.unshift({
    at: Date.now(),
    type: how,
    victim: victim.name,
    killer: killer ? killer.name : null,
    ...extra,
  });
  g.log = g.log.slice(0, 50);
  finishIfOver(g);
}

// ---------- views ----------

function publicPlayer(p) {
  return { id: p.id, name: p.name, alive: p.alive, kills: p.kills || 0, joinedAt: p.joinedAt, hasWord: !!p.ownWord };
}

function view(g, { player, isHost }) {
  const base = {
    code: g.code,
    status: g.status,
    round: g.round,
    createdAt: g.createdAt,
    players: g.players.map(publicPlayer),
    winnerId: g.winnerId || null,
    log: g.log,
    isHost,
    bowlSize: cleanWords([...g.players.map(p => p.ownWord), ...g.words]).length,
  };
  if (isHost) {
    base.words = g.words;
    base.defaultWords = DEFAULT_WORDS;
    base.claims = g.claims;
    base.secrets = g.players.map(p => ({
      id: p.id, targetId: p.targetId, word: p.word, ownWord: p.ownWord, rejoinToken: p.token,
    }));
  }
  if (player) {
    const target = player.targetId ? g.players.find(p => p.id === player.targetId) : null;
    base.me = {
      id: player.id,
      name: player.name,
      alive: player.alive,
      kills: player.kills || 0,
      ownWord: player.ownWord || null,
      word: player.alive && g.status === 'playing' ? player.word : null,
      eliminatedHow: player.eliminatedHow || null,
      // Whose target and word I now hold, if I got them from someone who is out.
      inheritedFrom: g.status === 'playing' ? player.inheritedFrom || null : null,
      target: target ? publicPlayer(target) : null,
      eliminatedBy: player.eliminatedBy
        ? (g.players.find(p => p.id === player.eliminatedBy) || {}).name || null
        : null,
      // Claim I filed that is awaiting my target's answer.
      pendingOut: g.claims.find(c => c.killerId === player.id) || null,
      // Claim filed against me that I need to answer.
      pendingIn: g.claims.find(c => c.victimId === player.id) || null,
    };
  }
  return base;
}

// ---------- HTTP plumbing ----------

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

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 64 * 1024) { reject(new Error('cuerpo demasiado grande')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('JSON inválido')); }
    });
    req.on('error', reject);
  });
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);
const forbidden = (msg = 'not allowed') => new HttpError(403, msg);

function getGame(code) {
  const g = games.get(String(code || '').toUpperCase());
  if (!g) throw new HttpError(404, 'No hay ninguna partida con ese código');
  return g;
}

function requireHost(g, body, query) {
  const key = body.hostKey || query.get('hostKey');
  if (!key || key !== g.hostKey) throw forbidden('Hace falta la clave de anfitrión');
}

function requirePlayer(g, body, query) {
  const p = findByToken(g, body.token || query.get('token'));
  if (!p) throw forbidden('Hace falta el token de jugador');
  return p;
}

// ---------- routes ----------

async function route(method, parts, query, body) {
  // parts: path segments after /api/game
  if (parts.length === 0) {
    if (method !== 'POST') throw new HttpError(405, 'Usá POST para crear una partida');
    sweep();
    const g = {
      code: newCode(),
      hostKey: token(),
      status: 'lobby',
      round: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      players: [],
      words: cleanWords(body.words),
      claims: [],
      log: [],
      winnerId: null,
    };
    games.set(g.code, g);
    touch(g);
    return { status: 201, body: { code: g.code, hostKey: g.hostKey } };
  }

  const g = getGame(parts[0]);
  const action = parts[1] || '';

  if (!action) {
    if (method !== 'GET') throw new HttpError(405, 'Solo GET');
    const isHost = query.get('hostKey') === g.hostKey;
    const player = findByToken(g, query.get('token'));
    return { status: 200, body: view(g, { player, isHost }) };
  }

  if (method !== 'POST') throw new HttpError(405, 'Solo POST');

  switch (action) {
    case 'join': {
      if (g.status !== 'lobby') throw bad('Esta partida ya empezó');
      const name = cleanName(body.name);
      if (name.length < 1) throw bad('Escribí un nombre');
      if (g.players.some(p => p.name.toLowerCase() === name.toLowerCase())) {
        throw bad('Ya hay alguien con ese nombre, agregá una inicial');
      }
      if (g.players.length >= MAX_PLAYERS) throw bad('Esta partida está llena');
      const ownWord = cleanWord(body.word);
      if (ownWord.length < 2) throw bad('Escribí una palabra para el bowl');
      const p = {
        id: token(6), token: token(), name, alive: true, kills: 0,
        targetId: null, word: null, ownWord, joinedAt: Date.now(),
      };
      g.players.push(p);
      touch(g);
      return { status: 201, body: { token: p.token, playerId: p.id, code: g.code } };
    }

    case 'setword': {
      const me = requirePlayer(g, body, query);
      if (g.status !== 'lobby') throw bad('La partida ya empezó, la palabra ya está en el bowl');
      const w = cleanWord(body.word);
      if (w.length < 2) throw bad('Escribí una palabra');
      me.ownWord = w;
      touch(g);
      return { status: 200, body: { ok: true } };
    }

    case 'accuse': {
      const me = requirePlayer(g, body, query);
      if (g.status !== 'playing') throw bad('La partida no está en curso');
      if (!me.alive) throw bad('Estás afuera');
      const accused = g.players.find(p => p.id === body.playerId);
      if (!accused || !accused.alive || accused.id === me.id) throw bad('Elegí a otro jugador que siga vivo');
      if (accused.targetId === me.id) {
        eliminate(g, accused, me, 'accuse_ok');
        touch(g);
        return { status: 200, body: { ok: true, right: true } };
      }
      eliminate(g, me, null, 'accuse_fail', { accused: accused.name });
      touch(g);
      return { status: 200, body: { ok: true, right: false } };
    }

    case 'words': {
      requireHost(g, body, query);
      g.words = cleanWords(body.words);
      touch(g);
      return { status: 200, body: { words: g.words } };
    }

    case 'kick': {
      requireHost(g, body, query);
      if (g.status !== 'lobby') throw bad('Una vez empezada la partida, usá eliminar');
      g.players = g.players.filter(p => p.id !== body.playerId);
      touch(g);
      return { status: 200, body: { ok: true } };
    }

    case 'start': {
      requireHost(g, body, query);
      if (g.status === 'playing') throw bad('Ya está en juego');
      if (body.words) g.words = cleanWords(body.words);
      // Starting again (new round) brings everyone back.
      for (const p of g.players) p.alive = true;
      if (g.players.length < 3) throw bad('Hacen falta al menos 3 jugadores');
      g.status = 'playing';
      g.round += 1;
      g.winnerId = null;
      g.log = [];
      assignRound(g);
      g.log.unshift({ at: Date.now(), type: 'start', round: g.round });
      touch(g);
      return { status: 200, body: { ok: true } };
    }

    case 'claim': {
      const me = requirePlayer(g, body, query);
      if (g.status !== 'playing') throw bad('La partida no está en curso');
      if (!me.alive) throw bad('Estás afuera');
      const target = g.players.find(p => p.id === me.targetId);
      if (!target || !target.alive) throw bad('No tenés objetivo');
      if (g.claims.some(c => c.killerId === me.id)) throw bad('Esperando a tu objetivo');
      g.claims.push({
        id: token(6), killerId: me.id, victimId: target.id, word: me.word, at: Date.now(),
      });
      touch(g);
      return { status: 200, body: { ok: true } };
    }

    case 'withdraw': {
      const me = requirePlayer(g, body, query);
      g.claims = g.claims.filter(c => c.killerId !== me.id);
      touch(g);
      return { status: 200, body: { ok: true } };
    }

    case 'respond': {
      const me = requirePlayer(g, body, query);
      const claim = g.claims.find(c => c.victimId === me.id);
      if (!claim) throw bad('No hay nada que responder');
      g.claims = g.claims.filter(c => c.id !== claim.id);
      const killer = g.players.find(p => p.id === claim.killerId);
      if (body.accept) {
        eliminate(g, me, killer, 'elim', { word: claim.word });
      } else {
        g.log.unshift({ at: Date.now(), type: 'dispute', victim: me.name, killer: killer ? killer.name : null });
        g.log = g.log.slice(0, 50);
      }
      touch(g);
      return { status: 200, body: { ok: true } };
    }

    case 'eliminate': {
      requireHost(g, body, query);
      if (g.status !== 'playing') throw bad('La partida no está en curso');
      const victim = g.players.find(p => p.id === body.playerId);
      if (!victim) throw bad('No existe ese jugador');
      const hunter = g.players.find(p => p.alive && p.targetId === victim.id) || null;
      eliminate(g, victim, body.creditHunter === false ? null : hunter, 'elim', hunter ? { word: hunter.word } : {});
      touch(g);
      return { status: 200, body: { ok: true } };
    }

    case 'end': {
      requireHost(g, body, query);
      g.status = 'finished';
      g.finishedAt = Date.now();
      g.claims = [];
      touch(g);
      return { status: 200, body: { ok: true } };
    }

    case 'lobby': {
      requireHost(g, body, query);
      g.status = 'lobby';
      g.claims = [];
      g.winnerId = null;
      for (const p of g.players) { p.alive = true; p.targetId = null; p.word = null; p.kills = 0; p.eliminatedHow = null; }
      touch(g);
      return { status: 200, body: { ok: true } };
    }

    default:
      throw new HttpError(404, 'Acción desconocida');
  }
}

// ---------- static page ----------

const PAGE = fs.readFileSync(path.join(__dirname, 'index.html'));
const PAGE_ETAG = '"' + crypto.createHash('sha1').update(PAGE).digest('hex').slice(0, 16) + '"';

function servePage(req, res) {
  if (req.headers['if-none-match'] === PAGE_ETAG) { res.writeHead(304); return res.end(); }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': PAGE.length,
    'Cache-Control': 'no-cache',
    ETag: PAGE_ETAG,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  if (req.method === 'HEAD') return res.end();
  res.end(PAGE);
}

// Returns true if the request was handled.
async function handle(req, res) {
  const u = new URL(req.url || '/', 'http://localhost');
  const p = u.pathname;

  if (p === '/game' || p.startsWith('/game/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return true;
    }
    servePage(req, res);
    return true;
  }

  if (p === '/api/game' || p.startsWith('/api/game/')) {
    const parts = p.split('/').filter(Boolean).slice(2); // drop 'api','game'
    try {
      const body = req.method === 'POST' ? await readJson(req) : {};
      const out = await route(req.method, parts, u.searchParams, body || {});
      send(res, out.status, out.body);
    } catch (e) {
      const status = e.status || (e.message === 'JSON inválido' || e.message === 'cuerpo demasiado grande' ? 400 : 500);
      if (status === 500) console.error('game:', e);
      send(res, status, { error: status === 500 ? 'Error del servidor' : e.message });
    }
    return true;
  }

  return false;
}

load();

module.exports = { handle, DEFAULT_WORDS };
