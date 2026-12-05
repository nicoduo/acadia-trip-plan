'use strict';

// ¿Quién conoce mejor a Pancho? — servidor del juego.
// Cero dependencias: http + fs + crypto. Estado en memoria, persistido en JSON
// (atómico) en DATA_DIR. Tiempo real por Server-Sent Events con fallback a polling.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const HOST_KEY = process.env.HOST_KEY || 'pancho-host';
const GROOM_NAME = process.env.GROOM_NAME || 'Pancho';
const PUBLIC_DIR = path.join(__dirname, 'public');

const MAX_QUESTIONS_PER_PLAYER = 2;
const POINTS_PER_HIT = 10;
const MAX_NAME = 24;
const MAX_TEXT = 200;
const PIN_RE = /^\d{4}$/;

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

function freshState() {
  return {
    version: 1,
    phase: 'lobby', // lobby | proposing | playing | finished
    players: {}, // id -> player
    questions: [], // {id, text, authorId|null, createdAt}
    order: [], // ids de preguntas en el orden de juego
    round: null, // {index, status: answering|judging|reveal, openedAt, closedAt}
    rounds: {}, // questionId -> {answers: {playerId: text}, chosen: [normalizedKey], judgedAt}
    settings: {
      maxQuestionsPerPlayer: MAX_QUESTIONS_PER_PLAYER,
      pointsPerHit: POINTS_PER_HIT,
      groomName: GROOM_NAME,
    },
    createdAt: Date.now(),
  };
}

let state = loadState();

function loadState() {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.players) {
      const base = freshState();
      const merged = Object.assign(base, parsed);
      merged.settings = Object.assign(base.settings, parsed.settings || {}, { groomName: GROOM_NAME });
      console.log(`Estado cargado de ${STATE_FILE} (v${merged.version}, fase ${merged.phase})`);
      return merged;
    }
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('No se pudo leer el estado, arrancando limpio:', err.message);
  }
  return freshState();
}

let saveTimer = null;
let saving = false;
let saveAgain = false;

function persist() {
  if (saveTimer) return;
  saveTimer = setTimeout(doSave, 40);
}

function doSave() {
  saveTimer = null;
  if (saving) {
    saveAgain = true;
    return;
  }
  saving = true;
  const tmp = STATE_FILE + '.tmp';
  const json = JSON.stringify(state);
  fs.mkdir(DATA_DIR, { recursive: true }, (mkErr) => {
    if (mkErr) {
      saving = false;
      return console.error('mkdir falló:', mkErr.message);
    }
    fs.writeFile(tmp, json, (wErr) => {
      if (wErr) {
        saving = false;
        return console.error('Guardar falló:', wErr.message);
      }
      fs.rename(tmp, STATE_FILE, (rErr) => {
        saving = false;
        if (rErr) console.error('rename falló:', rErr.message);
        if (saveAgain) {
          saveAgain = false;
          doSave();
        }
      });
    });
  });
}

function commit() {
  state.version += 1;
  persist();
  broadcast();
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

const id = (n = 10) => crypto.randomBytes(n).toString('base64url');
const hashPin = (pin, salt) => crypto.createHash('sha256').update(`${salt}:${pin}`).digest('hex');

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanText(text, max) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const pancho = () => Object.values(state.players).find((p) => p.isPancho) || null;
const contestants = () => Object.values(state.players).filter((p) => !p.isPancho && p.active);
const currentQuestion = () => (state.round ? state.questions.find((q) => q.id === state.order[state.round.index]) : null);

function scores() {
  const totals = {};
  for (const p of Object.values(state.players)) totals[p.id] = 0;
  for (const qid of state.order) {
    const r = state.rounds[qid];
    if (!r || !r.chosen || !r.judgedAt) continue;
    const chosen = new Set(r.chosen);
    for (const [pid, text] of Object.entries(r.answers)) {
      if (chosen.has(normalize(text)) && totals[pid] !== undefined) totals[pid] += state.settings.pointsPerHit;
    }
  }
  return totals;
}

function groupedAnswers(round) {
  const groups = new Map();
  for (const [pid, text] of Object.entries(round.answers)) {
    const key = normalize(text);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, { key, text, playerIds: [] });
    groups.get(key).playerIds.push(pid);
  }
  // Orden estable y "anónimo": por clave, para que no delate el orden de llegada.
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key, 'es'));
}

// ---------------------------------------------------------------------------
// Vista por rol: cada cliente ve solo lo que le corresponde en cada fase.
// ---------------------------------------------------------------------------

function buildView(viewer, isHost) {
  const me = viewer ? state.players[viewer.id] : null;
  const amPancho = !!(me && me.isPancho);
  const totals = scores();
  const players = Object.values(state.players)
    .map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      isPancho: !!p.isPancho,
      active: p.active !== false,
      score: totals[p.id] || 0,
      questionCount: state.questions.filter((q) => q.authorId === p.id).length,
      lastSeen: p.lastSeen || 0,
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'));

  const view = {
    version: state.version,
    phase: state.phase,
    settings: state.settings,
    me: me
      ? { id: me.id, name: me.name, avatar: me.avatar, isPancho: amPancho, active: me.active !== false, score: totals[me.id] || 0 }
      : null,
    isHost: !!isHost,
    players,
    questionTotal: state.questions.length,
    myQuestions: me ? state.questions.filter((q) => q.authorId === me.id).map(publicQuestion) : [],
    questions: isHost ? state.questions.map(publicQuestion) : undefined,
    round: null,
    history: [],
  };

  if (state.phase === 'playing' || state.phase === 'finished') {
    view.orderTotal = state.order.length;
  }

  if (state.phase === 'playing' && state.round) {
    const q = currentQuestion();
    const r = state.rounds[q.id] || { answers: {}, chosen: null };
    const answeredIds = Object.keys(r.answers);
    const waitingFor = contestants().filter((p) => !r.answers[p.id]).map((p) => p.id);
    const round = {
      index: state.round.index,
      total: state.order.length,
      status: state.round.status,
      question: publicQuestion(q),
      answeredIds,
      waitingFor,
      myAnswer: me ? r.answers[me.id] || null : null,
    };
    if (state.round.status === 'judging') {
      round.options = groupedAnswers(r).map((g) => ({ key: g.key, text: g.text, count: g.playerIds.length }));
    }
    if (state.round.status === 'reveal') {
      const chosen = new Set(r.chosen || []);
      round.chosen = r.chosen || [];
      round.results = groupedAnswers(r).map((g) => ({
        key: g.key,
        text: g.text,
        correct: chosen.has(g.key),
        players: g.playerIds.map((pid) => playerStub(pid)),
      }));
    }
    view.round = round;
  }

  // Historial (preguntas ya juzgadas), visible para todos.
  for (let i = 0; i < state.order.length; i++) {
    const qid = state.order[i];
    const r = state.rounds[qid];
    if (!r || !r.judgedAt) continue;
    if (state.phase === 'playing' && state.round && i === state.round.index && state.round.status !== 'reveal') continue;
    const q = state.questions.find((x) => x.id === qid);
    if (!q) continue;
    const chosen = new Set(r.chosen);
    view.history.push({
      index: i,
      question: publicQuestion(q),
      correct: groupedAnswers(r)
        .filter((g) => chosen.has(g.key))
        .map((g) => ({ text: g.text, players: g.playerIds.map(playerStub) })),
    });
  }

  return view;
}

function publicQuestion(q) {
  const author = q.authorId ? state.players[q.authorId] : null;
  return {
    id: q.id,
    text: q.text,
    authorId: q.authorId,
    authorName: author ? author.name : null,
    base: !q.authorId,
  };
}

function playerStub(pid) {
  const p = state.players[pid];
  return p ? { id: p.id, name: p.name, avatar: p.avatar } : { id: pid, name: '¿?', avatar: '👤' };
}

// ---------------------------------------------------------------------------
// Acciones
// ---------------------------------------------------------------------------

function requirePlayer(viewer) {
  if (!viewer) throw new HttpError(401, 'Necesitás un perfil para hacer eso.');
  return viewer;
}

function requireHost(isHost) {
  if (!isHost) throw new HttpError(403, 'Solo el anfitrión puede hacer eso.');
}

function requirePancho(viewer) {
  const p = requirePlayer(viewer);
  if (!p.isPancho) throw new HttpError(403, `Solo ${state.settings.groomName} puede hacer eso.`);
  return p;
}

function requirePanchoOrHost(viewer, isHost) {
  if (isHost) return;
  requirePancho(viewer);
}

const actions = {
  // --- Perfiles -----------------------------------------------------------
  join(body) {
    const name = cleanText(body.name, MAX_NAME);
    const avatar = cleanText(body.avatar, 8) || '🙂';
    const pin = String(body.pin || '');
    if (name.length < 2) throw new HttpError(400, 'El nombre necesita al menos 2 letras.');
    if (!PIN_RE.test(pin)) throw new HttpError(400, 'El PIN son 4 números.');
    const taken = Object.values(state.players).find((p) => normalize(p.name) === normalize(name));
    if (taken) throw new HttpError(409, 'Ese nombre ya está en uso. Si sos vos, entrá con "Ya tengo perfil".');
    const salt = id(8);
    const player = {
      id: id(8),
      secret: id(24),
      name,
      avatar,
      pinSalt: salt,
      pinHash: hashPin(pin, salt),
      isPancho: false,
      active: true,
      createdAt: Date.now(),
      lastSeen: Date.now(),
    };
    state.players[player.id] = player;
    commit();
    return { token: `${player.id}.${player.secret}` };
  },

  reclaim(body) {
    const name = cleanText(body.name, MAX_NAME);
    const pin = String(body.pin || '');
    const player = Object.values(state.players).find((p) => normalize(p.name) === normalize(name));
    if (!player || !safeEqual(player.pinHash, hashPin(pin, player.pinSalt))) {
      throw new HttpError(403, 'Nombre o PIN incorrectos.');
    }
    player.lastSeen = Date.now();
    commit();
    return { token: `${player.id}.${player.secret}` };
  },

  updateProfile(body, viewer) {
    const me = requirePlayer(viewer);
    const name = cleanText(body.name, MAX_NAME);
    const avatar = cleanText(body.avatar, 8);
    if (name && name.length >= 2) {
      const taken = Object.values(state.players).find((p) => p.id !== me.id && normalize(p.name) === normalize(name));
      if (taken) throw new HttpError(409, 'Ese nombre ya está en uso.');
      me.name = name;
    }
    if (avatar) me.avatar = avatar;
    commit();
    return {};
  },

  // --- Preguntas ----------------------------------------------------------
  addQuestion(body, viewer, isHost) {
    const text = cleanText(body.text, MAX_TEXT);
    if (text.length < 5) throw new HttpError(400, 'La pregunta es muy corta.');
    let authorId = null;
    if (body.asHost) {
      requireHost(isHost);
    } else {
      const me = requirePlayer(viewer);
      if (me.isPancho) throw new HttpError(403, `${state.settings.groomName} no propone preguntas, las responde.`);
      if (state.phase !== 'proposing') throw new HttpError(409, 'Ahora no se pueden proponer preguntas.');
      const mine = state.questions.filter((q) => q.authorId === me.id).length;
      if (mine >= state.settings.maxQuestionsPerPlayer) {
        throw new HttpError(409, `Ya propusiste ${state.settings.maxQuestionsPerPlayer} preguntas.`);
      }
      authorId = me.id;
    }
    if (state.phase === 'finished') throw new HttpError(409, 'El juego ya terminó.');
    const q = { id: id(8), text, authorId, createdAt: Date.now() };
    state.questions.push(q);
    if (state.phase === 'playing') state.order.push(q.id);
    commit();
    return { id: q.id };
  },

  editQuestion(body, viewer, isHost) {
    const q = state.questions.find((x) => x.id === body.id);
    if (!q) throw new HttpError(404, 'Pregunta no encontrada.');
    const mineUnplayed = viewer && q.authorId === viewer.id && state.phase === 'proposing';
    if (!isHost && !mineUnplayed) throw new HttpError(403, 'No podés editar esa pregunta.');
    if (state.rounds[q.id] && Object.keys(state.rounds[q.id].answers).length) {
      throw new HttpError(409, 'Esa pregunta ya se jugó.');
    }
    const text = cleanText(body.text, MAX_TEXT);
    if (text.length < 5) throw new HttpError(400, 'La pregunta es muy corta.');
    q.text = text;
    commit();
    return {};
  },

  deleteQuestion(body, viewer, isHost) {
    const idx = state.questions.findIndex((x) => x.id === body.id);
    if (idx < 0) throw new HttpError(404, 'Pregunta no encontrada.');
    const q = state.questions[idx];
    const mineUnplayed = viewer && q.authorId === viewer.id && state.phase === 'proposing';
    if (!isHost && !mineUnplayed) throw new HttpError(403, 'No podés borrar esa pregunta.');
    if (state.round && state.order[state.round.index] === q.id) {
      throw new HttpError(409, 'Esa pregunta está en juego ahora. Usá "Saltar pregunta".');
    }
    if (state.rounds[q.id] && state.rounds[q.id].judgedAt) throw new HttpError(409, 'Esa pregunta ya se jugó.');
    state.questions.splice(idx, 1);
    const oi = state.order.indexOf(q.id);
    if (oi >= 0) {
      state.order.splice(oi, 1);
      if (state.round && oi < state.round.index) state.round.index -= 1;
    }
    delete state.rounds[q.id];
    commit();
    return {};
  },

  moveQuestion(body, viewer, isHost) {
    requireHost(isHost);
    const list = state.phase === 'playing' ? state.order : state.questions.map((q) => q.id);
    const from = list.indexOf(body.id);
    if (from < 0) throw new HttpError(404, 'Pregunta no encontrada.');
    const to = from + (body.dir === 'up' ? -1 : 1);
    if (to < 0 || to >= list.length) return {};
    if (state.phase === 'playing') {
      if (from <= state.round.index || to <= state.round.index) throw new HttpError(409, 'Solo se reordenan preguntas pendientes.');
      [state.order[from], state.order[to]] = [state.order[to], state.order[from]];
    } else {
      [state.questions[from], state.questions[to]] = [state.questions[to], state.questions[from]];
    }
    commit();
    return {};
  },

  // --- Administración -----------------------------------------------------
  setPancho(body, viewer, isHost) {
    requireHost(isHost);
    for (const p of Object.values(state.players)) p.isPancho = p.id === body.playerId;
    commit();
    return {};
  },

  setActive(body, viewer, isHost) {
    requireHost(isHost);
    const p = state.players[body.playerId];
    if (!p) throw new HttpError(404, 'Jugador no encontrado.');
    p.active = !!body.active;
    commit();
    maybeCloseAnswers();
    return {};
  },

  removePlayer(body, viewer, isHost) {
    requireHost(isHost);
    const p = state.players[body.playerId];
    if (!p) throw new HttpError(404, 'Jugador no encontrado.');
    delete state.players[p.id];
    for (const q of state.questions) if (q.authorId === p.id) q.authorId = null;
    for (const r of Object.values(state.rounds)) delete r.answers[p.id];
    commit();
    maybeCloseAnswers();
    return {};
  },

  setPhase(body, viewer, isHost) {
    requireHost(isHost);
    const to = body.phase;
    if (to === 'lobby' || to === 'proposing') {
      if (state.phase === 'playing' || state.phase === 'finished') {
        throw new HttpError(409, 'Para volver atrás usá "Reiniciar partida".');
      }
      state.phase = to;
    } else if (to === 'playing') {
      if (!state.questions.length) throw new HttpError(409, 'No hay preguntas todavía.');
      if (!pancho()) throw new HttpError(409, `Primero elegí quién es ${state.settings.groomName}.`);
      const base = state.questions.filter((q) => !q.authorId).map((q) => q.id);
      const fromPlayers = shuffle(state.questions.filter((q) => q.authorId).map((q) => q.id));
      state.order = base.concat(fromPlayers);
      state.rounds = {};
      state.phase = 'playing';
      state.round = { index: 0, status: 'answering', openedAt: Date.now(), closedAt: null };
    } else if (to === 'finished') {
      state.phase = 'finished';
      state.round = null;
    } else {
      throw new HttpError(400, 'Fase desconocida.');
    }
    commit();
    return {};
  },

  restart(body, viewer, isHost) {
    requireHost(isHost);
    state.phase = 'proposing';
    state.round = null;
    state.rounds = {};
    state.order = [];
    commit();
    return {};
  },

  wipe(body, viewer, isHost) {
    requireHost(isHost);
    if (body.confirm !== 'BORRAR') throw new HttpError(400, 'Falta la confirmación.');
    const keep = freshState();
    keep.version = state.version;
    state = keep;
    commit();
    return {};
  },

  // --- Juego --------------------------------------------------------------
  answer(body, viewer) {
    const me = requirePlayer(viewer);
    if (me.isPancho) throw new HttpError(403, `${state.settings.groomName} no responde, elige.`);
    if (state.phase !== 'playing' || !state.round || state.round.status !== 'answering') {
      throw new HttpError(409, 'Ahora no se puede responder.');
    }
    const text = cleanText(body.text, MAX_TEXT);
    if (!normalize(text)) throw new HttpError(400, 'Escribí una respuesta.');
    const q = currentQuestion();
    const r = (state.rounds[q.id] = state.rounds[q.id] || { answers: {}, chosen: null, judgedAt: null });
    r.answers[me.id] = text;
    if (me.active === false) me.active = true;
    commit();
    maybeCloseAnswers();
    return {};
  },

  closeAnswers(body, viewer, isHost) {
    requirePanchoOrHost(viewer, isHost);
    if (state.phase !== 'playing' || !state.round || state.round.status !== 'answering') {
      throw new HttpError(409, 'No hay respuestas abiertas.');
    }
    closeAnswers();
    return {};
  },

  reopenAnswers(body, viewer, isHost) {
    requirePanchoOrHost(viewer, isHost);
    if (state.phase !== 'playing' || !state.round || state.round.status !== 'judging') {
      throw new HttpError(409, 'No se puede reabrir ahora.');
    }
    state.round.status = 'answering';
    state.round.closedAt = null;
    commit();
    return {};
  },

  judge(body, viewer, isHost) {
    requirePanchoOrHost(viewer, isHost);
    if (state.phase !== 'playing' || !state.round || state.round.status !== 'judging') {
      throw new HttpError(409, 'Todavía no es momento de elegir.');
    }
    const q = currentQuestion();
    const r = (state.rounds[q.id] = state.rounds[q.id] || { answers: {}, chosen: null, judgedAt: null });
    const valid = new Set(groupedAnswers(r).map((g) => g.key));
    const chosen = Array.isArray(body.keys) ? body.keys.filter((k) => valid.has(k)) : [];
    r.chosen = [...new Set(chosen)];
    r.judgedAt = Date.now();
    state.round.status = 'reveal';
    commit();
    return {};
  },

  next(body, viewer, isHost) {
    requirePanchoOrHost(viewer, isHost);
    if (state.phase !== 'playing' || !state.round) throw new HttpError(409, 'No hay partida en curso.');
    if (state.round.status !== 'reveal' && !isHost) throw new HttpError(409, 'Primero hay que elegir la respuesta.');
    advance();
    return {};
  },

  skip(body, viewer, isHost) {
    requireHost(isHost);
    if (state.phase !== 'playing' || !state.round) throw new HttpError(409, 'No hay partida en curso.');
    const q = currentQuestion();
    delete state.rounds[q.id];
    state.order.splice(state.round.index, 1);
    if (state.round.index >= state.order.length) {
      state.phase = 'finished';
      state.round = null;
    } else {
      state.round = { index: state.round.index, status: 'answering', openedAt: Date.now(), closedAt: null };
    }
    commit();
    return {};
  },
};

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function maybeCloseAnswers() {
  if (state.phase !== 'playing' || !state.round || state.round.status !== 'answering') return;
  const q = currentQuestion();
  const r = state.rounds[q.id];
  if (!r) return;
  const pending = contestants().filter((p) => !r.answers[p.id]);
  if (pending.length === 0 && Object.keys(r.answers).length > 0) closeAnswers();
}

function closeAnswers() {
  const q = currentQuestion();
  state.rounds[q.id] = state.rounds[q.id] || { answers: {}, chosen: null, judgedAt: null };
  state.round.status = 'judging';
  state.round.closedAt = Date.now();
  commit();
}

function advance() {
  const nextIndex = state.round.index + 1;
  if (nextIndex >= state.order.length) {
    state.phase = 'finished';
    state.round = null;
  } else {
    state.round = { index: nextIndex, status: 'answering', openedAt: Date.now(), closedAt: null };
  }
  commit();
}

// ---------------------------------------------------------------------------
// SSE
// ---------------------------------------------------------------------------

const sseClients = new Set();

function broadcast() {
  const payload = `event: tick\ndata: ${state.version}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch (_) {
      sseClients.delete(res);
    }
  }
}

setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': ping\n\n');
    } catch (_) {
      sseClients.delete(res);
    }
  }
}, 20000).unref();

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
};

const staticCache = new Map();
function loadStatic(name) {
  if (process.env.NODE_ENV === 'production' && staticCache.has(name)) return staticCache.get(name);
  const file = path.join(PUBLIC_DIR, name);
  if (!file.startsWith(PUBLIC_DIR)) return null;
  let body;
  try {
    body = fs.readFileSync(file);
  } catch (_) {
    return null;
  }
  const entry = {
    body,
    gz: zlib.gzipSync(body, { level: 6 }),
    etag: '"' + crypto.createHash('sha1').update(body).digest('hex').slice(0, 16) + '"',
    type: MIME[path.extname(name)] || 'application/octet-stream',
  };
  staticCache.set(name, entry);
  return entry;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 64 * 1024) {
        reject(new HttpError(413, 'Demasiado grande.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (_) {
        reject(new HttpError(400, 'JSON inválido.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function identify(req, url) {
  const tokenHeader = req.headers['x-player-token'] || url.searchParams.get('token') || '';
  let viewer = null;
  const dot = tokenHeader.indexOf('.');
  if (dot > 0) {
    const pid = tokenHeader.slice(0, dot);
    const secret = tokenHeader.slice(dot + 1);
    const p = state.players[pid];
    if (p && safeEqual(p.secret, secret)) {
      viewer = p;
      p.lastSeen = Date.now();
    }
  }
  const hostKey = req.headers['x-host-key'] || url.searchParams.get('hostKey') || '';
  const isHost = !!hostKey && safeEqual(hostKey, HOST_KEY);
  return { viewer, isHost };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://local');
  const p = url.pathname;

  try {
    if (p === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }

    if (p === '/api/events') {
      const { viewer } = identify(req, url);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`retry: 3000\nevent: tick\ndata: ${state.version}\n\n`);
      sseClients.add(res);
      if (viewer) viewer.lastSeen = Date.now();
      req.on('close', () => sseClients.delete(res));
      return;
    }

    if (p === '/api/state') {
      const { viewer, isHost } = identify(req, url);
      return sendJson(res, 200, buildView(viewer, isHost));
    }

    if (p.startsWith('/api/')) {
      if (req.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
      const name = p.slice(5);
      const action = Object.prototype.hasOwnProperty.call(actions, name) ? actions[name] : null;
      if (!action) throw new HttpError(404, 'Acción desconocida.');
      const body = await readBody(req);
      const { viewer, isHost } = identify(req, url);
      const result = action(body, viewer, isHost) || {};
      result.ok = true;
      result.view = buildView(result.token ? tokenPlayer(result.token) : viewer, isHost);
      return sendJson(res, 200, result);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }

    // Estáticos. Cualquier ruta desconocida sirve la app (una sola página).
    let name = p === '/' ? 'index.html' : p.slice(1);
    let entry = loadStatic(name);
    if (!entry) {
      name = 'index.html';
      entry = loadStatic(name);
    }
    if (!entry) throw new HttpError(404, 'No encontrado.');

    if (req.headers['if-none-match'] === entry.etag) {
      res.writeHead(304);
      return res.end();
    }
    const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const body = gz ? entry.gz : entry.body;
    const headers = {
      'Content-Type': entry.type,
      'Content-Length': body.length,
      'Cache-Control': name === 'index.html' ? 'no-cache' : 'public, max-age=300',
      ETag: entry.etag,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    };
    if (gz) headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    return res.end(body);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    return sendJson(res, status, { ok: false, error: err.message || 'Error' });
  }
});

function tokenPlayer(token) {
  const pid = token.split('.')[0];
  return state.players[pid] || null;
}

server.listen(PORT, () => {
  console.log(`Trivia de ${GROOM_NAME} escuchando en :${PORT} — datos en ${DATA_DIR}`);
  if (HOST_KEY === 'pancho-host') console.log('HOST_KEY por defecto ("pancho-host"). Definí HOST_KEY en producción.');
});

function shutdown() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(state));
    fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch (err) {
    console.error('No se pudo guardar al cerrar:', err.message);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

module.exports = { server, actions, buildView, normalize };
