'use strict';
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'se-')), PORT = 4100 + (process.pid % 800), B = 'http://localhost:' + PORT;
let child, cookie = '';
const boot = async (password = 'Open Sesame') => {
  child = spawn('node', [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT, PASSWORD: password, SECRET: 'x'.repeat(32), DATA_DIR: DIR }, stdio: 'inherit' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(B + '/healthz')).ok) return; } catch {} await new Promise(r => setTimeout(r, 50)); }
  throw new Error('no start');
};
const stop = () => new Promise(r => { child.on('exit', r); child.kill('SIGTERM'); });
const call = async (method, url, body, headers = {}) => {
  const raw = body instanceof Uint8Array;
  const r = await fetch(B + url, { method, headers: { cookie, ...(method === 'GET' ? {} : { origin: B }), ...headers }, body: raw ? body : body && JSON.stringify(body) });
  return { status: r.status, headers: r.headers, data: r.headers.get('content-type') === 'application/json' ? await r.json() : null };
};
const exp = o => ({ title: 'Dinner', amount: 10000, payer: 'a', split: ['a', 'b'], date: '2026-12-28', photos: [], at: 5, ...o });
test.after(() => { child.kill(); fs.rmSync(DIR, { recursive: true }); });

test('shared expenses server', async () => {
  await boot();
  for (const [m, u] of [['GET', '/api/state'], ['GET', '/photo/' + 'a'.repeat(32)], ['PUT', '/api/doc/people/a'], ['POST', '/api/photos'], ['DELETE', '/api/doc/people/a']])
    assert.equal((await call(m, u, m === 'GET' ? undefined : { name: 'x' })).status, 401, m + u);
  assert.equal((await call('POST', '/api/login', { password: 'no' })).status, 401);
  let r = await call('POST', '/api/login', { password: ' OPEN sesame ' });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  cookie = r.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('GET', '/api/state', undefined, { cookie: cookie.slice(0, -1) + (cookie.endsWith('0') ? '1' : '0') })).status, 401);
  assert.equal((await call('PUT', '/api/doc/people/a', { name: 'A' }, { origin: 'https://evil.example' })).status, 403);

  for (const id of ['a', 'b', 'c']) assert.equal((await call('PUT', '/api/doc/people/' + id, { name: id })).status, 200);
  const jpg = new Uint8Array(500).fill(1); jpg.set([255, 216, 255]);
  const id = (await call('POST', '/api/photos', jpg)).data.id;
  assert.equal((await call('POST', '/api/photos', new Uint8Array(500))).status, 400);
  assert.equal((await call('PUT', '/api/doc/expenses/e1', exp({ photos: [id], photo: id }))).status, 200);
  assert.equal((await call('GET', '/photo/' + id)).status, 200);
  await call('DELETE', '/api/photos/' + id);
  assert.equal((await call('GET', '/photo/' + id)).status, 200, 'a photo in use stays');
  for (const bad of [{ amount: 1.5 }, { amount: -5 }, { payer: 'zz' }, { split: [] }, { split: ['__proto__'] }, { title: ' ' }, { parts: { a: 1, b: 2 } }, { parts: { a: 10000 } }, { photos: ['../data.json'] }])
    assert.equal((await call('PUT', '/api/doc/expenses/e2', exp(bad))).status, 400, JSON.stringify(bad));
  assert.equal((await call('PUT', '/api/doc/expenses/e2', exp({ parts: { a: 4000, b: 6000 } }))).status, 200);
  assert.equal((await call('DELETE', '/api/doc/people/a')).status, 409);
  r = await call('PATCH', '/api/doc/people/a', { name: 'Ana' });
  assert.equal(r.data.people.a.name, 'Ana');
  assert.equal((await call('GET', '/api/state?v=' + r.data.v)).status, 204);

  await stop(); await boot();
  r = await call('GET', '/api/state');
  assert.equal(r.data.people.a.name, 'Ana', 'data and login survive a restart');
  assert.deepEqual(r.data.expenses.e2.parts, { a: 4000, b: 6000 });
  assert.equal((await call('DELETE', '/api/doc/expenses/e1')).status, 200);
  await call('DELETE', '/api/photos/' + id);
  assert.equal((await call('GET', '/photo/' + id)).status, 404);

  let last; for (let i = 0; i < 11; i++) last = (await call('POST', '/api/login', { password: 'guess' + i })).status;
  assert.equal(last, 429);
  await stop(); await boot('changed');
  assert.equal((await call('GET', '/api/state')).status, 401, 'a new password signs everyone out');
});
