'use strict';
// node --test contame/test.js

process.env.DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'contame-'));
delete process.env.CONTAME_CARTAS;
const test = require('node:test');
const assert = require('node:assert/strict');
const { route, games, DECK, CARD } = require('./contame.js');

function room(roles, only) {
  const first = route('POST', [], '', { name: 'J0', role: roles[0] });
  const code = first.view.code, tokens = [first.token];
  for (let i = 1; i < roles.length; i++) tokens.push(route('POST', [code, 'join'], '', { name: 'J' + i, role: roles[i] }).token);
  const g = games.get(code);
  const r = {
    code, g, tokens,
    act: (i, action, body = {}, as) => route('POST', [code, action], tokens[i], { number: g.number, ...body }, as).view,
    see: (i, as) => route('GET', [code], tokens[i], {}, as).view,
    id: i => g.players.find(p => p.token === tokens[i]).id,
    at: id => tokens.findIndex(t => g.players.find(p => p.id === id)?.token === t),
    card: () => CARD.get(g.round.card),
  };
  if (only) for (const k of Object.keys(g.settings.grupos)) r.act(0, 'settings', { grupo: k, on: only.includes(k) });
  return r;
}
const others = r => r.tokens.map((_, i) => i).filter(i => r.id(i) !== r.g.round.who);

test('verdad o verso: points for noticing and for fooling, and the choice stays secret', () => {
  const r = room(['padres', 'hijos', 'otro'], ['verso']);
  r.act(0, 'start');
  const who = r.at(r.g.round.who), [a, b] = others(r);
  assert.throws(() => r.act(a, 'answer', { value: true }), /elija/);
  assert.throws(() => r.act(a, 'own', { value: true }), /otra persona/);
  r.act(who, 'own', { value: false });
  assert.equal(r.see(who).me.own, false);
  assert.ok(!JSON.stringify(r.see(a)).includes('"own"'));
  r.act(a, 'answer', { value: false });
  assert.equal(r.see(b).answers, undefined);
  assert.equal(r.see(b).players.find(p => p.id === r.id(a)).pending, false);
  assert.throws(() => r.act(who, 'own', { value: true }), /votar/);
  r.act(b, 'answer', { value: true });
  assert.equal(r.g.round.step, 'resultado');
  const score = i => r.g.players.find(p => p.id === r.id(i)).score;
  assert.deepEqual([score(who), score(a), score(b)], [1, 1, 0]);
});

test('adivinen: nobody sees an answer before all are in, and the protagonist marks', () => {
  const r = room(['padres', 'hijos', 'otro'], ['conoces']);
  r.act(0, 'start');
  while (r.card().duo) r.act(0, 'pass');
  const who = r.at(r.g.round.who), [a, b] = others(r);
  r.act(who, 'own', { value: 'secreto-1' });
  r.act(a, 'answer', { value: 'secreto-2' });
  assert.ok(!JSON.stringify(r.see(b)).includes('secreto'));
  assert.ok(!JSON.stringify(r.see(who)).includes('secreto-2'));
  r.act(b, 'answer', { value: 'secreto-3' });
  assert.equal(r.g.round.step, 'marcar');
  assert.throws(() => r.act(a, 'mark', { right: [r.id(a)] }), /contó/);
  r.act(who, 'mark', { right: [r.id(b)] });
  assert.deepEqual([who, a, b].map(i => r.g.round.result.points[r.id(i)] || 0), [1, 0, 1]);
});

test('a card for two has a single guesser', () => {
  const r = room(['otro', 'otro', 'otro'], ['conoces']);
  r.act(0, 'start');
  for (let n = 0; n < 200 && !r.card().duo; n++) r.act(0, 'pass');
  assert.deepEqual(r.g.round.voters, [r.g.round.asker]);
});

test('señalen: a point for agreeing with the table', () => {
  const r = room(['otro', 'otro', 'otro'], ['mesa']);
  r.act(0, 'start');
  for (let n = 0; n < 200 && r.card().t !== 'senalen'; n++) r.act(0, 'pass');
  r.act(0, 'answer', { value: r.id(1) }); r.act(1, 'answer', { value: r.id(1) });
  assert.throws(() => r.act(2, 'answer', { value: 'nadie' }));
  r.act(2, 'answer', { value: r.id(0) });
  assert.deepEqual(r.g.players.map(p => p.score), [1, 1, 0]);
});

test('cards between parents and children go to the right people', () => {
  for (let n = 0; n < 40; n++) {
    const r = room(['padres', 'hijos', 'otro'], ['frente']);
    r.act(0, 'start');
    const role = id => r.g.players.find(p => p.id === id).role;
    const pair = [role(r.g.round.who), role(r.g.round.asker)];
    const { rel } = r.card();
    if (rel === 'sube') assert.deepEqual(pair, ['padres', 'hijos']);
    if (rel === 'baja') assert.deepEqual(pair, ['hijos', 'padres']);
    if (rel === 'gen') assert.deepEqual(pair.sort(), ['hijos', 'padres']);
  }
  assert.throws(() => room(['otro', 'otro'], ['frente']).act(0, 'start'), /No hay cartas/);
  assert.throws(() => room(['otro', 'otro'], ['mesa']).act(0, 'start'), /No hay cartas/);
});

test('a whole game: turns go around, it ends on time, a late tap changes nothing', () => {
  const r = room(['padres', 'hijos', 'otro', 'hijos'], ['verso', 'retos', 'mesa', 'frente', 'fotos', 'conoces']);
  r.act(0, 'start');
  let seen = 0;
  while (r.g.phase === 'carta') {
    assert.equal(r.g.number, ++seen);
    const c = r.card(), ids = r.g.players.map(p => p.id), who = r.g.round.who;
    if (c.t === 'verso' || c.t === 'adivinen') r.act(r.at(who), 'own', { value: c.t === 'verso' ? true : 'x' });
    for (const id of r.g.round.voters.slice()) r.act(r.at(id), 'answer', { value: c.t === 'verso' ? true : c.t === 'adivinen' ? 'y' : ids[0] });
    if (r.g.round.step === 'marcar') r.act(r.at(who), 'mark', { right: [] });
    const number = r.g.number;
    r.act(1, 'next');
    if (r.g.phase === 'carta') assert.throws(() => r.act(2, 'next', { number }), /avanzó/);
  }
  assert.equal(seen, 10);
  assert.equal(r.g.phase, 'fin');
  assert.equal(r.g.log.length, 10);
  assert.ok(r.g.log.at(-1).x.startsWith('Para cerrar'));
  const turns = r.g.players.map(p => p.turns);
  assert.equal(turns.reduce((a, b) => a + b), 10);
  r.act(0, 'start');
  assert.deepEqual(r.g.players.map(p => p.score), [0, 0, 0, 0]);
});

test('playing for someone without a phone', () => {
  const r = room(['padres', 'hijos'], ['verso']);
  r.act(1, 'addlocal', { name: 'Abuela', role: 'otro' });
  const gran = r.g.players[2];
  assert.equal(r.see(1, gran.id).me.name, 'Abuela');
  assert.equal(r.see(0, gran.id).me.name, 'J0'); // not on this phone
  r.act(0, 'start');
  for (let n = 0; n < 3; n++) {
    const { who, voters } = r.g.round, by = id => (id === gran.id ? [1, gran.id] : [r.at(id)]);
    const go = (id, action) => { const [i, as] = by(id); r.act(i, action, { value: true }, as); };
    go(who, 'own'); voters.slice().forEach(id => go(id, 'answer'));
    assert.equal(r.g.round.step, 'resultado');
    r.act(0, 'next');
  }
  assert.throws(() => r.act(0, 'answer', { value: true }, gran.id), /ya no está/);
  r.act(1, 'leave');
  assert.equal(r.g.players.length, 1);
  assert.equal(r.g.phase, 'lobby');
});

test('someone leaving mid-card', () => {
  const r = room(['otro', 'otro', 'otro', 'otro'], ['verso']);
  r.act(0, 'start');
  const { who, asker, card } = r.g.round;
  const bystander = r.g.players.find(p => ![who, asker].includes(p.id));
  route('POST', [r.code, 'leave'], bystander.token, {});
  assert.equal(r.g.round.card, card);
  assert.ok(!r.g.round.voters.includes(bystander.id));
  route('POST', [r.code, 'leave'], r.g.players.find(p => p.id === who).token, {});
  assert.notEqual(r.g.round.card, card);
  assert.equal(r.g.number, 1);
  assert.ok(r.g.players.some(p => p.id === r.g.hostId));
});

test('only the host runs the game, and tokens never leave the server', () => {
  const r = room(['padres', 'hijos']);
  assert.throws(() => r.act(1, 'start'), /organiza/);
  assert.throws(() => r.act(1, 'kick', { playerId: r.id(0) }), /organiza/);
  for (const t of r.tokens) assert.ok(!JSON.stringify(r.see(0)).includes(t));
});

test('the sample deck is well formed', () => {
  assert.equal(new Set(DECK.map(c => c.id)).size, DECK.length);
});
