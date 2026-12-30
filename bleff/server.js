'use strict';

// Bleff — juego de definiciones inventadas para jugar en familia desde el celular.
//
// Servidor Node sin dependencias:
//   - sirve public/index.html
//   - API JSON para crear salas, unirse y actuar
//   - Server-Sent Events para empujar el estado a cada jugador en tiempo real
//   - persiste las salas en disco (DATA_DIR/rooms.json) para sobrevivir reinicios
//
// La sesión de cada jugador es un token que el navegador guarda en localStorage;
// con él se vuelve a entrar a la sala aunque se cierre la ventana.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const WORDS = require('./words.js');
const dictionary = require('./dictionary.js');
const judge = require('./judge.js');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'rooms.json');
const ROOM_TTL_MS = 36 * 60 * 60 * 1000; // salas sin actividad en 36 h se borran
const MIN_PLAYERS = 3;
const MAX_NAME = 20;
const MAX_TEXT = 240;
const CANDIDATES = 3;
const TOMATOES_PER_GAME = 3;
const HOST_BONUS = 3; // puntos para el host si nadie acierta la definición verdadera
const CORRECT_BONUS = 2; // puntos para quien, inventando, escribe una definición correcta (lo decide el juez)
const JUDGE_WAIT_MS = 8000; // cuánto espera el host, como máximo, a que el juez termine antes de mostrar resultados
const EMOJIS = ['🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔','🐧','🦉','🦄','🐝','🐙','🦀','🐬','🦋','🐢','🦜','🦖','🐳','🐶','🐱','🐭','🦓','🦒','🐘','🦩','🌵','🌻','🍄','🍕','🍩','🍦','🥑','🍓','🍉','🌮','🍋','🥐','⚽','🎸','🎲','🎯','🚀','🌈','⭐','🔥','💎','🎩','👑','🧉','🎃','🎁','🪐','🏆','🎺','🛸'];

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

/** @type {Map<string, Room>} */
const rooms = new Map();
/** conexiones SSE vivas: code -> playerId -> Set<res> */
const conns = new Map();

function now() { return Date.now(); }
function id(n = 8) { return crypto.randomBytes(n).toString('base64url'); }

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sin I ni O para evitar confusiones
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function createRoom(adminName, adminEmoji) {
  const code = newCode();
  const room = {
    code,
    createdAt: now(),
    updatedAt: now(),
    phase: 'lobby',
    adminId: null,
    players: [],
    settings: { cycles: 1 },
    usedWords: [],
    hostOrder: [],
    roundIndex: 0,
    round: null,
    history: [],
  };
  const p = addPlayer(room, adminName, adminEmoji);
  room.adminId = p.id;
  rooms.set(code, room);
  return { room, player: p };
}

function pickEmoji(room, wanted) {
  if (wanted && EMOJIS.includes(wanted)) return wanted;
  const used = new Set(room.players.map((p) => p.emoji));
  const free = EMOJIS.filter((e) => !used.has(e));
  const pool = free.length ? free : EMOJIS;
  return pool[crypto.randomInt(pool.length)];
}

function addPlayer(room, name, emoji) {
  const p = {
    id: id(6),
    token: id(24),
    name,
    emoji: pickEmoji(room, emoji),
    tomatoes: TOMATOES_PER_GAME,
    score: 0,
    joinedAt: now(),
  };
  room.players.push(p);
  // Si hay partida en curso, el nuevo también será host al final del orden.
  if (room.phase !== 'lobby' && room.phase !== 'finished') {
    for (let c = 0; c < room.settings.cycles; c++) room.hostOrder.push(p.id);
  }
  return p;
}

function playerByToken(room, token) {
  return room.players.find((p) => p.token === token) || null;
}
function playerById(room, pid) {
  return room.players.find((p) => p.id === pid) || null;
}

// ---------------------------------------------------------------------------
// Lógica del juego
// ---------------------------------------------------------------------------

class GameError extends Error {
  constructor(msg, status = 400) { super(msg); this.status = status; }
}

function cleanName(raw) {
  const n = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  if (!n) throw new GameError('Falta el nombre.');
  return n;
}

function cleanText(raw, max = MAX_TEXT) {
  const t = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, max);
  if (!t) throw new GameError('El texto está vacío.');
  return t;
}

function pickCandidates(room) {
  const used = new Set(room.usedWords);
  let pool = WORDS.filter((w) => !used.has(w.w));
  if (pool.length < CANDIDATES) { room.usedWords = []; pool = WORDS.slice(); }
  return shuffle(pool).slice(0, CANDIDATES);
}

function startRound(room) {
  const hostId = room.hostOrder[room.roundIndex];
  const host = playerById(room, hostId);
  if (!host) { // el host se fue: saltar
    room.roundIndex++;
    if (room.roundIndex >= room.hostOrder.length) return finish(room);
    return startRound(room);
  }
  room.phase = 'choosing';
  room.round = {
    number: room.roundIndex + 1,
    hostId,
    participants: room.players.filter((p) => p.id !== hostId).map((p) => p.id),
    candidates: pickCandidates(room),
    word: null,
    type: null,
    definition: null,
    submissions: {}, // playerId -> texto
    options: null,   // [{id, text, authorId|null, votes:[]}]
    votes: {},       // playerId -> optionId
    scoring: null,   // resultado de la ronda
  };
}

function finish(room) {
  room.phase = 'finished';
  room.round = null;
}

function buildOptions(room) {
  const r = room.round;
  const opts = [{ id: id(4), text: r.definition, authorId: null, votes: [] }];
  for (const pid of r.participants) {
    if (r.submissions[pid]) opts.push({ id: id(4), text: r.submissions[pid], authorId: pid, votes: [] });
  }
  r.options = shuffle(opts);
  room.phase = 'reading';
}

function scoreRound(room) {
  const r = room.round;
  const delta = {};
  for (const p of room.players) delta[p.id] = 0;
  for (const o of r.options) {
    for (const voter of o.votes) {
      if (o.authorId === null) delta[voter] = (delta[voter] || 0) + 1; // acertó la verdadera
      else delta[o.authorId] = (delta[o.authorId] || 0) + 1;           // engañó a alguien
    }
    if (isCorrect(r, o)) { o.correct = true; delta[o.authorId] = (delta[o.authorId] || 0) + CORRECT_BONUS; } // inventó la correcta
  }
  // Nadie acertó la verdadera (y hubo votos): el host engañó a toda la mesa.
  const real = r.options.find((o) => o.authorId === null);
  const totalVotes = r.options.reduce((n, o) => n + o.votes.length, 0);
  r.hostBonus = real && real.votes.length === 0 && totalVotes > 0 ? HOST_BONUS : 0;
  if (r.hostBonus) delta[r.hostId] = (delta[r.hostId] || 0) + r.hostBonus;
  for (const p of room.players) p.score += delta[p.id] || 0;
  r.scoring = delta;
  room.history.push({
    number: r.number, hostId: r.hostId, word: r.word, type: r.type, definition: r.definition, delta,
  });
  room.phase = 'results';
}

// Juez automático: cada definición enviada se pule (ortografía, puntuación) y se evalúa en segundo
// plano. Antes de pasar a leer, y al revelar, se espera lo que falte (con un tope de tiempo).
const judging = new Map(); // `${code}:${ronda}:${pid}` → promesa
function startJudging(room, pid) {
  const r = room.round, text = r.submissions[pid];
  if (!judge.enabled() || !text) return;
  const key = `${room.code}:${r.number}:${pid}`;
  r.verdicts = r.verdicts || {};
  const p = judge.review(r.word, r.definition, text)
    .then((v) => {
      if (!v || room.round !== r || r.submissions[pid] !== text) return; // la cambió mientras tanto
      const fixed = cleanText(v.text) || text;
      if (fixed !== text) { r.submissions[pid] = fixed; r.originals = r.originals || {}; r.originals[pid] = text; }
      r.verdicts[pid] = { text: fixed, ok: v.ok };
      touch(room); broadcast(room);
    })
    .catch((e) => console.error(`juez (${room.code}, ${r.word}):`, e.message))
    .finally(() => { if (judging.get(key) === p) judging.delete(key); scheduleSave(); });
  judging.set(key, p);
}
function pendingJudgments(room) {
  const r = room.round;
  return r.participants.map((pid) => judging.get(`${room.code}:${r.number}:${pid}`)).filter(Boolean);
}
async function settleJudgments(room) {
  const pending = pendingJudgments(room);
  if (!pending.length) return;
  await Promise.race([Promise.all(pending), new Promise((ok) => setTimeout(ok, JUDGE_WAIT_MS))]);
}
// Ya escribieron todos: se pasa a leer en cuanto el juez termine de pulir (o venza el tope).
function advanceWhenReviewed(room) {
  const r = room.round;
  if (!pendingJudgments(room).length) { buildOptions(room); return; }
  settleJudgments(room).then(() => {
    if (room.round === r && room.phase === 'writing') { buildOptions(room); touch(room); scheduleSave(); broadcast(room); }
  });
}
function isCorrect(r, o) {
  const v = o.authorId !== null && r.verdicts && r.verdicts[o.authorId];
  return !!(v && v.ok === true && v.text === o.text);
}

// A quién se está esperando en cada fase (a quién le cae el tomate).
function hurryTargets(room) {
  const r = room.round;
  switch (room.phase) {
    case 'lobby': return room.players.length >= 3 ? [room.adminId] : [];
    case 'choosing': case 'reading': case 'voted': case 'results': return r ? [r.hostId] : [];
    case 'writing': return r.participants.filter((pid) => !r.submissions[pid]);
    case 'voting': return r.participants.filter((pid) => !r.votes[pid]);
  }
  return [];
}

function maybeAutoAdvance(room) {
  const r = room.round;
  if (!r) return;
  if (room.phase === 'writing') {
    const pending = r.participants.filter((pid) => !r.submissions[pid]);
    if (pending.length === 0 && r.participants.length > 0) advanceWhenReviewed(room);
  } else if (room.phase === 'voting') {
    const pending = r.participants.filter((pid) => !r.votes[pid]);
    if (pending.length === 0 && r.participants.length > 0) room.phase = 'voted';
  }
}

function nextRound(room) {
  room.roundIndex++;
  if (room.roundIndex >= room.hostOrder.length) return finish(room);
  startRound(room);
}

function removePlayer(room, pid) {
  const idx = room.players.findIndex((p) => p.id === pid);
  if (idx < 0) return;
  room.players.splice(idx, 1);
  if (room.adminId === pid) room.adminId = room.players[0] ? room.players[0].id : null;
  // Quitar sus turnos de host pendientes (no los ya jugados).
  for (let i = room.hostOrder.length - 1; i > room.roundIndex; i--) {
    if (room.hostOrder[i] === pid) room.hostOrder.splice(i, 1);
  }
  const r = room.round;
  if (r) {
    if (r.hostId === pid) {
      // Sin host no hay ronda: pasar a la siguiente sin puntuar.
      room.hostOrder.splice(room.roundIndex, 1);
      if (room.roundIndex >= room.hostOrder.length) finish(room); else startRound(room);
    } else {
      r.participants = r.participants.filter((x) => x !== pid);
      delete r.submissions[pid];
      delete r.votes[pid];
      if (r.options) {
        r.options = r.options.filter((o) => o.authorId !== pid);
        for (const o of r.options) o.votes = o.votes.filter((v) => v !== pid);
        for (const [voter, oid] of Object.entries(r.votes)) {
          if (!r.options.some((o) => o.id === oid)) delete r.votes[voter];
        }
      }
      maybeAutoAdvance(room);
    }
  }
  if (room.players.length === 0) rooms.delete(room.code);
}

async function applyAction(room, player, body) {
  const type = body.type;
  const r = room.round;
  const isAdmin = player.id === room.adminId;
  const isHost = !!r && r.hostId === player.id;
  const isParticipant = !!r && r.participants.includes(player.id);
  const needAdmin = () => { if (!isAdmin) throw new GameError('Solo quien administra la sala puede hacer eso.', 403); };
  const needHostOrAdmin = () => { if (!isHost && !isAdmin) throw new GameError('Solo el host de la ronda puede hacer eso.', 403); };
  const needPhase = (...ph) => { if (!ph.includes(room.phase)) throw new GameError('Esa acción no corresponde a este momento del juego.', 409); };

  switch (type) {
    case 'settings': {
      needAdmin(); needPhase('lobby');
      const cycles = Number(body.cycles);
      if (![1, 2, 3].includes(cycles)) throw new GameError('Las vueltas deben ser 1, 2 o 3.');
      room.settings.cycles = cycles;
      break;
    }
    case 'start': {
      needAdmin(); needPhase('lobby', 'finished');
      if (room.players.length < MIN_PLAYERS) throw new GameError(`Hacen falta al menos ${MIN_PLAYERS} jugadores.`);
      for (const p of room.players) { p.score = 0; p.tomatoes = TOMATOES_PER_GAME; p.hit = 0; }
      room.history = [];
      let order = [];
      for (let c = 0; c < room.settings.cycles; c++) order = order.concat(shuffle(room.players.map((p) => p.id)));
      room.hostOrder = order;
      room.roundIndex = 0;
      startRound(room);
      break;
    }
    case 'toLobby': {
      needAdmin();
      room.phase = 'lobby';
      room.round = null;
      room.hostOrder = [];
      room.roundIndex = 0;
      break;
    }
    case 'kick': {
      needAdmin();
      const target = playerById(room, String(body.playerId || ''));
      if (!target) throw new GameError('Ese jugador ya no está.', 404);
      if (target.id === player.id) throw new GameError('Para irte usá «Salir de la sala».');
      removePlayer(room, target.id);
      break;
    }
    case 'leave': {
      removePlayer(room, player.id);
      break;
    }
    case 'hurry': {
      // Tomatazo a quienes están demorando la ronda. Uno cada 5 segundos por jugador.
      const now = Date.now();
      if (!(player.tomatoes > 0)) throw new GameError('Te quedaste sin tomates por esta partida.');
      if (player.lastHurry && now - player.lastHurry < 5000) throw new GameError('Esperá un toque antes de volver a apurar.');
      const targets = hurryTargets(room).filter((pid) => pid !== player.id);
      if (hurryTargets(room).includes(player.id)) throw new GameError('Primero hacé lo tuyo.');
      if (!targets.length) throw new GameError('No hay a quién apurar.');
      player.lastHurry = now;
      player.tomatoes -= 1;
      for (const pid of targets) { const t = playerById(room, pid); if (t) t.hit = (t.hit || 0) + 1; }
      sendEvent(room.code, targets, 'tomato', { from: player.name, emoji: player.emoji });
      break; // el stock cambió: se manda el estado
    }
    case 'emoji': {
      const e = String(body.emoji || '');
      if (!EMOJIS.includes(e)) throw new GameError('Ese emoji no está en la lista.');
      player.emoji = e;
      break;
    }
    case 'reroll': {
      needHostOrAdmin(); needPhase('choosing');
      r.candidates = pickCandidates(room);
      break;
    }
    case 'choose': {
      needHostOrAdmin(); needPhase('choosing');
      if (body.custom) {
        r.word = cleanText(body.custom.word, 40).toLowerCase();
        r.type = cleanText(body.custom.type || '—', 24);
        r.definition = cleanText(body.custom.definition);
      } else {
        const c = r.candidates[Number(body.index)];
        if (!c) throw new GameError('Elegí una palabra de la lista.');
        r.word = c.w; r.type = c.t; r.definition = c.d;
      }
      room.usedWords.push(r.word);
      r.candidates = null;
      room.phase = 'writing';
      break;
    }
    case 'submit': {
      needPhase('writing');
      if (!isParticipant) throw new GameError('En esta ronda no te toca escribir.', 403);
      r.submissions[player.id] = cleanText(body.text);
      startJudging(room, player.id);
      maybeAutoAdvance(room);
      break;
    }
    case 'unsubmit': {
      needPhase('writing');
      delete r.submissions[player.id];
      break;
    }
    case 'closeWriting': {
      needHostOrAdmin(); needPhase('writing');
      if (Object.keys(r.submissions).length === 0) throw new GameError('Todavía nadie escribió una definición.');
      await settleJudgments(room);
      buildOptions(room);
      break;
    }
    case 'openVoting': {
      needHostOrAdmin(); needPhase('reading');
      room.phase = 'voting';
      break;
    }
    case 'vote': {
      needPhase('voting');
      if (!isParticipant) throw new GameError('En esta ronda no te toca votar.', 403);
      const opt = r.options.find((o) => o.id === body.optionId);
      if (!opt) throw new GameError('Esa opción no existe.');
      if (opt.authorId === player.id) throw new GameError('No podés votar tu propia definición.');
      for (const o of r.options) o.votes = o.votes.filter((v) => v !== player.id);
      opt.votes.push(player.id);
      r.votes[player.id] = opt.id;
      maybeAutoAdvance(room);
      break;
    }
    case 'closeVoting': {
      needHostOrAdmin(); needPhase('voting');
      room.phase = 'voted';
      break;
    }
    case 'reveal': {
      needHostOrAdmin(); needPhase('voted');
      await settleJudgments(room);
      scoreRound(room);
      break;
    }
    case 'next': {
      needHostOrAdmin(); needPhase('results');
      nextRound(room);
      break;
    }
    case 'skipRound': {
      needAdmin(); needPhase('choosing', 'writing', 'reading', 'voting', 'voted');
      nextRound(room);
      break;
    }
    default:
      throw new GameError('Acción desconocida.');
  }
}

// ---------------------------------------------------------------------------
// Vista personalizada por jugador (lo que cada celular puede saber)
// ---------------------------------------------------------------------------

function viewFor(room, me) {
  const r = room.round;
  const isHost = !!r && r.hostId === me.id;
  const isAdmin = room.adminId === me.id;
  const online = conns.get(room.code) || new Map();

  const players = room.players.map((p) => ({
    id: p.id,
    name: p.name,
    emoji: p.emoji,
    score: p.score,
    hit: p.hit || 0,
    online: (online.get(p.id) || new Set()).size > 0,
    isAdmin: p.id === room.adminId,
    isHost: !!r && r.hostId === p.id,
    participant: !!r && r.participants.includes(p.id),
    submitted: !!r && !!r.submissions[p.id],
    voted: !!r && !!r.votes[p.id],
  }));

  const view = {
    code: room.code,
    phase: room.phase,
    settings: room.settings,
    me: { id: me.id, name: me.name, emoji: me.emoji, tomatoes: me.tomatoes, isAdmin, isHost, participant: !!r && r.participants.includes(me.id) },
    players,
    totalRounds: room.hostOrder.length,
    roundNumber: r ? r.number : room.hostOrder.length,
    round: null,
    history: room.history.map((h) => ({ number: h.number, word: h.word, hostName: nameOf(room, h.hostId) })),
  };

  if (r) {
    const rv = { hostId: r.hostId, hostName: nameOf(room, r.hostId), participants: r.participants.length };
    const showDefinition = isHost || room.phase === 'results';
    if (room.phase === 'choosing') {
      if (isHost) rv.candidates = r.candidates;
    } else {
      rv.word = r.word;
      rv.type = r.type;
      if (showDefinition) rv.definition = r.definition;
    }
    if (room.phase === 'writing') {
      rv.mySubmission = r.submissions[me.id] || null;
      rv.pending = r.participants.filter((pid) => !r.submissions[pid]).map((pid) => nameOf(room, pid));
    }
    if ((room.phase === 'reading' && isHost) || room.phase === 'voting') {
      rv.options = r.options.map((o) => {
        const v = { id: o.id, text: o.text, mine: o.authorId === me.id };
        if (isHost) v.isReal = o.authorId === null;
        return v;
      });
    }
    if (room.phase === 'voting' || room.phase === 'voted') {
      rv.myVote = r.votes[me.id] || null;
      rv.pending = r.participants.filter((pid) => !r.votes[pid]).map((pid) => nameOf(room, pid));
    }
    if (room.phase === 'results') {
      rv.options = r.options.map((o) => ({
        id: o.id,
        text: o.text,
        isReal: o.authorId === null,
        authorName: o.authorId === null ? null : nameOf(room, o.authorId),
        mine: o.authorId === me.id,
        voters: o.votes.map((v) => nameOf(room, v)),
        points: o.votes.length,
        correct: !!o.correct,
      }));
      rv.delta = r.scoring;
      rv.hostBonus = r.hostBonus || 0;
      rv.myVote = r.votes[me.id] || null;
    }
    view.round = rv;
  }
  return view;
}

function nameOf(room, pid) {
  const p = playerById(room, pid);
  return p ? p.name : '(se fue)';
}

// ---------------------------------------------------------------------------
// SSE
// ---------------------------------------------------------------------------

function addConn(code, pid, res) {
  if (!conns.has(code)) conns.set(code, new Map());
  const m = conns.get(code);
  if (!m.has(pid)) m.set(pid, new Set());
  m.get(pid).add(res);
}
function dropConn(code, pid, res) {
  const m = conns.get(code);
  if (!m) return;
  const s = m.get(pid);
  if (s) { s.delete(res); if (s.size === 0) m.delete(pid); }
  if (m.size === 0) conns.delete(code);
}

function sendState(res, room, player) {
  res.write(`event: state\ndata: ${JSON.stringify(viewFor(room, player))}\n\n`);
}

function sendEvent(code, pids, name, data) {
  const m = conns.get(code);
  if (!m) return;
  for (const pid of pids) for (const res of m.get(pid) || []) res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(room) {
  const m = conns.get(room.code);
  if (!m) return;
  for (const [pid, set] of m) {
    const p = playerById(room, pid);
    for (const res of set) {
      if (!p) { res.write('event: gone\ndata: {}\n\n'); res.end(); continue; }
      sendState(res, room, p);
    }
  }
}

function broadcastGone(code) {
  const m = conns.get(code);
  if (!m) return;
  for (const set of m.values()) for (const res of set) { res.write('event: gone\ndata: {}\n\n'); res.end(); }
  conns.delete(code);
}

setInterval(() => {
  for (const m of conns.values()) for (const set of m.values()) for (const res of set) res.write(': ping\n\n');
}, 25000).unref();

// ---------------------------------------------------------------------------
// Persistencia
// ---------------------------------------------------------------------------

let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; save(); }, 250);
}
function save() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify([...rooms.values()]));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    console.error('No se pudo guardar el estado:', e.message);
  }
}
function load() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const arr = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    for (const room of arr) {
      if (!room || !room.code) continue;
      for (const p of room.players) { if (!p.emoji) p.emoji = pickEmoji(room); if (typeof p.tomatoes !== 'number') p.tomatoes = TOMATOES_PER_GAME; }
      rooms.set(room.code, room);
    }
    console.log(`Restauradas ${rooms.size} salas desde ${DATA_FILE}`);
  } catch (e) {
    console.error('No se pudo leer el estado guardado:', e.message);
  }
}
function prune() {
  const cutoff = now() - ROOM_TTL_MS;
  for (const [code, room] of rooms) {
    if (room.updatedAt < cutoff) { rooms.delete(code); broadcastGone(code); }
  }
}
setInterval(() => { prune(); scheduleSave(); }, 60 * 60 * 1000).unref();

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

const INDEX = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
// Estilo compartido con los otros juegos; la fuente es ../estilo (ver estilo/README.md).
const ASSETS = {
  '/figurita.css': { type: 'text/css; charset=utf-8', body: fs.readFileSync(path.join(__dirname, 'public', 'figurita.css')) },
  '/figurita.js': { type: 'text/javascript; charset=utf-8', body: fs.readFileSync(path.join(__dirname, 'public', 'figurita.js')) },
};

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 16384) { reject(new GameError('Pedido demasiado grande.', 413)); req.destroy(); } });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(new GameError('JSON inválido.')); }
    });
    req.on('error', reject);
  });
}

function getRoom(code) {
  const room = rooms.get(String(code || '').toUpperCase());
  if (!room) throw new GameError('Esa sala no existe o ya se cerró.', 404);
  return room;
}
function getPlayer(room, token) {
  const p = playerByToken(room, String(token || ''));
  if (!p) throw new GameError('Tu sesión en esta sala ya no es válida.', 403);
  return p;
}
function touch(room) { room.updatedAt = now(); }

async function handle(req, res) {
  const u = new URL(req.url, 'http://x');
  const parts = u.pathname.split('/').filter(Boolean);

  if (u.pathname === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }

  if (parts[0] !== 'api') {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    const asset = Object.hasOwn(ASSETS, u.pathname) ? ASSETS[u.pathname] : { type: 'text/html; charset=utf-8', body: INDEX };
    res.writeHead(200, {
      'Content-Type': asset.type,
      'Content-Length': asset.body.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.end(req.method === 'HEAD' ? undefined : asset.body);
  }

  // GET /api/emojis -> lista de emojis disponibles
  if (parts.length === 2 && parts[1] === 'emojis' && req.method === 'GET') return json(res, 200, { emojis: EMOJIS });

  // GET /api/define?w=palabra  -> definición del diccionario local
  if (parts.length === 2 && parts[1] === 'define' && req.method === 'GET') {
    const q = String(u.searchParams.get('w') || '').slice(0, 60);
    if (!q.trim()) throw new GameError('Falta la palabra.');
    const hit = dictionary.lookup(q);
    if (!hit) return json(res, 404, { error: 'No encontré esa palabra en el diccionario.', query: q });
    return json(res, 200, { query: q, ...hit });
  }

  // POST /api/rooms  {name}
  if (parts.length === 2 && parts[1] === 'rooms' && req.method === 'POST') {
    const body = await readBody(req);
    const { room, player } = createRoom(cleanName(body.name), body.emoji);
    scheduleSave();
    return json(res, 201, { code: room.code, token: player.token, playerId: player.id });
  }

  if (parts[1] !== 'rooms' || !parts[2]) throw new GameError('Ruta desconocida.', 404);
  const room = getRoom(parts[2]);
  const sub = parts[3];

  // POST /api/rooms/:code/join  {name, token?}
  if (sub === 'join' && req.method === 'POST') {
    const body = await readBody(req);
    let player = body.token ? playerByToken(room, String(body.token)) : null;
    if (!player) {
      const name = cleanName(body.name);
      if (room.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
        throw new GameError('Ya hay alguien con ese nombre en la sala. Probá con otro.');
      }
      player = addPlayer(room, name, body.emoji);
      touch(room); scheduleSave(); broadcast(room);
    }
    return json(res, 200, { code: room.code, token: player.token, playerId: player.id });
  }

  // GET /api/rooms/:code/state?token=
  if (sub === 'state' && req.method === 'GET') {
    const player = getPlayer(room, u.searchParams.get('token'));
    return json(res, 200, viewFor(room, player));
  }

  // GET /api/rooms/:code/events?token=   (SSE)
  if (sub === 'events' && req.method === 'GET') {
    const player = getPlayer(room, u.searchParams.get('token'));
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    addConn(room.code, player.id, res);
    sendState(res, room, player);
    broadcast(room); // los demás ven que se conectó
    req.on('close', () => {
      dropConn(room.code, player.id, res);
      const still = rooms.get(room.code);
      if (still) broadcast(still);
    });
    return;
  }

  // POST /api/rooms/:code/action  {token, type, ...}
  if (sub === 'action' && req.method === 'POST') {
    const body = await readBody(req);
    const player = getPlayer(room, body.token);
    await applyAction(room, player, body);
    touch(room);
    scheduleSave();
    if (rooms.has(room.code)) broadcast(room); else broadcastGone(room.code);
    const stillThere = playerById(room, player.id);
    return json(res, 200, stillThere ? viewFor(room, player) : { left: true });
  }

  throw new GameError('Ruta desconocida.', 404);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    const status = e instanceof GameError ? e.status : 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) json(res, status, { error: e instanceof GameError ? e.message : 'Error interno.' });
    else res.end();
  });
});

load();
prune();
dictionary.load();
server.listen(PORT, () => console.log(`Bleff escuchando en :${PORT}`));

function shutdown() {
  save();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
