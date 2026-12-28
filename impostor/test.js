'use strict';
// node --test impostor/test.js

process.env.DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'impostor-'));
const test = require('node:test');
const assert = require('node:assert/strict');
const { route, tally, games, BUILT_IN, CATEGORIES } = require('./impostor.js');

function room(n, settings = {}) {
  const first = route('POST', [], '', { name: 'J0' });
  const code = first.view.code;
  const tokens = [first.token];
  for (let i = 1; i < n; i++) tokens.push(route('POST', [code, 'join'], '', { name: 'J' + i }).token);
  const r = {
    code, tokens, g: games.get(code),
    act: (i, action, body = {}) => route('POST', [code, action], tokens[i], body).view,
    see: i => route('GET', [code], i == null ? '' : tokens[i], {}).view,
    id: i => r.g.players.find(p => p.token === tokens[i]).id,
    all: f => tokens.forEach((_, i) => f(i)),
  };
  r.act(0, 'settings', settings);
  return r;
}
const impostorsOf = r => r.tokens.map((_, i) => i).filter(i => r.g.round.impostors.includes(r.id(i)));

test('one impostor: caught gives 1 to the others, escaping gives 2', () => {
  for (const caught of [true, false]) {
    const r = room(4);
    r.act(0, 'start');
      assert.equal(r.g.phase, 'vote');
    const [bad] = impostorsOf(r);
    const innocent = [0, 1, 2, 3].filter(i => i !== bad);
    r.all(i => r.act(i, 'vote', { picks: [r.id(i === bad || !caught ? innocent.find(x => x !== i) : bad)] }));
    assert.equal(r.g.phase, 'result');
    r.all(i => assert.equal(r.g.players[i].score, i === bad ? (caught ? 0 : 2) : (caught ? 1 : 0)));
  }
});

test('phones never get the secret before the result', () => {
  const r = room(5, { impostors: 2, category: true });
  r.act(0, 'start');
  const check = () => {
    const { word, category, impostors } = r.g.round;
    r.all(i => {
      const v = r.see(i), text = JSON.stringify(v), isImpostor = impostors.includes(r.id(i));
      assert.equal(v.me.role.impostor, isImpostor);
      assert.equal(v.me.role.category, category);
      assert.equal(v.me.role.word, isImpostor ? undefined : word);
      assert.ok(!text.includes('"impostors":['));
      assert.equal(text.includes(JSON.stringify(word)), !isImpostor);
      assert.equal(v.result, undefined);
    });
    assert.ok(!JSON.stringify(r.see(null)).includes(JSON.stringify(word)));
    for (const t of r.tokens) assert.ok(!JSON.stringify(r.see(0)).includes(t));
  };
  check();
  r.act(0, 'vote', { picks: [r.id(1), r.id(2)] });
  check();
});

test('the category stays hidden unless it is on', () => {
  const r = room(3);
  r.act(0, 'start');
  r.all(i => assert.equal(r.see(i).me.role.category, null));
});

test('own words: 3 each, before every round, and never one the impostor wrote', () => {
  for (let n = 0; n < 60; n++) {
    const r = room(3, { ownWords: true, category: true });
    r.act(0, 'start');
    const mine = i => ({ words: [0, 1, 2].map(k => ({ word: `w${i}${k}`, category: 'Elegida a mano' })) });
    assert.throws(() => r.act(0, 'words', { words: mine(0).words.slice(1) }), /3 palabras/);
    const slots = r.g.players.map(p => p.slots);
    for (const s of slots) { assert.equal(new Set(s).size, 3); assert.ok(s.every(c => CATEGORIES.includes(c))); }
    r.all(i => r.act(i, 'words', mine(i)));
    assert.equal(r.g.phase, 'vote');
    assert.ok(!r.g.round.impostors.includes(r.g.round.by));
    const [, author, k] = r.g.round.word;
    assert.equal(r.g.round.category, slots[author][k]);
      r.all(i => r.act(i, 'vote', { picks: [r.id((i + 1) % 3)] }));
    r.act(0, 'start');
    assert.equal(r.g.phase, 'words');
    assert.ok(r.g.players.every(p => !p.ready && new Set(p.slots).size === 3));
    // What was left over keeps its category; only the word played gets a new one.
    for (const p of r.g.players) p.words.forEach((w, x) => assert.equal(w.category, p.slots[x]));
    const late = route('POST', [r.code, 'join'], '', { name: 'Tarde' }).view;
    assert.equal(late.me.slots.length, 3);
  }
});

test('ties at the cut catch nobody in the tie', () => {
  const t = (n, votes) => tally({ impostors: Array(n).fill('x'), order: ['a', 'b', 'c', 'd', 'e'], votes });
  assert.deepEqual(t(1, { a: ['b'], b: ['a'] }), { counts: { a: 1, b: 1, c: 0, d: 0, e: 0 }, accused: [], tied: ['a', 'b'] });
  assert.deepEqual(t(2, { a: ['b', 'c'], c: ['b', 'd'] }).accused, ['b']);
  assert.deepEqual(t(2, { a: ['b', 'c'], c: ['b', 'd'] }).tied, ['c', 'd']);
  assert.deepEqual(t(2, { a: ['b', 'c'], d: ['b', 'c'], b: ['a', 'e'] }), { counts: { a: 1, b: 2, c: 2, d: 0, e: 1 }, accused: ['b', 'c'], tied: [] });
});

test('impostors are a minority, and votes match their number', () => {
  const r = room(4, { impostors: 2 });
  assert.throws(() => r.act(0, 'start'), /al menos 5/);
  r.act(0, 'settings', { impostors: 1 });
  r.act(0, 'start');
  assert.throws(() => r.act(1, 'vote', { picks: [r.id(1)] }));
  assert.throws(() => r.act(1, 'vote', { picks: [r.id(0), r.id(2)] }));
});

test('voice vote: the host marks who was thrown out', () => {
  for (const marked of [2, 1, 0]) {
    const r = room(5, { impostors: 2, voiceVote: true });
    r.act(0, 'start');
      const bad = impostorsOf(r);
    assert.throws(() => r.act(1, 'vote', { picks: bad.map(r.id) }), /viva voz/);
    assert.throws(() => r.act(1, 'mark', { picks: [] }), /organiza/);
    assert.throws(() => r.act(0, 'mark', { picks: [0, 1, 2].map(r.id) }), /Revisá/);
    assert.throws(() => r.act(0, 'mark', { picks: ['nadie'] }), /Revisá/);
    r.act(0, 'mark', { picks: bad.slice(0, marked).map(r.id) });
    assert.equal(r.g.phase, 'result');
    r.all(i => assert.equal(r.g.players[i].score, !bad.includes(i) ? marked : bad.indexOf(i) < marked ? 0 : 2));
  }
  const r = room(3);
  r.act(0, 'start');
  assert.throws(() => r.act(0, 'mark', { picks: [r.id(1)] }), /celular/);
});

test('someone leaving mid-round', () => {
  const r = room(5);
  r.act(0, 'start');
  const [quiet, voter, other] = [0, 1, 2, 3, 4].filter(i => !impostorsOf(r).includes(i));
  r.act(voter, 'vote', { picks: [r.id(quiet)] });
  r.act(other, 'vote', { picks: [r.id(voter)] });
  const kept = r.id(other);
  route('POST', [r.code, 'leave'], r.tokens[quiet], {});
  assert.equal(r.g.round.order.length, 4);
  assert.deepEqual(Object.keys(r.g.round.votes), [kept]); // a vote for someone who left is cast again
  const bad = r.g.players.find(p => r.g.round.impostors.includes(p.id));
  route('POST', [r.code, 'leave'], bad.token, {});
  assert.equal(r.g.phase, 'lobby');
  assert.ok(r.g.players.some(p => p.id === r.g.hostId));
});

test('late joiners wait for the next round, and only the host runs the game', () => {
  const r = room(3);
  r.act(0, 'start');
  const late = route('POST', [r.code, 'join'], '', { name: 'Tarde' });
  assert.equal(late.view.me.role, undefined);
  assert.throws(() => r.act(1, 'lobby'), /organiza/);
  assert.throws(() => r.act(1, 'takeover'), /volvió/);
});

test('joining again after a lost answer gives the same seat', () => {
  const r = room(2);
  const join = (name, key) => route('POST', [r.code, 'join'], '', { name, key });
  const first = join('Nico', 'k1');
  assert.equal(join('Nico', 'k1').token, first.token);
  assert.equal(r.g.players.length, 3);
  assert.throws(() => join('Nico', 'k2'), /ese nombre/);
  assert.throws(() => join('Nico'), /ese nombre/);
  assert.ok(!JSON.stringify(r.see(0)).includes('k1'));
});

test('the built-in list has no repeats', () => {
  assert.equal(new Set(BUILT_IN.map(w => w.word.toLowerCase())).size, BUILT_IN.length);
});
