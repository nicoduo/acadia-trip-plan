'use strict';
// node --test contame/test.js

process.env.DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'contame-'));
delete process.env.CONTAME_CARTAS;
const test = require('node:test');
const assert = require('node:assert/strict');
const { draw, request, DECK } = require('./contame.js');

const ALL = ['verso', 'conoces', 'mesa', 'retos', 'frente', 'fotos'];
const table = (...roles) => roles.map(role => ({ role, reads: 0, turns: 0 }));
const full = id => DECK.find(c => c.id === id);

// Plays n cards the way the phone does.
function play(players, groups, n) {
  const used = [], out = [];
  for (let number = 0; number < n; number++) {
    const d = draw({ players, groups, used, number });
    if (d.restart) used.splice(0, used.length - 1);
    assert.ok(!used.includes(d.card.id));
    used.push(d.card.id);
    players[d.reader].reads += 1;
    if (d.asked != null) players[d.asked].turns += 1;
    out.push(d);
  }
  return out;
}

test('every card has a reader and somebody else to ask, or the whole table', () => {
  for (const d of play(table('padres', 'hijos', 'otro'), ALL, 200)) {
    assert.notEqual(d.reader, d.asked);
    assert.equal(d.asked === null, d.card.g === 'mesa');
    assert.ok(!full(d.card.id).cierre);
  }
});

test('the phone goes around in order, and everybody gets asked', () => {
  const players = table('otro', 'otro', 'otro', 'otro');
  assert.deepEqual(play(players, ['verso', 'retos'], 8).map(d => d.reader), [0, 1, 2, 3, 0, 1, 2, 3]);
  const turns = players.map(p => p.turns);
  assert.ok(Math.max(...turns) - Math.min(...turns) <= 2, turns.join());
});

test('cards between parents and children go to the right people', () => {
  const players = table('padres', 'hijos', 'otro');
  for (const d of play(players, ['frente'], 60)) {
    const pair = [players[d.reader].role, players[d.asked].role], { rel } = full(d.card.id);
    if (rel === 'sube') assert.deepEqual(pair, ['hijos', 'padres']);
    else if (rel === 'baja') assert.deepEqual(pair, ['padres', 'hijos']);
    else assert.deepEqual(pair.sort(), ['hijos', 'padres']);
  }
});

test('cards for grown-ups are not asked to children while there is anything else', () => {
  for (let n = 0; n < 50; n++) {
    for (const d of play(table('padres', 'hijos'), ['verso'], 3)) {
      if (full(d.card.id).adulto) assert.equal(d.asked, 0);
    }
  }
});

test('the deep cards wait, and passing keeps the reader', () => {
  const players = table('padres', 'hijos');
  for (let n = 0; n < 60; n++) {
    assert.notEqual(draw({ players, groups: ALL, number: 2 }).card.g, 'frente');
    assert.equal(draw({ players, groups: ['verso'], keep: 1 }).reader, 1);
  }
});

test('a closing card is only for the end', () => {
  assert.ok(full(draw({ players: table('otro', 'otro', 'otro'), groups: ALL, closing: true }).card.id).cierre);
  assert.deepEqual(request({ players: table('otro', 'otro'), groups: ['verso'], closing: true }), { card: null });
});

test('what comes from the phone is checked', () => {
  assert.throws(() => request({}), /al menos 2/);
  assert.throws(() => request({ players: [{ role: 'x' }, null] }), /Revisá/);
  assert.throws(() => request({ players: table('otro', 'otro'), groups: ['mesa', 'frente'] }), /No hay cartas/);
  assert.ok(request({ players: table('otro', 'otro'), groups: ALL, used: 'x', number: -1, keep: 99 }).card);
});

test('the sample deck is well formed', () => {
  assert.equal(new Set(DECK.map(c => c.id)).size, DECK.length);
});
