'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'escrow.db'));
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('sell','buy')),
  server TEXT NOT NULL,
  amount INTEGER NOT NULL,
  price INTEGER NOT NULL,
  contact TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  offer_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  server TEXT NOT NULL,
  amount INTEGER NOT NULL,
  price INTEGER NOT NULL,
  fee_pct REAL NOT NULL,
  seller_id INTEGER NOT NULL,
  buyer_id INTEGER NOT NULL,
  middle_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

const offerColumns = () => db.prepare("PRAGMA table_info(offers)").all().map((c) => c.name);
if (!offerColumns().includes('photo')) db.exec('ALTER TABLE offers ADD COLUMN photo TEXT');
if (!offerColumns().includes('remaining')) {
  db.exec('ALTER TABLE offers ADD COLUMN remaining INTEGER');
  db.exec('UPDATE offers SET remaining = amount WHERE remaining IS NULL');
const orderColumns = () => db.prepare("PRAGMA table_info(orders)").all().map((c) => c.name);
if (!orderColumns().includes('middle_seen')) db.exec('ALTER TABLE orders ADD COLUMN middle_seen INTEGER NOT NULL DEFAULT 0');
}
db.exec('UPDATE offers SET remaining = amount WHERE remaining IS NULL');

const userColumns = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
if (!userColumns.includes('is_demo')) db.exec('ALTER TABLE users ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0');

const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const now = () => new Date().toISOString();
const getSetting = (key, fallback) => {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
};
const setSetting = (key, value) => {
  db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
};
if (getSetting('fee_pct', null) === null) setSetting('fee_pct', '5');

const hashPassword = (password, salt = crypto.randomBytes(16).toString('hex')) => {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
};
const checkPassword = (password, stored) => {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
};

// السيرفرات المسموح بها، بالترتيب اللي زيزو طلبه.
const SERVERS = [
  'Electus',
  'Golden',
  'DreamWorld',
  'Evex',
  'Duckroad',
  'New Era',
  'Job Sro',
  'Pluto',
];

const STATUS = ['requested', 'silk', 'paid', 'done', 'canceled'];
const nextStatus = { requested: 'silk', silk: 'paid', paid: 'done' };

// Demo listings so a brand new install is not an empty page. The demo account
// cannot log in, and it does not count as the first real user (the first real
// signup still becomes the middleman).
function seedDemoOffers() {
  const realUsers = db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_demo = 0').get().n;
  const offerCount = db.prepare('SELECT COUNT(*) AS n FROM offers').get().n;
  if (realUsers > 0 || offerCount > 0) return;
  let demo = db.prepare('SELECT id FROM users WHERE is_demo = 1').get();
  if (!demo) {
    const info = db
      .prepare('INSERT INTO users(name, pass_hash, role, created_at, is_demo) VALUES(?,?,?,?,1)')
      .run('متجر السلك', hashPassword(crypto.randomBytes(24).toString('hex')), 'user', now());
    demo = { id: Number(info.lastInsertRowid) };
  }
  const rows = [
    ['sell', 'Electus', 20000, 1750, 'discord: silkstore', 'السلك جاهز والتسليم في نفس اليوم'],
    ['buy', 'Electus', 3000, 260, 'wa 0100 000 0000', null],
    ['sell', 'The Grind', 5000, 450, 'discord: silkstore', null],
    ['buy', 'The Grind', 10000, 980, 'wa 0100 000 0000', 'محتاج السلك بسرعة'],
  ];
  const ins = db.prepare(
    'INSERT INTO offers(user_id, kind, server, amount, price, contact, note, photo, created_at, remaining) VALUES(?,?,?,?,?,?,?,?,?,?)'
  );
  for (const r of rows) ins.run(demo.id, r[0], r[1], r[2], r[3], r[4], r[5], null, now(), r[2]);
}
// seedDemoOffers(); // مفيش إعلانات تجريبية، القائمة بتفضل فاضية لحد ما ينزل إعلان

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 200_000) {
        reject(new Error('too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('bad json'));
      }
    });
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

function currentUser(req) {
  const token = parseCookies(req).sid;
  if (!token) return null;
  const session = db.prepare('SELECT user_id FROM sessions WHERE token = ?').get(token);
  if (!session) return null;
  const user = db.prepare('SELECT id, name, role, created_at FROM users WHERE id = ?').get(session.user_id);
  return user || null;
}

function setSessionCookie(res, token) {
  res.setHeader('set-cookie', `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${process.env.COOKIE_SECURE === '1' ? '; Secure' : ''}`);
}

function clearSessionCookie(res) {
  res.setHeader('set-cookie', 'sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}

const publicDir = path.join(__dirname, 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function serveUpload(res, pathname) {
  const name = pathname.replace(/^\/uploads\//, '');
  if (!/^[a-f0-9]{16}\.(jpg|png|webp)$/.test(name)) return false;
  const file = path.join(UPLOAD_DIR, name);
  if (!fs.existsSync(file)) return false;
  const ext = path.extname(file);
  res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': 'public, max-age=86400' });
  fs.createReadStream(file).pipe(res);
  return true;
}

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.join(publicDir, rel);
  if (!file.startsWith(publicDir)) {
    res.writeHead(403);
    res.end('forbidden');
    return true;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
  return true;
}

function offerView(row) {
  return {
    id: row.id,
    kind: row.kind,
    server: row.server,
    amount: row.amount,
    price: row.price,
    contact: row.contact,
    note: row.note,
    createdAt: row.created_at,
    seller: row.owner_name,
    ownerId: row.user_id,
    photoUrl: row.photo ? `/uploads/${row.photo}` : null,
    remaining: row.remaining == null ? row.amount : row.remaining,
    remainingPrice: Math.round(((row.remaining == null ? row.amount : row.remaining) * row.price) / row.amount),
    unitPrice: Math.round((row.price / row.amount) * 1000),
    soldOut: (row.remaining == null ? row.amount : row.remaining) <= 0,
  };
}

function orderView(row) {
  const fee = Math.round((row.price * row.fee_pct) / 100);
  return {
    id: row.id,
    code: row.code,
    offerId: row.offer_id,
    kind: row.kind,
    server: row.server,
    amount: row.amount,
    price: row.price,
    feePct: row.fee_pct,
    fee,
    netToSeller: row.price - fee,
    status: row.status,
    middleSeen: !!row.middle_seen,
    createdAt: row.created_at,
    seller: { id: row.seller_id, name: row.seller_name },
    buyer: { id: row.buyer_id, name: row.buyer_name },
    middle: { id: row.middle_id, name: row.middle_name },
  };
}

const orderSelect = `
SELECT o.*, s.name AS seller_name, b.name AS buyer_name, m.name AS middle_name
FROM orders o
JOIN users s ON s.id = o.seller_id
JOIN users b ON b.id = o.buyer_id
JOIN users m ON m.id = o.middle_id
`;

function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i += 1) code += alphabet[crypto.randomInt(alphabet.length)];
  return `ZM-${code}`;
}

async function handleApi(req, res, pathname) {
  const user = currentUser(req);
  const method = req.method;

  if (pathname === '/api/me' && method === 'GET') {
    return json(res, 200, { user, feePct: Number(getSetting('fee_pct', '5')) });
  }

  if (pathname === '/api/register' && method === 'POST') {
    const body = await readBody(req);
    const name = String(body.name || '').trim();
    const password = String(body.password || '');
    if (name.length < 2 || name.length > 30) return json(res, 400, { error: 'الاسم لازم يكون من 2 لـ30 حرف.' });
    if (password.length < 6) return json(res, 400, { error: 'الباسورد لازم 6 حروف أو أكتر.' });
    const existing = db.prepare('SELECT id FROM users WHERE lower(name) = lower(?)').get(name);
    if (existing) return json(res, 409, { error: 'الاسم ده متاخد.' });
    const count = db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_demo = 0').get().n;
    const role = count === 0 ? 'middle' : 'user';
    const info = db.prepare('INSERT INTO users(name, pass_hash, role, created_at) VALUES(?,?,?,?)').run(name, hashPassword(password), role, now());
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions(token, user_id, created_at) VALUES(?,?,?)').run(token, info.lastInsertRowid, now());
    setSessionCookie(res, token);
    return json(res, 200, { user: { id: Number(info.lastInsertRowid), name, role } });
  }

  if (pathname === '/api/login' && method === 'POST') {
    const body = await readBody(req);
    const name = String(body.name || '').trim();
    const password = String(body.password || '');
    const row = db.prepare('SELECT * FROM users WHERE lower(name) = lower(?)').get(name);
    if (!row || !checkPassword(password, row.pass_hash)) return json(res, 401, { error: 'الاسم أو الباسورد غلط.' });
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions(token, user_id, created_at) VALUES(?,?,?)').run(token, row.id, now());
    setSessionCookie(res, token);
    return json(res, 200, { user: { id: row.id, name: row.name, role: row.role } });
  }

  if (pathname === '/api/password' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const current = String(body.current || '');
    const next = String(body.next || '');
    const me = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    if (!me || !checkPassword(current, me.pass_hash)) return json(res, 400, { error: 'الباسورد الحالي غلط.' });
    if (next.length < 6) return json(res, 400, { error: 'الباسورد الجديد لازم 6 حروف أو أكتر.' });
    if (next === current) return json(res, 400, { error: 'الباسورد الجديد زي القديم.' });
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(next), user.id);
    const keep = parseCookies(req).sid;
    if (keep) db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(user.id, keep);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/logout' && method === 'POST') {
    const token = parseCookies(req).sid;
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    clearSessionCookie(res);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/servers' && method === 'GET') {
    return json(res, 200, { servers: SERVERS });
  }

  if (pathname === '/api/offers' && method === 'GET') {
    const rows = db.prepare(`
      SELECT of.*, u.name AS owner_name FROM offers of JOIN users u ON u.id = of.user_id
      ORDER BY of.id DESC LIMIT 200
    `).all();
    return json(res, 200, { offers: rows.map(offerView) });
  }

  if (pathname === '/api/offers' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const kind = body.kind === 'buy' ? 'buy' : 'sell';
    const server = String(body.server || '').trim().slice(0, 40);
    const amount = Math.round(Number(body.amount));
    const price = Math.round(Number(body.price));
    const contact = String(body.contact || '').trim().slice(0, 80);
    const note = String(body.note || '').trim().slice(0, 300);
    if (!server || !contact) return json(res, 400, { error: 'اكتب السيرفر ووسيلة التواصل.' });
    if (SERVERS.length && !SERVERS.includes(server)) return json(res, 400, { error: 'السيرفر ده مش في اللستة.' });
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(price) || price <= 0) return json(res, 400, { error: 'الكمية والسعر لازم يكونوا أرقام أكبر من صفر.' });
    let photoName = null;
    const photo = typeof body.photo === 'string' ? body.photo : '';
    if (photo) {
      const match = photo.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return json(res, 400, { error: 'الصورة مش مقروءة، جرب صورة تانية.' });
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length > 900_000) return json(res, 400, { error: 'الصورة كبيرة، خليها أصغر.' });
      photoName = `${crypto.randomBytes(8).toString('hex')}.${match[1] === 'png' ? 'png' : match[1] === 'webp' ? 'webp' : 'jpg'}`;
      fs.writeFileSync(path.join(UPLOAD_DIR, photoName), buffer);
    }
    const info = db.prepare('INSERT INTO offers(user_id, kind, server, amount, price, contact, note, created_at, photo, remaining) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(user.id, kind, server, amount, price, contact, note, now(), photoName, amount);
    const row = db.prepare('SELECT of.*, u.name AS owner_name FROM offers of JOIN users u ON u.id = of.user_id WHERE of.id = ?').get(info.lastInsertRowid);
    return json(res, 200, { offer: offerView(row) });
  }

  const offerMatch = pathname.match(/^\/api\/offers\/(\d+)$/);
  if (offerMatch && method === 'DELETE') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const id = Number(offerMatch[1]);
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(id);
    if (!offer) return json(res, 404, { error: 'الإعلان مش موجود.' });
    const isOwner = offer.user_id === user.id;
    const isMiddle = user.role === 'middle';
    if (!isOwner && !isMiddle) return json(res, 403, { error: 'مش مسموح تمسح الإعلان ده.' });
    db.prepare('DELETE FROM offers WHERE id = ?').run(id);
    return json(res, 200, { ok: true, id });
  }

  if (offerMatch && method === 'GET') {
    const row = db.prepare('SELECT of.*, u.name AS owner_name FROM offers of JOIN users u ON u.id = of.user_id WHERE of.id = ?').get(Number(offerMatch[1]));
    if (!row) return json(res, 404, { error: 'الإعلان مش موجود.' });
    return json(res, 200, { offer: offerView(row) });
  }

  if (pathname === '/api/alerts' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (user.role !== 'middle') return json(res, 200, { pending: 0, orders: [] });
    const rows = db.prepare(`${orderSelect} WHERE o.middle_id = ? AND o.middle_seen = 0 AND o.status NOT IN ('done','canceled') ORDER BY o.id DESC LIMIT 20`).all(user.id);
    return json(res, 200, { pending: rows.length, orders: rows.map(orderView) });
  }

  if (pathname === '/api/orders' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const rows = user.role === 'middle'
      ? db.prepare(`${orderSelect} ORDER BY o.id DESC LIMIT 200`).all()
      : db.prepare(`${orderSelect} WHERE o.seller_id = ? OR o.buyer_id = ? ORDER BY o.id DESC LIMIT 200`).all(user.id, user.id);
    return json(res, 200, { orders: rows.map(orderView) });
  }

  if (pathname === '/api/orders' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(Number(body.offerId));
    if (!offer) return json(res, 404, { error: 'الإعلان مش موجود.' });
    if (offer.user_id === user.id) return json(res, 400, { error: 'مش ينفع تفتح أوردر على إعلانك.' });
    const middle = db.prepare("SELECT id, name FROM users WHERE role = 'middle' ORDER BY id LIMIT 1").get();
    if (!middle) return json(res, 400, { error: 'مفيش وسيط مسجل في التطبيق لسه.' });
    if (middle.id === user.id) return json(res, 400, { error: 'الوسيط مش بيفتح أوردرات، هو بيقف في النص.' });
    if (middle.id === offer.user_id) return json(res, 400, { error: 'الإعلان ده بتاع الوسيط نفسه، فمش ينفع يبقى طرف في أوردر.' });
    const available = offer.remaining == null ? offer.amount : offer.remaining;
    if (available <= 0) return json(res, 400, { error: 'الإعلان خلص، مفيش كمية متاحة.' });
    const wanted = body.amount == null || body.amount === '' ? available : Math.round(Number(body.amount));
    if (!Number.isFinite(wanted) || wanted <= 0) return json(res, 400, { error: 'اكتب كمية صحيحة.' });
    if (wanted > available) return json(res, 400, { error: `المتاح ${available} سلك بس.` });
    const dealPrice = Math.round((wanted * offer.price) / offer.amount);
    const sellerId = offer.kind === 'sell' ? offer.user_id : user.id;
    const buyerId = offer.kind === 'sell' ? user.id : offer.user_id;
    let code = makeCode();
    while (db.prepare('SELECT 1 FROM orders WHERE code = ?').get(code)) code = makeCode();
    db.prepare('UPDATE offers SET remaining = ? WHERE id = ?').run(available - wanted, offer.id);
    const info = db.prepare(`INSERT INTO orders(code, offer_id, kind, server, amount, price, fee_pct, seller_id, buyer_id, middle_id, status, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(code, offer.id, offer.kind, offer.server, wanted, dealPrice, Number(getSetting('fee_pct', '5')), sellerId, buyerId, middle.id, 'requested', now());
    const row = db.prepare(`${orderSelect} WHERE o.id = ?`).get(info.lastInsertRowid);
    return json(res, 200, { order: orderView(row) });
  }

  const orderMatch = pathname.match(/^\/api\/orders\/(\d+)$/);
  if (orderMatch && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const row = db.prepare(`${orderSelect} WHERE o.id = ?`).get(Number(orderMatch[1]));
    if (!row) return json(res, 404, { error: 'الأوردر مش موجود.' });
    const member = [row.seller_id, row.buyer_id, row.middle_id].includes(user.id);
    if (!member) return json(res, 403, { error: 'الأوردر ده مش بتاعك.' });
    if (row.middle_id === user.id && !row.middle_seen) db.prepare('UPDATE orders SET middle_seen = 1 WHERE id = ?').run(row.id);
    return json(res, 200, { order: orderView(row) });
  }

  const statusMatch = pathname.match(/^\/api\/orders\/(\d+)\/status$/);
  if (statusMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const target = String(body.status || '');
    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(statusMatch[1]));
    if (!row) return json(res, 404, { error: 'الأوردر مش موجود.' });
    const member = [row.seller_id, row.buyer_id, row.middle_id].includes(user.id);
    if (!member) return json(res, 403, { error: 'الأوردر ده مش بتاعك.' });
    const isMiddle = row.middle_id === user.id;
    if (target === 'canceled') {
      if (row.status === 'done') return json(res, 400, { error: 'الأوردر خلص، مش ينفع يتلغي.' });
      if (!isMiddle && row.status !== 'requested') return json(res, 400, { error: 'بعد حجز السلك، الوسيط بس اللي يلغي.' });
    } else if (nextStatus[row.status] !== target) {
      return json(res, 400, { error: 'الخطوة دي مش جاية في ترتيبها.' });
    } else if (!isMiddle) {
      return json(res, 403, { error: 'الوسيط بس هو اللي بيحرك الخطوات.' });
    }
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(target, row.id);
    if (target === 'canceled') {
      db.prepare('UPDATE offers SET remaining = MIN(amount, COALESCE(remaining, amount) + ?) WHERE id = ?').run(row.amount, row.offer_id);
    }
    const updated = db.prepare(`${orderSelect} WHERE o.id = ?`).get(row.id);
    return json(res, 200, { order: orderView(updated) });
  }

  const messagesMatch = pathname.match(/^\/api\/orders\/(\d+)\/messages$/);
  if (messagesMatch) {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const orderId = Number(messagesMatch[1]);
    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!row) return json(res, 404, { error: 'الأوردر مش موجود.' });
    if (![row.seller_id, row.buyer_id, row.middle_id].includes(user.id)) return json(res, 403, { error: 'الأوردر ده مش بتاعك.' });
    if (method === 'GET') {
      const since = Number(new URL(req.url, 'http://x').searchParams.get('since') || 0);
      const rows = db.prepare(`
        SELECT m.id, m.body, m.created_at, u.name AS user_name, m.user_id
        FROM messages m JOIN users u ON u.id = m.user_id
        WHERE m.order_id = ? AND m.id > ? ORDER BY m.id ASC LIMIT 200
      `).all(orderId, since);
      return json(res, 200, { messages: rows.map((m) => ({ id: m.id, body: m.body, createdAt: m.created_at, user: m.user_name, userId: m.user_id })) });
    }
    if (method === 'POST') {
      const body = await readBody(req);
      const text = String(body.body || '').trim().slice(0, 1000);
      if (!text) return json(res, 400, { error: 'اكتب رسالة.' });
      const info = db.prepare('INSERT INTO messages(order_id, user_id, body, created_at) VALUES(?,?,?,?)').run(orderId, user.id, text, now());
      const m = db.prepare('SELECT id, body, created_at FROM messages WHERE id = ?').get(info.lastInsertRowid);
      return json(res, 200, { message: { id: m.id, body: m.body, createdAt: m.created_at, user: user.name, userId: user.id } });
    }
  }

  if (pathname === '/api/settings' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (user.role !== 'middle') return json(res, 403, { error: 'الوسيط بس هو اللي بيغير العمولة.' });
    const body = await readBody(req);
    const fee = Number(body.feePct);
    if (!Number.isFinite(fee) || fee < 1 || fee > 50) return json(res, 400, { error: 'العمولة لازم تكون من 1 لـ50.' });
    setSetting('fee_pct', fee);
    return json(res, 200, { feePct: fee });
  }

  if (pathname === '/api/stats' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const scope = user.role === 'middle' ? '' : 'WHERE seller_id = ? OR buyer_id = ?';
    const args = user.role === 'middle' ? [] : [user.id, user.id];
    const rows = db.prepare(`SELECT status, COUNT(*) AS n, SUM(price) AS total FROM orders ${scope} GROUP BY status`).all(...args);
    const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    return json(res, 200, { byStatus: rows, users, feePct: Number(getSetting('fee_pct', '5')) });
  }

  return json(res, 404, { error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url.pathname);
      return;
    }
    if (url.pathname.startsWith('/uploads/') && serveUpload(res, url.pathname)) return;
    if (serveStatic(req, res, url.pathname)) return;
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (error) {
    if (!res.headersSent) json(res, 500, { error: 'حصل خطأ في السيرفر.' });
    console.error(error);
  }
});

server.listen(PORT, () => {
  console.log(`escrow app on http://localhost:${PORT}`);
});
