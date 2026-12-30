'use strict';

// Contame Una: a family party game for phones, played with a deck of question cards.
// UI strings are Spanish. Zero dependencies.
//
// Every card has a protagonist (the turn goes around) and a reader, who asks it out loud.
// What happens next depends on the card's type:
//   verso     the protagonist secretly picks true or made up and tells the story; the others vote.
//             1 point to each one who gets it right, 1 to the protagonist per person fooled
//   adivinen  the protagonist writes the answer, the others write what they think it is; the
//             protagonist marks who got it. 1 point to each of those, and 1 to the protagonist if
//             anyone did
//   senalen   everyone points at someone at once; 1 point for pointing at the most pointed at
//   reto      something to do; 1 point each to the protagonist and the reader
//   contar, mesa   just talk, no points
//
// Someone without a phone plays on another player's: that player is their `owner`, and can
// act `as` them. view() is the only thing sent to phones, and must never include somebody
// else's choice, vote or written answer before it is time.
//
// State lives in memory and is mirrored to DATA_DIR/contame.json.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'contame.json');
const GAME_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const HOST_AWAY_MS = 45 * 1000;
const MAX_PLAYERS = 20;
const GROUPS = ['verso', 'conoces', 'mesa', 'retos', 'frente', 'fotos'];
const GROUP_MIN = { mesa: 3 };
const TYPES = ['verso', 'adivinen', 'senalen', 'mesa', 'reto', 'contar'];
const LENGTHS = [10, 20, 0]; // cards per game; 0 is "until we stop"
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
const CARD = new Map(DECK.map(c => [c.id, c]));

const games = new Map();

// ---------- persistence ----------

function sweep() {
  const now = Date.now();
  for (const [code, g] of games) if (now - g.updatedAt > GAME_TTL_MS) games.delete(code);
}

function load() {
  try {
    for (const g of JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).games || []) games.set(g.code, g);
    sweep();
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('contame: could not load state:', e.message);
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
      console.error('contame: could not save state:', e.message);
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
const pick = arr => arr[crypto.randomInt(arr.length)];
const find = (g, id) => g.players.find(p => p.id === id);

// ---------- choosing the next card ----------

// Many cards say "you" and "me": `rel` says who can ask whom.
//   sube: a parent answers a child   baja: a child answers a parent   gen: either way
function canAsk(card, who, asker) {
  if (!card.rel) return true;
  const up = who.role === 'padres' && asker.role === 'hijos';
  const down = who.role === 'hijos' && asker.role === 'padres';
  return card.rel === 'sube' ? up : card.rel === 'baja' ? down : up || down;
}

const askersFor = (g, card, who) => g.players.filter(p => p !== who && canAsk(card, who, p));

function draw(g, who) {
  const last = g.settings.largo && g.number + 1 === g.settings.largo;
  const warm = g.number >= (g.settings.largo ? g.settings.largo / 2 : DEEP_AFTER);
  const on = GROUPS.filter(k => g.settings.grupos[k] && g.players.length >= (GROUP_MIN[k] || 2));
  const fits = DECK.filter(c => on.includes(c.g) && askersFor(g, c, who).length);
  const fresh = fits.filter(c => !g.used.includes(c.id));
  const closing = last ? fresh.filter(c => c.cierre) : [];
  if (closing.length) return pick(closing);
  // Each step gives up one nicety when nothing is left.
  const normal = c => !c.cierre;
  const age = c => !c.adulto || who.role !== 'hijos';
  const calm = c => c.g !== 'frente' || warm;
  const pool = [
    fresh.filter(c => normal(c) && age(c) && calm(c)),
    fresh.filter(c => normal(c) && age(c)),
    fresh.filter(normal),
  ].find(list => list.length);
  if (!pool) return null;
  // Kind of card first, so that long decks don't come up more often, and not twice in a row.
  let groups = [...new Set(pool.map(c => c.g))];
  const lastGroup = g.round && CARD.get(g.round.card)?.g;
  if (groups.length > 1) groups = groups.filter(k => k !== lastGroup);
  const group = pick(groups);
  const list = pool.filter(c => c.g === group);
  // Cards with `orden` are read in order: only the first one left can come up.
  const ordered = list.filter(c => c.orden).sort((a, b) => a.orden - b.orden);
  const loose = list.filter(c => !c.orden);
  return ordered.length && (!loose.length || crypto.randomInt(2)) ? ordered[0] : pick(loose);
}

// The turn goes to whoever has had the fewest, in the order they sit; the reader is
// whoever has read the least among those the card allows.
function nextCard(g, keep = null) {
  if (g.settings.largo && g.number >= g.settings.largo) return finish(g);
  const line = [...g.players].sort((a, b) => a.turns - b.turns);
  if (keep) line.unshift(...line.splice(line.indexOf(keep), 1));
  let who, card;
  for (let pass = 0; pass < 2 && !card; pass++) {
    if (pass) g.used = g.used.slice(-1); // every card was played: start over, except the last
    for (who of line) if ((card = draw(g, who))) break;
  }
  if (!card) {
    const msg = 'No hay cartas para esta mesa con los mazos elegidos. Prueben sumar otro.';
    if (g.phase === 'carta') return toLobby(g, msg);
    throw bad(msg);
  }
  const readers = askersFor(g, card, who);
  const least = Math.min(...readers.map(p => p.reads));
  const asker = pick(readers.filter(p => p.reads === least));
  who.turns += 1; asker.reads += 1;
  g.used.push(card.id);
  g.number += 1;
  g.phase = 'carta';
  g.notice = null;
  const others = g.players.filter(p => p !== who).map(p => p.id);
  g.round = {
    card: card.id, who: who.id, asker: asker.id, step: 'jugar',
    // Who has to answer on their phone, besides the protagonist.
    voters: card.t === 'verso' ? others
      : card.t === 'adivinen' ? (card.duo ? [asker.id] : others)
      : card.t === 'senalen' ? g.players.map(p => p.id) : [],
    own: null, // the protagonist's secret: true or false (verso), or a text (adivinen)
    answers: {}, result: null,
  };
}

function undoCard(g) {
  const r = g.round, who = find(g, r.who), asker = find(g, r.asker);
  if (who) who.turns -= 1;
  if (asker) asker.reads -= 1;
  g.number -= 1;
  return who;
}

function log(g, extra = '') {
  const r = g.round, card = CARD.get(r.card);
  if (!card) return;
  g.log.push({ x: card.x, who: ['senalen', 'mesa'].includes(card.t) ? 'Toda la mesa' : find(g, r.who)?.name || '', extra });
}

function finish(g) { g.phase = 'fin'; g.round = null; }

function toLobby(g, notice = null) { g.phase = 'lobby'; g.round = null; g.notice = notice; }

function award(g, points) {
  for (const [id, n] of Object.entries(points)) { const p = find(g, id); if (p) p.score += n; }
}

function resolve(g, right = []) {
  const r = g.round, card = CARD.get(r.card), points = {};
  const res = { points, names: Object.fromEntries(g.players.map(p => [p.id, p.name])) };
  if (card.t === 'verso') {
    res.right = r.voters.filter(id => r.answers[id] === r.own);
    const fooled = r.voters.filter(id => r.answers[id] !== undefined && r.answers[id] !== r.own);
    for (const id of res.right) points[id] = 1;
    points[r.who] = fooled.length;
    log(g, r.own ? 'Era verdad' : 'Era verso');
  } else if (card.t === 'adivinen') {
    res.right = right;
    for (const id of right) points[id] = 1;
    points[r.who] = right.length ? 1 : 0;
    log(g, r.own);
  } else {
    const counts = {};
    for (const id of Object.values(r.answers)) counts[id] = (counts[id] || 0) + 1;
    const most = Math.max(...Object.values(counts));
    res.counts = counts;
    res.top = Object.keys(counts).filter(id => counts[id] === most);
    for (const id of r.voters) points[id] = res.top.includes(r.answers[id]) ? 1 : 0;
    log(g, res.top.map(id => res.names[id] || '').filter(Boolean).join(' y '));
  }
  award(g, points);
  r.result = res;
  r.step = 'resultado';
}

// Move on when nobody is left to wait for.
function advance(g) {
  const r = g.round;
  if (g.phase !== 'carta' || r.step !== 'jugar' || !r.voters.length) return;
  const t = CARD.get(r.card).t;
  if (t !== 'senalen' && r.own === null) return;
  if (r.voters.every(id => r.answers[id] !== undefined)) close(g);
}
function close(g) {
  if (CARD.get(g.round.card).t === 'adivinen') g.round.step = 'marcar';
  else resolve(g);
}

function removePlayer(g, id) {
  const gone = find(g, id);
  if (!gone) return;
  const out = g.players.filter(p => p.id === id || p.owner === id).map(p => p.id);
  g.players = g.players.filter(p => !out.includes(p.id));
  const real = g.players.filter(p => !p.owner);
  if (!real.length) { games.delete(g.code); return; }
  if (out.includes(g.hostId)) g.hostId = real[0].id;
  const r = g.round;
  if (g.phase !== 'carta') return;
  if (g.players.length < 2) return toLobby(g, `Salió ${gone.name} y no alcanzan los jugadores.`);
  if (r.step === 'resultado') return;
  if (out.includes(r.who) || out.includes(r.asker)) {
    undoCard(g);
    return nextCard(g);
  }
  r.voters = r.voters.filter(v => !out.includes(v));
  for (const v of out) delete r.answers[v];
  if (CARD.get(r.card).t === 'senalen') for (const [v, a] of Object.entries(r.answers)) if (out.includes(a)) delete r.answers[v];
  advance(g);
}

// ---------- what each phone gets ----------

// `real` is whose phone it is; `me` is who it is playing as right now.
function view(g, real, me = real) {
  const r = g.round, host = find(g, g.hostId), card = r && CARD.get(r.card);
  const pending = p => {
    if (!r || g.phase !== 'carta') return false;
    if (r.step === 'marcar') return p.id === r.who;
    if (r.step !== 'jugar') return false;
    if (p.id === r.who && r.own === null && ['verso', 'adivinen'].includes(card.t)) return true;
    if (card.t === 'verso' && r.own === null) return false; // nothing to vote on yet
    return r.voters.includes(p.id) && r.answers[p.id] === undefined;
  };
  const out = {
    code: g.code, rev: g.rev, phase: g.phase, number: g.number, settings: g.settings, notice: g.notice,
    decks: DECKS,
    players: g.players.map(p => ({ id: p.id, name: p.name, role: p.role, score: p.score, host: p.id === g.hostId, owner: p.owner, pending: pending(p) })),
    me: null,
  };
  if (r) {
    out.card = { x: card.x, t: card.t, g: card.g, s: card.s, duo: !!card.duo };
    out.who = r.who; out.asker = r.asker; out.step = r.step; out.voters = r.voters;
    if (r.step === 'marcar' || (r.step === 'resultado' && card.t === 'adivinen')) out.guesses = r.answers;
    if (r.step === 'marcar') out.own = r.own;
    if (r.step === 'resultado') { out.result = r.result; out.own = r.own; out.answers = r.answers; }
  }
  if (g.phase === 'fin') out.log = g.log;
  if (real) {
    out.me = { id: me.id, name: me.name, isHost: real.id === g.hostId, realId: real.id };
    if (real.id !== g.hostId && host && Date.now() - host.seenAt > HOST_AWAY_MS) out.hostAway = host.name;
    if (r) {
      if (me.id === r.who) out.me.own = r.own;
      if (r.answers[me.id] !== undefined) out.me.answer = r.answers[me.id];
    }
  }
  return out;
}
const DECKS = Object.fromEntries(GROUPS.map(k => [k, { n: DECK.filter(c => c.g === k).length, min: GROUP_MIN[k] || 2 }]));

// ---------- actions ----------

function addPlayer(g, body, owner = null) {
  const name = clean(body.name, 20);
  if (!name) throw bad('Escribí el nombre');
  if (!ROLES.includes(body.role)) throw bad('Elegí qué lugar ocupa en la familia');
  if (g.players.some(p => same(p.name, name))) throw bad('Ya hay alguien con ese nombre, agregá una inicial');
  if (g.players.length >= MAX_PLAYERS) throw bad('La sala está llena');
  const least = k => (g.players.length ? Math.min(...g.players.map(p => p[k])) : 0);
  const p = {
    id: token(6), token: owner ? null : token(), owner, name, role: body.role, score: 0,
    turns: least('turns'), reads: least('reads'), joinKey: owner ? null : clean(body.key, 64) || null, seenAt: Date.now(),
  };
  g.players.push(p);
  return p;
}

const need = (g, ...phases) => { if (!phases.includes(g.phase)) throw new HttpError(409, 'La partida ya avanzó'); };
// Actions on a card say which card they were for, so a late tap can't skip the next one.
function onCard(g, body, ...steps) {
  need(g, 'carta');
  if (body.number !== g.number || !steps.includes(g.round.step)) throw new HttpError(409, 'La partida ya avanzó');
  return { r: g.round, t: CARD.get(g.round.card).t };
}

const playerActions = {
  // The protagonist's secret: true or made up, or the written answer.
  own(g, me, body) {
    const { r, t } = onCard(g, body, 'jugar');
    if (r.who !== me.id) throw bad('Esta carta le toca a otra persona');
    if (t === 'verso') {
      if (typeof body.value !== 'boolean') throw bad('Elegí verdad o verso');
      if (Object.keys(r.answers).length) throw bad('Ya empezaron a votar');
      r.own = body.value;
    } else if (t === 'adivinen') {
      const text = clean(body.value, 140);
      if (!text) throw bad('Escribí tu respuesta');
      r.own = text;
    } else throw bad('Esta carta no lleva respuesta');
    advance(g);
  },
  answer(g, me, body) {
    const { r, t } = onCard(g, body, 'jugar');
    if (!r.voters.includes(me.id)) throw bad('En esta carta no te toca contestar');
    if (t === 'verso') {
      if (r.own === null) throw bad(`Todavía falta que ${find(g, r.who).name} elija`);
      if (typeof body.value !== 'boolean') throw bad('Elegí verdad o verso');
      r.answers[me.id] = body.value;
    } else if (t === 'adivinen') {
      const text = clean(body.value, 140);
      if (!text) throw bad('Escribí lo que creés');
      r.answers[me.id] = text;
    } else {
      if (!find(g, body.value)) throw bad('Señalá a alguien de la mesa');
      r.answers[me.id] = body.value;
    }
    advance(g);
  },
  mark(g, me, body) {
    const { r } = onCard(g, body, 'marcar');
    if (r.who !== me.id) throw bad('Lo marca quien contó la verdad');
    const right = [...new Set(Array.isArray(body.right) ? body.right : [])];
    if (right.some(id => r.answers[id] === undefined)) throw bad('Revisá a quién marcaste');
    resolve(g, right);
  },
  // Talking cards and challenges end when the table says so; results, when somebody goes on.
  next(g, me, body) {
    const { r, t } = onCard(g, body, 'jugar', 'resultado');
    if (r.step === 'jugar') {
      if (r.voters.length) throw bad('Todavía faltan respuestas');
      if (t === 'reto') award(g, { [r.who]: 1, [r.asker]: 1 });
      log(g);
    }
    nextCard(g);
  },
  // Nobody has to answer: another card for the same person, at no cost.
  pass(g, me, body) {
    onCard(g, body, 'jugar', 'marcar');
    nextCard(g, undoCard(g));
  },
  addlocal(g, me, body, real) { addPlayer(g, body, real.id); },
  kick(g, me, body, real) {
    const p = find(g, body.playerId);
    if (!p) return;
    if (real.id !== g.hostId && p.owner !== real.id) throw new HttpError(403, 'Solo lo puede hacer quien organiza');
    if (p === real) throw bad('No podés sacarte a vos');
    removePlayer(g, p.id);
  },
  leave(g, me, body, real) { removePlayer(g, real.id); },
  takeover(g, me, body, real) {
    const host = find(g, g.hostId);
    if (Date.now() - host.seenAt <= HOST_AWAY_MS) throw bad(`${host.name} ya volvió`);
    g.hostId = real.id;
  },
};

const hostActions = {
  settings(g, me, body) {
    need(g, 'lobby');
    if (LENGTHS.includes(body.largo)) g.settings.largo = body.largo;
    if (GROUPS.includes(body.grupo) && typeof body.on === 'boolean') g.settings.grupos[body.grupo] = body.on;
  },
  start(g) {
    need(g, 'lobby', 'fin');
    if (g.players.length < 2) throw bad('Hacen falta al menos 2 jugadores');
    // Cards already seen stay out until the deck runs out, also from one game to the next.
    const before = { number: g.number, log: g.log };
    g.number = 0; g.log = []; g.round = null;
    try { nextCard(g); } catch (e) { Object.assign(g, before); throw e; }
    for (const p of g.players) p.score = 0;
  },
  force(g, me, body) {
    const { r } = onCard(g, body, 'jugar');
    if (!Object.keys(r.answers).length || (r.own === null && CARD.get(r.card).t !== 'senalen')) throw bad('Todavía no hay respuestas');
    close(g);
  },
  end(g) { need(g, 'carta'); finish(g); },
  lobby(g) { toLobby(g); },
};

function route(method, parts, bearer, body, as) {
  if (!parts.length) {
    if (method !== 'POST') throw new HttpError(405, 'Solo POST');
    sweep();
    const g = {
      code: newCode(), rev: 0, phase: 'lobby', number: 0, notice: null, hostId: null, players: [], used: [], log: [], round: null,
      settings: { largo: 10, grupos: Object.fromEntries(GROUPS.map(k => [k, k !== 'fotos'])) }, updatedAt: Date.now(),
    };
    const me = addPlayer(g, body);
    g.hostId = me.id;
    games.set(g.code, g);
    touch(g);
    return { token: me.token, view: view(g, me) };
  }

  const g = games.get(parts[0].toUpperCase());
  if (!g) throw new HttpError(404, 'No hay ninguna sala con ese código');
  let real = (bearer && g.players.find(p => p.token === bearer)) || null;
  if (real) real.seenAt = Date.now();
  const acting = () => (real && as && g.players.find(p => p.id === as && p.owner === real.id)) || real;

  if (method === 'GET' && parts.length === 1) return { view: view(g, real, acting()) };
  if (method !== 'POST' || parts.length !== 2) throw new HttpError(405, 'Método no permitido');

  const action = parts[1];
  if (action === 'join') {
    const key = clean(body.key, 64);
    if (!real && key) real = g.players.find(p => p.joinKey === key) || null; // a retry
    if (!real) { real = addPlayer(g, body); touch(g); }
    return { token: real.token, view: view(g, real) };
  }
  if (!real) throw new HttpError(403, 'Ya no estás en esta sala');
  // Acting for someone who has just been removed must not fall back to oneself.
  if (as && as !== real.id && acting() === real) throw new HttpError(409, 'Esa persona ya no está en la sala');
  if (Object.hasOwn(playerActions, action)) playerActions[action](g, acting(), body, real);
  else if (Object.hasOwn(hostActions, action)) {
    if (real.id !== g.hostId) throw new HttpError(403, 'Solo lo puede hacer quien organiza');
    hostActions[action](g, acting(), body, real);
  } else throw new HttpError(404, 'Acción desconocida');
  touch(g);
  return { view: view(g, g.players.includes(real) ? real : null, acting()) };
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
    const parts = p.split('/').filter(Boolean).slice(2);
    const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
    const body = req.method === 'POST' ? await readJson(req) : {};
    send(res, 200, route(req.method, parts, bearer, body, req.headers['x-jugador'] || null));
  } catch (e) {
    if (!e.status) console.error('contame:', e);
    send(res, e.status || 500, { error: e.status ? e.message : 'Error del servidor' });
  }
  return true;
}

load();
// A game saved with another deck may hold a card that no longer exists.
for (const g of games.values()) if (g.round && !CARD.has(g.round.card)) toLobby(g, 'Cambió el mazo. Empiecen una partida nueva.');

module.exports = { handle, route, games, DECK, CARD };
