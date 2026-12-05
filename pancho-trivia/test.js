'use strict';
// Prueba de punta a punta contra el servidor real: perfiles, preguntas, ronda completa, puntos, persistencia.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pancho-'));
const PORT = 3900 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const HOST_KEY = 'test-host';

function startServer() {
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR, HOST_KEY },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Promise((resolve) => {
    child.stdout.on('data', (d) => {
      if (String(d).includes('escuchando')) resolve(child);
    });
  });
}

async function call(name, body, { token, host } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Player-Token'] = token;
  if (host) headers['X-Host-Key'] = HOST_KEY;
  const res = await fetch(`${BASE}/api/${name}`, { method: 'POST', headers, body: JSON.stringify(body || {}) });
  const data = await res.json();
  return { status: res.status, ...data };
}

async function view(opts = {}) {
  const headers = {};
  if (opts.token) headers['X-Player-Token'] = opts.token;
  if (opts.host) headers['X-Host-Key'] = HOST_KEY;
  return (await fetch(`${BASE}/api/state`, { headers })).json();
}

(async () => {
  let server = await startServer();
  try {
    // Perfiles
    const ana = (await call('join', { name: 'Ana', pin: '1111', avatar: '🦊' })).token;
    const beto = (await call('join', { name: 'Beto', pin: '2222', avatar: '🐸' })).token;
    const pancho = (await call('join', { name: 'Pancho', pin: '9999', avatar: '🤠' })).token;
    assert(ana && beto && pancho, 'tokens');
    assert.strictEqual((await call('join', { name: 'ana', pin: '0000' })).status, 409, 'nombre duplicado');
    assert.strictEqual((await call('join', { name: 'Zoe', pin: '12' })).status, 400, 'pin inválido');
    assert.strictEqual((await call('reclaim', { name: 'Ana', pin: '0000' })).status, 403, 'pin incorrecto');
    const anaAgain = (await call('reclaim', { name: 'ANA', pin: '1111' })).token;
    assert.strictEqual(anaAgain, ana, 'reclaim devuelve el mismo token');

    // Host: pregunta base y Pancho
    assert.strictEqual((await call('addQuestion', { text: 'Pregunta sin permiso', asHost: true })).status, 403);
    const panchoId = (await view({ token: pancho })).me.id;
    assert.strictEqual((await call('setPancho', { playerId: panchoId }, { host: true })).ok, true);
    assert.strictEqual((await call('addQuestion', { text: '¿Comida favorita de Pancho?', asHost: true }, { host: true })).ok, true);

    // Fase de propuestas
    assert.strictEqual((await call('addQuestion', { text: '¿Primer auto?' }, { token: ana })).status, 409, 'aún no abierta');
    assert.strictEqual((await call('setPhase', { phase: 'proposing' }, { host: true })).ok, true);
    assert.strictEqual((await call('addQuestion', { text: '¿Primer auto de Pancho?' }, { token: ana })).ok, true);
    assert.strictEqual((await call('addQuestion', { text: '¿Su cantante favorito?' }, { token: ana })).ok, true);
    assert.strictEqual((await call('addQuestion', { text: '¿Una tercera?' }, { token: ana })).status, 409, 'máximo 2');
    assert.strictEqual((await call('addQuestion', { text: '¿Pancho propone?' }, { token: pancho })).status, 403);
    const betoQ = await call('addQuestion', { text: '¿Peor peinado?' }, { token: beto });
    assert.strictEqual((await call('editQuestion', { id: betoQ.id, text: '¿Peor peinado de Pancho?' }, { token: beto })).ok, true);
    assert.strictEqual((await call('editQuestion', { id: betoQ.id, text: 'hackeo' }, { token: ana })).status, 403);
    let v = await view({ token: ana });
    assert.strictEqual(v.myQuestions.length, 2);
    assert.strictEqual(v.questionTotal, 4);
    assert.strictEqual(v.questions, undefined, 'jugador no ve todas');
    v = await view({ host: true });
    assert.strictEqual(v.questions.length, 4);

    // Juego
    assert.strictEqual((await call('setPhase', { phase: 'playing' }, { host: true })).ok, true);
    v = await view({ token: ana });
    assert.strictEqual(v.phase, 'playing');
    assert.strictEqual(v.round.status, 'answering');
    assert.strictEqual(v.round.question.text, '¿Comida favorita de Pancho?', 'base primero');
    assert.strictEqual(v.round.total, 4);

    assert.strictEqual((await call('answer', { text: 'Asado' }, { token: pancho })).status, 403, 'Pancho no responde');
    assert.strictEqual((await call('answer', { text: '  Milanesa ' }, { token: ana })).ok, true);
    v = await view({ token: beto });
    assert.strictEqual(v.round.status, 'answering');
    assert.strictEqual(v.round.myAnswer, null);
    assert.deepStrictEqual(v.round.answeredIds.length, 1);
    assert.strictEqual(v.round.options, undefined, 'respuestas ocultas mientras se responde');
    assert.strictEqual((await call('answer', { text: 'milanesa!' }, { token: beto })).ok, true);

    // Se cerró sola al responder todos → judging, agrupadas por normalización
    v = await view({ token: pancho });
    assert.strictEqual(v.round.status, 'judging');
    assert.strictEqual(v.round.options.length, 1, 'agrupa Milanesa/milanesa!');
    assert.strictEqual(v.round.options[0].count, 2);
    assert.strictEqual((await call('judge', { keys: [v.round.options[0].key] }, { token: ana })).status, 403, 'solo Pancho elige');
    assert.strictEqual((await call('judge', { keys: [v.round.options[0].key] }, { token: pancho })).ok, true);
    v = await view({ token: ana });
    assert.strictEqual(v.round.status, 'reveal');
    assert.strictEqual(v.me.score, 10);
    assert.strictEqual(v.players.find((p) => p.name === 'Beto').score, 10);
    assert.strictEqual(v.round.results[0].players.length, 2);

    // Siguiente: Pancho avanza
    assert.strictEqual((await call('next', {}, { token: ana })).status, 403);
    assert.strictEqual((await call('next', {}, { token: pancho })).ok, true);
    v = await view({ token: ana });
    assert.strictEqual(v.round.index, 1);
    assert.strictEqual(v.history.length, 1);

    // Ronda 2: Beto ausente → se cierra con Ana sola; Pancho elige "ninguna"
    const betoId = v.players.find((p) => p.name === 'Beto').id;
    await call('setActive', { playerId: betoId, active: false }, { host: true });
    await call('answer', { text: 'Fitito' }, { token: ana });
    v = await view({ token: pancho });
    assert.strictEqual(v.round.status, 'judging', 'cierra sin esperar al ausente');
    await call('judge', { keys: [] }, { token: pancho });
    v = await view({ token: ana });
    assert.strictEqual(v.me.score, 10, 'ninguna correcta no suma');
    await call('setActive', { playerId: betoId, active: true }, { host: true });

    // Persistencia: reiniciar el servidor y seguir
    server.kill('SIGTERM');
    await new Promise((r) => server.on('exit', r));
    server = await startServer();
    v = await view({ token: ana });
    assert.strictEqual(v.phase, 'playing');
    assert.strictEqual(v.round.index, 1);
    assert.strictEqual(v.round.status, 'reveal');
    assert.strictEqual(v.me.name, 'Ana');

    // Host salta la 3, cierra respuestas a la fuerza en la 4 y juzga como anfitrión
    await call('next', {}, { host: true });
    await call('skip', {}, { host: true });
    v = await view({ token: ana });
    assert.strictEqual(v.round.total, 3);
    assert.strictEqual(v.round.index, 2);
    await call('answer', { text: 'Mullet' }, { token: beto });
    assert.strictEqual((await call('closeAnswers', {}, { host: true })).ok, true);
    v = await view({ host: true });
    assert.strictEqual((await call('judge', { keys: [v.round.options[0].key] }, { host: true })).ok, true);
    await call('next', {}, { host: true });
    v = await view({ token: beto });
    assert.strictEqual(v.phase, 'finished');
    assert.strictEqual(v.players[0].name, 'Beto', 'Beto gana con 20');
    assert.strictEqual(v.players[0].score, 20);
    assert.strictEqual(v.history.length, 3);

    // Reiniciar y borrar todo
    await call('restart', {}, { host: true });
    v = await view({ token: ana });
    assert.strictEqual(v.phase, 'proposing');
    assert.strictEqual(v.me.score, 0);
    assert.strictEqual(v.questionTotal, 4);
    assert.strictEqual((await call('wipe', { confirm: 'no' }, { host: true })).status, 400);
    await call('wipe', { confirm: 'BORRAR' }, { host: true });
    v = await view({ token: ana });
    assert.strictEqual(v.me, null);
    assert.strictEqual(v.players.length, 0);

    // Estáticos
    const idx = await fetch(`${BASE}/`);
    assert.strictEqual(idx.status, 200);
    assert((await idx.text()).includes('Se casa Pancho'));
    assert.strictEqual((await fetch(`${BASE}/cualquier-cosa`)).status, 200, 'SPA fallback');
    assert.strictEqual((await fetch(`${BASE}/healthz`)).status, 200);

    console.log('OK — todas las pruebas pasaron');
  } finally {
    server.kill('SIGTERM');
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error('FALLÓ:', err);
  process.exit(1);
});
