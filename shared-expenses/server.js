'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');

const PASSWORD = norm(process.env.PASSWORD), SECRET = process.env.SECRET || '';
if (!PASSWORD || SECRET.length < 16) { console.error('Set PASSWORD and SECRET (16+ characters)'); process.exit(1); }
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data'), PHOTOS = path.join(DIR, 'photos'), FILE = path.join(DIR, 'data.json');
fs.mkdirSync(PHOTOS, { recursive: true });
function norm(s) { return String(s || '').trim().toLowerCase(); }

/* ---- data: one JSON file, held in memory, replaced atomically ---- */
const COLS = ['people', 'expenses', 'payments', 'settings'], LIMIT = { people: 100, expenses: 5000, payments: 5000, settings: 1 };
const MAX_PHOTOS = 3000, MAX_PHOTO = 6e6;
const db = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { v: 1 };
for (const c of COLS) db[c] ||= {};
function commit(change) {
  const undo = change();
  db.v++;
  try {
    const tmp = FILE + '.tmp', fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, JSON.stringify(db)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, FILE);
  } catch (e) { undo(); db.v--; throw e; }
}
const ID = /^[\w-]{1,64}$/, PHOTO = /^[a-f0-9]{32}$/;
class Bad extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }
const need = (ok, code = 'invalid_argument') => { if (!ok) throw new Bad(400, code); };
const text = (s, n) => { need(typeof s === 'string' && s.trim()); return [...s.trim()].slice(0, n).join(''); };
const amount = n => { need(Number.isSafeInteger(n) && n > 0 && n <= 1e13); return n; };
const date = s => { need(/^\d{4}-\d\d-\d\d$/.test(s)); return s; };
const person = id => { need(typeof id === 'string' && Object.hasOwn(db.people, id)); return id; };
const at = n => (Number.isSafeInteger(n) && n > 0 ? n : Date.now());
const photo = id => { need(PHOTO.test(id) && fs.existsSync(path.join(PHOTOS, id))); return id; };
const clean = {
  people: d => ({ name: text(d.name, 40), at: at(d.at) }),
  settings: d => { need(/^[A-Z]{3}$/.test(d.currency)); return { currency: d.currency }; },
  payments: d => { need(d.from !== d.to); return { from: person(d.from), to: person(d.to), amount: amount(d.amount), date: date(d.date), at: at(d.at) }; },
  expenses: d => {
    need(Array.isArray(d.split) && d.split.length && d.split.length <= 100);
    const split = [...new Set(d.split.map(person))], photos = Array.isArray(d.photos) ? [...new Set(d.photos)] : [];
    need(photos.length <= 12); photos.forEach(photo);
    const o = { title: text(d.title, 80), amount: amount(d.amount), payer: person(d.payer), split, date: date(d.date), photos, photo: photos.includes(d.photo) ? d.photo : photos[0] || '', at: at(d.at) };
    if (d.parts) {
      const e = Object.entries(d.parts);
      need(e.length === split.length && e.every(([k]) => split.includes(k)) && e.reduce((s, [, v]) => s + amount(v), 0) === o.amount);
      o.parts = Object.fromEntries(e);
    }
    return o;
  },
};
const photosInUse = () => new Set(Object.values(db.expenses).flatMap(e => e.photos));
// Photos uploaded for an expense that was never saved.
{ const used = photosInUse(); for (const f of fs.readdirSync(PHOTOS)) { const p = path.join(PHOTOS, f); if (!used.has(f) && Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.unlinkSync(p); } }

/* ---- login ---- */
const YEAR = 31536e3, sha = s => crypto.createHash('sha256').update(s).digest();
const sign = t => crypto.createHmac('sha256', SECRET + '\n' + PASSWORD).update(String(t)).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
function loggedIn(req) {
  const m = /(?:^|;\s*)se=(\d+)\.([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
  return !!m && +m[1] > Date.now() / 1000 && same(m[2], sign(m[1]));
}
// Wrong passwords: 10 per address and 300 overall in 15 minutes.
let fails = new Map(), total = 0;
setInterval(() => { fails = new Map(); total = 0; }, 9e5).unref();
const address = req => String(req.headers['x-real-ip'] || req.socket.remoteAddress);

/* ---- http ---- */
const html = fs.readFileSync(path.join(__dirname, 'index.html')), gz = zlib.gzipSync(html);
const script = /<script>([\s\S]*?)<\/script>/.exec(html.toString())[1];
const CSP = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(script).digest('base64')}'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
const send = (res, status, body, headers = {}) => {
  const json = body !== undefined && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', ...(json ? { 'Content-Type': 'application/json' } : {}), ...headers });
  res.end(json ? JSON.stringify(body) : body);
};
const read = (req, max) => new Promise((ok, no) => {
  const parts = []; let n = 0, over = false;
  req.on('data', c => { n += c.length; if (n > max) { if (!over) { over = true; no(new Bad(413, 'too_large')); } } else parts.push(c); });
  req.on('end', () => over || ok(Buffer.concat(parts))); req.on('error', no);
});
const json = async (req, max = 65536) => {
  let d; try { d = JSON.parse((await read(req, max)).toString()); } catch (e) { if (e instanceof Bad) throw e; }
  need(d && typeof d === 'object' && !Array.isArray(d)); return d;
};

async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), p = url.pathname, m = req.method, get = m === 'GET' || m === 'HEAD';
  if (p === '/healthz') return send(res, 200, Buffer.from('ok'));
  if (get && p === '/') {
    const zip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    return send(res, 200, zip ? gz : html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Security-Policy': CSP, Vary: 'Accept-Encoding', ...(zip ? { 'Content-Encoding': 'gzip' } : {}) });
  }
  if (!get) { // Only this site's own page may change anything.
    let host = ''; try { host = new URL(req.headers.origin).host; } catch {}
    if (host !== req.headers.host) throw new Bad(403, 'bad_origin');
  }
  if (p === '/api/login' && m === 'POST') {
    const ip = address(req);
    if ((fails.get(ip) || 0) >= 10 || total >= 300) throw new Bad(429, 'rate_limited');
    // Counted before the body is read, so parallel guesses can't slip past.
    fails.set(ip, (fails.get(ip) || 0) + 1); total++;
    const d = await json(req, 2000);
    if (!same(norm(d.password), PASSWORD)) throw new Bad(401, 'wrong_password');
    fails.delete(ip); total--;
    const t = Math.floor(Date.now() / 1000) + YEAR, secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    return send(res, 200, { ok: true }, { 'Set-Cookie': `se=${t}.${sign(t)}; Path=/; Max-Age=${YEAR}; HttpOnly; SameSite=Lax${secure}` });
  }
  if (!p.startsWith('/api/') && !p.startsWith('/photo/')) throw new Bad(404, 'not_found');
  if (!loggedIn(req)) throw new Bad(401, 'login');

  if (p === '/api/state' && get) return url.searchParams.get('v') === String(db.v) ? send(res, 204) : send(res, 200, db);
  let x;
  if ((x = /^\/photo\/([a-f0-9]{32})$/.exec(p)) && get) {
    let b; try { b = await fs.promises.readFile(path.join(PHOTOS, x[1])); } catch { throw new Bad(404, 'not_found'); }
    return send(res, 200, b, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
  }
  if (p === '/api/photos' && m === 'POST') {
    const b = await read(req, MAX_PHOTO);
    need(b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff);
    if (fs.readdirSync(PHOTOS).length >= MAX_PHOTOS) throw new Bad(507, 'quota_exceeded');
    const id = crypto.randomBytes(16).toString('hex');
    await fs.promises.writeFile(path.join(PHOTOS, id), b);
    return send(res, 200, { id });
  }
  if ((x = /^\/api\/photos\/([a-f0-9]{32})$/.exec(p)) && m === 'DELETE') {
    if (!photosInUse().has(x[1])) await fs.promises.rm(path.join(PHOTOS, x[1]), { force: true });
    return send(res, 200, { ok: true });
  }
  if ((x = /^\/api\/doc\/([a-z]+)\/([\w-]{1,64})$/.exec(p)) && COLS.includes(x[1]) && ID.test(x[2]) && x[2] !== '__proto__') {
    const [, col, id] = x, c = db[col], old = Object.hasOwn(c, id) ? c[id] : undefined;
    const undo = () => { if (old) c[id] = old; else delete c[id]; };
    if (m === 'PUT' || m === 'PATCH') {
      const body = await json(req), now = Object.hasOwn(c, id) ? c[id] : undefined;
      if (m === 'PATCH') need(now);
      if (!now && Object.keys(c).length >= LIMIT[col]) throw new Bad(507, 'quota_exceeded');
      const d = clean[col](m === 'PATCH' ? { ...now, ...body } : body);
      commit(() => { c[id] = d; return () => { if (now) c[id] = now; else delete c[id]; }; });
      return send(res, 200, db);
    }
    if (m === 'DELETE') {
      if (col === 'people' && (Object.values(db.expenses).some(e => e.payer === id || e.split.includes(id)) || Object.values(db.payments).some(e => e.from === id || e.to === id))) throw new Bad(409, 'in_use');
      if (old) commit(() => { delete c[id]; return undo; });
      return send(res, 200, db);
    }
  }
  throw new Bad(404, 'not_found');
}
const server = http.createServer((req, res) => handle(req, res).catch(e => {
  if (!(e instanceof Bad)) console.error(e);
  if (!res.headersSent) send(res, e.status || 500, { code: e instanceof Bad ? e.code : 'unavailable' }, e.status === 413 ? { Connection: 'close' } : {});
}));
server.listen(process.env.PORT || 3000, () => console.log('Shared expenses listening on', server.address().port));
process.on('SIGTERM', () => { server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref(); });
