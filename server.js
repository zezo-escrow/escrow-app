'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');

// مفيش أي تخزين محلي: من غير DATABASE_URL السيرفر بيقف بصراحة بدل ما يشتغل على داتا مؤقتة.
if (!process.env.DATABASE_URL) {
  console.error('FATAL: DATABASE_URL is not set. Refusing to start without the Postgres database.');
  process.exit(1);
}

const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 3,
});

// كل الاستعلامات مكتوبة بـ ? وبتتحول لـ $1 $2 هنا.
function toPg(sql) {
  let i = 0;
  return String(sql).replace(/\?/g, () => `$${++i}`);
}
async function one(sql, params = []) {
  const r = await pool.query(toPg(sql), params);
  return r.rows[0];
}
async function all(sql, params = []) {
  const r = await pool.query(toPg(sql), params);
  return r.rows;
}
async function run(sql, params = []) {
  return pool.query(toPg(sql), params);
}
function prep(sql) {
  return {
    get: (...p) => one(sql, p),
    all: (...p) => all(sql, p),
    run: (...p) => run(sql, p),
  };
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS offers (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('sell','buy')),
  server TEXT NOT NULL,
  amount INTEGER NOT NULL,
  price INTEGER NOT NULL,
  contact TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  photo TEXT,
  remaining INTEGER
);
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  offer_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  server TEXT NOT NULL,
  amount INTEGER NOT NULL,
  price INTEGER NOT NULL,
  fee_pct DOUBLE PRECISION NOT NULL,
  seller_id INTEGER NOT NULL,
  buyer_id INTEGER NOT NULL,
  middle_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  middle_seen INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_requests (
  id SERIAL PRIMARY KEY,
  offer_id INTEGER NOT NULL,
  owner_id INTEGER NOT NULL,
  requester_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  price INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  order_id INTEGER
);
CREATE TABLE IF NOT EXISTS support_messages (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  from_admin INTEGER NOT NULL DEFAULT 0,
  auto INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_by_admin INTEGER NOT NULL DEFAULT 0,
  read_by_user INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS email_codes (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'signup',
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_handoffs (
  code TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS suggestions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  page TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  outcome TEXT,
  handled_by INTEGER,
  handled_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS favorites (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  offer_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, offer_id)
);
CREATE TABLE IF NOT EXISTS disputes (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL,
  opened_by INTEGER NOT NULL,
  reason TEXT NOT NULL,
  details TEXT,
  previous_status TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT,
  resolved_by INTEGER,
  resolved_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ratings (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL,
  rater_id INTEGER NOT NULL,
  ratee_id INTEGER NOT NULL,
  stars INTEGER NOT NULL,
  comment TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(order_id, rater_id)
);
CREATE TABLE IF NOT EXISTS reports (
  id SERIAL PRIMARY KEY,
  reporter_id INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  outcome TEXT,
  handled_by INTEGER,
  handled_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS device_tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  user_agent TEXT
);
CREATE TABLE IF NOT EXISTS notices (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'warn',
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT
);
`;

async function initDb() {
  await pool.query(SCHEMA);
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS photo TEXT');
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS theme TEXT DEFAULT 'dark'");
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS lang TEXT DEFAULT 'ar'");
  await pool.query('ALTER TABLE offers ADD COLUMN IF NOT EXISTS payments TEXT');
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS perm TEXT DEFAULT 'full'");
  await pool.query('ALTER TABLE offers ADD COLUMN IF NOT EXISTS vodafone TEXT');
  await pool.query('ALTER TABLE offers ADD COLUMN IF NOT EXISTS binance TEXT');
  await pool.query('ALTER TABLE offers ADD COLUMN IF NOT EXISTS unit_price INTEGER');
  await pool.query('UPDATE offers SET unit_price = GREATEST(1, ROUND(price * 1000.0 / NULLIF(amount, 0))) WHERE unit_price IS NULL AND amount > 0');
  await pool.query('UPDATE offers SET price = ROUND(amount / 1000.0 * unit_price) WHERE unit_price IS NOT NULL AND amount > 0');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS vodafone TEXT');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS binance TEXT');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS payments TEXT');
  await pool.query('ALTER TABLE offers ADD COLUMN IF NOT EXISTS unit_price_usd NUMERIC(12,2)');
  await pool.query('ALTER TABLE offers ADD COLUMN IF NOT EXISTS price_usd NUMERIC(12,2)');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS currency TEXT');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS done_at TEXT');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS method TEXT');
  await pool.query('ALTER TABLE order_requests ADD COLUMN IF NOT EXISTS currency TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS agreed_at TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS email_alerts INTEGER DEFAULT 1');
  await pool.query('ALTER TABLE offers ADD COLUMN IF NOT EXISTS paused INTEGER DEFAULT 0');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS from_wallet INTEGER DEFAULT 0');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS wallet_funded INTEGER DEFAULT 0');
  await pool.query('ALTER TABLE order_requests ADD COLUMN IF NOT EXISTS from_wallet INTEGER DEFAULT 0');
  await pool.query("ALTER TABLE offers ADD COLUMN IF NOT EXISTS item TEXT NOT NULL DEFAULT 'silk'");
  await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS item TEXT NOT NULL DEFAULT 'silk'");
  await pool.query("ALTER TABLE order_requests ADD COLUMN IF NOT EXISTS item TEXT NOT NULL DEFAULT 'silk'");
  await pool.query('ALTER TABLE notices ADD COLUMN IF NOT EXISTS ref TEXT');
  await pool.query('ALTER TABLE orders ALTER COLUMN price TYPE NUMERIC(14,2)');
  await pool.query('ALTER TABLE order_requests ALTER COLUMN price TYPE NUMERIC(14,2)');
  // ===== المحفظة: دفتر حركات ملحق فقط (append-only) =====
  await pool.query(`CREATE TABLE IF NOT EXISTS wallet_entries (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    currency TEXT NOT NULL,
    amount NUMERIC(14,2) NOT NULL,
    kind TEXT NOT NULL,
    ref TEXT,
    memo TEXT,
    actor_id INTEGER,
    balance_after NUMERIC(14,2) NOT NULL,
    created_at TEXT NOT NULL
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS wallet_entries_user_idx ON wallet_entries (user_id, currency, id)');
  await pool.query('CREATE INDEX IF NOT EXISTS wallet_entries_ref_idx ON wallet_entries (ref)');
  await pool.query('CREATE INDEX IF NOT EXISTS wallet_entries_kind_idx ON wallet_entries (kind)');
  await pool.query(`CREATE TABLE IF NOT EXISTS wallet_requests (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    currency TEXT NOT NULL,
    amount NUMERIC(14,2) NOT NULL,
    method TEXT NOT NULL,
    reference TEXT,
    dest TEXT,
    status TEXT NOT NULL,
    note TEXT,
    decided_by INTEGER,
    decided_at TEXT,
    created_at TEXT NOT NULL
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS wallet_requests_status_idx ON wallet_requests (status, id)');
  // مفيش تعديل ولا مسح على الدفتر، على مستوى الداتابيز نفسها
  await pool.query(`CREATE OR REPLACE FUNCTION wallet_no_mutation() RETURNS trigger AS $$
  BEGIN
    RAISE EXCEPTION 'wallet ledger is append-only: updates and deletes are not allowed';
  END;
  $$ LANGUAGE plpgsql`);
  await pool.query('DROP TRIGGER IF EXISTS wallet_entries_guard ON wallet_entries');
  await pool.query(`CREATE TRIGGER wallet_entries_guard BEFORE UPDATE OR DELETE ON wallet_entries
    FOR EACH ROW EXECUTE FUNCTION wallet_no_mutation()`);
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_ads INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS warn_count INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS warned_at TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_note TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TEXT');
  await pool.query('CREATE INDEX IF NOT EXISTS notices_user_idx ON notices (user_id)');
  await pool.query('CREATE INDEX IF NOT EXISTS device_tokens_user_idx ON device_tokens (user_id)');
  await pool.query('ALTER TABLE messages ADD COLUMN IF NOT EXISTS photo TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verify_token TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_prefs TEXT');
  await pool.query(`CREATE TABLE IF NOT EXISTS push_subs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS crash_logs (
    id SERIAL PRIMARY KEY,
    kind TEXT,
    exc_class TEXT,
    message TEXT,
    stack TEXT,
    app_version TEXT,
    device TEXT,
    ip TEXT,
    created_at TEXT NOT NULL
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS fcm_tokens (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    token TEXT NOT NULL UNIQUE,
    platform TEXT,
    created_at TEXT NOT NULL,
    last_used_at TEXT
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS fcm_tokens_user_idx ON fcm_tokens (user_id)');
  await pool.query(`CREATE TABLE IF NOT EXISTS password_changes (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    token TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`);
  await pool.query("ALTER TABLE password_changes ADD COLUMN IF NOT EXISTS kind TEXT DEFAULT 'change'");
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS email_soft INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE email_codes ADD COLUMN IF NOT EXISTS name TEXT');
  await pool.query('ALTER TABLE email_codes ADD COLUMN IF NOT EXISTS pass_hash TEXT');
  await pool.query('CREATE INDEX IF NOT EXISTS email_codes_email_idx ON email_codes (lower(email))');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS users_phone_key ON users (lower(phone)) WHERE phone IS NOT NULL');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (lower(email)) WHERE email IS NOT NULL');
  await run('UPDATE offers SET remaining = amount WHERE remaining IS NULL');

  // ===== حجز الكمية، بيانات استلام الفلوس، تأكيد التحويل، الدعوات، 2FA =====
  await pool.query('ALTER TABLE offers ADD COLUMN IF NOT EXISTS reserved INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS pay_method TEXT');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS pay_to TEXT');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS status_at TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS ref_code TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by INTEGER');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_on INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending TEXT');
  await pool.query(`CREATE TABLE IF NOT EXISTS totp_events (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    ts TEXT NOT NULL,
    event TEXT NOT NULL
  )`);
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS users_ref_code_key ON users (lower(ref_code)) WHERE ref_code IS NOT NULL');
  await pool.query(`CREATE TABLE IF NOT EXISTS order_transfers (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    amount NUMERIC(14,2) NOT NULL,
    currency TEXT NOT NULL DEFAULT 'EGP',
    dest TEXT,
    reference TEXT,
    paid_at TEXT,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'submitted',
    decided_by INTEGER,
    decided_at TEXT,
    created_at TEXT NOT NULL
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS order_transfers_order_idx ON order_transfers (order_id, id)');
  await pool.query(`CREATE TABLE IF NOT EXISTS nudges (
    ref TEXT NOT NULL,
    kind TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (ref, kind)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS trusted_devices (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL,
    user_agent TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS trusted_devices_user_idx ON trusted_devices (user_id)');
  await pool.query('CREATE INDEX IF NOT EXISTS trusted_devices_token_idx ON trusted_devices (token_hash)');
  await pool.query(`CREATE TABLE IF NOT EXISTS recovery_codes (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    code_hash TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS recovery_codes_user_idx ON recovery_codes (user_id, used_at)');
  await pool.query(`CREATE TABLE IF NOT EXISTS login_challenges (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`);
  await run('UPDATE orders SET status_at = COALESCE(status_at, created_at)');
  const fee = await one("SELECT value FROM settings WHERE key = 'fee_pct'");
  if (!fee) await run("INSERT INTO settings(key, value) VALUES('fee_pct', '5')");
}

const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const now = () => new Date().toISOString();
const getSetting = async (key, fallback) => {
  const row = await prep('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
};
const setSetting = async (key, value) => {
  await prep('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
};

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
const DEFAULT_SERVERS = [
  'Electus',
  'Golden',
  'DreamWorld',
  'Evex',
  'Duckroad',
  'New Era',
  'Job Sro',
  'Pluto',
];

// لستة السيرفرات بقت في الإعدادات، والوسيط المسؤول بيضيف ويشيل منها من جوه التطبيق.
// لو مفيش حاجة محفوظة، بنستخدم اللستة الافتراضية.
const readServers = async () => {
  const raw = await getSetting('servers', '');
  const fallback = () => DEFAULT_SERVERS.map((name) => ({ name, hidden: false }));
  if (!raw) return fallback();
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback();
    const list = parsed
      .map((item) => (typeof item === 'string'
        ? { name: String(item).trim(), hidden: false }
        : { name: String(item && item.name ? item.name : '').trim(), hidden: !!(item && item.hidden) }))
      .filter((item) => item.name);
    return list.length ? list : fallback();
  } catch {
    return fallback();
  }
};

const writeServers = (list) => setSetting('servers', JSON.stringify(list.map((s) => ({ name: s.name, hidden: !!s.hidden }))));

const visibleServers = async () => (await readServers()).filter((s) => !s.hidden).map((s) => s.name);

const cleanServerName = (value) => String(value == null ? '' : value).trim().replace(/\s+/g, ' ').slice(0, 40);

const adminServers = async () => {
  const list = await readServers();
  const rows = await prep('SELECT lower(server) AS key, COUNT(*) AS n FROM offers GROUP BY lower(server)').all();
  const counts = new Map(rows.map((r) => [String(r.key), Number(r.n)]));
  return list.map((item) => ({
    name: item.name,
    hidden: !!item.hidden,
    ads: counts.get(item.name.toLowerCase()) || 0,
  }));
};

const STATUS = ['requested', 'silk', 'paid', 'done', 'canceled'];
const nextStatus = { requested: 'silk', silk: 'paid', paid: 'done' };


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

const crashRate = new Map();
const forgotRate = new Map();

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

// ===== الصلاحيات =====
// full: كل حاجة | full_nodel: كل حاجة ما عدا حذف/إيقاف الحسابات وتغيير الصلاحيات
// middle: وساطة بس | support: دعم فني (حسابات قراءة + الشكاوى والمقترحات)
const PERMS = ['full', 'full_nodel', 'middle', 'support'];
const CAPS = {
  full: ['orders', 'ads', 'settings', 'accounts', 'accounts_admin', 'support'],
  full_nodel: ['orders', 'ads', 'settings', 'accounts', 'support'],
  middle: ['orders'],
  support: ['accounts', 'support'],
};
function permOf(user) {
  if (!user || user.role !== 'middle') return null;
  const p = String(user.perm || 'full');
  return CAPS[p] ? p : 'full';
}
function can(user, cap) {
  const p = permOf(user);
  if (!p) return false;
  return (CAPS[p] || []).includes(cap);
}

async function currentUser(req) {
  let userId = null;
  const token = parseCookies(req).sid;
  if (token) {
    const session = await prep('SELECT user_id FROM sessions WHERE token = ?').get(token);
    if (session) userId = session.user_id;
  }
  // تطبيق الموبايل بيسأل من غير كوكيز: توكن الجهاز بيعرّفه على الحساب.
  if (!userId) {
    const auth = String(req.headers.authorization || '');
    const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
    if (bearer) {
      const device = await prep('SELECT user_id FROM device_tokens WHERE token = ?').get(bearer);
      if (device) {
        userId = device.user_id;
        try { await prep('UPDATE device_tokens SET last_used_at = ? WHERE token = ?').run(now(), bearer); } catch {}
      }
    }
  }
  if (!userId) return null;
  const row = await prep('SELECT id, name, role, perm, created_at, photo, theme, lang, phone, agreed_at, email, email_verified_at, email_soft, email_alerts, blocked_ads, suspended, warn_count, deleted_at, last_seen, totp_on FROM users WHERE id = ?').get(userId);
  if (!row) return null;
  // آخر ظهور: بنحدثه مرة كل دقيقتين بالكتير عشان مانضربش الداتابيز مع كل طلب.
  try {
    const seenAt = row.last_seen ? new Date(row.last_seen).getTime() : 0;
    if (!seenAt || Date.now() - seenAt > 120000) {
      await prep('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), row.id);
    }
  } catch {}
  // الحساب الموقوف بيخرج من كل جلساته، وأي جلسة قديمة بتتلغي.
  if (row.suspended || row.deleted_at) {
    await prep('DELETE FROM sessions WHERE user_id = ?').run(row.id);
    return null;
  }
  return {
    id: row.id, name: row.name, role: row.role, perm: permOf(row), created_at: row.created_at,
    photoUrl: row.photo ? `/api/user-photo/${row.id}` : null,
    theme: row.theme || 'dark', lang: row.lang || 'ar',
    phone: row.phone || null, agreedAt: row.agreed_at || null,
    email: row.email || null, emailVerified: !!row.email_verified_at, emailSoft: Number(row.email_soft || 0) === 1, emailAlerts: Number(row.email_alerts == null ? 1 : row.email_alerts) === 1,
    blockedAds: !!row.blocked_ads, warnCount: Number(row.warn_count || 0),
    // حالة التحقق بخطوتين لازم تطلع مع بيانات الحساب: كل الشاشات كانت بتقراها من هنا.
    totp_on: Number(row.totp_on || 0), totpOn: Number(row.totp_on || 0) === 1,
  };
}

function setSessionCookie(res, token) {
  res.setHeader('set-cookie', `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${process.env.COOKIE_SECURE === '0' ? '' : '; Secure'}`);
}

function clearSessionCookie(res) {
  res.setHeader('set-cookie', 'sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}

const publicDir = path.join(__dirname, 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json; charset=utf-8', '.json': 'application/json; charset=utf-8', '.apk': 'application/vnd.android.package-archive' };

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

// حجم و sha256 لملف الـAPK الأصلي، بيتحسبوا من الملف نفسه مش مكتوبين بإيد،
// والنتيجة بتتكاش على (المسار + الحجم + وقت التعديل) فأول طلب بعد أي بناء جديد بيحسبها.
let nativeApkCache = { key: '', size: 0, sha256: '', builtAt: null };
function nativeApkFacts(file) {
  let st = null;
  try {
    st = fs.statSync(file);
  } catch (error) {
    return null;
  }
  if (!st.isFile() || st.size === 0) return null;
  const key = `${file}:${st.size}:${st.mtimeMs}`;
  if (nativeApkCache.key !== key) {
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    nativeApkCache = { key, size: st.size, sha256, builtAt: new Date(st.mtimeMs).toISOString() };
  }
  return nativeApkCache;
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
  const ext2 = path.extname(file);
  // مسار الـAPK الأصلي ثابت وبيتشاور على آخر بناء، فما ينفعش يتكاش.
  const cache = rel.startsWith('native/') ? 'no-cache' : (['.html', '.js', '.css'].includes(ext2) ? 'no-store' : 'public, max-age=3600');
  res.writeHead(200, { 'content-type': types[ext2] || 'application/octet-stream', 'cache-control': cache });
  fs.createReadStream(file).pipe(res);
  return true;
}

// الأصناف: السلك بيتقاس بالـ1k والجولد بالـ1b.
// الكمية بتتخزن بوحدة صغيرة لكل صنف: سلك = عدد السلك، جولد = عدد المليون (100m = 100، 1b = 1000).
const ITEM_STEP = { silk: 100, gold: 100 };
const ITEM_MIN = { silk: 100, gold: 100 };
const itemOf = (value) => (value === 'gold' ? 'gold' : 'silk');
const itemLabel = (item) => (item === 'gold' ? 'جولد' : 'سلك');
const unitLabel = (item) => (item === 'gold' ? 'الـ1b' : 'الـ1k');

function qtyText(item, amount) {
  const n = Number(amount) || 0;
  if (item !== 'gold') return `${n.toLocaleString('en-US')} سلك`;
  if (n < 1000) return `${n.toLocaleString('en-US')}m جولد`;
  return `${(Math.round((n / 1000) * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 })}b جولد`;
}

// ===== إشعارات فورية (Web Push / VAPID) =====
let webpush = null;
try {
  webpush = require('web-push');
} catch (error) {
  console.error('web-push مش متثبت، الإشعارات الفورية هتشتغل بالفحص الدوري بس.');
}

let vapidCache = null;
async function vapidKeys() {
  if (vapidCache) return vapidCache;
  let pub = await getSetting('vapid_public', '');
  let priv = await getSetting('vapid_private', '');
  if (!pub || !priv) {
    if (!webpush) return null;
    const keys = webpush.generateVAPIDKeys();
    pub = keys.publicKey;
    priv = keys.privateKey;
    await setSetting('vapid_public', pub);
    await setSetting('vapid_private', priv);
  }
  vapidCache = { publicKey: pub, privateKey: priv, subject: 'mailto:no-reply@sromarket.online' };
  return vapidCache;
}

async function initPush() {
  if (!webpush) return;
  const keys = await vapidKeys();
  if (!keys) return;
  try {
    webpush.setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);
  } catch (error) {
    console.error('VAPID setup failed', String(error && error.message));
  }
}

/** بيبعت إشعار فوري لكل أجهزة الحساب، وبيشيل التوكن اللي بقى ميت. */
async function sendPush(userId, title, body, url) {
  if (!webpush || !userId) return { sent: 0 };
  try {
    const keys = await vapidKeys();
    if (!keys) return { sent: 0 };
    const subs = await prep('SELECT id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ?').all(userId);
    let sent = 0;
    for (const sub of subs) {
      const payload = JSON.stringify({ title, body, url: url || '/', tag: `sro-${userId}` });
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 3600, urgency: 'high' });
        sent += 1;
      } catch (error) {
        const code = Number(error && error.statusCode);
        if (code === 404 || code === 410) {
          await prep('DELETE FROM push_subs WHERE id = ?').run(sub.id);
        } else {
          console.error('push failed', code, String(error && error.body || error && error.message).slice(0, 120));
        }
      }
    }
    return { sent };
  } catch (error) {
    console.error('push error', String(error && error.message));
    return { sent: 0 };
  }
}

// ===== إشعارات فايربيز (FCM HTTP v1) — بتوصل حتى لو التطبيق مقفول =====
// المفتاح بيتقرأ من متغير البيئة FIREBASE_SA_JSON أو من ملف /etc/secrets/firebase-sa.json.
let fcmCredsCache = null;
let fcmTokenCache = { token: '', expires: 0 };

async function fcmCreds() {
  if (fcmCredsCache !== null && fcmCredsCache !== false) return fcmCredsCache;
  fcmCredsCache = false;
  try {
    let raw = String(process.env.FIREBASE_SA_JSON || '').trim();
    if (!raw) {
      try { raw = String((await getSetting('fcm_sa_json', '')) || '').trim(); } catch (error) { raw = ''; }
    }
    if (!raw) {
      const file = process.env.FIREBASE_SA_FILE || '/etc/secrets/firebase-sa.json';
      if (fs.existsSync(file)) raw = fs.readFileSync(file, 'utf8');
    }
    if (!raw) return fcmCredsCache;
    const sa = JSON.parse(raw);
    if (!sa.client_email || !sa.private_key || !sa.project_id) return fcmCredsCache;
    fcmCredsCache = { email: sa.client_email, key: sa.private_key, project: sa.project_id };
  } catch (error) {
    console.error('FCM credentials error', String(error && error.message));
  }
  return fcmCredsCache;
}

function b64url(input) {
  return Buffer.from(input).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function fcmAccessToken() {
  const creds = await fcmCreds();
  if (!creds) return '';
  if (fcmTokenCache.token && Date.now() < fcmTokenCache.expires - 60000) return fcmTokenCache.token;
  const iat = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: creds.email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat,
    exp: iat + 3600,
  }));
  const signature = crypto.createSign('RSA-SHA256').update(`${header}.${claims}`).sign(creds.key);
  const jwt = `${header}.${claims}.${b64url(signature)}`;
  const res2 = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(jwt)}`,
  });
  const data = await res2.json().catch(() => ({}));
  if (!res2.ok || !data.access_token) {
    console.error('FCM token error', res2.status, String(data.error || '').slice(0, 80));
    return '';
  }
  fcmTokenCache = { token: data.access_token, expires: Date.now() + Number(data.expires_in || 3600) * 1000 };
  return fcmTokenCache.token;
}

/** بيبعت الإشعار لكل أجهزة الأندرويد المسجلة للحساب، وبيشيل التوكن الميت. */
async function sendFcm(userId, title, body, url) {
  const creds = await fcmCreds();
  if (!creds || !userId) return { sent: 0, skipped: true };
  try {
    const rows = await prep('SELECT id, token FROM fcm_tokens WHERE user_id = ?').all(userId);
    if (!rows.length) return { sent: 0 };
    const access = await fcmAccessToken();
    if (!access) return { sent: 0 };
    let sent = 0;
    for (const row of rows) {
      try {
        const res3 = await fetch(`https://fcm.googleapis.com/v1/projects/${creds.project}/messages:send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              token: row.token,
              data: { title: String(title || ''), body: String(body || ''), url: url || '/' },
              android: { priority: 'high' },
            },
          }),
        });
        if (res3.ok) {
          sent += 1;
          try { await prep('UPDATE fcm_tokens SET last_used_at = ? WHERE id = ?').run(now(), row.id); } catch (e) {}
        } else {
          const detail = await res3.text().catch(() => '');
          if (res3.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(detail)) {
            await prep('DELETE FROM fcm_tokens WHERE id = ?').run(row.id);
          } else {
            console.error('fcm send failed', res3.status, detail.slice(0, 120));
          }
        }
      } catch (error) {
        console.error('fcm send error', String(error && error.message).slice(0, 120));
      }
    }
    return { sent };
  } catch (error) {
    console.error('fcm error', String(error && error.message));
    return { sent: 0 };
  }
}

// ===== تفضيلات الإشعارات: كل حساب بيختار أنواع اللي توصله =====
// audience: middle = حساب الوساطة، user = حساب عادي، all = الاتنين
// locked: مينفعش يتقفل (رسائل المسؤول) عشان تفضل وسيلة تواصل مضمونة
const NOTICE_TYPES = [
  { key: 'order_request', audience: 'middle', group: 'orders', locked: false },
  { key: 'admin_order_request', audience: 'middle', group: 'orders', locked: false },
  { key: 'middle', audience: 'middle', group: 'orders', locked: false },
  { key: 'order_request_sent', audience: 'user', group: 'orders', locked: false },
  { key: 'order_rejected', audience: 'user', group: 'orders', locked: false },
  { key: 'order_open', audience: 'user', group: 'orders', locked: false },
  { key: 'order_status', audience: 'user', group: 'orders', locked: false },
  { key: 'message', audience: 'all', group: 'chat', locked: false },
  { key: 'support', audience: 'all', group: 'support', locked: false },
  { key: 'info', audience: 'all', group: 'market', locked: false },
  { key: 'warn', audience: 'all', group: 'system', locked: true },
];
const NOTICE_KEYS = new Set(NOTICE_TYPES.map((t) => t.key));

async function notifyPrefs(userId) {
  const row = await prep('SELECT notify_prefs FROM users WHERE id = ?').get(userId);
  let data = {};
  try {
    data = row && row.notify_prefs ? JSON.parse(row.notify_prefs) : {};
  } catch (error) {
    data = {};
  }
  const master = data.master !== false;
  const off = Array.isArray(data.off) ? data.off.map(String).filter((key) => NOTICE_KEYS.has(key)) : [];
  return { master, off };
}

/** هل الحساب ده عايز يوصله إشعار من النوع ده؟ */
async function notifyAllowed(userId, kind) {
  if (!userId) return false;
  const type = NOTICE_TYPES.find((item) => item.key === kind);
  if (!type) return true;
  if (type.locked) return true;
  const prefs = await notifyPrefs(userId);
  if (!prefs.master) return false;
  return !prefs.off.includes(kind);
}

const NOTICE_TITLES = {
  order_request: 'طلب أوردر جديد على إعلانك',
  order_request_sent: 'طلبك اتبعت',
  order_rejected: 'طلبك اترفض',
  admin_order_request: 'طلب أوردر جديد في السوق',
  middle: 'أوردر مستني وساطتك',
  order_open: 'أوردر جديد اتفتح',
  order_status: 'تحديث على أوردر',
  warn: 'رسالة من المسؤول',
  info: 'تحديث على حسابك',
};

async function addNotice(userId, kind, body, ref) {
  if (!userId) return;
  if (!(await notifyAllowed(userId, kind))) return;
  await prep('INSERT INTO notices(user_id, kind, body, created_at, ref) VALUES(?,?,?,?,?)').run(userId, kind, body, now(), ref || null);
  // الإشعار الفوري بيتبعت في نفس اللحظة، والفشل فيه مبيوقفش العملية نفسها.
  const title = NOTICE_TITLES[kind] || 'تحديث على حسابك';
  void sendPush(userId, title, String(body || ''), '/notices');
  void sendFcm(userId, title, String(body || ''), '/notices');
}

async function notifyMiddles(kind, body, exceptId, ref) {
  const rows = await prep("SELECT id FROM users WHERE role = 'middle' AND deleted_at IS NULL").all();
  for (const row of rows) {
    if (exceptId && row.id === exceptId) continue;
    await addNotice(row.id, kind, body, ref);
  }
}

// ===== بيانات استلام الفلوس: أرقام فودافون كاش ومعرف بينانس =====
// بتتقرا من جدول الإعدادات عشان المسؤول يغيّرها من غير نشر كود جديد.
const DEFAULT_CASH_NUMBERS = ['01557679289', '01282998219'];
const DEFAULT_BINANCE_ID = '574816993';
let PAY = { cash: DEFAULT_CASH_NUMBERS.slice(), binance: DEFAULT_BINANCE_ID };

function parseCashList(raw) {
  return String(raw || '')
    .split(/[,\n;|]+/)
    .map((v) => String(v).replace(/[^\d]/g, ''))
    .filter((v) => v.length >= 8 && v.length <= 20)
    .slice(0, 6);
}

async function loadPaySettings() {
  const cash = parseCashList(await getSetting('pay_cash', DEFAULT_CASH_NUMBERS.join(',')));
  const binance = String((await getSetting('pay_binance', DEFAULT_BINANCE_ID)) || '').replace(/[^\d]/g, '');
  PAY = {
    cash: cash.length ? cash : DEFAULT_CASH_NUMBERS.slice(),
    binance: binance || DEFAULT_BINANCE_ID,
  };
  return PAY;
}

// الوسيط اللي عليه أقل عدد أوردرات مفتوحة، عشان الأوردرات تتوزع لو فيه أكتر من وسيط.
async function pickMiddle() {
  const rows = await prep(`SELECT u.id, u.name,
      (SELECT COUNT(*) FROM orders o WHERE o.middle_id = u.id AND o.status NOT IN ('done','canceled')) AS open_orders
    FROM users u WHERE u.role = 'middle' AND u.deleted_at IS NULL
    ORDER BY open_orders ASC, u.id ASC LIMIT 1`).all();
  return rows[0] || null;
}

function makeRefCode(name, id) {
  const base = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
  return `${base || 'player'}${id}`;
}

// ===== 2FA (TOTP) — من غير أي مكتبة خارجية =====
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32encode(buf) {
  let bits = 0; let value = 0; let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function b32decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0; let value = 0; const out = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function totpAt(secret, counter) {
  const key = b32decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter % 0x100000000, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}
function totpVerify(secret, code) {
  const clean = String(code || '').replace(/[^\d]/g, '');
  if (clean.length !== 6 || !secret) return false;
  const step = Math.floor(Date.now() / 30000);
  for (const d of [-1, 0, 1]) {
    if (totpAt(secret, step + d) === clean) return true;
  }
  return false;
}

// أكواد استرجاع لمرة واحدة: بتتخزن مشفرة، وبتظهر للمستخدم مرة واحدة بس وقت إنشائها.
// جهاز موثوق: بعد ما الكود يتقبل مرة، الجهاز بيفضل موثوق من غير مدة.
// بيتشال بس لو خرج من الحساب، أو اتعمل استرجاع باسورد، أو التحقق اتقفل واتشغّل تاني.
const TRUST_DAYS = 730;
const hashDeviceToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function setTrustCookie(res, token) {
  res.setHeader('set-cookie', `tfa=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * TRUST_DAYS}${process.env.COOKIE_SECURE === '0' ? '' : '; Secure'}`);
}

async function logTotp(userId, event) {
  try { await prep('INSERT INTO totp_events(user_id, ts, event) VALUES(?,?,?)').run(userId, now(), String(event).slice(0, 160)); } catch (e) {}
}

async function trustDevice(res, req, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await prep('INSERT INTO trusted_devices(user_id, token_hash, user_agent, created_at, expires_at) VALUES(?,?,?,?,?)')
    .run(userId, hashDeviceToken(token), String(req.headers['user-agent'] || '').slice(0, 160), now(), 'never');
  setTrustCookie(res, token);
}

// الثقة مالهاش مدة: الجهاز بيفضل موثوق لحد ما يتشال بقرار (خروج، استرجاع، أو إعادة تشغيل التحقق).
async function isTrustedDevice(req, userId) {
  const token = parseCookies(req).tfa;
  if (token) {
    const row = await prep('SELECT id FROM trusted_devices WHERE user_id = ? AND token_hash = ?').get(userId, hashDeviceToken(token));
    if (row) return true;
  }
  // تطبيق الموبايل مش بيعتمد على الكوكيز: توكن الجهاز اللي اتعمل بعد دخول ناجح
  // (بعد الكود) هو نفسه إثبات إن الجهاز ده عدّى التحقق قبل كده.
  const auth = String(req.headers.authorization || '');
  const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  if (bearer) {
    const dev = await prep('SELECT user_id FROM device_tokens WHERE token = ?').get(bearer);
    if (dev && Number(dev.user_id) === Number(userId)) return true;
  }
  return false;
}

function makeRecoveryCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 10; i += 1) out += alphabet[crypto.randomInt(alphabet.length)];
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}
const normalizeRecovery = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function transferView(row) {
  if (!row) return null;
  return {
    id: row.id,
    amount: Number(row.amount),
    currency: row.currency,
    dest: row.dest || null,
    reference: row.reference || null,
    paidAt: row.paid_at || null,
    note: row.note || null,
    status: row.status,
    createdAt: row.created_at,
    decidedAt: row.decided_at || null,
  };
}

// ===== تنبيه الأوردرات الواقفة: بنبّه اللي عليه الدور، مرة كل 8 ساعات =====
const NUDGE_COOLDOWN_MS = 8 * 60 * 60 * 1000;

async function shouldNudge(ref, kind) {
  const row = await prep('SELECT created_at FROM nudges WHERE ref = ? AND kind = ?').get(ref, kind);
  const stamp = row ? new Date(row.created_at).getTime() : 0;
  if (stamp && Date.now() - stamp < NUDGE_COOLDOWN_MS) return false;
  await prep('INSERT INTO nudges(ref, kind, created_at) VALUES(?,?,?) ON CONFLICT(ref, kind) DO UPDATE SET created_at = excluded.created_at')
    .run(ref, kind, now());
  return true;
}

async function nudgeStalled() {
  const sixHoursAgo = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
  const tenHoursAgo = new Date(Date.now() - 10 * 3600 * 1000).toISOString();

  const staleRequests = await prep(`SELECT r.id, r.amount, r.owner_id, o.server, o.item
    FROM order_requests r JOIN offers o ON o.id = r.offer_id
    WHERE r.status = 'pending' AND r.created_at < ? ORDER BY r.id LIMIT 50`).all(sixHoursAgo);
  for (const r of staleRequests) {
    if (!(await shouldNudge(`request:${r.id}`, 'order_request'))) continue;
    await addNotice(r.owner_id, 'order_request',
      `طلب لسه مستني موافقتك: ${qtyText(r.item, r.amount)} على ${r.server}. لو مش هتوافق ارفضه عشان الكمية ترجع للسوق.`,
      `request:${r.id}`);
  }

  const staleOrders = await prep(`SELECT o.*, s.name AS seller_name, b.name AS buyer_name
    FROM orders o JOIN users s ON s.id = o.seller_id JOIN users b ON b.id = o.buyer_id
    WHERE o.status NOT IN ('done','canceled') AND COALESCE(o.status_at, o.created_at) < ? ORDER BY o.id LIMIT 50`).all(tenHoursAgo);
  for (const o of staleOrders) {
    if (!(await shouldNudge(`order:${o.id}`, 'order_status'))) continue;
    const where = o.status === 'requested' ? 'مستني الوسيط يحجز السلك'
      : o.status === 'silk' ? 'مستني المشتري يحوّل الفلوس والوسيط يأكدها'
        : o.status === 'paid' ? 'مستني تسليم السلك للمشتري'
          : o.status === 'disputed' ? 'واقف على نزاع' : 'واقف';
    if (o.status === 'silk') {
      await addNotice(o.buyer_id, 'order_status',
        `أوردر ${o.code} واقف من أكتر من 10 ساعات: ${where}. حوّل ${moneyText(o.price, o.currency || 'EGP')} وسجّل التحويل من صفحة الأوردر.`,
        `order:${o.id}`);
      await addNotice(o.middle_id, 'order_status', `أوردر ${o.code} ${where} (${o.seller_name} / ${o.buyer_name}).`, `order:${o.id}`);
    } else if (o.status === 'paid') {
      await addNotice(o.seller_id, 'order_status',
        `فلوس أوردر ${o.code} اتأكدت، والدور على تسليم السلك. الوسيط مستنيك.`, `order:${o.id}`);
      await addNotice(o.middle_id, 'order_status', `أوردر ${o.code} ${where} (${o.seller_name} / ${o.buyer_name}).`, `order:${o.id}`);
    } else {
      await addNotice(o.middle_id, 'order_status', `أوردر ${o.code} ${where} (${o.seller_name} / ${o.buyer_name}).`, `order:${o.id}`);
    }
  }
}

function offerView(row, viewer) {
  const canSeeContact = !!viewer && (viewer.role === 'middle' || row.user_id === viewer.id);
  return {
    id: row.id,
    kind: row.kind,
    server: row.server,
    item: row.item || 'silk',
    amount: row.amount,
    price: row.price,
    contact: canSeeContact ? row.contact : null,
    contactHidden: !canSeeContact,
    note: row.note,
    createdAt: row.created_at,
    seller: row.owner_name,
    sellerPhoto: row.owner_photo ? `/api/user-photo/${row.user_id}` : null,
    ownerId: row.user_id,
    ownerIsMiddle: row.owner_role === 'middle',
    photoUrl: row.photo ? (String(row.photo).startsWith('data:') ? `/api/photo/${row.id}` : `/uploads/${row.photo}`) : null,
    payments: row.payments ? String(row.payments).split(',').filter(Boolean) : [],
    payout: canSeeContact && (row.vodafone || row.binance)
      ? { vodafone: row.vodafone || null, binance: row.binance || null }
      : null,
    payoutHidden: !canSeeContact && !!(row.vodafone || row.binance),
    remaining: Math.max(0, (row.remaining == null ? row.amount : row.remaining) - Number(row.reserved || 0)),
    reserved: Number(row.reserved || 0),
    paused: Number(row.paused || 0) === 1,
    unitPrice: row.unit_price == null ? Math.round((row.price / row.amount) * 1000) : row.unit_price,
    unitPriceUsd: row.unit_price_usd == null ? null : Number(row.unit_price_usd),
    priceUsd: row.price_usd == null ? null : Number(row.price_usd),
    remainingPrice: Math.round(((row.remaining == null ? row.amount : row.remaining) / 1000) * (row.unit_price == null ? (row.price / row.amount) * 1000 : row.unit_price)),
    soldOut: (row.remaining == null ? row.amount : row.remaining) <= 0,
    sellerLastSeen: row.owner_last_seen || null,
  };
}

function orderView(row, viewer) {
  const fee = Math.round((row.price * row.fee_pct) / 100);
  const seesPayout = !!viewer && viewer.role === 'middle';
  return {
    id: row.id,
    code: row.code,
    offerId: row.offer_id,
    kind: row.kind,
    server: row.server,
    item: row.item || 'silk',
    amount: row.amount,
    price: row.price,
    feePct: row.fee_pct,
    fee,
    netToSeller: row.price - fee,
    status: row.status,
    payments: row.payments ? String(row.payments).split(',').filter(Boolean) : [],
    currency: row.currency || 'EGP',
    method: row.method || null,
    statusAt: row.status_at || row.created_at,
    payTo: (seesPayout || (viewer && viewer.id === row.buyer_id))
      ? {
        method: row.pay_method || row.method || 'vodafone',
        binance: PAY.binance,
        cash: PAY.cash,
        chosen: row.pay_to || null,
      }
      : null,
    payout: seesPayout && (row.vodafone || row.binance)
      ? { vodafone: row.vodafone || null, binance: row.binance || null }
      : null,
    agreement: { seller: row.seller_agreed || null, buyer: row.buyer_agreed || null },
    middleSeen: !!row.middle_seen,
    fromWallet: Number(row.from_wallet || 0) === 1,
    walletFunded: Number(row.wallet_funded || 0) === 1,
    createdAt: row.created_at,
    seller: { id: row.seller_id, name: row.seller_name, photoUrl: row.seller_photo ? `/api/user-photo/${row.seller_id}` : null },
    buyer: { id: row.buyer_id, name: row.buyer_name, photoUrl: row.buyer_photo ? `/api/user-photo/${row.buyer_id}` : null },
    middle: { id: row.middle_id, name: row.middle_name, photoUrl: row.middle_photo ? `/api/user-photo/${row.middle_id}` : null },
  };
}

const orderSelect = `
SELECT o.*, s.name AS seller_name, b.name AS buyer_name, m.name AS middle_name,
       s.photo AS seller_photo, b.photo AS buyer_photo, m.photo AS middle_photo,
       s.agreed_at AS seller_agreed, b.agreed_at AS buyer_agreed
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

function publicBase(req) {
  const host = (req && (req.headers['x-forwarded-host'] || req.headers.host)) || 'sromarket.online';
  return `https://${String(host).split(',')[0].trim()}`;
}

/** بيبعت لينك تأكيد الإيميل ويرجّع نتيجة الإرسال زي ما هي. */
async function sendVerifyEmail(req, user) {
  const token = crypto.randomBytes(24).toString('hex');
  await prep('UPDATE users SET email_verify_token = ? WHERE id = ?').run(token, user.id);
  const link = `${publicBase(req)}/verify?t=${token}`;
  const sent = await sendMail({
    to: user.email,
    subject: 'أكّد إيميلك في Sro Market',
    text: `أهلاً ${user.name},

اضغط اللينك ده عشان تأكد إيميلك وتفعّل حسابك في Sro Market:
${link}

اللينك صالح 3 أيام. لو مش انت اللي عملت الحساب، اتجاهل الرسالة.`,
  });
  return { sent, link };
}

async function mailerConfig() {
  const key = process.env.RESEND_API_KEY || (await getSetting('resend_api_key', ''));
  const from = process.env.MAIL_FROM || (await getSetting('mail_from', '')) || 'Sro Market <onboarding@resend.dev>';
  return key ? { key, from } : null;
}

async function sendMail({ to, subject, text }) {
  const cfg = await mailerConfig();
  if (!cfg) return { ok: false, reason: 'no_provider' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: cfg.from, to: [to], subject, text }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, reason: 'provider_error', status: res.status, body: body.slice(0, 300) };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: 'network', detail: String(error && error.message) };
  }
}

// ===== المحفظة =====
const CURRENCIES = ['EGP', 'USD'];
const HOLDING_ID = 0; // حساب الأمانة: الفلوس المحجوزة في أوردرات مفتوحة
const money2 = (v) => Math.round(Number(v || 0) * 100) / 100;

async function withTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

async function walletBalance(userId, currency) {
  const row = await one('SELECT COALESCE(SUM(amount),0) AS b FROM wallet_entries WHERE user_id = ? AND currency = ?', [userId, currency]);
  return money2(row.b);
}

// قفل على مستوى (الحساب + العملة): الحركات على نفس الحساب بتمشي واحدة ورا التانية
async function lockWallet(client, userId, currency) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`wallet:${userId}:${currency}`]);
}

async function postEntry(client, { userId, currency, amount, kind, ref = null, memo = null, actorId = null }) {
  if (!CURRENCIES.includes(currency)) throw new Error('BAD_CURRENCY');
  const amt = money2(amount);
  if (!amt) throw new Error('ZERO_AMOUNT');
  await lockWallet(client, userId, currency);
  const cur = await client.query('SELECT COALESCE(SUM(amount),0) AS b FROM wallet_entries WHERE user_id = $1 AND currency = $2', [userId, currency]);
  const next = money2(Number(cur.rows[0].b) + amt);
  if (next < 0) throw new Error('INSUFFICIENT');
  await client.query(
    'INSERT INTO wallet_entries(user_id, currency, amount, kind, ref, memo, actor_id, balance_after, created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [userId, currency, amt, kind, ref, memo, actorId, next, now()]
  );
  return next;
}

const orderCurrency = (order) => (String(order.currency || '').toUpperCase() === 'USD' ? 'USD' : 'EGP');

// حجز مبلغ الأوردر من محفظة المشتري لصندوق الأمانة
async function walletFundOrder(client, order, actorId) {
  const currency = orderCurrency(order);
  const amount = money2(order.price);
  if (amount <= 0) throw new Error('BAD_AMOUNT');
  await postEntry(client, { userId: order.buyer_id, currency, amount: -amount, kind: 'order_payment', ref: order.code, memo: `حجز مبلغ أوردر ${order.code}`, actorId });
  await postEntry(client, { userId: HOLDING_ID, currency, amount, kind: 'order_holding', ref: order.code, memo: `أمانة أوردر ${order.code}`, actorId });
}

// تسليم الأمانة: صافي للبايع + عمولة للوسيط
async function walletReleaseOrder(client, order, actorId) {
  const currency = orderCurrency(order);
  const price = money2(order.price);
  const feePct = Number(order.fee_pct || 0);
  const fee = money2((price * feePct) / 100);
  const net = money2(price - fee);
  await postEntry(client, { userId: HOLDING_ID, currency, amount: -price, kind: 'order_release', ref: order.code, memo: `تسليم أمانة أوردر ${order.code}`, actorId });
  await postEntry(client, { userId: order.seller_id, currency, amount: net, kind: 'seller_payout', ref: order.code, memo: `صافي أوردر ${order.code} بعد عمولة ${feePct}%`, actorId });
  if (fee > 0) {
    await postEntry(client, { userId: order.middle_id, currency, amount: fee, kind: 'commission', ref: order.code, memo: `عمولة أوردر ${order.code}`, actorId });
  }
  return { price, fee, net };
}

// رجوع الفلوس للمشتري لو الأوردر اتلغى وهو محجوز من المحفظة
async function walletRefundOrder(client, order, actorId) {
  const currency = orderCurrency(order);
  const amount = money2(order.price);
  await postEntry(client, { userId: HOLDING_ID, currency, amount: -amount, kind: 'order_refund', ref: order.code, memo: `إرجاع أمانة أوردر ${order.code}`, actorId });
  await postEntry(client, { userId: order.buyer_id, currency, amount, kind: 'refund', ref: order.code, memo: `استرجاع مبلغ أوردر ${order.code}`, actorId });
}

const KIND_AR = {
  deposit: 'إيداع',
  withdrawal: 'سحب',
  order_payment: 'دفع أوردر',
  order_holding: 'حجز أمانة',
  order_release: 'تسليم أمانة',
  seller_payout: 'صافي للبايع',
  commission: 'عمولة',
  order_refund: 'إرجاع أمانة',
  refund: 'استرجاع',
  correction: 'تصحيح',
};

const STATUS_AR = {
  requested: 'الأوردر اتفتح ومستني حجز السلك',
  silk: 'السلك اتحجز ومستني تحويل الفلوس',
  paid: 'الفلوس اتحولت ومستني تسليم السلك',
  done: 'الأوردر خلص',
  canceled: 'الأوردر اتلغى',
};

// ترتيب موحد لكل قوائم الأوردرات: المفتوح الأول وبعده المقفول (خلص/اتلغى).
const OPEN_FIRST = "CASE WHEN o.status IN ('done','canceled') THEN 1 ELSE 0 END, o.id DESC";

const APP_URL = 'https://sromarket.online';
const { say, normLang } = require('./server-strings');

// لغة صاحب الحساب: كل إشعار أو إيميل بيتكتب بلغته هو، مش بلغة اللي بعته.
async function langOfUser(userId) {
  try {
    const row = await prep('SELECT lang FROM users WHERE id = ?').get(userId);
    return normLang(row && row.lang);
  } catch (error) { return 'ar'; }
}

async function notice(userId, kind, template, params, ref) {
  const lang = await langOfUser(userId);
  return addNotice(userId, kind, say(lang, template, params), ref);
}

async function mailTo(userId, subjectTpl, subjectParams, bodyTpl, bodyParams) {
  const lang = await langOfUser(userId);
  return emailParty(userId, say(lang, subjectTpl, subjectParams), say(lang, bodyTpl, bodyParams));
}

// تنبيه إيميل لطرف في أوردر. بيتبعت في الخلفية ومش بيوقف الطلب لو الإرسال فشل.
async function emailParty(userId, subject, text) {
  try {
    const row = await prep('SELECT name, email, email_alerts FROM users WHERE id = ?').get(userId);
    if (!row || !row.email) return;
    if (row.email_alerts != null && Number(row.email_alerts) === 0) return;
    const out = await sendMail({ to: row.email, subject, text: `${text}\n\n— Sro Market\n${APP_URL}` });
    if (!out.ok) console.error('email alert not sent', userId, out.reason, out.status || '', String(out.body || '').slice(0, 140));
  } catch (error) {
    console.error('email alert failed', String(error && error.message));
  }
}

function codeHash(email, code) {
  return crypto.createHash('sha256').update(`${String(email).toLowerCase()}:${code}:sromarket`).digest('hex');
}

function validEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (email.length < 6 || email.length > 120) return null;
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) return null;
  return email;
}

async function googleClientSecret() {
  if (process.env.GOOGLE_CLIENT_SECRET) return process.env.GOOGLE_CLIENT_SECRET;
  const row = await prep('SELECT value FROM settings WHERE key = ?').get('google_client_secret');
  return row && row.value ? String(row.value) : null;
}

function googleRedirectUri(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'sromarket.online';
  return `https://${String(host).split(',')[0].trim()}/auth/google/callback`;
}

async function googleClientId() {
  if (process.env.GOOGLE_CLIENT_ID) return process.env.GOOGLE_CLIENT_ID;
  const row = await prep('SELECT value FROM settings WHERE key = ?').get('google_client_id');
  return row && row.value ? String(row.value) : null;
}

function normalizePhone(input) {
  let digits = String(input || '').replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = digits.slice(4);
  else if (digits.startsWith('20')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (!/^1[0125][0-9]{8}$/.test(digits)) return null;
  return `0${digits}`;
}

async function handleApi(req, res, pathname) {
  const user = await currentUser(req);
  const method = req.method;

  // حساب عنده إيميل ومأكدوش: مفيش أي وصول غير لشاشة التأكيد وإعادة الإرسال.
  const VERIFY_ALLOWED = ['/api/me', '/api/email/resend-verify', '/api/email/resend-verify-public', '/api/signup/verify', '/api/logout', '/api/config', '/api/app/version', '/api/native/version', '/api/push/key', '/api/notices/read'];
  if (user && user.email && !user.emailVerified && !user.emailSoft && !VERIFY_ALLOWED.includes(pathname)) {
    return json(res, 403, {
      error: 'لازم تأكد إيميلك الأول. افتح الرسالة اللي بعتناها على ' + user.email + ' واضغط اللينك، وبعدها كل حاجة هتشتغل.',
      needsVerify: true,
      email: user.email,
    });
  }

  // المحفظة اتشالت من التطبيق: مفيش فلوس بتتحفظ جوه التطبيق خلاص.
  if (pathname === '/api/wallet' || pathname.startsWith('/api/wallet/') || pathname.startsWith('/api/admin/wallet')) {
    return json(res, 410, { error: 'المحفظة اتشالت من التطبيق. الدفع بقى بره التطبيق بس.', walletRemoved: true });
  }

  // ===== لينك الدعوة =====
  if (pathname === '/api/referral' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const row = await prep('SELECT id, name, ref_code FROM users WHERE id = ?').get(user.id);
    let code = row ? row.ref_code : null;
    if (!code) {
      code = makeRefCode(user.name, user.id);
      const clash = await prep('SELECT 1 FROM users WHERE lower(ref_code) = lower(?)').get(code);
      if (clash) code = `${code}${crypto.randomInt(100, 999)}`;
      await prep('UPDATE users SET ref_code = ? WHERE id = ?').run(code, user.id);
    }
    const count = Number((await prep('SELECT COUNT(*) AS n FROM users WHERE referred_by = ? AND deleted_at IS NULL').get(user.id)).n);
    return json(res, 200, { code, link: `${publicBase(req)}/?ref=${encodeURIComponent(code)}`, count });
  }

  // ===== تاريخ أسعار السيرفر =====
  if (pathname === '/api/prices' && method === 'GET') {
    const q = new URL(req.url, 'http://local');
    const serverName = String(q.searchParams.get('server') || '').slice(0, 40);
    const priceItem = q.searchParams.get('item') === 'gold' ? 'gold' : 'silk';
    const params = [priceItem];
    let where = "status = 'done' AND item = ?";
    if (serverName) { where += ' AND server = ?'; params.push(serverName); }
    const days = await prep(`SELECT left(COALESCE(status_at, created_at), 10) AS day, COUNT(*) AS n,
        AVG(CASE WHEN currency = 'EGP' THEN price * 1000.0 / NULLIF(amount, 0) END) AS avg_egp,
        AVG(CASE WHEN currency = 'USD' THEN price * 1000.0 / NULLIF(amount, 0) END) AS avg_usd
      FROM orders WHERE ${where} GROUP BY 1 ORDER BY 1 DESC LIMIT 14`).all(...params);
    const bparams = [priceItem];
    let bwhere = 'item = ? AND (COALESCE(remaining, amount) - COALESCE(reserved, 0)) > 0';
    if (serverName) { bwhere += ' AND server = ?'; bparams.push(serverName); }
    const best = await prep(`SELECT MIN(NULLIF(unit_price, 0)) AS egp, MIN(NULLIF(unit_price_usd, 0)) AS usd, COUNT(*) AS n
      FROM offers WHERE ${bwhere}`).get(...bparams);
    return json(res, 200, {
      server: serverName,
      item: priceItem,
      best: {
        egp: best && best.egp ? Number(best.egp) : null,
        usd: best && best.usd ? Number(best.usd) : null,
        ads: Number(best ? best.n : 0),
      },
      days: days.slice().reverse().map((d) => ({
        day: d.day,
        deals: Number(d.n),
        avgEgp: d.avg_egp ? Math.round(Number(d.avg_egp)) : null,
        avgUsd: d.avg_usd ? Math.round(Number(d.avg_usd) * 100) / 100 : null,
      })),
    });
  }

  // ===== 2FA على الحساب =====
  if (pathname === '/api/2fa/setup' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const secret = b32encode(crypto.randomBytes(20));
    // المفتاح الجديد بيتحفظ كـ«معلّق» لحد ما الكود يتأكد. ممنوع أي إعداد جديد يقفل
    // تحقق شغال بالفعل: كان ده بيطفي الحماية لمجرد إن حد دوس «شغّل التحقق» تاني.
    await prep('UPDATE users SET totp_pending = ? WHERE id = ?').run(secret, user.id);
    await logTotp(user.id, 'setup: pending stored');
    const label = encodeURIComponent(`Sro Market:${user.name}`);
    return json(res, 200, {
      secret,
      uri: `otpauth://totp/${label}?secret=${secret}&issuer=Sro%20Market&digits=6&period=30`,
    });
  }

  if (pathname === '/api/2fa/enable' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const row = await prep('SELECT totp_secret, totp_pending FROM users WHERE id = ?').get(user.id);
    const candidates = [row && row.totp_secret, row && row.totp_pending].filter(Boolean);
    if (!candidates.length) return json(res, 400, { error: 'ابدأ إعداد الـ2FA الأول.' });
    // الكود بيتقبل من المفتاح الشغال أو من مفتاح جديد معلّق. كده ضغطة إعداد زيادة
    // مش بتقفل التحقق ولا بتخلي الكود اللي في تطبيق المصادقة يترفض.
    let candidate = null;
    for (const c of candidates) { if (totpVerify(c, body.code)) { candidate = c; break; } }
    if (!candidate) {
      await logTotp(user.id, 'enable: code rejected');
      return json(res, 400, { error: 'الكود غلط. اتأكد من الساعة في موبايلك وجرب تاني.' });
    }
    await prep('UPDATE users SET totp_secret = ?, totp_pending = NULL, totp_on = 1 WHERE id = ?').run(candidate, user.id);
    // التحقق اتشغّل من جديد: كل الأجهزة القديمة لازم تسأل عن الكود تاني، والجهاز ده بس يفضل موثوق.
    await prep('DELETE FROM trusted_devices WHERE user_id = ?').run(user.id);
    await trustDevice(res, req, user.id).catch(() => {});
    // الأجهزة التانية لازم تسأل عن الكود من جديد، والجهاز اللي فعّل هو اللي بيفضل داخل.
    const enableBearer = String(req.headers.authorization || '');
    const keepTok = enableBearer.toLowerCase().startsWith('bearer ') ? enableBearer.slice(7).trim() : '';
    if (keepTok) await prep('DELETE FROM device_tokens WHERE user_id = ? AND token <> ?').run(user.id, keepTok);
    await logTotp(user.id, 'enable: stored totp_on=1');
    return json(res, 200, { ok: true, totpOn: true });
  }

  if (pathname === '/api/2fa/disable' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const row = await prep('SELECT pass_hash, totp_on FROM users WHERE id = ?').get(user.id);
    if (!row || !checkPassword(String(body.password || ''), row.pass_hash)) return json(res, 400, { error: 'الباسورد غلط.' });
    await prep('UPDATE users SET totp_on = 0, totp_secret = NULL, totp_pending = NULL WHERE id = ?').run(user.id);
    await prep('DELETE FROM trusted_devices WHERE user_id = ?').run(user.id);
    await logTotp(user.id, 'disable: totp_on=0');
    res.setHeader('set-cookie', 'tfa=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
    return json(res, 200, { ok: true, totpOn: false });
  }

  if (pathname === '/api/2fa/recovery' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const row = await prep('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL').get(user.id);
    return json(res, 200, { remaining: Number(row.n || 0), enabled: Number(user.totp_on || 0) === 1 });
  }

  if (pathname === '/api/2fa/recovery' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const me = await prep('SELECT pass_hash FROM users WHERE id = ?').get(user.id);
    if (!me || !checkPassword(String(body.password || ''), me.pass_hash)) return json(res, 400, { error: 'الباسورد غلط.' });
    await prep('DELETE FROM recovery_codes WHERE user_id = ?').run(user.id);
    const codes = [];
    for (let i = 0; i < 8; i += 1) {
      const code = makeRecoveryCode();
      codes.push(code);
      await prep('INSERT INTO recovery_codes(user_id, code_hash, created_at) VALUES(?,?,?)')
        .run(user.id, hashPassword(normalizeRecovery(code)), now());
    }
    return json(res, 200, { codes, remaining: codes.length });
  }

  // ===== بيانات استلام الفلوس (للمسؤول) =====
  if (pathname === '/api/admin/payments' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'ده إعداد المسؤول بس.' });
    return json(res, 200, { cash: PAY.cash, binance: PAY.binance });
  }

  if (pathname === '/api/admin/payments' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'ده إعداد المسؤول بس.' });
    const body = await readBody(req);
    const raw = Array.isArray(body.cash) ? body.cash.join(',') : String(body.cash || '');
    const cash = parseCashList(raw);
    if (!cash.length) return json(res, 400, { error: 'اكتب رقم فودافون كاش واحد على الأقل.' });
    const binance = String(body.binance == null ? PAY.binance : body.binance).replace(/[^\d]/g, '');
    if (binance && binance.length < 5) return json(res, 400, { error: 'معرف بينانس لازم يكون أرقام.' });
    await setSetting('pay_cash', cash.join(','));
    if (binance) await setSetting('pay_binance', binance);
    await loadPaySettings();
    return json(res, 200, { cash: PAY.cash, binance: PAY.binance });
  }

  if (pathname === '/api/me' && method === 'GET') {
    const notices = user
      ? await prep('SELECT id, kind, body, ref, created_at, read_at FROM notices WHERE user_id = ? ORDER BY id DESC LIMIT 10').all(user.id)
      : [];
    // للمسؤول بس: القيم المتخزنة فعلًا في الصف، عشان الحالة تتحسم من الداتا مش من التخمين.
    let totpDebug = null;
    if (user && (user.role === 'admin' || user.role === 'middle')) {
      const row = await prep('SELECT totp_on, totp_secret, totp_pending FROM users WHERE id = ?').get(user.id);
      const dev = await prep('SELECT COUNT(*) AS n FROM trusted_devices WHERE user_id = ?').get(user.id);
      const events = await prep('SELECT ts, event FROM totp_events WHERE user_id = ? ORDER BY id DESC LIMIT 6').all(user.id).catch(() => []);
      totpDebug = {
        on: Number(row && row.totp_on) === 1,
        secret: !!(row && row.totp_secret),
        pending: !!(row && row.totp_pending),
        devices: Number((dev && dev.n) || 0),
        events: (events || []).map((e) => `${String(e.ts).slice(11, 19)} ${e.event}`),
      };
    }
    return json(res, 200, {
      user,
      feePct: Number(await getSetting('fee_pct', '5')),
      totpOn: !!(user && Number(user.totp_on) === 1),
      totpDebug,
      notices: notices.map((n) => ({ id: n.id, kind: n.kind, body: n.body, ref: n.ref || null, createdAt: n.created_at, readAt: n.read_at })),
    });
  }

  // إعادة إرسال لينك التأكيد من غير تسجيل دخول (لحساب لسه ما دخلش).
  if (pathname === '/api/email/resend-verify-public' && method === 'POST') {
    const body = await readBody(req);
    const email = validEmail(body.email);
    if (!email) return json(res, 400, { error: 'الإيميل مش مظبوط.' });
    const row = await prep('SELECT id, name, email, email_verified_at FROM users WHERE lower(email) = ?').get(email);
    if (!row) return json(res, 200, { sent: true });
    if (row.email_verified_at) return json(res, 200, { alreadyVerified: true });
    const mail = await sendVerifyEmail(req, row);
    return json(res, 200, { sent: mail.sent.ok });
  }

  // لينك تأكيد تغيير الباسورد: التغيير مش بيسري غير لما يتفتح.
  if (pathname === '/confirm-password' && method === 'GET') {
    const t = String(new URL(req.url, 'https://x').searchParams.get('t') || '').trim();
    const row = t ? await prep("SELECT * FROM password_changes WHERE token = ? AND used = 0 AND COALESCE(kind,'change') = 'change'").get(t) : null;
    if (!row || Date.now() > Date.parse(row.expires_at)) {
      res.writeHead(302, { location: '/?password=bad' });
      res.end();
      return true;
    }
    await prep('UPDATE users SET pass_hash = ? WHERE id = ?').run(row.pass_hash, row.user_id);
    await prep('UPDATE password_changes SET used = 1 WHERE id = ?').run(row.id);
    await prep('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
    res.writeHead(302, { location: '/?password=ok' });
    res.end();
    return true;
  }

  // لينك تأكيد الإيميل: بيفتح من الرسالة ويأكد الحساب على طول.
  if (pathname === '/verify' && method === 'GET') {
    const t = String(new URL(req.url, 'https://x').searchParams.get('t') || '').trim();
    if (!t) {
      res.writeHead(302, { location: '/?verify=missing' });
      res.end();
      return true;
    }
    const row = await prep('SELECT id, email_verified_at FROM users WHERE email_verify_token = ?').get(t);
    if (!row) {
      res.writeHead(302, { location: '/?verify=bad' });
      res.end();
      return true;
    }
    if (!row.email_verified_at) {
      await prep('UPDATE users SET email_verified_at = ?, email_verify_token = NULL WHERE id = ?').run(now(), row.id);
    } else {
      await prep('UPDATE users SET email_verify_token = NULL WHERE id = ?').run(row.id);
    }
    res.writeHead(302, { location: '/?verify=ok' });
    res.end();
    return true;
  }

  if (pathname === '/auth/google/start' && method === 'GET') {
    const cid = await googleClientId();
    if (!cid) return json(res, 400, { error: 'تسجيل الدخول بجوجل مش متفعّل.' });
    const state = crypto.randomBytes(16).toString('hex');
    const fromApp = new URL(req.url, 'https://x').searchParams.get('app') === '1';
    const cookies = [`gstate=${state}; HttpOnly; Path=/; SameSite=Lax; Max-Age=600${process.env.COOKIE_SECURE === '0' ? '' : '; Secure'}`];
    if (fromApp) cookies.push(`gapp=1; HttpOnly; Path=/; SameSite=Lax; Max-Age=600${process.env.COOKIE_SECURE === '0' ? '' : '; Secure'}`);
    res.setHeader('set-cookie', cookies);
    const params = new URLSearchParams({
      client_id: cid,
      redirect_uri: googleRedirectUri(req),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    res.writeHead(302, { location: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
    res.end();
    return true;
  }

  if (pathname === '/auth/google/callback' && method === 'GET') {
    const url = new URL(req.url, 'https://x');
    const code = url.searchParams.get('code') || '';
    const state = url.searchParams.get('state') || '';
    const cookieState = parseCookies(req).gstate || '';
    if (!code || !state || state !== cookieState) {
      res.writeHead(302, { location: '/?auth=failed' });
      res.end();
      return true;
    }
    const cid = await googleClientId();
    const secret = await googleClientSecret();
    if (!cid || !secret) { res.writeHead(302, { location: '/?auth=failed' }); res.end(); return true; }
    let email = null;
    let name = '';
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: cid, client_secret: secret, redirect_uri: googleRedirectUri(req), grant_type: 'authorization_code' }),
      });
      const tokens = await tokenRes.json();
      if (!tokenRes.ok || !tokens.id_token) throw new Error('token exchange failed');
      const payload = JSON.parse(Buffer.from(String(tokens.id_token).split('.')[1], 'base64').toString('utf8'));
      if (String(payload.aud) !== String(cid)) throw new Error('bad audience');
      if (!(payload.email_verified === true || String(payload.email_verified) === 'true')) throw new Error('email not verified');
      email = String(payload.email || '').toLowerCase();
      name = String(payload.name || '').slice(0, 26);
    } catch (e) {
      res.writeHead(302, { location: '/?auth=failed' });
      res.end();
      return true;
    }
    if (!email) { res.writeHead(302, { location: '/?auth=failed' }); res.end(); return true; }
    let row = await prep('SELECT * FROM users WHERE lower(email) = ?').get(email);
    if (!row) {
      let base = name.trim() || email.split('@')[0].slice(0, 20) || 'لاعب';
      let uniq = base;
      let n = 1;
      while (await prep('SELECT 1 FROM users WHERE lower(name) = lower(?)').get(uniq)) { uniq = `${base}${n}`; n += 1; }
      const count = Number((await prep('SELECT COUNT(*) AS n FROM users WHERE is_demo = 0').get()).n);
      const role = count === 0 ? 'middle' : 'user';
      const ins = await prep('INSERT INTO users(name, pass_hash, role, created_at, email, email_verified_at, agreed_at) VALUES(?,?,?,?,?,?,?) RETURNING id')
        .run(uniq, hashPassword(crypto.randomBytes(18).toString('hex')), role, now(), email, now(), now());
      row = await prep('SELECT * FROM users WHERE id = ?').get(ins.rows[0].id);
    } else if (!row.email_verified_at) {
      await prep('UPDATE users SET email_verified_at = ? WHERE id = ?').run(now(), row.id);
    }
    if (parseCookies(req).gapp === '1') {
      // الدخول جاي من التطبيق: بنسلّم الجلسة للتطبيق بكود بيستخدم مرة واحدة
      const handoff = crypto.randomBytes(24).toString('hex');
      await prep('INSERT INTO app_handoffs(code, user_id, created_at) VALUES(?,?,?)').run(handoff, row.id, now());
      await prep('DELETE FROM app_handoffs WHERE created_at < ?').run(new Date(Date.now() - 10 * 60 * 1000).toISOString());
      res.setHeader('set-cookie', 'gapp=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
      res.writeHead(302, { location: `sromarket://auth?code=${handoff}` });
      res.end();
      return true;
    }
    const token = crypto.randomBytes(32).toString('hex');
    await prep('INSERT INTO sessions(token, user_id, created_at) VALUES(?,?,?)').run(token, row.id, now());
    setSessionCookie(res, token);
    res.writeHead(302, { location: '/' });
    res.end();
    return true;
  }

  if (pathname === '/api/app/handoff' && method === 'POST') {
    const body = await readBody(req);
    const code = String(body.code || '').trim();
    if (!code) return json(res, 400, { error: 'الكود مش موجود.' });
    const row = await prep('SELECT * FROM app_handoffs WHERE code = ?').get(code);
    if (!row || row.used) return json(res, 400, { error: 'الكود مش صالح، جرب تدخل تاني.' });
    const age = Date.now() - new Date(row.created_at).getTime();
    if (!Number.isFinite(age) || age > 5 * 60 * 1000) return json(res, 400, { error: 'الكود انتهت صلاحيته، جرب تدخل تاني.' });
    await prep('UPDATE app_handoffs SET used = 1 WHERE code = ?').run(code);
    const target = await prep('SELECT id, name, role, suspended, deleted_at FROM users WHERE id = ?').get(row.user_id);
    if (!target || target.deleted_at) return json(res, 400, { error: 'الحساب مش موجود.' });
    if (target.suspended) return json(res, 403, { error: 'الحساب ده موقوف. كلّم المسؤول من صفحة المساعدة والدعم.' });
    const token = crypto.randomBytes(32).toString('hex');
    await prep('INSERT INTO sessions(token, user_id, created_at) VALUES(?,?,?)').run(token, target.id, now());
    setSessionCookie(res, token);
    return json(res, 200, { ok: true, user: { id: target.id, name: target.name, role: target.role } });
  }

  if (pathname === '/api/config' && method === 'GET') {
    return json(res, 200, {
      googleClientId: await googleClientId(),
      emailSignup: !!(await mailerConfig()),
      usdEgp: Number(await getSetting('usd_egp', '50')),
      middle: await (async () => {
        const m = await pickMiddle();
        return m ? { id: m.id, name: m.name } : null;
      })(),
    });
  }

  if (pathname === '/api/app/device' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const token = `srd_${crypto.randomBytes(24).toString('hex')}`;
    await prep('INSERT INTO device_tokens(token, user_id, created_at, user_agent) VALUES(?,?,?,?)')
      .run(token, user.id, now(), String(req.headers['user-agent'] || '').slice(0, 120));
    await prep('DELETE FROM device_tokens WHERE user_id = ? AND token NOT IN (SELECT token FROM device_tokens WHERE user_id = ? ORDER BY created_at DESC LIMIT 5)').run(user.id, user.id);
    return json(res, 200, { token });
  }

  if (pathname === '/api/agree' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!user.agreedAt) await prep('UPDATE users SET agreed_at = ? WHERE id = ?').run(now(), user.id);
    const fresh = await prep('SELECT agreed_at FROM users WHERE id = ?').get(user.id);
    return json(res, 200, { agreedAt: fresh.agreed_at || null });
  }

  if (pathname === '/api/auth/google' && method === 'POST') {
    const expectedClient = await googleClientId();
    if (!expectedClient) return json(res, 400, { error: 'تسجيل الدخول بجوجل مش متفعّل على السيرفر.' });
    const body = await readBody(req);
    const credential = String(body.credential || '');
    if (!credential) return json(res, 400, { error: 'مفيش بيانات من جوجل.' });
    let info = null;
    try {
      const res2 = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
      if (res2.ok) info = await res2.json();
    } catch (e) { info = null; }
    if (!info || String(info.aud) !== String(expectedClient)) return json(res, 401, { error: 'تسجيل الدخول بجوجل مش مظبوط، جرب تاني.' });
    if (!(info.email_verified === true || String(info.email_verified) === 'true')) return json(res, 401, { error: 'إيميل جوجل ده مش متأكد.' });
    const email = String(info.email || '').trim().toLowerCase();
    if (!email) return json(res, 401, { error: 'جوجل مابعتش إيميل.' });
    let row = await prep('SELECT * FROM users WHERE lower(email) = ?').get(email);
    if (!row) {
      let base = String(info.name || email.split('@')[0]).trim().slice(0, 26) || 'لاعب';
      let name = base;
      let n = 1;
      while (await prep('SELECT 1 FROM users WHERE lower(name) = lower(?)').get(name)) { name = `${base}${n}`; n += 1; }
      const count = Number((await prep('SELECT COUNT(*) AS n FROM users WHERE is_demo = 0').get()).n);
      const role = count === 0 ? 'middle' : 'user';
      const info2 = await prep('INSERT INTO users(name, pass_hash, role, created_at, email, agreed_at) VALUES(?,?,?,?,?,?) RETURNING id')
        .run(name, hashPassword(crypto.randomBytes(18).toString('hex')), role, now(), email, now());
      row = await prep('SELECT * FROM users WHERE id = ?').get(info2.rows[0].id);
    }
    const token = crypto.randomBytes(32).toString('hex');
    await prep('INSERT INTO sessions(token, user_id, created_at) VALUES(?,?,?)').run(token, row.id, now());
    setSessionCookie(res, token);
    return json(res, 200, { user: { id: row.id, name: row.name, role: row.role, perm: permOf(row) } });
  }

  // تسجيل بالإيميل: الحساب بيتعمل على طول ويفضل «مش متأكد» لحد ما يدوس لينك التأكيد.
  if (pathname === '/api/signup/start' && method === 'POST') {
    const body = await readBody(req);
    const email = validEmail(body.email);
    const password = String(body.password || '');
    const agree = body.agree === true || body.agree === 'true' || body.agree === 1;
    if (!email) return json(res, 400, { error: 'اكتب إيميل صح، زي name@gmail.com.' });
    if (password.length < 6) return json(res, 400, { error: 'الباسورد لازم 6 حروف أو أكتر.' });
    if (!agree) return json(res, 400, { error: 'لازم توافق على اتفاقية الاستخدام عشان تعمل حساب.' });
    const existing = await prep('SELECT * FROM users WHERE lower(email) = ?').get(email);
    if (existing && existing.email_verified_at) return json(res, 409, { error: 'الإيميل ده متسجل بالفعل. سجل دخول بيه.' });
    if (!(await mailerConfig())) return json(res, 503, { error: 'إرسال إيميل التأكيد مش متفعّل على السيرفر لسه.', mailNotConfigured: true });

    let user = existing;
    if (!user) {
      let base = String(body.name || '').trim().slice(0, 30);
      if (base.length < 2) base = email.split('@')[0].slice(0, 20) || 'لاعب';
      let name = base;
      let n = 1;
      while (await prep('SELECT 1 FROM users WHERE lower(name) = lower(?)').get(name)) { name = `${base}${n}`; n += 1; }
      const count = Number((await prep('SELECT COUNT(*) AS n FROM users WHERE is_demo = 0').get()).n);
      const role = count === 0 ? 'middle' : 'user';
      const info = await prep('INSERT INTO users(name, pass_hash, role, created_at, email, agreed_at) VALUES(?,?,?,?,?,?) RETURNING id')
        .run(name, hashPassword(password), role, now(), email, now());
      user = await prep('SELECT * FROM users WHERE id = ?').get(info.rows[0].id);
    } else {
      await prep('UPDATE users SET pass_hash = ?, agreed_at = ? WHERE id = ?').run(hashPassword(password), now(), user.id);
    }

    // لينك الدعوة: لو جاي من حد، بنسجل مين دعاه.
    const refCode = String(body.ref || '').trim().slice(0, 30);
    if (refCode) {
      const inviter = await prep('SELECT id FROM users WHERE lower(ref_code) = lower(?)').get(refCode);
      if (inviter && inviter.id !== user.id) await prep('UPDATE users SET referred_by = ? WHERE id = ?').run(inviter.id, user.id);
    }
    if (!user.ref_code) {
      await prep('UPDATE users SET ref_code = ? WHERE id = ?').run(makeRefCode(user.name, user.id), user.id);
    }

    // التسجيل مبيعملش جلسة: الحساب مش بيدخل غير بعد تأكيد الإيميل.
    const mail = await sendVerifyEmail(req, user);
    const mailBody = String(mail.sent.body || '');
    const limited = /own email address|verify a domain/i.test(mailBody);
    return json(res, 200, {
      user: { id: user.id, name: user.name, role: user.role, perm: permOf(user), email: user.email, emailVerified: false },
      email,
      sent: mail.sent.ok,
      mailLimited: limited,
      mailReason: mail.sent.ok ? null : (mail.sent.reason || 'provider_error'),
    });
  }

  // إعادة إرسال لينك التأكيد من داخل الحساب.
  if (pathname === '/api/email/resend-verify' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!user.email) return json(res, 400, { error: 'مفيش إيميل على الحساب.' });
    if (user.emailVerified) return json(res, 200, { alreadyVerified: true });
    const row = await prep('SELECT email_verify_token, id, name, email FROM users WHERE id = ?').get(user.id);
    const mail = await sendVerifyEmail(req, row);
    const limited = /own email address|verify a domain/i.test(String(mail.sent.body || ''));
    return json(res, 200, { sent: mail.sent.ok, mailLimited: limited, email: row.email });
  }

  if (pathname === '/api/signup/resend' && method === 'POST') {
    const body = await readBody(req);
    const email = validEmail(body.email);
    if (!email) return json(res, 400, { error: 'الإيميل مش مظبوط.' });
    const mailer = await mailerConfig();
    if (!mailer) return json(res, 503, { error: 'إرسال كود التفعيل مش متفعّل على السيرفر لسه.', mailNotConfigured: true });
    const last = await prep("SELECT * FROM email_codes WHERE lower(email) = ? AND purpose = 'signup' ORDER BY id DESC LIMIT 1").get(email);
    if (!last) return json(res, 400, { error: 'مفيش طلب تسجيل للإيميل ده. ابدأ التسجيل من الأول.' });
    if (Date.now() - Date.parse(last.created_at) < 45_000) return json(res, 429, { error: 'استنى شوية قبل ما تطلب كود تاني.' });
    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    await prep('INSERT INTO email_codes(email, code_hash, purpose, expires_at, created_at, name, pass_hash) VALUES(?,?,?,?,?,?,?)')
      .run(email, codeHash(email, code), 'signup', expiresAt, now(), last.name, last.pass_hash);
    const sent = await sendMail({
      to: email,
      subject: 'كود تفعيل حسابك في Sro Market',
      text: `كود التفعيل بتاعك في Sro Market: ${code}\n\nالكود صالح 15 دقيقة.`,
    });
    if (!sent.ok) return json(res, 502, { error: 'الكود مابعتش. جرب تاني بعد شوية.' });
    return json(res, 200, { sent: true, email });
  }

  if (pathname === '/api/signup/verify' && method === 'POST') {
    const body = await readBody(req);
    const email = validEmail(body.email);
    const code = String(body.code || '').replace(/\s/g, '');
    if (!email) return json(res, 400, { error: 'الإيميل مش مظبوط.' });
    if (!/^[0-9]{6}$/.test(code)) return json(res, 400, { error: 'الكود 6 أرقام.' });
    const row = await prep("SELECT * FROM email_codes WHERE lower(email) = ? AND purpose = 'signup' AND used = 0 ORDER BY id DESC LIMIT 1").get(email);
    if (!row) return json(res, 400, { error: 'مفيش كود مبعوت للإيميل ده. اطلب كود جديد.' });
    if (row.attempts >= 6) return json(res, 429, { error: 'جربت كتير. اطلب كود جديد.' });
    if (Date.now() > Date.parse(row.expires_at)) return json(res, 400, { error: 'الكود انتهت صلاحيته. اطلب كود جديد.' });
    if (codeHash(email, code) !== row.code_hash) {
      await prep('UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?').run(row.id);
      return json(res, 400, { error: 'الكود غلط. راجع الرسالة وجرب تاني.' });
    }
    await prep('UPDATE email_codes SET used = 1 WHERE id = ?').run(row.id);
    let user = await prep('SELECT * FROM users WHERE lower(email) = ?').get(email);
    if (!user) {
      let base = String(row.name || '').trim();
      if (base.length < 2) base = email.split('@')[0].slice(0, 20) || 'لاعب';
      let name = base;
      let n = 1;
      while (await prep('SELECT 1 FROM users WHERE lower(name) = lower(?)').get(name)) { name = `${base}${n}`; n += 1; }
      const count = Number((await prep('SELECT COUNT(*) AS n FROM users WHERE is_demo = 0').get()).n);
      const role = count === 0 ? 'middle' : 'user';
      const info = await prep('INSERT INTO users(name, pass_hash, role, created_at, email, email_verified_at, agreed_at) VALUES(?,?,?,?,?,?,?) RETURNING id')
        .run(name, row.pass_hash || hashPassword(crypto.randomBytes(18).toString('hex')), role, now(), email, now(), now());
      user = await prep('SELECT * FROM users WHERE id = ?').get(info.rows[0].id);
    }
    const token = crypto.randomBytes(32).toString('hex');
    await prep('INSERT INTO sessions(token, user_id, created_at) VALUES(?,?,?)').run(token, user.id, now());
    setSessionCookie(res, token);
    return json(res, 200, { user: { id: user.id, name: user.name, role: user.role } });
  }

  if (pathname === '/api/register' && method === 'POST') {
    if (await googleClientId()) {
      return json(res, 400, { error: 'التسجيل بحساب جوجل بس دلوقتي. اضغط زرار جوجل.', googleOnly: true });
    }
    const body = await readBody(req);
    const rawPhone = String(body.phone || '').replace(/[\s\-()]/g, '');
    const phone = normalizePhone(rawPhone);
    const password = String(body.password || '');
    const agree = body.agree === true || body.agree === 'true' || body.agree === 1;
    if (!phone) return json(res, 400, { error: 'اكتب رقم موبايل مصري صح، زي 01012345678.' });
    if (password.length < 6) return json(res, 400, { error: 'الباسورد لازم 6 حروف أو أكتر.' });
    if (!agree) return json(res, 400, { error: 'لازم توافق على اتفاقية الاستخدام عشان تعمل حساب.' });
    const existing = await prep('SELECT id FROM users WHERE phone = ?').get(phone);
    if (existing) return json(res, 409, { error: 'الرقم ده متسجل بالفعل. سجل دخول بيه.' });
    let name = String(body.name || '').trim();
    if (name.length < 2) name = `لاعب ${phone.slice(-4)}`;
    if (name.length > 30) return json(res, 400, { error: 'الاسم لازم يكون لـ30 حرف بالكتير.' });
    const sameName = await prep('SELECT id FROM users WHERE lower(name) = lower(?)').get(name);
    if (sameName) return json(res, 409, { error: 'الاسم ده متاخد، اختار اسم تاني.' });
    const count = Number((await prep('SELECT COUNT(*) AS n FROM users WHERE is_demo = 0').get()).n);
    const role = count === 0 ? 'middle' : 'user';
    const info = await prep('INSERT INTO users(name, pass_hash, role, created_at, phone, agreed_at) VALUES(?,?,?,?,?,?) RETURNING id')
      .run(name, hashPassword(password), role, now(), phone, now());
    const token = crypto.randomBytes(32).toString('hex');
    await prep('INSERT INTO sessions(token, user_id, created_at) VALUES(?,?,?)').run(token, info.rows[0].id, now());
    setSessionCookie(res, token);
    return json(res, 200, { user: { id: Number(info.rows[0].id), name, role } });
  }

  if (pathname === '/api/login' && method === 'POST') {
    const body = await readBody(req);
    const identifier = String(body.name || '').trim();
    const password = String(body.password || '');
    const asPhone = normalizePhone(identifier.replace(/[\s\-()]/g, ''));
    const asEmail = validEmail(identifier);
    const row = asPhone
      ? await prep('SELECT * FROM users WHERE phone = ?').get(asPhone)
      : asEmail
        ? await prep('SELECT * FROM users WHERE lower(email) = ?').get(asEmail)
        : await prep('SELECT * FROM users WHERE lower(name) = lower(?)').get(identifier);
    if (!row || !checkPassword(password, row.pass_hash)) return json(res, 401, { error: 'الاسم أو الرقم أو الباسورد غلط.' });
    if (row.deleted_at) return json(res, 401, { error: 'الاسم أو الرقم أو الباسورد غلط.' });
    if (row.suspended) return json(res, 403, { error: 'الحساب ده موقوف. كلّم المسؤول من صفحة المساعدة والدعم.' });
    // الحسابات اللي عليها إيميل لازم تتأكد قبل الدخول. الحسابات القديمة بدون إيميل (زي حساب المسؤول) بتدخل عادي.
    if (row.email && !row.email_verified_at) {
      return json(res, 403, {
        error: 'لازم تأكد إيميلك الأول قبل ما تدخل. بعتنالك لينك على ' + row.email + ' وقت التسجيل — لو مش لاقيه اضغط «ابعت اللينك تاني».',
        needsVerify: true,
        email: row.email,
      });
    }
    if (Number(row.totp_on) === 1 && row.totp_secret && !(await isTrustedDevice(req, row.id))) {
      const challenge = crypto.randomBytes(24).toString('hex');
      const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      await prep('INSERT INTO login_challenges(token, user_id, expires_at, used, created_at) VALUES(?,?,?,0,?)')
        .run(challenge, row.id, expires, now());
      return json(res, 200, { need2fa: true, challenge });
    }
    const token = crypto.randomBytes(32).toString('hex');
    await prep('INSERT INTO sessions(token, user_id, created_at) VALUES(?,?,?)').run(token, row.id, now());
    setSessionCookie(res, token);
    return json(res, 200, { user: { id: row.id, name: row.name, role: row.role, perm: permOf(row) } });
  }

  if (pathname === '/api/login/2fa' && method === 'POST') {
    const body = await readBody(req);
    const ch = await prep('SELECT * FROM login_challenges WHERE token = ?').get(String(body.challenge || ''));
    if (!ch || Number(ch.used) === 1) return json(res, 400, { error: 'الجلسة انتهت. سجل دخول تاني.' });
    if (new Date(ch.expires_at).getTime() < Date.now()) return json(res, 400, { error: 'الكود انتهت مدته. سجل دخول تاني.' });
    const row = await prep('SELECT * FROM users WHERE id = ?').get(ch.user_id);
    if (!row) return json(res, 401, { error: 'الكود غلط. جرّب الكود اللي في تطبيق المصادقة دلوقتي.' });
    const typed = String(body.code || '').trim();
    const normalized = normalizeRecovery(typed);
    let accepted = false;
    let usedRecovery = false;
    if (normalized.length === 10) {
      const list = await prep('SELECT id, code_hash FROM recovery_codes WHERE user_id = ? AND used_at IS NULL ORDER BY id').all(row.id);
      for (const rc of list) {
        if (checkPassword(normalized, rc.code_hash)) {
          await prep('UPDATE recovery_codes SET used_at = ? WHERE id = ?').run(now(), rc.id);
          accepted = true;
          usedRecovery = true;
          break;
        }
      }
    }
    if (!accepted) accepted = totpVerify(row.totp_secret, typed);
    if (!accepted) {
      return json(res, 401, { error: 'الكود غلط. جرّب الكود اللي في تطبيق المصادقة، أو كود استرجاع لو التطبيق ضاع.' });
    }
    await prep('UPDATE login_challenges SET used = 1 WHERE token = ?').run(ch.token);
    if (usedRecovery) {
      const left = await prep('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL').get(row.id);
      await notice(row.id, 'warn', 'اتستخدم كود استرجاع للدخول على حسابك. فاضل {0} كود. اعمل أكواد جديدة من الإعدادات لو خلصوا.', [Number(left.n || 0)], null);
    }
    const token = crypto.randomBytes(32).toString('hex');
    await prep('INSERT INTO sessions(token, user_id, created_at) VALUES(?,?,?)').run(token, row.id, now());
    setSessionCookie(res, token);
    await trustDevice(res, req, row.id).catch(() => {});
    return json(res, 200, { user: { id: row.id, name: row.name, role: row.role, perm: permOf(row) } });
  }

  if (pathname === '/api/password' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const current = String(body.current || '');
    const next = String(body.next || '');
    const me = await prep('SELECT * FROM users WHERE id = ?').get(user.id);
    if (!me || !checkPassword(current, me.pass_hash)) return json(res, 400, { error: 'الباسورد الحالي غلط.' });
    if (next.length < 6) return json(res, 400, { error: 'الباسورد الجديد لازم 6 حروف أو أكتر.' });
    if (next === current) return json(res, 400, { error: 'الباسورد الجديد زي القديم.' });
    // الحساب اللي عليه إيميل: التغيير مش بيسري غير لما يدوس لينك التأكيد اللي في الإيميل.
    if (me.email) {
      const tok = crypto.randomBytes(24).toString('hex');
      const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await prep('INSERT INTO password_changes(user_id, token, pass_hash, expires_at, used, created_at) VALUES(?,?,?,?,0,?)')
        .run(user.id, tok, hashPassword(next), expires, now());
      const link = `${publicBase(req)}/confirm-password?t=${tok}`;
      const sent = await sendMail({
        to: me.email,
        subject: 'تأكيد تغيير الباسورد في Sro Market',
        text: `أهلاً ${me.name},\n\nطلبنا منك تغيير باسورد حسابك في Sro Market. اضغط اللينك ده عشان التغيير يسري:\n${link}\n\nاللينك صالح ساعة واحدة. لو مش انت اللي طلبته، اتجاهل الرسالة وباسوردك هيفضل زي ما هو.`,
      });
      if (!sent.ok) return json(res, 502, { error: 'الإيميل مابعتش، فالباسورد مفيش اتغير. جرب تاني بعد شوية.' });
      return json(res, 200, { pending: true, email: me.email });
    }
    // حساب بدون إيميل (زي حساب المسؤول): مفيش وسيلة تأكيد، فالتغيير بيسري فورًا.
    await prep('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(next), user.id);
    const keep = parseCookies(req).sid;
    if (keep) await prep('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(user.id, keep);
    return json(res, 200, { ok: true, noEmail: true });
  }

  // نسيت الباسورد: بنبعت لينك صالح ساعة. الرد واحد سواء الإيميل متسجل أو لأ.
  if (pathname === '/api/password/forgot' && method === 'POST') {
    const body = await readBody(req);
    const email = validEmail(body.email);
    if (!email) return json(res, 400, { error: 'اكتب إيميل صح، زي name@gmail.com.' });
    const nowMs = Date.now();
    const last = forgotRate.get(email);
    if (last && nowMs - last < 60_000) return json(res, 429, { error: 'استنى دقيقة قبل ما تطلب لينك تاني.' });
    forgotRate.set(email, nowMs);
    const row = await prep('SELECT id, name, email, email_verified_at FROM users WHERE lower(email) = ? AND deleted_at IS NULL').get(email);
    // الاسترجاع بالإيميل للإيميلات المتأكدة بس: إيميل مش متأكد مش بيثبت إن صاحبه صاحب الحساب.
    if (row && row.email_verified_at) {
      const tok = crypto.randomBytes(24).toString('hex');
      const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await prep("INSERT INTO password_changes(user_id, token, pass_hash, expires_at, used, created_at, kind) VALUES(?,?,?,?,0,?,'reset')")
        .run(row.id, tok, '', expires, now());
      const link = `${publicBase(req)}/reset-password?t=${tok}`;
      const sent = await sendMail({
        to: row.email,
        subject: 'إعادة تعيين باسورد Sro Market',
        text: `أهلاً ${row.name},\n\nوصلنا طلب إنك نسيت باسورد حسابك في Sro Market. افتح اللينك ده وحط باسورد جديد:\n${link}\n\nاللينك صالح ساعة واحدة، وكل الجلسات القديمة هتتقفل بعد ما تحط الباسورد. لو مش انت اللي طلبته، اتجاهل الرسالة وباسوردك هيفضل زي ما هو.`,
      });
      if (!sent.ok) console.error('reset mail failed', String(sent.body || sent.reason || '').slice(0, 120));
    }
    return json(res, 200, { sent: true });
  }

  // تعيين باسورد جديد من لينك «نسيت الباسورد».
  if (pathname === '/api/password/reset' && method === 'POST') {
    const body = await readBody(req);
    const token = String(body.token || '').trim();
    const password = String(body.password || '');
    if (!token) return json(res, 400, { error: 'اللينك مش مظبوط.' });
    if (password.length < 6) return json(res, 400, { error: 'الباسورد الجديد لازم 6 حروف أو أكتر.' });
    const row = await prep("SELECT * FROM password_changes WHERE token = ? AND used = 0 AND kind = 'reset'").get(token);
    if (!row || Date.now() > Date.parse(row.expires_at)) return json(res, 400, { error: 'اللينك انتهت صلاحيته. اطلب لينك جديد.', expired: true });
    const owner = await prep('SELECT id, name, email, totp_on FROM users WHERE id = ?').get(row.user_id);
    await prep('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(password), row.user_id);
    await prep('UPDATE password_changes SET used = 1 WHERE id = ?').run(row.id);
    // كل الجلسات القديمة بتتقفل.
    await prep('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
    // الاسترجاع بالإيميل بيثبت ملكية الإيميل، فبيقفل التحقق بخطوتين كمان — وإلا صاحب الحساب
    // اللي ضاع منه الأبلكيشن يفضل مقفول بره حسابه. وبنبلغه على طول في التطبيق وعلى الإيميل.
    const had2fa = !!(owner && Number(owner.totp_on) === 1);
    if (had2fa) {
      await prep('UPDATE users SET totp_on = 0, totp_secret = NULL, totp_pending = NULL WHERE id = ?').run(row.user_id);
      await prep('DELETE FROM recovery_codes WHERE user_id = ?').run(row.user_id);
      await prep('DELETE FROM trusted_devices WHERE user_id = ?').run(row.user_id);
      await prep('DELETE FROM device_tokens WHERE user_id = ?').run(row.user_id);
      await addNotice(row.user_id, 'warn',
        'اتعمل استرجاع باسورد من لينك الإيميل، عشان كده التحقق بخطوتين اتقفل وأكواد الاسترجاع القديمة اتلغت. شغّله تاني من الإعدادات.',
        null);
    }
    if (owner && owner.email) {
      void sendMail({
        to: owner.email,
        subject: had2fa ? 'باسورد Sro Market اتغير والتحقق بخطوتين اتقفل' : 'باسورد Sro Market اتغير',
        text: `أهلاً ${owner.name},\n\nالباسورد بتاع حسابك في Sro Market اتغير من لينك الاسترجاع اللي وصلك على الإيميل ده.\n`
          + (had2fa ? 'وعشان الاسترجاع بيتم بالإيميل، التحقق بخطوتين اتقفل وأكواد الاسترجاع القديمة اتلغت. افتح الإعدادات وشغّل التحقق بخطوتين تاني، واعمل أكواد استرجاع جديدة.\n' : '')
          + '\nكل الجلسات القديمة اتقفلت. لو مش انت اللي عملت كده، كلّم المسؤول من صفحة المساعدة والدعم على طول.',
      });
    }
    return json(res, 200, { ok: true, twofaCleared: had2fa });
  }

  // إضافة إيميل لحساب قديم مكنش عليه إيميل (زي حساب المسؤول).
  if (pathname === '/api/account/email' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (user.email) return json(res, 400, { error: 'الحساب عليه إيميل بالفعل.' });
    const body = await readBody(req);
    const email = validEmail(body.email);
    if (!email) return json(res, 400, { error: 'اكتب إيميل صح، زي name@gmail.com.' });
    const taken = await prep('SELECT id FROM users WHERE lower(email) = ?').get(email);
    if (taken) return json(res, 400, { error: 'الإيميل ده مستخدم في حساب تاني.' });
    await prep('UPDATE users SET email = ?, email_soft = 1 WHERE id = ?').run(email, user.id);
    const row = await prep('SELECT id, name, email FROM users WHERE id = ?').get(user.id);
    const mail = await sendVerifyEmail(req, row);
    return json(res, 200, { email, sent: mail.sent.ok });
  }

  if (pathname === '/api/logout' && method === 'POST') {
    const bearer = String(req.headers.authorization || '');
    if (bearer.toLowerCase().startsWith('bearer ')) {
      await prep('DELETE FROM device_tokens WHERE token = ?').run(bearer.slice(7).trim());
    }
    const trustTok = parseCookies(req).tfa;
    if (trustTok) {
      await prep('DELETE FROM trusted_devices WHERE token_hash = ?').run(hashDeviceToken(trustTok));
      res.setHeader('set-cookie', 'tfa=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
    }
    const token = parseCookies(req).sid;
    if (token) await prep('DELETE FROM sessions WHERE token = ?').run(token);
    clearSessionCookie(res);
    return json(res, 200, { ok: true });
  }

  const photoMatch = pathname.match(/^\/api\/photo\/(\d+)$/);
  if (photoMatch && method === 'GET') {
    const row = await prep('SELECT photo FROM offers WHERE id = ?').get(Number(photoMatch[1]));
    const value = row && row.photo ? String(row.photo) : '';
    const m = value.match(/^data:(image\/[a-z]+);base64,(.+)$/);
    if (!m) return json(res, 404, { error: 'الصورة مش موجودة.' });
    const buffer = Buffer.from(m[2], 'base64');
    res.writeHead(200, { 'content-type': m[1], 'cache-control': 'public, max-age=86400' });
    return res.end(buffer);
  }

  const userPhotoMatch = pathname.match(/^\/api\/user-photo\/(\d+)$/);
  if (userPhotoMatch && method === 'GET') {
    const row = await prep('SELECT photo FROM users WHERE id = ?').get(Number(userPhotoMatch[1]));
    const value = row && row.photo ? String(row.photo) : '';
    const m = value.match(/^data:(image\/[a-z]+);base64,(.+)$/);
    if (!m) return json(res, 404, { error: 'الصورة مش موجودة.' });
    const buffer = Buffer.from(m[2], 'base64');
    res.writeHead(200, { 'content-type': m[1], 'cache-control': 'public, max-age=86400' });
    return res.end(buffer);
  }

  if (pathname === '/api/profile/photo' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const photo = typeof body.photo === 'string' ? body.photo.trim() : '';
    if (!photo) {
      await prep('UPDATE users SET photo = NULL WHERE id = ?').run(user.id);
      return json(res, 200, { user: { ...user, photoUrl: null } });
    }
    const match = photo.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) return json(res, 400, { error: 'الصورة لازم تكون JPG أو PNG أو WebP.' });
    const stored = `data:image/${match[1]};base64,${match[2]}`;
    await prep('UPDATE users SET photo = ? WHERE id = ?').run(stored, user.id);
    return json(res, 200, { user: { ...user, photoUrl: `/api/user-photo/${user.id}` } });
  }

  if (pathname === '/api/servers' && method === 'GET') {
    return json(res, 200, { servers: await visibleServers() });
  }

  if (pathname === '/api/offers' && method === 'GET') {
    const rows = await prep(`
      SELECT of.*, u.name AS owner_name, u.photo AS owner_photo, u.role AS owner_role, u.last_seen AS owner_last_seen FROM offers of JOIN users u ON u.id = of.user_id
      WHERE COALESCE(of.paused, 0) = 0 OR of.user_id = ?
      ORDER BY of.id DESC LIMIT 200
    `).all(user ? user.id : 0);
    return json(res, 200, { offers: rows.map((row) => offerView(row, user)) });
  }

  const pauseMatch = pathname.match(/^\/api\/offers\/(\d+)\/pause$/);
  if (pauseMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const row = await prep('SELECT id, user_id FROM offers WHERE id = ?').get(Number(pauseMatch[1]));
    if (!row) return json(res, 404, { error: 'الإعلان مش موجود.' });
    if (row.user_id !== user.id && !can(user, 'ads')) return json(res, 403, { error: 'الإعلان ده مش بتاعك.' });
    const paused = body.paused === false || body.paused === 'false' || body.paused === 0 ? 0 : 1;
    await prep('UPDATE offers SET paused = ? WHERE id = ?').run(paused, row.id);
    return json(res, 200, { ok: true, paused: paused === 1 });
  }



// ===== أرقام الموبايل المصرية: لازم 11 رقم تبدأ بـ01 =====
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
function normalizeMobile(raw) {
  let d = String(raw == null ? '' : raw)
    .replace(/[٠-٩]/g, (c) => String(AR_DIGITS.indexOf(c)))
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[\s\-()]/g, '');
  if (d.startsWith('+20')) d = '0' + d.slice(3);
  else if (d.startsWith('0020')) d = '0' + d.slice(4);
  else if (d.startsWith('20') && d.length === 12) d = '0' + d.slice(2);
  return d;
}
function isEgMobile(d) { return /^01[0125]\d{8}$/.test(d); }
// وسيلة التواصل ممكن تكون رقم موبايل أو يوزر ديسكورد/واتساب
function contactLooksNumeric(v) {
  const t = String(v == null ? '' : v).trim();
  if (!t) return false;
  return /^[+\d\s\-()٠-٩]+$/.test(t);
}
const PHONE_ERR = 'رقم الموبايل لازم يكون 11 رقم ويبدأ بـ01 (مثال: 01012345678).';

  if (pathname === '/api/offers' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (user.blockedAds) return json(res, 403, { error: 'المسؤول منعك من تنزيل إعلانات جديدة. كلّمه من صفحة المساعدة والدعم.', blockedAds: true });
    const body = await readBody(req);
    const kind = body.kind === 'buy' ? 'buy' : 'sell';
    const item = itemOf(body.item);
    const server = String(body.server || '').trim().slice(0, 40);
    const amount = Math.round(Number(body.amount));
    const unitPriceRaw = Number(body.unitPrice == null ? body.pricePer1k : body.unitPrice);
    const unitPriceUsdRaw = Number(body.unitPriceUsd == null ? body.pricePer1kUsd : body.unitPriceUsd);
    const contact = String(body.contact || '').trim().slice(0, 80);
    const note = String(body.note || '').trim().slice(0, 300);
    const PAY_METHODS = ['vodafone', 'binance'];
    const payments = (Array.isArray(body.payments) ? body.payments : [])
      .map((m) => String(m))
      .filter((m) => PAY_METHODS.includes(m));
    if (!payments.length) return json(res, 400, { error: 'اختار طريقة دفع واحدة على الأقل.' });
    const dupeOffer = await prep("SELECT id FROM offers WHERE user_id = ? AND lower(server) = lower(?) AND kind = ? AND COALESCE(item, 'silk') = ?").get(user.id, server, kind, item);
    if (dupeOffer) {
      return json(res, 400, {
        error: `عندك إعلان ${kind === 'sell' ? 'بيع' : 'شراء'} ${itemLabel(item)} على سيرفر ${server} بالفعل. كل حساب مسموح له بإعلان واحد بيع وواحد شراء لكل صنف في كل سيرفر.`,
        limit: true,
      });
    }
    const vodafone = normalizeMobile(body.vodafone).slice(0, 20);
    const binance = String(body.binance || '').trim().slice(0, 60);
    if (payments.includes('vodafone') && !vodafone) return json(res, 400, { error: 'اكتب رقم فودافون كاش اللي هيستلم عليه.' });
    if (payments.includes('vodafone') && !isEgMobile(vodafone)) return json(res, 400, { error: PHONE_ERR, phoneInvalid: true });
    if (contactLooksNumeric(contact) && !isEgMobile(normalizeMobile(contact))) return json(res, 400, { error: 'رقم التواصل ناقص. ' + PHONE_ERR, phoneInvalid: true });
    if (payments.includes('binance') && !binance) return json(res, 400, { error: 'اكتب معرف بينانس اللي هيستلم عليه.' });
    if (!server || !contact) return json(res, 400, { error: 'اكتب السيرفر ووسيلة التواصل.' });
    const openServers = await visibleServers();
    if (openServers.length && !openServers.includes(server)) return json(res, 400, { error: 'السيرفر ده مش في اللستة.' });
    if (!Number.isFinite(amount) || amount < ITEM_MIN[item] || amount % ITEM_STEP[item] !== 0) return json(res, 400, { error: item === 'gold' ? 'كمية الجولد لازم تكون مضاعفات 100m (100m أو أكتر).' : 'الكمية لازم تكون مضاعفات 100 سلك (100، 200، 500…).' });
    const wantsEgp = payments.includes('vodafone');
    const wantsUsd = payments.includes('binance');
    if (wantsEgp && (!Number.isFinite(unitPriceRaw) || unitPriceRaw <= 0)) return json(res, 400, { error: `اكتب سعر ${unitLabel(item)} بالجنيه.` });
    if (wantsUsd && (!Number.isFinite(unitPriceUsdRaw) || unitPriceUsdRaw <= 0)) return json(res, 400, { error: `اكتب سعر ${unitLabel(item)} بالدولار.` });
    const unitPrice = wantsEgp ? Math.round(unitPriceRaw) : 0;
    const unitPriceUsd = wantsUsd ? Math.round(unitPriceUsdRaw * 100) / 100 : null;
    const price = wantsEgp ? Math.round((amount / 1000) * unitPrice) : 0;
    const priceUsd = wantsUsd ? Math.round((amount / 1000) * unitPriceUsd * 100) / 100 : null;
    let photoName = null;
    const photo = typeof body.photo === 'string' ? body.photo : '';
    if (photo) {
      const match = photo.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return json(res, 400, { error: 'الصورة مش مقروءة، جرب صورة تانية.' });
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length > 900_000) return json(res, 400, { error: 'الصورة كبيرة، خليها أصغر.' });
      photoName = `data:image/${match[1]};base64,${match[2]}`;
    }
    const info = await prep('INSERT INTO offers(user_id, kind, item, server, amount, price, contact, note, created_at, photo, remaining, payments, vodafone, binance, unit_price, unit_price_usd, price_usd) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id')
      .run(user.id, kind, item, server, amount, price, contact, note, now(), photoName, amount, payments.join(','),
        payments.includes('vodafone') ? vodafone : null, payments.includes('binance') ? binance : null, unitPrice, unitPriceUsd, priceUsd);
    const row = await prep('SELECT of.*, u.name AS owner_name, u.photo AS owner_photo, u.role AS owner_role, u.last_seen AS owner_last_seen FROM offers of JOIN users u ON u.id = of.user_id WHERE of.id = ?').get(info.rows[0].id);
    return json(res, 200, { offer: offerView(row, user) });
  }

  const offerMatch = pathname.match(/^\/api\/offers\/(\d+)$/);
  if (offerMatch && method === 'DELETE') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const id = Number(offerMatch[1]);
    const offer = await prep('SELECT * FROM offers WHERE id = ?').get(id);
    if (!offer) return json(res, 404, { error: 'الإعلان مش موجود.' });
    const isOwner = offer.user_id === user.id;
    const isMiddle = user.role === 'middle';
    if (!isOwner && !isMiddle) return json(res, 403, { error: 'مش مسموح تمسح الإعلان ده.' });
    await prep('DELETE FROM offers WHERE id = ?').run(id);
    return json(res, 200, { ok: true, id });
  }

  if (offerMatch && method === 'GET') {
    const row = await prep('SELECT of.*, u.name AS owner_name, u.photo AS owner_photo, u.role AS owner_role, u.last_seen AS owner_last_seen FROM offers of JOIN users u ON u.id = of.user_id WHERE of.id = ?').get(Number(offerMatch[1]));
    if (!row) return json(res, 404, { error: 'الإعلان مش موجود.' });
    return json(res, 200, { offer: offerView(row, user) });
  }

  if (offerMatch && (method === 'PUT' || method === 'PATCH')) {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const id = Number(offerMatch[1]);
    const row = await prep('SELECT * FROM offers WHERE id = ?').get(id);
    if (!row) return json(res, 404, { error: 'الإعلان مش موجود.' });
    if (row.user_id !== user.id && !can(user, 'ads')) return json(res, 403, { error: 'الإعلان ده مش بتاعك.' });
    const body = await readBody(req);
    const item = itemOf(row.item);
    const server = String(body.server == null ? row.server : body.server).trim().slice(0, 40);
    const amount = Math.round(Number(body.amount == null ? row.amount : body.amount));
    const rowUnit = row.unit_price == null ? Math.round((row.price * 1000) / row.amount) : row.unit_price;
    const rowUnitUsd = row.unit_price_usd == null ? null : Number(row.unit_price_usd);
    const unitPriceIn = body.unitPrice == null ? (body.pricePer1k == null ? null : Number(body.pricePer1k)) : Number(body.unitPrice);
    const unitPriceUsdIn = body.unitPriceUsd == null ? (body.pricePer1kUsd == null ? null : Number(body.pricePer1kUsd)) : Number(body.unitPriceUsd);
    const contact = String(body.contact == null ? row.contact : body.contact).trim().slice(0, 80);
    const note = String(body.note == null ? (row.note || '') : body.note).trim().slice(0, 300);
    const PAY_METHODS = ['vodafone', 'binance'];
    const payments = (Array.isArray(body.payments) ? body.payments : String(row.payments || '').split(','))
      .map((m) => String(m))
      .filter((m) => PAY_METHODS.includes(m));
    if (!payments.length) return json(res, 400, { error: 'اختار طريقة دفع واحدة على الأقل.' });
    if (!server || !contact) return json(res, 400, { error: 'اكتب السيرفر ووسيلة التواصل.' });
    const openServers = await visibleServers();
    if (openServers.length && !openServers.includes(server) && server !== row.server) return json(res, 400, { error: 'السيرفر ده مش في اللستة.' });
    if (!Number.isFinite(amount) || amount < ITEM_MIN[item] || amount % ITEM_STEP[item] !== 0) return json(res, 400, { error: item === 'gold' ? 'كمية الجولد لازم تكون مضاعفات 100m (100m أو أكتر).' : 'الكمية لازم تكون مضاعفات 100 سلك (100، 200، 500…).' });
    const wantsEgp = payments.includes('vodafone');
    const wantsUsd = payments.includes('binance');
    const unitPrice = wantsEgp ? Math.round(unitPriceIn == null ? rowUnit : unitPriceIn) : 0;
    const unitPriceUsd = wantsUsd ? Math.round((unitPriceUsdIn == null ? (rowUnitUsd || 0) : unitPriceUsdIn) * 100) / 100 : null;
    if (wantsEgp && (!Number.isFinite(unitPrice) || unitPrice <= 0)) return json(res, 400, { error: `اكتب سعر ${unitLabel(item)} بالجنيه.` });
    if (wantsUsd && (!Number.isFinite(unitPriceUsd) || unitPriceUsd <= 0)) return json(res, 400, { error: `اكتب سعر ${unitLabel(item)} بالدولار.` });
    const price = wantsEgp ? Math.round((amount / 1000) * unitPrice) : 0;
    const priceUsd = wantsUsd ? Math.round((amount / 1000) * unitPriceUsd * 100) / 100 : null;
    const vodafone = normalizeMobile(body.vodafone == null ? (row.vodafone || '') : body.vodafone).slice(0, 20);
    const binance = String(body.binance == null ? (row.binance || '') : body.binance).trim().slice(0, 60);
    if (payments.includes('vodafone') && !vodafone) return json(res, 400, { error: 'اكتب رقم فودافون كاش اللي هيستلم عليه.' });
    if (payments.includes('vodafone') && !isEgMobile(vodafone)) return json(res, 400, { error: PHONE_ERR, phoneInvalid: true });
    const contactNow = String(body.contact == null ? (row.contact || '') : body.contact).trim();
    if (contactLooksNumeric(contactNow) && !isEgMobile(normalizeMobile(contactNow))) return json(res, 400, { error: 'رقم التواصل ناقص. ' + PHONE_ERR, phoneInvalid: true });
    if (payments.includes('binance') && !binance) return json(res, 400, { error: 'اكتب معرف بينانس اللي هيستلم عليه.' });
    let photoName = row.photo;
    if (body.removePhoto) photoName = null;
    const photo = typeof body.photo === 'string' ? body.photo : '';
    if (photo) {
      const match = photo.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return json(res, 400, { error: 'الصورة مش مقروءة، جرب صورة تانية.' });
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length > 900_000) return json(res, 400, { error: 'الصورة كبيرة، خليها أصغر.' });
      photoName = `data:image/${match[1]};base64,${match[2]}`;
    }
    const clash = await prep("SELECT id FROM offers WHERE user_id = ? AND lower(server) = lower(?) AND kind = ? AND COALESCE(item, 'silk') = ? AND id != ?")
      .get(row.user_id, server, row.kind, item, row.id);
    if (clash) {
      return json(res, 400, {
        error: `عندك إعلان ${row.kind === 'sell' ? 'بيع' : 'شراء'} على السيرفر ده بالفعل. كل حساب مسموح له بإعلان واحد بيع وواحد شراء في كل سيرفر.`,
        limit: true,
      });
    }
    await prep(`UPDATE offers SET server = ?, amount = ?, price = ?, contact = ?, note = ?, photo = ?, remaining = ?, payments = ?, vodafone = ?, binance = ?, unit_price = ?, unit_price_usd = ?, price_usd = ? WHERE id = ?`)
      .run(server, amount, price, contact, note, photoName, amount, payments.join(','),
        payments.includes('vodafone') ? vodafone : null, payments.includes('binance') ? binance : null, unitPrice, unitPriceUsd, priceUsd, id);
    const fresh = await prep('SELECT of.*, u.name AS owner_name, u.photo AS owner_photo, u.role AS owner_role FROM offers of JOIN users u ON u.id = of.user_id WHERE of.id = ?').get(id);
    return json(res, 200, { offer: offerView(fresh, user) });
  }

  if (pathname === '/api/requests' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const select = `
      SELECT r.*, o.server, o.kind, o.payments, o.remaining, o.amount AS offer_amount,
             ow.name AS owner_name, ow.photo AS owner_photo,
             rq.name AS requester_name, rq.photo AS requester_photo
      FROM order_requests r
      JOIN offers o ON o.id = r.offer_id
      JOIN users ow ON ow.id = r.owner_id
      JOIN users rq ON rq.id = r.requester_id`;
    const map = (r) => ({
      id: r.id, offerId: r.offer_id, status: r.status, item: r.item || 'silk', amount: r.amount, price: r.price, currency: r.currency || 'EGP',
      createdAt: r.created_at, server: r.server, kind: r.kind, payments: r.payments ? String(r.payments).split(',') : [],
      owner: { id: r.owner_id, name: r.owner_name, photoUrl: r.owner_photo ? `/api/user-photo/${r.owner_id}` : null },
      requester: { id: r.requester_id, name: r.requester_name, photoUrl: r.requester_photo ? `/api/user-photo/${r.requester_id}` : null },
      orderId: r.order_id || null,
    });
    const incoming = await prep(`${select} WHERE r.owner_id = ? AND r.status = 'pending' ORDER BY r.id DESC LIMIT 50`).all(user.id);
    const outgoing = await prep(`${select} WHERE r.requester_id = ? ORDER BY r.id DESC LIMIT 50`).all(user.id);
    return json(res, 200, { incoming: incoming.map(map), outgoing: outgoing.map(map) });
  }

  const requestMatch = pathname.match(/^\/api\/requests\/(\d+)\/(accept|reject)$/);
  if (requestMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const request = await prep('SELECT * FROM order_requests WHERE id = ?').get(Number(requestMatch[1]));
    if (!request) return json(res, 404, { error: 'الطلب مش موجود.' });
    if (request.owner_id !== user.id) return json(res, 403, { error: 'الموافقة لصاحب الإعلان بس.' });
    if (request.status !== 'pending') return json(res, 400, { error: 'الطلب ده اتقرر خلاص.' });
    if (requestMatch[2] === 'accept' && !user.agreedAt) return json(res, 400, { error: 'لازم توافق على اتفاقية الاستخدام الأول.', needAgreement: true });

    if (requestMatch[2] === 'reject') {
      await prep("UPDATE order_requests SET status = 'rejected' WHERE id = ?").run(request.id);
      await prep('UPDATE offers SET reserved = GREATEST(0, COALESCE(reserved,0) - ?) WHERE id = ?').run(request.amount, request.offer_id);
      // صاحب الطلب لازم يعرف إنه اترفض، وإلا الطلب بيختفي من غير أي تفسير.
      const reqOffer = await prep('SELECT server, item, amount FROM offers WHERE id = ?').get(request.offer_id);
      await notice(request.requester_id, 'order_rejected',
        'طلبك على إعلان {0} ({1}) اترفض. تقدر تطلب من إعلان تاني.',
        [reqOffer ? reqOffer.server : '', reqOffer ? qtyText(itemOf(reqOffer.item), request.amount) : ''],
        `request:${request.id}`);
      return json(res, 200, { ok: true, status: 'rejected' });
    }

    const offer = await prep('SELECT * FROM offers WHERE id = ?').get(request.offer_id);
    if (!offer) return json(res, 404, { error: 'الإعلان مش موجود.' });
    const middle = await pickMiddle();
    if (!middle) return json(res, 400, { error: 'مفيش وسيط مسجل في التطبيق لسه.' });
    if (middle.id === offer.user_id || middle.id === request.requester_id) return json(res, 400, { error: 'الوسيط مش ينفع يكون طرف في الأوردر.' });
    const storedRemaining = offer.remaining == null ? offer.amount : offer.remaining;
    // حجز الطلب ده محسوب جوه reserved، فبنرجّعه للحساب هنا
    const available = Math.max(0, storedRemaining - Number(offer.reserved || 0) + Number(request.amount || 0));
    if (available <= 0) return json(res, 400, { error: 'الإعلان خلص، مفيش كمية متاحة.' });
    if (request.amount > available) return json(res, 400, { error: `المتاح ${qtyText(offer.item, available)} بس.` });
    const reqCurrency = request.currency || 'EGP';
    const reqMethod = reqCurrency === 'USD' ? 'binance' : 'vodafone';
    const dealPrice = request.price != null && Number(request.price) > 0
      ? Number(request.price)
      : Math.round((request.amount / 1000) * (reqCurrency === 'USD' ? Number(offer.unit_price_usd || 0) : (offer.unit_price == null ? (offer.price * 1000) / offer.amount : offer.unit_price)));
    const sellerId = offer.kind === 'sell' ? offer.user_id : request.requester_id;
    const buyerId = offer.kind === 'sell' ? request.requester_id : offer.user_id;
    let code = makeCode();
    while (await prep('SELECT 1 FROM orders WHERE code = ?').get(code)) code = makeCode();
    await prep('UPDATE offers SET remaining = ?, reserved = GREATEST(0, COALESCE(reserved,0) - ?) WHERE id = ?').run(available - request.amount, request.amount, offer.id);
    const info = await prep(`INSERT INTO orders(code, offer_id, kind, item, server, amount, price, fee_pct, seller_id, buyer_id, middle_id, status, created_at, payments, vodafone, binance, currency, method, from_wallet)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`)
      .run(code, offer.id, offer.kind, itemOf(offer.item), offer.server, request.amount, dealPrice, Number(await getSetting('fee_pct', '5')), sellerId, buyerId, middle.id, 'requested', now(), reqMethod, offer.vodafone || null, offer.binance || null, reqCurrency, reqMethod, Number(request.from_wallet || 0));
    await prep("UPDATE order_requests SET status = 'accepted', order_id = ? WHERE id = ?").run(info.rows[0].id, request.id);
    const orderRef = `order:${info.rows[0].id}`;
    await notice(request.requester_id, 'order_open', 'أوردرك {0} اتفتح على {1} ({2}). الوسيط {3} هيتابع الخطوات.',
      [code, offer.server, qtyText(itemOf(offer.item), request.amount), middle.name], orderRef);
    await notice(offer.user_id, 'order_open', 'أوردر {0} اتفتح على إعلانك في {1}. الوسيط {2} بدأ الخطوات.',
      [code, offer.server, middle.name], orderRef);
    await notifyMiddles('middle', `أوردر جديد مستني وساطتك: ${code} — ${qtyText(itemOf(offer.item), request.amount)} على ${offer.server}.`, user.id, orderRef);
    const row = await prep(`${orderSelect} WHERE o.id = ?`).get(info.rows[0].id);
    void mailTo(request.requester_id, 'أوردرك {0} اتفتح', [code],
      'صاحب الإعلان وافق على طلبك.\nرقم الأوردر: {0}\nالسيرفر: {1}\nالكمية: {2}\nالقيمة: {3} {4}\nالوسيط: {5}\n\nافتح التطبيق واتابع خطوات الأوردر.',
      [code, offer.server, qtyText(offer.item, request.amount), dealPrice, reqCurrency === 'USD' ? 'USD' : 'EGP', middle.name]);
    return json(res, 200, { order: orderView(row, user), status: 'accepted' });
  }

  if (pathname === '/api/alerts' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const incoming = Number((await prep("SELECT COUNT(*) AS n FROM order_requests WHERE owner_id = ? AND status = 'pending'").get(user.id)).n);
    const unread = await prep('SELECT COUNT(*) AS n, (SELECT body FROM notices WHERE user_id = ? AND read_at IS NULL ORDER BY id DESC LIMIT 1) AS last, (SELECT kind FROM notices WHERE user_id = ? AND read_at IS NULL ORDER BY id DESC LIMIT 1) AS last_kind, (SELECT MAX(id) FROM notices WHERE user_id = ?) AS last_id FROM notices WHERE user_id = ? AND read_at IS NULL').get(user.id, user.id, user.id, user.id);
    const noticeCount = Number(unread.n || 0);
    const lastNotice = unread.last || null;
    const lastNoticeKind = unread.last_kind || null;
    const lastNoticeId = Number(unread.last_id || 0);
    const latest = await prep('SELECT id, kind, body FROM notices WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(user.id);
    // نفس نص الإشعار اللي جوه التطبيق، جاهز للإشعار اللي على الموبايل.
    const notifyTitle = lastNotice ? (NOTICE_TITLES[lastNoticeKind] || 'تحديث على حسابك') : 'تحديث على حسابك';
    const notifyBody = (lastNotice && String(lastNotice).trim()) ? String(lastNotice) : (latest && latest.body ? String(latest.body) : 'افتح التطبيق تشوف الجديد.');
    const payload = { requests: incoming, notices: noticeCount, lastNotice, lastNoticeKind, lastNoticeId, notifyTitle, notifyBody, totpOn: Number(user.totp_on) === 1, latestNotice: latest ? { id: latest.id, kind: latest.kind, body: latest.body } : null };
    if (!can(user, 'orders')) return json(res, 200, { pending: 0, orders: [], ...payload });
    const rows = await prep(`${orderSelect} WHERE o.middle_id = ? AND o.middle_seen = 0 AND o.status NOT IN ('done','canceled') ORDER BY o.id DESC LIMIT 20`).all(user.id);
    return json(res, 200, { pending: rows.length, orders: rows.map(orderView), ...payload });
  }

  if (pathname === '/api/orders' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const rows = user.role === 'middle'
      ? await prep(`${orderSelect} ORDER BY ${OPEN_FIRST} LIMIT 200`).all()
      : await prep(`${orderSelect} WHERE o.seller_id = ? OR o.buyer_id = ? ORDER BY ${OPEN_FIRST} LIMIT 200`).all(user.id, user.id);
    return json(res, 200, { orders: rows.map((r) => orderView(r, user)) });
  }

  if (pathname === '/api/orders' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const offer = await prep('SELECT * FROM offers WHERE id = ?').get(Number(body.offerId));
    if (!offer) return json(res, 404, { error: 'الإعلان مش موجود.' });
    if (offer.user_id === user.id) return json(res, 400, { error: 'مش ينفع تفتح أوردر على إعلانك.' });
    if (user.role === 'middle') return json(res, 400, { error: 'الوسيط مش بيفتح أوردرات، هو بيقف في النص.' });
    const offerOwner = await prep('SELECT role FROM users WHERE id = ?').get(offer.user_id);
    if (offerOwner && offerOwner.role === 'middle') return json(res, 400, { error: 'الإعلان ده لصاحب الوساطة نفسه، مش بينفع عليه أوردر.' });
    const available = Math.max(0, (offer.remaining == null ? offer.amount : offer.remaining) - Number(offer.reserved || 0));
    if (available <= 0) return json(res, 400, { error: 'الإعلان خلص، مفيش كمية متاحة.' });
    const wanted = body.amount == null || body.amount === '' ? available : Math.round(Number(body.amount));
    const oItem = itemOf(offer.item);
    if (!Number.isFinite(wanted) || wanted < ITEM_MIN[oItem] || wanted % ITEM_STEP[oItem] !== 0) {
      return json(res, 400, { error: oItem === 'gold' ? 'الكمية لازم تكون مضاعفات 100m.' : 'الكمية لازم تكون مضاعفات 100 سلك.' });
    }
    if (wanted > available) return json(res, 400, { error: `المتاح ${qtyText(oItem, available)} بس.` });
    const offerPayments = String(offer.payments || '').split(',').filter(Boolean);
    const method = body.method && offerPayments.includes(String(body.method)) ? String(body.method) : (offerPayments[0] || 'vodafone');
    const currency = method === 'binance' ? 'USD' : 'EGP';
    const unitForOrder = currency === 'USD'
      ? (offer.unit_price_usd == null ? 0 : Number(offer.unit_price_usd))
      : (offer.unit_price == null ? (offer.price * 1000) / offer.amount : offer.unit_price);
    const dealPrice = currency === 'USD'
      ? Math.round((wanted / 1000) * unitForOrder * 100) / 100
      : Math.round((wanted / 1000) * unitForOrder);
    if (!user.agreedAt) return json(res, 400, { error: 'لازم توافق على اتفاقية الاستخدام الأول.', needAgreement: true });
    const duplicate = await prep("SELECT id FROM order_requests WHERE offer_id = ? AND requester_id = ? AND status = 'pending'").get(offer.id, user.id);
    if (duplicate) return json(res, 400, { error: 'عندك طلب مستني موافقة صاحب الإعلان بالفعل.' });
    const fromWallet = 0;
    // حجز الكمية قبل إنشاء الطلب: تحديث شرطي واحد، فمستحيل اتنين يحجزوا نفس السلك.
    const hold = await prep('UPDATE offers SET reserved = COALESCE(reserved,0) + ? WHERE id = ? AND (COALESCE(remaining, amount) - COALESCE(reserved,0)) >= ?')
      .run(wanted, offer.id, wanted);
    if (!hold || !hold.rowCount) return json(res, 400, { error: 'الكمية دي اتحجزت من حد تاني. جرّب كمية أقل أو إعلان تاني.' });
    let info;
    try {
      info = await prep('INSERT INTO order_requests(offer_id, owner_id, requester_id, amount, price, status, created_at, currency, from_wallet, item) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id')
        .run(offer.id, offer.user_id, user.id, wanted, dealPrice, 'pending', now(), currency, fromWallet, oItem);
    } catch (error) {
      await prep('UPDATE offers SET reserved = GREATEST(0, COALESCE(reserved,0) - ?) WHERE id = ?').run(wanted, offer.id);
      throw error;
    }
    const reqBody = `طلب جديد على إعلانك: ${user.name} عايز ${qtyText(oItem, wanted)} على ${offer.server} بـ${moneyText(dealPrice, currency)}. افتح «أوردراتي» توافق أو ترفض.`;
    const reqRef = `request:${info.rows[0].id}`;
    await notice(offer.user_id, 'order_request', 'طلب أوردر جديد: {0} طلب {1} من إعلان {2} بـ{3}. لسه مستني موافقة صاحب الإعلان.',
      [user.name, qtyText(oItem, wanted), offer.server, moneyText(dealPrice, currency)], reqRef);
    // المشتري كمان لازم يشوف إن طلبه اتبعت — من غير كده الشاشة بتبان كأن مفيش حاجة حصلت.
    await notice(user.id, 'order_request_sent', 'طلبك اتبعت لصاحب الإعلان: {0} على {1} بـ{2}. مستني موافقته.',
      [qtyText(oItem, wanted), offer.server, moneyText(dealPrice, currency)], reqRef);
    await notifyMiddles('admin_order_request', `طلب أوردر جديد: ${user.name} طلب ${qtyText(oItem, wanted)} من إعلان ${offer.server} بـ${moneyText(dealPrice, currency)}. لسه مستني موافقة صاحب الإعلان.`, user.id, reqRef);
    void mailTo(offer.user_id, 'طلب جديد على إعلانك — {0}', [offer.server],
      '{0} طلب {1} من إعلانك على سيرفر {2}.\nقيمة الصفقة: {3} {4}.\nافتح التطبيق من «طلباتي» توافق أو ترفض. الأوردر مش هيتفتح غير لما توافق.',
      [user.name, qtyText(oItem, wanted), offer.server, dealPrice, currency === 'USD' ? 'USD (Binance)' : 'EGP (Vodafone Cash)']);
    return json(res, 200, { request: { id: Number(info.rows[0].id), status: 'pending', amount: wanted, price: dealPrice } });
  }

  const orderMatch = pathname.match(/^\/api\/orders\/(\d+)$/);
  if (orderMatch && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const row = await prep(`${orderSelect} WHERE o.id = ?`).get(Number(orderMatch[1]));
    if (!row) return json(res, 404, { error: 'الأوردر مش موجود.' });
    const member = [row.seller_id, row.buyer_id, row.middle_id].includes(user.id) || user.role === 'middle';
    if (!member) return json(res, 403, { error: 'الأوردر ده مش بتاعك.' });
    if (row.middle_id === user.id && !row.middle_seen) await prep('UPDATE orders SET middle_seen = 1 WHERE id = ?').run(row.id);
    const rates = await prep('SELECT rater_id, ratee_id, stars, comment, created_at FROM ratings WHERE order_id = ?').all(row.id);
    const dispute = await prep("SELECT id, reason, details, status, previous_status, created_at FROM disputes WHERE order_id = ? AND status = 'open' ORDER BY id DESC").get(row.id);
    const transfers = await prep('SELECT * FROM order_transfers WHERE order_id = ? ORDER BY id DESC LIMIT 10').all(row.id);
    const orderOut = orderView(row, user);
    orderOut.transfer = transfers.length ? transferView(transfers[0]) : null;
    orderOut.transfers = transfers.map(transferView);
    return json(res, 200, {
      order: orderOut,
      transfer: orderOut.transfer,
      transfers: orderOut.transfers,
      ratings: rates.map((r) => ({ raterId: r.rater_id, rateeId: r.ratee_id, stars: Number(r.stars), comment: r.comment || '', createdAt: r.created_at })),
      dispute: dispute ? { id: dispute.id, reason: dispute.reason, details: dispute.details || '', previousStatus: dispute.previous_status, createdAt: dispute.created_at } : null,
    });
  }

  // ===== تأكيد التحويل: المشتري بيسجل المبلغ والمرجع والوقت، والوسيط بيأكده =====
  const transferMatch = pathname.match(/^\/api\/orders\/(\d+)\/transfer$/);
  if (transferMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const row = await prep('SELECT * FROM orders WHERE id = ?').get(Number(transferMatch[1]));
    if (!row) return json(res, 404, { error: 'الأوردر مش موجود.' });
    if (row.buyer_id !== user.id) return json(res, 403, { error: 'تأكيد التحويل من المشتري بس.' });
    if (row.status === 'done' || row.status === 'canceled') return json(res, 400, { error: 'الأوردر ده اتقفل خلاص.' });
    const body = await readBody(req);
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) return json(res, 400, { error: 'اكتب المبلغ اللي حوّلته.' });
    if (amount < Number(row.price) * 0.5) return json(res, 400, { error: `المبلغ أقل من قيمة الأوردر (${moneyText(row.price, row.currency || 'EGP')}).` });
    const reference = String(body.reference || '').trim().slice(0, 60);
    if (reference.length < 3) return json(res, 400, { error: 'اكتب رقم العملية أو آخر 4 أرقام من التحويل.' });
    const dest = String(body.dest || '').trim().slice(0, 40);
    const paidAt = String(body.paidAt || '').trim().slice(0, 40) || now();
    const note = String(body.note || '').trim().slice(0, 300);
    const info = await prep(`INSERT INTO order_transfers(order_id, user_id, amount, currency, dest, reference, paid_at, note, status, created_at)
      VALUES(?,?,?,?,?,?,?,?,'submitted',?) RETURNING id`)
      .run(row.id, user.id, amount, row.currency || 'EGP', dest || null, reference, paidAt, note || null, now());
    await prep('UPDATE orders SET pay_to = ? WHERE id = ?').run(dest || null, row.id);
    await notifyMiddles('middle', `تحويل مسجل على أوردر ${row.code}: ${moneyText(amount, row.currency || 'EGP')} — مرجع ${reference}. راجعه وأكد إن الفلوس وصلت.`, user.id, `order:${row.id}`);
    await notice(row.buyer_id, 'order_status', 'تحويلك على أوردر {0} اتسجل. مستني الوسيط يأكد إن الفلوس وصلت.', [row.code], `order:${row.id}`);
    const tr = await prep('SELECT * FROM order_transfers WHERE id = ?').get(info.rows[0].id);
    return json(res, 200, { ok: true, transfer: transferView(tr) });
  }

  const transferDecideMatch = pathname.match(/^\/api\/orders\/(\d+)\/transfer\/(\d+)$/);
  if (transferDecideMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (user.role !== 'middle') return json(res, 403, { error: 'تأكيد التحويل للوسيط بس.' });
    const body = await readBody(req);
    const decision = body.decision === 'rejected' ? 'rejected' : 'confirmed';
    const row = await prep('SELECT * FROM orders WHERE id = ?').get(Number(transferDecideMatch[1]));
    const tr = await prep('SELECT * FROM order_transfers WHERE id = ? AND order_id = ?').get(Number(transferDecideMatch[2]), Number(transferDecideMatch[1]));
    if (!row || !tr) return json(res, 404, { error: 'التحويل مش موجود.' });
    if (tr.status !== 'submitted') return json(res, 400, { error: 'التحويل ده اتقرر خلاص.' });
    await prep('UPDATE order_transfers SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?').run(decision, user.id, now(), tr.id);
    if (decision === 'confirmed' && row.status === 'silk') {
      await prep("UPDATE orders SET status = 'paid', status_at = ? WHERE id = ?").run(now(), row.id);
      await notice(row.seller_id, 'order_status', 'فلوس أوردر {0} اتأكدت عند الوسيط. جهّز تسليم السلك.', [row.code], `order:${row.id}`);
    }
    await notice(row.buyer_id, 'order_status',
      decision === 'confirmed'
        ? 'تحويلك على أوردر {0} اتأكد. الأوردر ماشي في خطواته.'
        : 'تحويلك على أوردر {0} اترفض. راجع المبلغ أو المرجع وابعته تاني.',
      [row.code], `order:${row.id}`);
    return json(res, 200, { ok: true, status: decision });
  }

  const rateMatch = pathname.match(/^\/api\/orders\/(\d+)\/rate$/);
  if (rateMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const stars = Math.round(Number(body.stars));
    const comment = String(body.comment || '').trim().slice(0, 300);
    if (!Number.isFinite(stars) || stars < 1 || stars > 5) return json(res, 400, { error: 'اختار من 1 لـ5 نجوم.' });
    const row = await prep('SELECT id, status, seller_id, buyer_id, middle_id FROM orders WHERE id = ?').get(Number(rateMatch[1]));
    if (!row) return json(res, 404, { error: 'الأوردر مش موجود.' });
    if (row.status !== 'done') return json(res, 400, { error: 'التقييم بيتفتح بعد ما الأوردر يخلص.' });
    if (row.middle_id === user.id || (row.seller_id !== user.id && row.buyer_id !== user.id)) {
      return json(res, 403, { error: 'التقييم للبايع والمشتري بس.' });
    }
    const rateeId = row.seller_id === user.id ? row.buyer_id : row.seller_id;
    const dupe = await prep('SELECT id FROM ratings WHERE order_id = ? AND rater_id = ?').get(row.id, user.id);
    if (dupe) return json(res, 400, { error: 'انت قيّمت الأوردر ده خلاص.' });
    await prep('INSERT INTO ratings(order_id, rater_id, ratee_id, stars, comment, created_at) VALUES(?,?,?,?,?,?)')
      .run(row.id, user.id, rateeId, stars, comment, now());
    return json(res, 200, { ok: true });
  }

  const ratingMatch = pathname.match(/^\/api\/users\/(\d+)\/rating$/);
  if (ratingMatch && method === 'GET') {
    const row = await prep('SELECT COUNT(*) AS n, AVG(stars) AS avg FROM ratings WHERE ratee_id = ?').get(Number(ratingMatch[1]));
    return json(res, 200, { count: Number(row.n || 0), avg: row.avg == null ? null : Math.round(Number(row.avg) * 10) / 10 });
  }

  const disputeMatch = pathname.match(/^\/api\/orders\/(\d+)\/dispute$/);
  if (disputeMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const reason = String(body.reason || '').trim().slice(0, 60);
    const details = String(body.details || '').trim().slice(0, 600);
    const REASONS = ['السلك مش وصل', 'الفلوس مش وصلت', 'الطرف التاني مش بيرد', 'الكمية أو السعر مش زي الاتفاق', 'حاجة تانية'];
    if (!REASONS.includes(reason)) return json(res, 400, { error: 'اختار سبب النزاع.' });
    const row = await prep('SELECT * FROM orders WHERE id = ?').get(Number(disputeMatch[1]));
    if (!row) return json(res, 404, { error: 'الأوردر مش موجود.' });
    const member = [row.seller_id, row.buyer_id, row.middle_id].includes(user.id) || user.role === 'middle';
    if (!member) return json(res, 403, { error: 'الأوردر ده مش بتاعك.' });
    if (row.status === 'done' || row.status === 'canceled') return json(res, 400, { error: 'الأوردر ده اتقفل، مش ينفع يتفتح عليه نزاع.' });
    if (row.status === 'disputed') return json(res, 400, { error: 'فيه نزاع مفتوح على الأوردر ده بالفعل.' });
    await prep('INSERT INTO disputes(order_id, opened_by, reason, details, previous_status, status, created_at) VALUES(?,?,?,?,?,?,?)')
      .run(row.id, user.id, reason, details, row.status, 'open', now());
    await prep("UPDATE orders SET status = 'disputed' WHERE id = ?").run(row.id);
    const others = [row.seller_id, row.buyer_id, row.middle_id].filter((id) => id !== user.id);
    for (const id of others) {
      await notice(id, 'warn', 'اتفتح نزاع على أوردر {0} بسبب: {1}. المسؤول هيراجعه.', [row.code, reason], `order:${row.id}`);
      void emailParty(id, `نزاع مفتوح على أوردر ${row.code}`,
        `${user.name} فتح نزاع على الأوردر ${row.code} بسبب: ${reason}.\n`
        + 'الأوردر متوقف لحد ما المسؤول يراجعه. تقدر تكتب موقفك في شات الأوردر.');
    }
    const adminRows = await prep("SELECT id FROM users WHERE role = 'middle'").all();
    for (const a of adminRows) {
      void emailParty(a.id, `نزاع جديد على أوردر ${row.code}`,
        `${user.name} فتح نزاع على الأوردر ${row.code} بسبب: ${reason}.\n`
        + (details ? `التفاصيل: ${details}\n` : '')
        + 'افتح التطبيق من «النزاعات» وقرر: رجّع الأوردر زي ما كان أو الغيه.');
    }
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/admin/disputes' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'orders')) return json(res, 403, { error: 'النزاعات بيشوفها الوسيط المسؤول بس.' });
    const rows = await prep(`
      SELECT d.*, o.code, o.server, o.amount, o.price, o.currency, u.name AS opener_name
      FROM disputes d JOIN orders o ON o.id = d.order_id LEFT JOIN users u ON u.id = d.opened_by
      ORDER BY CASE WHEN d.status = 'open' THEN 0 ELSE 1 END, d.id DESC LIMIT 100
    `).all();
    return json(res, 200, {
      disputes: rows.map((r) => ({
        id: r.id, orderId: r.order_id, code: r.code, server: r.server, amount: r.amount,
        price: Number(r.price), currency: r.currency || 'EGP', reason: r.reason, details: r.details || '',
        status: r.status, resolution: r.resolution || null, previousStatus: r.previous_status,
        opener: r.opener_name || '—', createdAt: r.created_at,
      })),
    });
  }

  const disputeResolveMatch = pathname.match(/^\/api\/admin\/disputes\/(\d+)$/);
  if (disputeResolveMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'orders')) return json(res, 403, { error: 'النزاعات بيحلها الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const action = body.action === 'cancel' ? 'cancel' : 'resume';
    const note = String(body.note || '').trim().slice(0, 400);
    const d = await prep('SELECT * FROM disputes WHERE id = ?').get(Number(disputeResolveMatch[1]));
    if (!d) return json(res, 404, { error: 'النزاع مش موجود.' });
    if (d.status !== 'open') return json(res, 400, { error: 'النزاع ده اتقفل خلاص.' });
    const order = await prep('SELECT * FROM orders WHERE id = ?').get(d.order_id);
    if (!order) return json(res, 404, { error: 'الأوردر مش موجود.' });
    const nextStatus = action === 'cancel' ? 'canceled' : d.previous_status;
    await prep('UPDATE orders SET status = ? WHERE id = ?').run(nextStatus, order.id);
    if (action === 'cancel') {
      await prep('UPDATE offers SET remaining = LEAST(amount, COALESCE(remaining, amount) + ?) WHERE id = ?').run(order.amount, order.offer_id);
    }
    await prep('UPDATE disputes SET status = ?, resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?')
      .run(action === 'cancel' ? 'canceled' : 'resolved', note || (action === 'cancel' ? 'اتلغى الأوردر' : 'الأوردر رجع زي ما كان'), user.id, now(), d.id);
    for (const id of [order.seller_id, order.buyer_id, order.middle_id]) {
      await notice(id, action === 'cancel' ? 'warn' : 'info', 'نزاع أوردر {0} اتحل: {1}.',
        [order.code, note || (action === 'cancel' ? 'الأوردر اتلغى' : 'الأوردر رجع زي ما كان')], `order:${order.id}`);
      void emailParty(id, `نزاع أوردر ${order.code} اتحل`,
        `المسؤول حسم النزاع على الأوردر ${order.code}: ${note || (action === 'cancel' ? 'الأوردر اتلغى' : 'الأوردر رجع زي ما كان')}.\n`
        + (action === 'cancel' ? 'الكمية رجعت للإعلان.' : 'الأوردر رجع لحالته اللي كان عليها قبل النزاع.'));
    }
    return json(res, 200, { ok: true, orderStatus: nextStatus });
  }

  const takeMatch = pathname.match(/^\/api\/orders\/(\d+)\/take$/);
  if (takeMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'orders')) return json(res, 403, { error: 'المسؤول بس هو اللي بيستلم الأوردر.' });
    const row = await prep('SELECT * FROM orders WHERE id = ?').get(Number(takeMatch[1]));
    if (!row) return json(res, 404, { error: 'الأوردر مش موجود.' });
    await prep('UPDATE orders SET middle_id = ?, middle_seen = 1 WHERE id = ?').run(user.id, row.id);
    const updated = await prep(`${orderSelect} WHERE o.id = ?`).get(row.id);
    return json(res, 200, { order: orderView(updated, user) });
  }

  const statusMatch = pathname.match(/^\/api\/orders\/(\d+)\/status$/);
  if (statusMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const target = String(body.status || '');
    const row = await prep('SELECT * FROM orders WHERE id = ?').get(Number(statusMatch[1]));
    if (!row) return json(res, 404, { error: 'الأوردر مش موجود.' });
    const member = [row.seller_id, row.buyer_id, row.middle_id].includes(user.id) || user.role === 'middle';
    if (!member) return json(res, 403, { error: 'الأوردر ده مش بتاعك.' });
    const isMiddle = user.role === 'middle';
    if (row.status === 'disputed') return json(res, 400, { error: 'الأوردر فيه نزاع مفتوح. المسؤول لازم يحله الأول.' });
    if (target === 'canceled') {
      if (row.status === 'done') return json(res, 400, { error: 'الأوردر خلص، مش ينفع يتلغي.' });
      if (!isMiddle && row.status !== 'requested') return json(res, 400, { error: 'بعد حجز السلك، الوسيط بس اللي يلغي.' });
    } else if (nextStatus[row.status] !== target) {
      return json(res, 400, { error: 'الخطوة دي مش جاية في ترتيبها.' });
    } else if (!isMiddle) {
      return json(res, 403, { error: 'الوسيط بس هو اللي بيحرك الخطوات.' });
    }
    // الخطوة + أي حركة فلوس في نفس الترانساكشن، بقفل على الأوردر: مفيش دبل سبيند ولا حركة نص-نص
    let settlement = null;
    try {
      settlement = await withTx(async (client) => {
        const locked = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [row.id]);
        const o = locked.rows[0];
        if (!o) throw new Error('NOT_FOUND');
        if (o.status !== row.status) throw new Error('STALE');
        let out = null;
        if (target === 'paid' && Number(o.from_wallet) === 1 && Number(o.wallet_funded) !== 1) {
          await walletFundOrder(client, o, user.id);
          await client.query('UPDATE orders SET wallet_funded = 1 WHERE id = $1', [o.id]);
          out = { funded: true, price: money2(o.price) };
        }
        if (target === 'done' && Number(o.wallet_funded) === 1) {
          out = await walletReleaseOrder(client, o, user.id);
        }
        if (target === 'canceled' && Number(o.wallet_funded) === 1) {
          await walletRefundOrder(client, o, user.id);
          await client.query('UPDATE orders SET wallet_funded = 0 WHERE id = $1', [o.id]);
          out = { refunded: true };
        }
        await client.query('UPDATE orders SET status = $1, done_at = $2, status_at = $4 WHERE id = $3', [target, target === 'done' ? now() : o.done_at, o.id, now()]);
        if (target === 'canceled') {
          await client.query('UPDATE offers SET remaining = LEAST(amount, COALESCE(remaining, amount) + $1) WHERE id = $2', [o.amount, o.offer_id]);
        }
        return out;
      });
    } catch (error) {
      const msg = String(error && error.message);
      if (msg === 'INSUFFICIENT') return json(res, 400, { error: 'رصيد المشتري في المحفظة مش كافي للأوردر ده. لازم يزوّد رصيده الأول.' });
      if (msg === 'STALE') return json(res, 409, { error: 'الأوردر اتغيّر من حد تاني، افتحه من جديد.' });
      throw error;
    }
    for (const id of [row.seller_id, row.buyer_id, row.middle_id].filter((x) => x !== user.id)) {
      const statusLang = await langOfUser(id);
      const statusLabel = say(statusLang, STATUS_AR[target] || target);
      void emailParty(id, say(statusLang, 'أوردر {0}: {1}', [row.code, statusLabel]),
        say(statusLang, 'حالة الأوردر {0} بقت: {1}\nالسيرفر {2} — {3}.\n\nافتح التطبيق تشوف التفاصيل والخطوة الجاية.',
          [row.code, statusLabel, row.server, qtyText(row.item, row.amount)]));
    }
    const updated = await prep(`${orderSelect} WHERE o.id = ?`).get(row.id);
    return json(res, 200, { order: orderView(updated, user) });
  }

  const messagesMatch = pathname.match(/^\/api\/orders\/(\d+)\/messages$/);
  if (messagesMatch) {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const orderId = Number(messagesMatch[1]);
    const row = await prep('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!row) return json(res, 404, { error: 'الأوردر مش موجود.' });
    if (![row.seller_id, row.buyer_id, row.middle_id].includes(user.id) && !can(user, 'orders')) return json(res, 403, { error: 'الأوردر ده مش بتاعك.' });
    if (method === 'GET') {
      const since = Number(new URL(req.url, 'http://x').searchParams.get('since') || 0);
      const rows = await prep(`
        SELECT m.id, m.body, m.photo, m.created_at, u.name AS user_name, m.user_id
        FROM messages m JOIN users u ON u.id = m.user_id
        WHERE m.order_id = ? AND m.id > ? ORDER BY m.id ASC LIMIT 200
      `).all(orderId, since);
      return json(res, 200, { messages: rows.map((m) => ({ id: m.id, body: m.body, photo: m.photo || null, createdAt: m.created_at, user: m.user_name, userId: m.user_id })) });
    }
    if (method === 'POST') {
      const body = await readBody(req);
      const text = String(body.body || '').trim().slice(0, 1000);
      let photo = null;
      const rawPhoto = typeof body.photo === 'string' ? body.photo : '';
      if (rawPhoto) {
        const match = rawPhoto.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
        if (!match) return json(res, 400, { error: 'الصورة مش مقروءة، جرب صورة تانية.' });
        const buffer = Buffer.from(match[2], 'base64');
        if (buffer.length > 1_200_000) return json(res, 400, { error: 'الصورة كبيرة، خليها أصغر.' });
        photo = `data:image/${match[1]};base64,${match[2]}`;
      }
      if (!text && !photo) return json(res, 400, { error: 'اكتب رسالة أو ابعت صورة.' });
      const info = await prep('INSERT INTO messages(order_id, user_id, body, photo, created_at) VALUES(?,?,?,?,?) RETURNING id').run(orderId, user.id, text, photo, now());
      const m = await prep('SELECT id, body, photo, created_at FROM messages WHERE id = ?').get(info.rows[0].id);
      // الطرف التاني في الأوردر لازم يعرف إن فيه رسالة جديدة (وبيحترم تفضيلات الإشعارات).
      try {
        const parties = [row.seller_id, row.buyer_id, row.middle_id].filter((id) => id && id !== user.id);
        const snippet = text ? text.slice(0, 80) : 'صورة';
        for (const party of parties) {
          await addNotice(party, 'message', `${user.name}: ${snippet} — أوردر ${row.code}`, `order:${row.id}`);
        }
      } catch (error) {
        console.error('chat notice failed', String(error && error.message));
      }
      return json(res, 200, { message: { id: m.id, body: m.body, photo: m.photo || null, createdAt: m.created_at, user: user.name, userId: user.id } });
    }
  }

  if (pathname === '/api/prefs' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const theme = body.theme == null ? null : String(body.theme);
    const lang = body.lang == null ? null : String(body.lang);
    if (theme !== null && !['dark', 'light'].includes(theme)) return json(res, 400, { error: 'ثيم غير معروف.' });
    if (lang !== null && !['ar', 'en', 'tr'].includes(lang)) return json(res, 400, { error: 'لغة غير معروفة.' });
    const alerts = body.emailAlerts == null ? null : !!body.emailAlerts;
    if (theme) await prep('UPDATE users SET theme = ? WHERE id = ?').run(theme, user.id);
    if (lang) await prep('UPDATE users SET lang = ? WHERE id = ?').run(lang, user.id);
    if (alerts !== null) await prep('UPDATE users SET email_alerts = ? WHERE id = ?').run(alerts ? 1 : 0, user.id);
    const next = { ...user };
    if (theme) next.theme = theme;
    if (lang) next.lang = lang;
    if (alerts !== null) next.emailAlerts = alerts;
    return json(res, 200, { user: next });
  }

  if (pathname === '/api/settings' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'الوسيط بس هو اللي بيغير العمولة.' });
    const body = await readBody(req);
    const fee = Number(body.feePct);
    if (!Number.isFinite(fee) || fee < 1 || fee > 50) return json(res, 400, { error: 'العمولة لازم تكون من 1 لـ50.' });
    await setSetting('fee_pct', fee);
    const rate = body.usdEgp == null ? null : Number(body.usdEgp);
    if (rate != null) {
      if (!Number.isFinite(rate) || rate < 1 || rate > 1000) return json(res, 400, { error: 'سعر الدولار لازم يكون بين 1 و1000 جنيه.' });
      await setSetting('usd_egp', Math.round(rate));
    }
    if (body.supportDiscord != null) {
      const link = String(body.supportDiscord).trim().slice(0, 200);
      if (link && !/^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]+$/.test(link)) {
        return json(res, 400, { error: 'لينك الديسكورد لازم يكون بالشكل ده: https://discord.gg/xxxx' });
      }
      await setSetting('support_discord', link);
    }
    if (body.supportHours != null) {
      await setSetting('support_hours', String(body.supportHours).trim().slice(0, 120));
    }
    return json(res, 200, {
      feePct: fee,
      usdEgp: Number(await getSetting('usd_egp', '50')),
      supportDiscord: await getSetting('support_discord', ''),
      supportHours: await getSetting('support_hours', ''),
    });
  }

  // ================= المحفظة =================
  const entryView = (e) => ({
    id: e.id,
    currency: e.currency,
    amount: Number(e.amount),
    kind: e.kind,
    kindLabel: KIND_AR[e.kind] || e.kind,
    ref: e.ref || null,
    memo: e.memo || null,
    balanceAfter: Number(e.balance_after),
    createdAt: e.created_at,
  });
  const requestView = (r) => ({
    id: r.id,
    kind: r.kind,
    currency: r.currency,
    amount: Number(r.amount),
    method: r.method,
    reference: r.reference || null,
    dest: r.dest || null,
    status: r.status,
    note: r.note || null,
    decidedAt: r.decided_at || null,
    createdAt: r.created_at,
    userName: r.user_name || null,
  });

  if (pathname === '/api/wallet' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const balances = {};
    for (const c of CURRENCIES) balances[c] = await walletBalance(user.id, c);
    const entries = await prep('SELECT id, currency, amount, kind, ref, memo, balance_after, created_at FROM wallet_entries WHERE user_id = ? ORDER BY id DESC LIMIT 60').all(user.id);
    const requests = await prep('SELECT * FROM wallet_requests WHERE user_id = ? ORDER BY id DESC LIMIT 30').all(user.id);
    return json(res, 200, {
      balances,
      entries: entries.map(entryView),
      requests: requests.map(requestView),
      destinations: {
        vodafone: (await getSetting('wallet_vodafone', '')) || '',
        binance: (await getSetting('wallet_binance', '')) || '',
      },
      limits: { minEGP: 50, minUSD: 2, maxEGP: 100000, maxUSD: 5000 },
    });
  }

  if (pathname === '/api/wallet/request' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const kind = body.kind === 'withdraw' ? 'withdraw' : body.kind === 'deposit' ? 'deposit' : null;
    if (!kind) return json(res, 400, { error: 'اختار إيداع أو سحب.' });
    const currency = String(body.currency || '').toUpperCase();
    if (!CURRENCIES.includes(currency)) return json(res, 400, { error: 'اختار الجنيه أو الدولار.' });
    const method = currency === 'USD' ? 'binance' : 'vodafone';
    const amount = money2(body.amount);
    const min = currency === 'USD' ? 2 : 50;
    const max = currency === 'USD' ? 5000 : 100000;
    if (!Number.isFinite(amount) || amount < min) return json(res, 400, { error: `أقل مبلغ ${min} ${currency === 'USD' ? 'دولار' : 'جنيه'}.` });
    if (amount > max) return json(res, 400, { error: `أقصى مبلغ في الطلب ${max} ${currency === 'USD' ? 'دولار' : 'جنيه'}. اتكلم مع المسؤول لو أكبر من كده.` });
    const pending = await prep("SELECT COUNT(*) AS n FROM wallet_requests WHERE user_id = ? AND kind = ? AND status = 'pending'").get(user.id, kind);
    if (Number(pending.n) >= 3) return json(res, 400, { error: 'عندك 3 طلبات مستنية بالفعل. استنى المسؤول يرد عليها.' });
    const reference = String(body.reference || '').trim().slice(0, 120);
    const dest = String(body.dest || '').trim().slice(0, 120);
    if (kind === 'deposit' && reference.length < 4) return json(res, 400, { error: 'اكتب رقم عملية التحويل أو رقم المحفظة اللي حوّلت منها.' });
    if (kind === 'withdraw') {
      if (dest.length < 6) return json(res, 400, { error: 'اكتب رقم المحفظة أو عنوان Binance اللي تبعت عليه.' });
      const bal = await walletBalance(user.id, currency);
      if (bal < amount) return json(res, 400, { error: `رصيدك ${bal} ${currency === 'USD' ? '$' : 'ج.م'} ومش كافي للسحب.` });
    }
    const info = await prep('INSERT INTO wallet_requests(user_id, kind, currency, amount, method, reference, dest, status, created_at) VALUES(?,?,?,?,?,?,?,?,?) RETURNING id')
      .run(user.id, kind, currency, amount, method, kind === 'deposit' ? reference : null, kind === 'withdraw' ? dest : null, 'pending', now());
    return json(res, 200, { request: { id: Number(info.rows[0].id), kind, currency, amount, status: 'pending' } });
  }

  if (pathname === '/api/wallet/cancel' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const id = Number(body.id);
    const row = await prep('SELECT * FROM wallet_requests WHERE id = ? AND user_id = ?').get(id, user.id);
    if (!row) return json(res, 404, { error: 'الطلب مش موجود.' });
    if (row.status !== 'pending') return json(res, 400, { error: 'الطلب ده اتقرر خلاص.' });
    await prep("UPDATE wallet_requests SET status = 'canceled', decided_at = ? WHERE id = ? AND status = 'pending'").run(now(), id);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/admin/wallet/requests' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'طلبات المحفظة بيشوفها المسؤول بس.' });
    const url = new URL(req.url, 'http://local');
    const status = url.searchParams.get('status') || 'pending';
    const rows = await prep(`
      SELECT r.*, u.name AS user_name FROM wallet_requests r JOIN users u ON u.id = r.user_id
      WHERE r.status = ? ORDER BY r.id DESC LIMIT 100
    `).all(status);
    return json(res, 200, { requests: rows.map(requestView) });
  }

  const walletReqMatch = pathname.match(/^\/api\/admin\/wallet\/requests\/(\d+)$/);
  if (walletReqMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'طلبات المحفظة بيقررها المسؤول بس.' });
    const body = await readBody(req);
    const action = body.action === 'approve' ? 'approve' : body.action === 'reject' ? 'reject' : null;
    if (!action) return json(res, 400, { error: 'اختار موافقة أو رفض.' });
    const note = String(body.note || '').trim().slice(0, 200);
    const id = Number(walletReqMatch[1]);
    try {
      const result = await withTx(async (client) => {
        const locked = await client.query('SELECT * FROM wallet_requests WHERE id = $1 FOR UPDATE', [id]);
        const reqRow = locked.rows[0];
        if (!reqRow) throw new Error('NOT_FOUND');
        if (reqRow.status !== 'pending') throw new Error('DECIDED');
        if (action === 'reject') {
          await client.query("UPDATE wallet_requests SET status = 'rejected', note = $1, decided_by = $2, decided_at = $3 WHERE id = $4", [note || null, user.id, now(), id]);
          return { status: 'rejected' };
        }
        const amount = money2(reqRow.amount);
        if (reqRow.kind === 'deposit') {
          await postEntry(client, { userId: reqRow.user_id, currency: reqRow.currency, amount, kind: 'deposit', ref: `طلب #${reqRow.id}`, memo: `إيداع ${reqRow.method === 'binance' ? 'Binance' : 'فودافون كاش'}${reqRow.reference ? ` — ${reqRow.reference}` : ''}`, actorId: user.id });
        } else {
          await postEntry(client, { userId: reqRow.user_id, currency: reqRow.currency, amount: -amount, kind: 'withdrawal', ref: `طلب #${reqRow.id}`, memo: `سحب ${reqRow.method === 'binance' ? 'Binance' : 'فودافون كاش'}${note ? ` — ${note}` : ''}`, actorId: user.id });
        }
        await client.query("UPDATE wallet_requests SET status = 'approved', note = $1, decided_by = $2, decided_at = $3 WHERE id = $4", [note || null, user.id, now(), id]);
        return { status: 'approved' };
      });
      return json(res, 200, result);
    } catch (error) {
      const msg = String(error && error.message);
      if (msg === 'INSUFFICIENT') return json(res, 400, { error: 'رصيد الحساب مش كافي للسحب ده.' });
      if (msg === 'NOT_FOUND') return json(res, 404, { error: 'الطلب مش موجود.' });
      if (msg === 'DECIDED') return json(res, 400, { error: 'الطلب ده اتقرر خلاص.' });
      throw error;
    }
  }

  if (pathname === '/api/admin/wallet/totals' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'أرقام المحفظة للمسؤول بس.' });
    const out = {};
    for (const c of CURRENCIES) {
      const held = await one('SELECT COALESCE(SUM(amount),0) AS v FROM wallet_entries WHERE currency = ? AND user_id <> ?', [c, HOLDING_ID]);
      const holding = await one('SELECT COALESCE(-SUM(amount),0) AS v FROM wallet_entries WHERE currency = ? AND user_id = ?', [c, HOLDING_ID]);
      const comm = await one("SELECT COALESCE(SUM(amount),0) AS v FROM wallet_entries WHERE currency = ? AND kind = 'commission'", [c]);
      const dep = await one("SELECT COALESCE(SUM(amount),0) AS v FROM wallet_entries WHERE currency = ? AND kind = 'deposit'", [c]);
      const wd = await one("SELECT COALESCE(-SUM(amount),0) AS v FROM wallet_entries WHERE currency = ? AND kind = 'withdrawal'", [c]);
      const accounts = await one('SELECT COUNT(DISTINCT user_id) AS n FROM wallet_entries WHERE currency = ? AND user_id <> ?', [c, HOLDING_ID]);
      const pending = await one("SELECT COUNT(*) AS n FROM wallet_requests WHERE status = 'pending' AND currency = ?", [c]);
      out[c] = {
        held: money2(held.v), holding: money2(holding.v), commission: money2(comm.v),
        deposits: money2(dep.v), withdrawals: money2(wd.v),
        accounts: Number(accounts.n), pending: Number(pending.n),
      };
    }
    const ledgerSum = await one('SELECT COALESCE(SUM(amount),0) AS v FROM wallet_entries');
    return json(res, 200, { totals: out, ledgerSum: money2(ledgerSum.v) });
  }

  const walletUserMatch = pathname.match(/^\/api\/admin\/wallet\/users\/(\d+)$/);
  if (walletUserMatch && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'دفاتر المحافظ للمسؤول بس.' });
    const targetId = Number(walletUserMatch[1]);
    const target = await prep('SELECT id, name FROM users WHERE id = ?').get(targetId);
    if (!target) return json(res, 404, { error: 'الحساب مش موجود.' });
    const balances = {};
    for (const c of CURRENCIES) balances[c] = await walletBalance(targetId, c);
    const entries = await prep('SELECT id, currency, amount, kind, ref, memo, balance_after, created_at FROM wallet_entries WHERE user_id = ? ORDER BY id DESC LIMIT 200').all(targetId);
    return json(res, 200, { user: { id: target.id, name: target.name }, balances, entries: entries.map(entryView) });
  }

  if (pathname === '/api/admin/wallet/correction' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'التصحيح بيعمله المسؤول بس.' });
    const body = await readBody(req);
    const targetId = Number(body.userId);
    const currency = String(body.currency || '').toUpperCase();
    const amount = money2(body.amount);
    const memo = String(body.memo || '').trim().slice(0, 300);
    if (!targetId) return json(res, 400, { error: 'اختار الحساب.' });
    if (!CURRENCIES.includes(currency)) return json(res, 400, { error: 'اختار العملة.' });
    if (!amount) return json(res, 400, { error: 'اكتب مبلغ التصحيح.' });
    if (memo.length < 6) return json(res, 400, { error: 'اكتب سبب التصحيح (6 حروف على الأقل).' });
    try {
      const balance = await withTx((client) => postEntry(client, { userId: targetId, currency, amount, kind: 'correction', ref: null, memo, actorId: user.id }));
      return json(res, 200, { ok: true, balance });
    } catch (error) {
      if (String(error && error.message) === 'INSUFFICIENT') return json(res, 400, { error: 'التصحيح ده هيخلي الرصيد بالسالب، مش مسموح.' });
      throw error;
    }
  }

  if (pathname === '/api/admin/wallet/verify' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'المراجعة للمسؤول بس.' });
    const rows = await all('SELECT user_id, currency, amount, balance_after, id FROM wallet_entries ORDER BY user_id, currency, id');
    const running = new Map();
    const problems = [];
    for (const r of rows) {
      const key = `${r.user_id}:${r.currency}`;
      const next = money2((running.get(key) || 0) + Number(r.amount));
      if (money2(r.balance_after) !== next) problems.push({ entryId: r.id, userId: r.user_id, currency: r.currency, expected: next, stored: money2(r.balance_after) });
      if (r.user_id !== HOLDING_ID && next < 0) problems.push({ entryId: r.id, userId: r.user_id, currency: r.currency, negative: next });
      running.set(key, next);
    }
    const holding = {};
    for (const c of CURRENCIES) holding[c] = money2(running.get(`${HOLDING_ID}:${c}`) || 0);
    // الإيداع والسحب والتصحيح بيدخلوا/بيخرجوا فلوس من النظام، فالميزان المطلوب صفر
    // هو مجموع الحركات الداخلية بس (حجز، تسليم، صافي بايع، عمولة، إرجاع).
    const INTERNAL = ['order_payment', 'order_holding', 'order_release', 'seller_payout', 'commission', 'order_refund', 'refund'];
    const internalSum = money2(rows.filter((r) => INTERNAL.includes(r.kind)).reduce((acc, r) => acc + Number(r.amount), 0));
    return json(res, 200, { ok: problems.length === 0 && internalSum === 0, problems, holding, internalSum, entries: rows.length });
  }

  if (pathname === '/api/support' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const isAdmin = user.role === 'middle';
    const url = new URL(req.url, 'http://local');
    const targetId = Number(url.searchParams.get('user') || 0);

    if (isAdmin && !targetId) {
      const rows = await prep(`
        SELECT u.id, u.name, u.photo,
               COUNT(*) FILTER (WHERE sm.from_admin = 0 AND sm.read_by_admin = 0) AS unread,
               MAX(sm.created_at) AS last_at,
               (SELECT body FROM support_messages x WHERE x.user_id = u.id AND x.auto = 0 ORDER BY x.id DESC LIMIT 1) AS last_body
        FROM support_messages sm JOIN users u ON u.id = sm.user_id
        GROUP BY u.id, u.name, u.photo
        ORDER BY last_at DESC
      `).all();
      return json(res, 200, { threads: rows.map((r) => ({
        userId: r.id, name: r.name,
        photoUrl: r.photo ? `/api/user-photo/${r.id}` : null,
        unread: Number(r.unread), lastAt: r.last_at, lastBody: r.last_body,
      })) });
    }

    const threadUser = isAdmin ? targetId : user.id;
    if (!threadUser) return json(res, 400, { error: 'حدد المحادثة.' });
    const messages = await prep('SELECT id, from_admin, auto, body, created_at FROM support_messages WHERE user_id = ? ORDER BY id').all(threadUser);
    if (isAdmin) await prep('UPDATE support_messages SET read_by_admin = 1 WHERE user_id = ? AND from_admin = 0').run(threadUser);
    else await prep('UPDATE support_messages SET read_by_user = 1 WHERE user_id = ? AND from_admin = 1').run(threadUser);
    const other = isAdmin ? await prep('SELECT id, name, photo FROM users WHERE id = ?').get(threadUser) : null;
    return json(res, 200, {
      messages: messages.map((m) => ({ id: m.id, fromAdmin: !!m.from_admin, auto: !!m.auto, body: m.body, createdAt: m.created_at })),
      thread: other ? { userId: other.id, name: other.name, photoUrl: other.photo ? `/api/user-photo/${other.id}` : null } : null,
    });
  }

  if (pathname === '/api/support' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const text = String(body.body || '').trim();
    if (!text) return json(res, 400, { error: 'الرسالة فاضية.' });
    if (text.length > 2000) return json(res, 400, { error: 'الرسالة طويلة.' });
    const isAdmin = user.role === 'middle';
    const targetId = isAdmin ? Number(body.userId || 0) : user.id;
    if (!targetId) return json(res, 400, { error: 'حدد المحادثة.' });
    await prep('INSERT INTO support_messages(user_id, from_admin, auto, body, created_at, read_by_admin, read_by_user) VALUES(?,?,?,?,?,?,?)')
      .run(targetId, isAdmin ? 1 : 0, 0, text, now(), isAdmin ? 1 : 0, isAdmin ? 0 : 1);
    if (!isAdmin) {
      const count = Number((await prep('SELECT COUNT(*) AS n FROM support_messages WHERE user_id = ? AND from_admin = 0').get(user.id)).n);
      if (count === 1) {
        const auto = 'شكرًا لتواصلك. رسالتك وصلت للمسؤول، وهيرد عليك أول ما يفتح التطبيق.';
        await prep('INSERT INTO support_messages(user_id, from_admin, auto, body, created_at, read_by_admin, read_by_user) VALUES(?,?,?,?,?,?,?)')
          .run(user.id, 1, 1, auto, now(), 1, 0);
      }
    }
    return json(res, 200, { ok: true });
  }

  // بيانات النسخة بتتولد وقت البناء في public/app-version.json (مش مكتوبة بإيد)،
  // فاللي بيتنشر هو نفسه اللي التطبيق بيقراه.
  if ((pathname === '/api/app/version' || pathname === '/app-version.json') && method === 'GET') {
    const base = `${req.headers['x-forwarded-proto'] || 'https'}://${String(req.headers.host || 'sromarket.online').split(',')[0].trim()}`;
    let info = null;
    try {
      info = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, 'public', 'app-version.json'), 'utf8'));
    } catch (error) {
      info = null;
    }
    if (!info) {
      const code = Number(await getSetting('app_version_code', '1'));
      const name = await getSetting('app_version_name', '1.0.0');
      const notes = await getSetting('app_version_notes', 'أول إصدار من تطبيق Sro Market.');
      info = { versionCode: code, versionName: name, notes, size: Number(await getSetting('app_version_size', '0')) || null };
    }
    const out = Object.assign({}, info, { apkUrl: `${base}/sromarket.apk` });
    res.setHeader('cache-control', 'no-store');
    return json(res, 200, out);
  }

  // نسخة التطبيق الأصلي (native) — endpoint لوحده، منفصل تمامًا عن نسخة الويب فوق.
  // public/native-version.json بيقول اسم النسخة وكودها وملاحظاتها، والحجم والـsha256
  // بيتحسبوا من الـAPK اللي على الديسك وقت الطلب، فاللي بيتقال هو اللي هيتنزّل بالظبط.
  if ((pathname === '/api/native/version' || pathname === '/native-version.json') && method === 'GET') {
    const base = `${req.headers['x-forwarded-proto'] || 'https'}://${String(req.headers.host || 'sromarket.online').split(',')[0].trim()}`;
    let manifest = null;
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'native-version.json'), 'utf8'));
    } catch (error) {
      manifest = null;
    }
    const apkName = path.basename((manifest && manifest.apkFile) || 'sromarket-native.apk');
    const facts = nativeApkFacts(path.join(__dirname, 'public', 'native', apkName));
    const out = {
      available: !!facts,
      packageName: (manifest && manifest.packageName) || 'online.sromarket.app',
      versionName: (manifest && manifest.versionName) || null,
      versionCode: (manifest && manifest.versionCode) || null,
      apkUrl: `${base}/native/${apkName}`,
      size: facts ? facts.size : null,
      sha256: facts ? facts.sha256 : null,
      notes: (manifest && manifest.notes) || '',
      builtAt: (manifest && manifest.builtAt) || (facts ? facts.builtAt : null),
    };
    res.setHeader('cache-control', 'no-store');
    return json(res, 200, out);
  }

  // أرقام حقيقية من الداتابيز للواجهة العامة: بتظهر بس اللي مش صفر.
  if (pathname === '/api/public-stats' && method === 'GET') {
    const done = await one("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN COALESCE(item,'silk') = 'silk' THEN amount ELSE 0 END),0) AS silk, COALESCE(SUM(CASE WHEN item = 'gold' THEN amount ELSE 0 END),0) AS gold FROM orders WHERE status = 'done'");
    const mins = await one(`SELECT AVG(EXTRACT(EPOCH FROM (done_at::timestamptz - created_at::timestamptz)) / 60.0) AS m FROM orders
      WHERE status = 'done' AND done_at IS NOT NULL AND created_at IS NOT NULL`);
    const ads = await one('SELECT COUNT(*) AS n FROM offers WHERE COALESCE(paused,0) = 0 AND COALESCE(remaining, amount) > 0');
    const servers = await one('SELECT COUNT(DISTINCT server) AS n FROM offers WHERE COALESCE(paused,0) = 0');
    return json(res, 200, {
      ordersDone: Number(done.n || 0),
      silkTraded: Number(done.silk || 0),
      goldTraded: Number(done.gold || 0),
      avgMinutes: mins.m == null ? null : Math.max(1, Math.round(Number(mins.m))),
      liveAds: Number(ads.n || 0),
      servers: Number(servers.n || 0),
      supportDiscord: await getSetting('support_discord', ''),
      supportHours: await getSetting('support_hours', ''),
    });
  }

  if (pathname === '/api/market/stats' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'أرقام السوق بتظهر للمسؤول بس.' });
    const done = await one("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN COALESCE(item,'silk') = 'silk' THEN amount ELSE 0 END),0) AS silk, COALESCE(SUM(CASE WHEN item = 'gold' THEN amount ELSE 0 END),0) AS gold FROM orders WHERE status = 'done'");
    const egp = await one("SELECT COALESCE(SUM(price),0) AS v FROM orders WHERE status = 'done' AND COALESCE(currency,'EGP') = 'EGP'");
    const usd = await one("SELECT COALESCE(SUM(price),0) AS v FROM orders WHERE status = 'done' AND currency = 'USD'");
    const ads = await one('SELECT COUNT(*) AS n FROM offers WHERE COALESCE(paused,0) = 0 AND COALESCE(remaining, amount) > 0');
    const people = await one('SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL');
    const servers = await one('SELECT COUNT(DISTINCT server) AS n FROM offers WHERE COALESCE(paused,0) = 0');
    const ratings = await one('SELECT COUNT(*) AS n, AVG(stars) AS avg FROM ratings');
    const commEGP = await one("SELECT COALESCE(SUM(price * fee_pct / 100.0),0) AS v FROM orders WHERE status = 'done' AND COALESCE(currency,'EGP') = 'EGP'");
    const commUSD = await one("SELECT COALESCE(SUM(price * fee_pct / 100.0),0) AS v FROM orders WHERE status = 'done' AND currency = 'USD'");
    return json(res, 200, {
      orders: Number(done.n || 0),
      silkTraded: Number(done.silk || 0),
      goldTraded: Number(done.gold || 0),
      volumeEGP: Number(egp.v || 0),
      volumeUSD: Number(usd.v || 0),
      commissionEGP: Math.round(Number(commEGP.v || 0) * 100) / 100,
      commissionUSD: Math.round(Number(commUSD.v || 0) * 100) / 100,
      liveAds: Number(ads.n || 0),
      accounts: Number(people.n || 0),
      servers: Number(servers.n || 0),
      ratings: Number(ratings.n || 0),
      ratingAvg: ratings.avg == null ? null : Math.round(Number(ratings.avg) * 10) / 10,
    });
  }

  const reviewsMatch = pathname.match(/^\/api\/users\/(\d+)\/reviews$/);
  if (reviewsMatch && method === 'GET') {
    const id = Number(reviewsMatch[1]);
    const rows = await prep(`
      SELECT r.stars, r.comment, r.created_at, u.name AS rater_name, o.code
      FROM ratings r LEFT JOIN users u ON u.id = r.rater_id LEFT JOIN orders o ON o.id = r.order_id
      WHERE r.ratee_id = ? ORDER BY r.id DESC LIMIT 50
    `).all(id);
    const sum = await one('SELECT COUNT(*) AS n, AVG(stars) AS avg FROM ratings WHERE ratee_id = ?', [id]);
    return json(res, 200, {
      count: Number(sum.n || 0),
      avg: sum.avg == null ? null : Math.round(Number(sum.avg) * 10) / 10,
      reviews: rows.map((r) => ({ stars: Number(r.stars), comment: r.comment || '', createdAt: r.created_at, rater: r.rater_name || 'مستخدم', code: r.code || null })),
    });
  }

  if (pathname === '/api/orders/by-code' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const wanted = String(new URL(req.url, 'http://x').searchParams.get('code') || '').trim().toUpperCase();
    if (!/^ZM-[A-Z0-9]{4}$/.test(wanted)) return json(res, 400, { error: 'اكتب كود الأوردر زي ZM-AB12.' });
    const row = await prep(`${orderSelect} WHERE o.code = ?`).get(wanted);
    if (!row) return json(res, 404, { error: 'مفيش أوردر بالكود ده.' });
    const member = [row.seller_id, row.buyer_id, row.middle_id].includes(user.id) || user.role === 'middle';
    if (!member) return json(res, 403, { error: 'الأوردر ده مش بتاعك.' });
    return json(res, 200, { order: orderView(row, user) });
  }

  if (pathname === '/api/track' && method === 'GET') {
    const code = String(new URL(req.url, 'http://x').searchParams.get('code') || '').trim().toUpperCase();
    if (!/^ZM-[A-Z0-9]{4}$/.test(code)) return json(res, 400, { error: 'اكتب كود الأوردر زي ZM-AB12.' });
    const row = await prep(`${orderSelect} WHERE o.code = ?`).get(code);
    if (!row) return json(res, 404, { error: 'مفيش أوردر بالكود ده. اتأكد منه تاني.' });
    // بيانات عامة بس: مفيش أرقام دفع ولا تفاصيل تواصل
    return json(res, 200, {
      order: {
        code: row.code,
        status: row.status,
        kind: row.kind,
        item: row.item || 'silk',
        server: row.server,
        amount: row.amount,
        price: Number(row.price),
        currency: row.currency || 'EGP',
        feePct: row.fee_pct,
        createdAt: row.created_at,
        seller: row.seller_name,
        buyer: row.buyer_name,
        middle: row.middle_name,
      },
    });
  }

  // مفتاح الإشعارات الفورية (بيستخدمه المتصفح عشان يسجل جهازه).
  if (pathname === '/api/push/key' && method === 'GET') {
    const keys = await vapidKeys();
    if (!keys) return json(res, 503, { error: 'الإشعارات الفورية مش متفعّلة على السيرفر.' });
    return json(res, 200, { publicKey: keys.publicKey });
  }

  if (pathname === '/api/push/subscribe' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const sub = body && body.subscription ? body.subscription : body;
    const endpoint = String(sub && sub.endpoint || '').slice(0, 500);
    const p256dh = String(sub && sub.keys && sub.keys.p256dh || '').slice(0, 200);
    const auth = String(sub && sub.keys && sub.keys.auth || '').slice(0, 100);
    if (!endpoint || !p256dh || !auth) return json(res, 400, { error: 'بيانات الجهاز ناقصة.' });
    await prep('INSERT INTO push_subs(user_id, endpoint, p256dh, auth, created_at) VALUES(?,?,?,?,?) ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth')
      .run(user.id, endpoint, p256dh, auth, now());
    return json(res, 200, { ok: true });
  }

  // تفضيلات الإشعارات: قراءة وكتابة
  if (pathname === '/api/notify-prefs' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const prefs = await notifyPrefs(user.id);
    return json(res, 200, { master: prefs.master, off: prefs.off, types: NOTICE_TYPES });
  }

  if (pathname === '/api/notify-prefs' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const master = body.master === undefined ? true : !!body.master;
    const off = Array.isArray(body.off) ? body.off.map(String).filter((key) => NOTICE_KEYS.has(key)) : [];
    await prep('UPDATE users SET notify_prefs = ? WHERE id = ?').run(JSON.stringify({ master, off }), user.id);
    return json(res, 200, { master, off });
  }

  // تسجيل توكن فايربيز بتاع التطبيق (الأندرويد) للحساب.
  // بلاغ انهيار من التطبيق: من غير تسجيل دخول (التطبيق بيموت قبل ما يقدر يسجل)،
  // ومحدود المعدل عشان محدش يغرقنا.
  if (pathname === '/api/app/crash' && method === 'POST') {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim().slice(0, 60);
    const nowMs = Date.now();
    const bucket = crashRate.get(ip) || { count: 0, start: nowMs };
    if (nowMs - bucket.start > 60000) { bucket.count = 0; bucket.start = nowMs; }
    bucket.count += 1;
    crashRate.set(ip, bucket);
    if (bucket.count > 30) return json(res, 429, { error: 'too many' });
    let body = {};
    try { body = await readBody(req); } catch (error) { return json(res, 400, { error: 'bad json' }); }
    const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
    await prep('INSERT INTO crash_logs(kind, exc_class, message, stack, app_version, device, ip, created_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(clip(body.kind, 30), clip(body.excClass, 200), clip(body.message, 2000), clip(body.stack, 8000), clip(body.version, 40), clip(body.device, 200), ip, now());
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/push/fcm-token' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const token = String(body && body.token || '').slice(0, 400);
    const platform = String(body && body.platform || 'android').slice(0, 20);
    if (token.length < 10) return json(res, 400, { error: 'توكن الجهاز ناقص.' });
    await prep('INSERT INTO fcm_tokens(user_id, token, platform, created_at) VALUES(?,?,?,?) ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform')
      .run(user.id, token, platform, now());
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/push/unsubscribe' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const endpoint = String(body && body.endpoint || '');
    if (endpoint) await prep('DELETE FROM push_subs WHERE endpoint = ?').run(endpoint);
    return json(res, 200, { ok: true });
  }

  // فحص طويل: بيرجع على طول أول ما يبقى فيه إشعار جديد (بيستخدمه التطبيق كبديل فوري للـ push).
  if (pathname === '/api/alerts/wait' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const since = Number(new URL(req.url, 'http://x').searchParams.get('since') || 0);
    const deadline = Date.now() + 25000;
    let latest = 0;
    while (Date.now() < deadline) {
      const row = await one('SELECT COALESCE(MAX(id),0) AS id FROM notices WHERE user_id = ?', [user.id]);
      latest = Number(row && row.id || 0);
      if (latest > since) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    return json(res, 200, { latest, changed: latest > since });
  }

  if (pathname === '/api/notices' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const rows = await prep('SELECT id, kind, body, ref, created_at, read_at FROM notices WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(user.id);
    return json(res, 200, {
      notices: rows.map((r) => ({ id: r.id, kind: r.kind, body: r.body, ref: r.ref || null, createdAt: r.created_at, readAt: r.read_at || null })),
      unread: rows.filter((r) => !r.read_at).length,
    });
  }

  if (pathname === '/api/notices/read' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const id = Number(body.id || 0);
    if (id) await prep('UPDATE notices SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL').run(now(), id, user.id);
    else await prep('UPDATE notices SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(now(), user.id);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/suggestions' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const text = String(body.body || '').trim().slice(0, 600);
    const page = String(body.page || '').trim().slice(0, 40);
    if (text.length < 5) return json(res, 400, { error: 'اكتب المقترح في سطرين على الأقل.' });
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const today = Number((await prep('SELECT COUNT(*) AS n FROM suggestions WHERE user_id = ? AND created_at >= ?').get(user.id, since)).n);
    if (today >= 5) return json(res, 429, { error: 'وصلت حد المقترحات المسموح في اليوم (5). خلّي الباقي لبكرة.', limit: true });
    await prep('INSERT INTO suggestions(user_id, body, page, status, created_at) VALUES(?,?,?,?,?)').run(user.id, text, page || null, 'open', now());
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/admin/suggestions' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'support')) return json(res, 403, { error: 'المقترحات بيشوفها الوسيط المسؤول بس.' });
    const rows = await prep(`
      SELECT s.*, u.name AS user_name FROM suggestions s LEFT JOIN users u ON u.id = s.user_id
      ORDER BY CASE WHEN s.status = 'open' THEN 0 ELSE 1 END, s.id DESC LIMIT 100
    `).all();
    return json(res, 200, {
      suggestions: rows.map((r) => ({
        id: r.id, body: r.body, page: r.page || '', status: r.status, outcome: r.outcome || null,
        user: r.user_name || '—', createdAt: r.created_at,
      })),
    });
  }

  const suggestionCloseMatch = pathname.match(/^\/api\/admin\/suggestions\/(\d+)$/);
  if (suggestionCloseMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'support')) return json(res, 403, { error: 'المقترحات بيقفلها الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const outcome = body.outcome === 'dismiss' ? 'dismiss' : 'done';
    const row = await prep('SELECT id FROM suggestions WHERE id = ?').get(Number(suggestionCloseMatch[1]));
    if (!row) return json(res, 404, { error: 'المقترح مش موجود.' });
    await prep('UPDATE suggestions SET status = ?, outcome = ?, handled_by = ?, handled_at = ? WHERE id = ?')
      .run('closed', outcome, user.id, now(), row.id);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/favorites' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const rows = await prep(`
      SELECT of.*, u.name AS owner_name, u.photo AS owner_photo, u.role AS owner_role, f.created_at AS saved_at
      FROM favorites f
      JOIN offers of ON of.id = f.offer_id
      JOIN users u ON u.id = of.user_id
      WHERE f.user_id = ?
      ORDER BY f.id DESC LIMIT 100
    `).all(user.id);
    return json(res, 200, {
      favorites: rows.map((row) => ({ ...offerView(row, user), savedAt: row.saved_at })),
      ids: rows.map((row) => row.id),
    });
  }

  if (pathname === '/api/favorites' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const offerId = Number(body.offerId || 0);
    if (!offerId) return json(res, 400, { error: 'مش عارفين الإعلان.' });
    const offer = await prep('SELECT id FROM offers WHERE id = ?').get(offerId);
    if (!offer) return json(res, 404, { error: 'الإعلان ده مش موجود.' });
    const existing = await prep('SELECT id FROM favorites WHERE user_id = ? AND offer_id = ?').get(user.id, offerId);
    if (existing) {
      await prep('DELETE FROM favorites WHERE id = ?').run(existing.id);
      return json(res, 200, { ok: true, saved: false });
    }
    const total = Number((await prep('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?').get(user.id)).n);
    if (total >= 50) return json(res, 400, { error: 'المفضلة وصلت 50 إعلان. شيل واحد عشان تضيف غيره.' });
    await prep('INSERT INTO favorites(user_id, offer_id, created_at) VALUES(?,?,?)').run(user.id, offerId, now());
    return json(res, 200, { ok: true, saved: true });
  }

  if (pathname === '/api/reports' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const type = body.targetType === 'user' ? 'user' : 'offer';
    const targetId = Number(body.targetId || 0);
    const reason = String(body.reason || '').trim().slice(0, 60);
    const note = String(body.note || '').trim().slice(0, 400);
    const REASONS = ['سعر وهمي', 'نصّاب أو احتيال', 'كلام غير مناسب', 'إعلان مكرر', 'حاجة تانية'];
    if (!REASONS.includes(reason)) return json(res, 400, { error: 'اختار سبب البلاغ الأول.' });
    if (!targetId) return json(res, 400, { error: 'مش عارفين نبلّغ عن إيه.' });
    if (type === 'offer') {
      const off = await prep('SELECT user_id FROM offers WHERE id = ?').get(targetId);
      if (!off) return json(res, 404, { error: 'الإعلان ده مش موجود.' });
      if (off.user_id === user.id) return json(res, 400, { error: 'ده إعلانك انت، مش هينفع تبلّغ عنه.' });
    } else {
      const target = await prep('SELECT id FROM users WHERE id = ? AND deleted_at IS NULL').get(targetId);
      if (!target) return json(res, 404, { error: 'الحساب ده مش موجود.' });
      if (target.id === user.id) return json(res, 400, { error: 'مش هينفع تبلّغ عن نفسك.' });
    }
    const dupe = await prep("SELECT id FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status = 'open'").get(user.id, type, targetId);
    if (dupe) return json(res, 200, { ok: true, duplicate: true });
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const today = Number((await prep('SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND created_at >= ?').get(user.id, since)).n);
    if (today >= 5) return json(res, 429, { error: 'وصلت حد البلاغات المسموح في اليوم (5). لو الموضوع مستعجل كلّم المسؤول من المساعدة والدعم.', limit: true });
    await prep('INSERT INTO reports(reporter_id, target_type, target_id, reason, note, status, created_at) VALUES(?,?,?,?,?,?,?)')
      .run(user.id, type, targetId, reason, note, 'open', now());
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/admin/reports' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'support')) return json(res, 403, { error: 'البلاغات بيشوفها الوسيط المسؤول بس.' });
    const rows = await prep(`
      SELECT r.*, u.name AS reporter_name,
             (SELECT of.server FROM offers of WHERE r.target_type = 'offer' AND of.id = r.target_id) AS offer_server,
             (SELECT tu.name FROM users tu WHERE r.target_type = 'user' AND tu.id = r.target_id) AS target_user_name
      FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
      ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END, r.id DESC LIMIT 100
    `).all();
    return json(res, 200, {
      reports: rows.map((r) => ({
        id: r.id, type: r.target_type, targetId: r.target_id, reason: r.reason, note: r.note || '',
        status: r.status, outcome: r.outcome || null, createdAt: r.created_at,
        reporter: r.reporter_name || '—', target: r.offer_server || r.target_user_name || null,
      })),
    });
  }

  const reportCloseMatch = pathname.match(/^\/api\/admin\/reports\/(\d+)$/);
  if (reportCloseMatch && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'support')) return json(res, 403, { error: 'البلاغات بيقفلها الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const outcome = body.outcome === 'dismiss' ? 'dismiss' : 'handled';
    const row = await prep('SELECT id FROM reports WHERE id = ?').get(Number(reportCloseMatch[1]));
    if (!row) return json(res, 404, { error: 'البلاغ مش موجود.' });
    await prep('UPDATE reports SET status = ?, outcome = ?, handled_by = ?, handled_at = ? WHERE id = ?')
      .run('closed', outcome, user.id, now(), row.id);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/admin/stats' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'الأرقام دي للمسؤول بس.' });
    const byStatus = await prep('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all();
    const money = await prep(`
      SELECT COALESCE(currency, 'EGP') AS cur,
             COUNT(*) AS n,
             COALESCE(SUM(price), 0) AS volume,
             COALESCE(SUM(price * fee_pct / 100.0), 0) AS fee
      FROM orders WHERE status = 'done'
      GROUP BY COALESCE(currency, 'EGP')
    `).all();
    const byServer = await prep(`
      SELECT server,
             COUNT(*) AS n,
             COUNT(*) FILTER (WHERE status = 'done') AS done,
             COALESCE(SUM(CASE WHEN status = 'done' THEN price ELSE 0 END), 0) AS volume,
             COALESCE(SUM(CASE WHEN status = 'done' THEN price * fee_pct / 100.0 ELSE 0 END), 0) AS fee
      FROM orders GROUP BY server ORDER BY volume DESC
    `).all();
    const topSellers = await prep(`
      SELECT u.id, u.name, COUNT(*) AS deals, COALESCE(SUM(o.price), 0) AS volume
      FROM orders o JOIN users u ON u.id = o.seller_id
      WHERE o.status = 'done'
      GROUP BY u.id, u.name ORDER BY deals DESC, volume DESC LIMIT 10
    `).all();
    const timing = await prep(`
      SELECT COUNT(*) AS n,
             AVG(EXTRACT(EPOCH FROM (done_at::timestamptz - created_at::timestamptz)) / 60.0) AS avg_minutes
      FROM orders WHERE status = 'done' AND done_at IS NOT NULL AND created_at IS NOT NULL
    `).get();
    const recent = await prep(`
      SELECT id, code, server, amount, price, currency, status, created_at, done_at
      FROM orders ORDER BY id DESC LIMIT 20
    `).all();
    return json(res, 200, {
      byStatus: byStatus.map((r) => ({ status: r.status, count: Number(r.n) })),
      money: money.map((r) => ({ currency: r.cur, orders: Number(r.n), volume: Number(r.volume), fee: Math.round(Number(r.fee)) })),
      byServer: byServer.map((r) => ({
        server: r.server, orders: Number(r.n), done: Number(r.done),
        volume: Number(r.volume), fee: Math.round(Number(r.fee)),
      })),
      topSellers: topSellers.map((r) => ({ id: r.id, name: r.name, deals: Number(r.deals), volume: Number(r.volume) })),
      avgMinutes: timing && timing.avg_minutes == null ? null : Math.round(Number(timing.avg_minutes)),
      recent: recent.map((r) => ({
        id: r.id, code: r.code, server: r.server, amount: r.amount, price: Number(r.price),
        currency: r.currency || 'EGP', status: r.status, createdAt: r.created_at, doneAt: r.done_at,
      })),
      usdEgp: Number(await getSetting('usd_egp', '50')),
      feePct: Number(await getSetting('fee_pct', '5')),
    });
  }

  if (pathname === '/api/admin/export' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'الملف ده للمسؤول بس.' });
    const rows = await prep(`
      SELECT o.code, o.created_at, o.done_at, o.server, o.kind, o.amount, o.price, COALESCE(o.currency,'EGP') AS currency,
             o.fee_pct, ROUND(o.price * o.fee_pct / 100.0) AS fee, o.status,
             s.name AS seller, b.name AS buyer, m.name AS middle
      FROM orders o
      JOIN users s ON s.id = o.seller_id
      JOIN users b ON b.id = o.buyer_id
      JOIN users m ON m.id = o.middle_id
      ORDER BY o.id DESC
    `).all();
    const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const head = ['code', 'created_at', 'done_at', 'server', 'kind', 'amount', 'price', 'currency', 'fee_pct', 'fee', 'status', 'seller', 'buyer', 'middle'];
    const csv = [head.join(',')]
      .concat(rows.map((r) => [r.code, r.created_at, r.done_at, r.server, r.kind, r.amount, r.price, r.currency, r.fee_pct, r.fee, r.status, r.seller, r.buyer, r.middle].map(esc).join(',')))
      .join('\n');
    res.writeHead(200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="sromarket-orders.csv"',
      'cache-control': 'no-store',
    });
    res.end('\ufeff' + csv);
    return true;
  }

  if (pathname === '/api/admin/users' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'accounts')) return json(res, 403, { error: 'الحسابات بيشوفها الوسيط المسؤول بس.' });
    const rows = await prep(`
      SELECT u.id, u.name, u.role, u.perm, u.created_at, u.blocked_ads, u.suspended, u.warn_count, u.warned_at, u.admin_note,
             (SELECT COUNT(*) FROM offers o WHERE o.user_id = u.id) AS ads,
             (SELECT COUNT(*) FROM orders r WHERE r.seller_id = u.id OR r.buyer_id = u.id) AS orders
      FROM users u WHERE u.deleted_at IS NULL ORDER BY u.id
    `).all();
    return json(res, 200, {
      users: rows.map((r) => ({
        id: r.id, name: r.name, role: r.role, perm: permOf(r), createdAt: r.created_at,
        ads: Number(r.ads || 0), orders: Number(r.orders || 0),
        blockedAds: !!r.blocked_ads, suspended: !!r.suspended,
        warnCount: Number(r.warn_count || 0), warnedAt: r.warned_at || null,
        note: r.admin_note || '',
      })),
    });
  }

  if (pathname === '/api/admin/users/role' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'accounts_admin')) return json(res, 403, { error: 'الصلاحيات بيظبطها الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const id = Number(body.userId || 0);
    const nextRole = body.role === 'middle' ? 'middle' : 'user';
    const wantedPerm = PERMS.includes(String(body.perm || '')) ? String(body.perm) : 'middle';
    const target = await prep('SELECT id, name, role, perm, deleted_at FROM users WHERE id = ?').get(id);
    if (!target || target.deleted_at) return json(res, 404, { error: 'الحساب مش موجود.' });
    if (nextRole === 'middle') {
      if (id === user.id && wantedPerm !== 'full') {
        const fulls = Number((await prep("SELECT COUNT(*) AS n FROM users WHERE role = 'middle' AND COALESCE(perm,'full') = 'full' AND deleted_at IS NULL").get()).n);
        if (fulls <= 1) return json(res, 400, { error: 'لازم يفضل حساب بصلاحية كاملة واحد على الأقل.' });
      }
      await prep("UPDATE users SET role = 'middle', perm = ? WHERE id = ?").run(wantedPerm, id);
      return json(res, 200, { ok: true, role: 'middle', perm: wantedPerm });
    }
    if (target.role !== 'middle') return json(res, 200, { ok: true, role: 'user' });
    if (id === user.id) return json(res, 400, { error: 'مش ممكن تشيل صلاحية المسؤول من نفسك.' });
    const middles = Number((await prep("SELECT COUNT(*) AS n FROM users WHERE role = 'middle' AND deleted_at IS NULL").get()).n);
    if (middles <= 1) return json(res, 400, { error: 'لازم يفضل مسؤول واحد على الأقل.' });
    if (permOf(target) === 'full') {
      const fulls = Number((await prep("SELECT COUNT(*) AS n FROM users WHERE role = 'middle' AND COALESCE(perm,'full') = 'full' AND deleted_at IS NULL").get()).n);
      if (fulls <= 1) return json(res, 400, { error: 'لازم يفضل حساب بصلاحية كاملة واحد على الأقل.' });
    }
    await prep("UPDATE users SET role = 'user' WHERE id = ?").run(id);
    return json(res, 200, { ok: true, role: 'user' });
  }

  if (pathname === '/api/account/delete' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const body = await readBody(req);
    const confirmName = String(body.confirm || '').trim();
    if (confirmName.toLowerCase() !== String(user.name).trim().toLowerCase()) {
      return json(res, 400, { error: 'اكتب اسم حسابك بالظبط عشان نتأكد إنك قاصد تحذفه.' });
    }
    if (user.role === 'middle') return json(res, 400, { error: 'حساب المسؤول مش بيتمسح من هنا.' });
    const open = Number((await prep("SELECT COUNT(*) AS n FROM orders WHERE (seller_id = ? OR buyer_id = ? OR middle_id = ?) AND status NOT IN ('done','canceled')").get(user.id, user.id, user.id)).n);
    if (open > 0) return json(res, 400, { error: `عندك ${open} أوردر لسه مفتوح. اقفله أو الغيه الأول وبعدين احذف حسابك.` });
    const history = Number((await prep('SELECT COUNT(*) AS n FROM orders WHERE seller_id = ? OR buyer_id = ?').get(user.id, user.id)).n);
    const target = await prep('SELECT email FROM users WHERE id = ?').get(user.id);
    await prep('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    await prep('DELETE FROM notices WHERE user_id = ?').run(user.id);
    await prep('DELETE FROM support_messages WHERE user_id = ?').run(user.id);
    await prep('DELETE FROM order_requests WHERE (owner_id = ? OR requester_id = ?) AND status = ?').run(user.id, user.id, 'pending');
    await prep('DELETE FROM offers WHERE user_id = ?').run(user.id);
    await prep('DELETE FROM favorites WHERE user_id = ?').run(user.id).catch(() => {});
    if (target && target.email) await prep('DELETE FROM email_codes WHERE lower(email) = lower(?)').run(target.email);
    if (history > 0) {
      await prep(`UPDATE users SET name = ?, pass_hash = ?, email = NULL, phone = NULL, photo = NULL,
                  blocked_ads = 0, suspended = 0, warn_count = 0, warned_at = NULL, admin_note = NULL, deleted_at = ?
                  WHERE id = ?`)
        .run(`حساب محذوف #${user.id}`, hashPassword(crypto.randomBytes(18).toString('hex')), now(), user.id);
    } else {
      await prep('DELETE FROM users WHERE id = ?').run(user.id);
    }
    clearSessionCookie(res);
    return json(res, 200, { ok: true, mode: history > 0 ? 'anonymized' : 'deleted' });
  }

  if (pathname === '/api/admin/users/delete' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'accounts_admin')) return json(res, 403, { error: 'ده بيظبطه الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const id = Number(body.userId || 0);
    const confirmName = String(body.confirm || '').trim();
    const target = await prep('SELECT id, name, role, email, deleted_at FROM users WHERE id = ?').get(id);
    if (!target || target.deleted_at) return json(res, 404, { error: 'الحساب مش موجود.' });
    if (target.role === 'middle') return json(res, 400, { error: 'مش ممكن تمسح حساب المسؤول.' });
    if (confirmName.toLowerCase() !== String(target.name).trim().toLowerCase()) {
      return json(res, 400, { error: 'اكتب اسم الحساب بالظبط عشان نتأكد إنك قاصد تمسحه.' });
    }
    const open = Number((await prep("SELECT COUNT(*) AS n FROM orders WHERE (seller_id = ? OR buyer_id = ?) AND status NOT IN ('done','canceled')").get(id, id)).n);
    if (open > 0) {
      return json(res, 400, { error: `الحساب عنده ${open} أوردر مفتوح. اقفله أو الغيه الأول وبعدين امسح الحساب.` });
    }
    const history = Number((await prep('SELECT COUNT(*) AS n FROM orders WHERE seller_id = ? OR buyer_id = ?').get(id, id)).n);

    // بنمسح بياناته الشخصية الأولى
    await prep('DELETE FROM sessions WHERE user_id = ?').run(id);
    await prep('DELETE FROM notices WHERE user_id = ?').run(id);
    await prep('DELETE FROM support_messages WHERE user_id = ?').run(id);
    await prep('DELETE FROM order_requests WHERE (owner_id = ? OR requester_id = ?) AND status = ?').run(id, id, 'pending');
    await prep('DELETE FROM offers WHERE user_id = ?').run(id);
    if (target.email) await prep('DELETE FROM email_codes WHERE lower(email) = lower(?)').run(target.email);

    if (history > 0) {
      // عنده أوردرات قديمة: بنحوّل الحساب لاسم محايد بدل ما نمسحه، عشان سجل الأوردرات يفضل سليم للطرف التاني
      await prep(`UPDATE users SET name = ?, pass_hash = ?, email = NULL, phone = NULL, photo = NULL,
                  blocked_ads = 0, suspended = 0, warn_count = 0, warned_at = NULL, admin_note = NULL, deleted_at = ?
                  WHERE id = ?`)
        .run(`حساب محذوف #${id}`, hashPassword(crypto.randomBytes(18).toString('hex')), now(), id);
      return json(res, 200, { ok: true, mode: 'anonymized', orders: history });
    }

    await prep('DELETE FROM users WHERE id = ?').run(id);
    return json(res, 200, { ok: true, mode: 'deleted' });
  }

  if (pathname === '/api/admin/users/warn' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'accounts')) return json(res, 403, { error: 'التحذيرات بيبعتها الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const id = Number(body.userId || 0);
    const text = String(body.body || '').trim().slice(0, 400);
    if (!text) return json(res, 400, { error: 'اكتب نص التحذير.' });
    const target = await prep('SELECT id, role FROM users WHERE id = ?').get(id);
    if (!target) return json(res, 404, { error: 'الحساب مش موجود.' });
    if (target.role === 'middle') return json(res, 400, { error: 'مش ممكن تحذّر حساب المسؤول.' });
    await prep('INSERT INTO notices(user_id, kind, body, created_at) VALUES(?,?,?,?)').run(id, 'warn', text, now());
    await prep('UPDATE users SET warn_count = warn_count + 1, warned_at = ? WHERE id = ?').run(now(), id);
    await prep('INSERT INTO support_messages(user_id, from_admin, auto, body, created_at, read_by_admin, read_by_user) VALUES(?,?,?,?,?,?,?)')
      .run(id, 1, 0, `تحذير: ${text}`, now(), 1, 0);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/admin/users/block-ads' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'accounts')) return json(res, 403, { error: 'ده بيظبطه الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const id = Number(body.userId || 0);
    const blocked = body.blocked ? 1 : 0;
    const target = await prep('SELECT id, role FROM users WHERE id = ?').get(id);
    if (!target) return json(res, 404, { error: 'الحساب مش موجود.' });
    if (target.role === 'middle') return json(res, 400, { error: 'مش ممكن تمنع حساب المسؤول.' });
    await prep('UPDATE users SET blocked_ads = ? WHERE id = ?').run(blocked, id);
    return json(res, 200, { ok: true, blockedAds: !!blocked });
  }

  if (pathname === '/api/admin/users/suspend' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'accounts_admin')) return json(res, 403, { error: 'ده بيظبطه الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const id = Number(body.userId || 0);
    const suspended = body.suspended ? 1 : 0;
    const target = await prep('SELECT id, role FROM users WHERE id = ?').get(id);
    if (!target) return json(res, 404, { error: 'الحساب مش موجود.' });
    if (target.role === 'middle') return json(res, 400, { error: 'مش ممكن توقف حساب المسؤول.' });
    await prep('UPDATE users SET suspended = ? WHERE id = ?').run(suspended, id);
    if (suspended) await prep('DELETE FROM sessions WHERE user_id = ?').run(id);
    return json(res, 200, { ok: true, suspended: !!suspended });
  }

  if (pathname === '/api/admin/users/note' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'accounts')) return json(res, 403, { error: 'ده بيظبطه الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const id = Number(body.userId || 0);
    const note = String(body.note || '').trim().slice(0, 300);
    const target = await prep('SELECT id FROM users WHERE id = ?').get(id);
    if (!target) return json(res, 404, { error: 'الحساب مش موجود.' });
    await prep('UPDATE users SET admin_note = ? WHERE id = ?').run(note || null, id);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/admin/users/clear-warnings' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'accounts')) return json(res, 403, { error: 'ده بيظبطه الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const id = Number(body.userId || 0);
    await prep('UPDATE users SET warn_count = 0, warned_at = NULL WHERE id = ?').run(id);
    await prep("DELETE FROM notices WHERE user_id = ? AND kind = 'warn'").run(id);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/admin/servers' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'السيرفرات بيظبطها الوسيط المسؤول بس.' });
    return json(res, 200, { servers: await adminServers() });
  }

  if (pathname === '/api/admin/servers' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'السيرفرات بيظبطها الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const name = cleanServerName(body.name);
    if (!name) return json(res, 400, { error: 'اكتب اسم السيرفر.' });
    const list = await readServers();
    if (list.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      return json(res, 400, { error: 'السيرفر ده موجود في اللستة بالفعل.' });
    }
    list.push({ name, hidden: false });
    await writeServers(list);
    return json(res, 200, { servers: await adminServers(), name });
  }

  if (pathname === '/api/admin/servers/rename' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'السيرفرات بيظبطها الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const from = cleanServerName(body.from);
    const to = cleanServerName(body.to);
    if (!from || !to) return json(res, 400, { error: 'اكتب الاسم الجديد للسيرفر.' });
    const list = await readServers();
    const index = list.findIndex((item) => item.name.toLowerCase() === from.toLowerCase());
    if (index < 0) return json(res, 404, { error: 'السيرفر مش موجود في اللستة.' });
    if (list.some((item, i) => i !== index && item.name.toLowerCase() === to.toLowerCase())) {
      return json(res, 400, { error: 'فيه سيرفر تاني في اللستة بنفس الاسم.' });
    }
    if (list[index].name === to) return json(res, 200, { servers: await adminServers(), movedOffers: 0, movedOrders: 0 });
    list[index].name = to;
    await writeServers(list);
    const offers = await prep('UPDATE offers SET server = ? WHERE lower(server) = lower(?)').run(to, from);
    const orders = await prep('UPDATE orders SET server = ? WHERE lower(server) = lower(?)').run(to, from);
    return json(res, 200, {
      servers: await adminServers(),
      movedOffers: Number((offers && offers.rowCount) || 0),
      movedOrders: Number((orders && orders.rowCount) || 0),
    });
  }

  if (pathname === '/api/admin/servers/hide' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'السيرفرات بيظبطها الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const name = cleanServerName(body.name);
    const list = await readServers();
    const found = list.find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (!found) return json(res, 404, { error: 'السيرفر مش موجود في اللستة.' });
    found.hidden = !!body.hidden;
    await writeServers(list);
    return json(res, 200, { servers: await adminServers() });
  }

  if (pathname === '/api/admin/servers/remove' && method === 'POST') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    if (!can(user, 'settings')) return json(res, 403, { error: 'السيرفرات بيظبطها الوسيط المسؤول بس.' });
    const body = await readBody(req);
    const name = cleanServerName(body.name);
    const list = await readServers();
    const index = list.findIndex((item) => item.name.toLowerCase() === name.toLowerCase());
    if (index < 0) return json(res, 404, { error: 'السيرفر مش موجود في اللستة.' });
    const used = Number((await prep('SELECT COUNT(*) AS n FROM offers WHERE lower(server) = lower(?)').get(name)).n);
    if (used > 0) {
      return json(res, 400, { error: `فيه ${used} إعلان على السيرفر ده. اخفيه بدل ما تمسحه، عشان الإعلانات القديمة تفضل شغالة.` });
    }
    list.splice(index, 1);
    await writeServers(list);
    return json(res, 200, { servers: await adminServers() });
  }

  if (pathname === '/api/stats' && method === 'GET') {
    if (!user) return json(res, 401, { error: 'لازم تسجل دخول الأول.' });
    const scope = user.role === 'middle' ? '' : 'WHERE seller_id = ? OR buyer_id = ?';
    const args = user.role === 'middle' ? [] : [user.id, user.id];
    const rows = await prep(`SELECT status, COUNT(*) AS n, SUM(price) AS total FROM orders ${scope} GROUP BY status`).all(...args);
    const users = Number((await prep('SELECT COUNT(*) AS n FROM users').get()).n);
    return json(res, 200, { byStatus: rows, users, feePct: Number(await getSetting('fee_pct', '5')) });
  }

  return json(res, 404, { error: 'not found' });
}


// ============ صفحات عامة بلينكات قابلة للمشاركة (من غير تسجيل دخول) ============
const escHtml = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function siteBase(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'sromarket.online').split(',')[0].trim();
  return `https://${host}`;
}

const PRIVACY_BODY = `<h1>الخصوصية في Sro Market</h1>
<h1>Sro Market تطبيق وساطة بين لاعبي سيرفرات سلك رود: البايع والمشتري بيتفقوا، والوسيط بيحفظ السلك والفلوس لحد ما الطرفين يخلصوا. الصفحة دي بتقول بالظبط إيه البيانات اللي بنحفظها وإيه اللي بيظهر لمين.</h1>
<h2>إيه اللي بنحفظه</h2>
<ul><li>الاسم اللي بتسجل بيه، والإيميل، ورقم الموبايل لو كتبته.</li><li>صورة الحساب لو رفعتها.</li><li>الإعلانات: السيرفر، الكمية، السعر، ورقم الاستلام اللي بتكتبه للدفع.</li><li>الأوردرات: الأطراف، الكمية، السعر، حالة الأوردر، والرسايل اللي بتتبعت جوه الأوردر.</li><li>التقييمات اللي بتديها بعد ما الأوردر يخلص.</li></ul>
<h2>مين بيشوف إيه</h2>
<ul><li>السوق والإعلانات: الكل بيشوف السيرفر والكمية والسعر والاسم وصورة الإعلان. رقم الاستلام وبيانات التواصل بتظهر للوسيط المسؤول ولصاحب الإعلان بس.</li><li>الأوردر: أطرافه التلاتة بس (البايع والمشتري والوسيط) بيشوفوا تفاصيله وشاته.</li><li>بيانات الدخول (الباسورد) بتتخزن مشفرة، ومحدش يقدر يقراها.</li></ul>
<h2>مينفعش نعمل إيه</h2>
<ul><li>مفيش بيع لبياناتك ولا مشاركتها مع أي طرف تالت لأغراض تسويق.</li><li>مفيش تتبع لموقعك ولا قراءة لجهات الاتصال.</li></ul>
<h2>حذف حسابك</h2>
<ul><li>تقدر تحذف حسابك من جوه التطبيق من الإعدادات، أو تطلب من المسؤول من صفحة المساعدة. الحذف بيشيل حسابك وإعلاناتك، وبيمنع الدخول عليه تاني، وبيتصفّى اللي ليه علاقة بيه في الأوردرات المفتوحة مع المسؤول الأول.</li></ul>
<h2>مدة الحفظ</h2>
<ul><li>بيانات الأوردرات بتتحفظ بعد إغلاق الحساب للأرشيف المحاسبي، من غير ما تظهر لأي مستخدم.</li></ul>
<h2>التواصل</h2>
<ul><li>أي سؤال عن بياناتك: من صفحة المساعدة والدعم جوه التطبيق.</li></ul>`;


// ===== SEO: عنوان ووصف وكانونيكال وhreflang وبيانات منظمة لكل صفحة =====
// الصفحات اللي بيتولد لها HTML من السيرفر بتاخد نفس الوسوم من هنا،
// وصفحات التطبيق (SPA) بتاخدها وقت الطلب بدل ما تكون مكتوبة بإيد في index.html.
const SEO_LANGS = ['ar', 'en', 'tr'];
const SEO_PAGES = {
  '/': {
    title: 'Sro Market · وساطة سلك وجولد في سيرفرات سيلك رود',
    desc: 'اشتري وبيع سلك وجولد في سيرفرات سيلك رود بأمان. الوسيط Sro Market يمسك السلك والفلوس لحد ما الصفقة تخلص، عمولة 5% بس، وأسعار محدثة لكل سيرفر.',
  },
  '/offers': {
    title: 'سوق السلك والجولد · أسعار سيرفرات سيلك رود · Sro Market',
    desc: 'كل إعلانات البيع والشراء للسلك والجولد على سيرفرات سيلك رود في مكان واحد: السعر والكمية واسم البايع، مع وساطة مضمونة من Sro Market.',
  },
  '/market': {
    title: 'سوق السلك والجولد · أرخص سعر في كل سيرفر · Sro Market',
    desc: 'أرخص سعر للسلك والجولد في كل سيرفر من سيرفرات سيلك رود، وأحدث الإعلانات، مع وساطة مضمونة وعمولة 5% بس.',
  },
  '/faq': {
    title: 'أسئلة شائعة عن الوساطة · Sro Market',
    desc: 'إزاي الوساطة في Sro Market بتشتغل: مين بيمسك السلك والفلوس، العمولة كام، وإيه اللي يحصل لو حصل خلاف على أوردر.',
  },
  '/about': {
    title: 'عن Sro Market · وساطة سيرفرات سيلك رود',
    desc: 'Sro Market تطبيق وساطة لسيرفرات سيلك رود: بيقفل السلك والفلوس عند الوسيط لحد ما الطرفين يخلصوا، وياخد 5% بس على كل أوردر.',
  },
  '/agreement': {
    title: 'اتفاقية الاستخدام · Sro Market',
    desc: 'شروط استخدام Sro Market: مسؤوليات البايع والمشتري والوسيط، والعمولة، والحالات اللي بيتلغى فيها الأوردر.',
  },
  '/reviews': {
    title: 'تقييمات المستخدمين · Sro Market',
    desc: 'تقييمات اللي اشتروا وباعوا على Sro Market، وسمعة كل بايع من صفقاته المكتملة.',
  },
  '/login': {
    title: 'تسجيل الدخول · Sro Market',
    desc: 'ادخل على حسابك في Sro Market تتابع أوردراتك وإعلاناتك وإشعاراتك.',
  },
  '/register': {
    title: 'إنشاء حساب جديد · Sro Market',
    desc: 'اعمل حساب على Sro Market وانشر إعلانك أو اشتري سلك وجولد بوساطة مضمونة.',
  },
};
// صفحات محتاجة تسجيل دخول أو مالهاش قيمة في البحث: بنقول للزاحف مايفهرسها.
const SEO_NOINDEX = ['/myorders', '/new', '/myads', '/notices', '/settings', '/finished-orders', '/account', '/favorites', '/support', '/suggest', '/track', '/reset-password', '/stats'];

function xmlEscape(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function jsonLdTag(obj) {
  // قوس < بيتقفل عشان ما يقفلش السكربت لو الاسم فيه حاجة غريبة.
  return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
}

function orgJsonLd(base) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Sro Market',
    alternateName: ['SRO MARKET', 'SroMarket'],
    url: `${base}/`,
    logo: `${base}/icon-512.png`,
    image: `${base}/og.png`,
    description: 'تطبيق وساطة لسيرفرات سيلك رود: بيقفل السلك والفلوس عند الوسيط لحد ما الصفقة تخلص.',
    areaServed: 'EG',
    knowsLanguage: ['ar', 'en', 'tr'],
  };
}

function websiteJsonLd(base) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Sro Market',
    url: `${base}/`,
    inLanguage: 'ar',
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${base}/offers?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

function breadcrumbJsonLd(base, items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: item.path ? `${base}${item.path}` : undefined,
    })),
  };
}

function seoHead(req, pathname, opts) {
  const o = opts || {};
  const base = siteBase(req);
  const clean = String(pathname || '/').replace(/\/+$/, '') || '/';
  const page = SEO_PAGES[clean] || null;
  const noindex = o.noindex != null ? o.noindex : (!page || SEO_NOINDEX.includes(clean));
  const title = o.title || (page && page.title) || 'Sro Market · وساطة سيرفرات سيلك رود';
  const desc = o.desc || (page && page.desc) || 'Sro Market تطبيق وساطة لسيرفرات سيلك رود: الوسيط يمسك السلك والفلوس لحد ما الصفقة تخلص، عمولة 5% بس.';
  const canonical = o.canonical || `${base}${clean === '/' ? '/' : clean}`;
  const image = o.image || `${base}/og.png`;
  const tags = [];
  tags.push(`<title>${escHtml(title)}</title>`);
  tags.push(`<meta name="description" content="${escHtml(desc)}" />`);
  tags.push(noindex
    ? '<meta name="robots" content="noindex,follow" />'
    : '<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1" />');
  tags.push(`<link rel="canonical" href="${escHtml(canonical)}" />`);
  if (!noindex && o.alternates !== false) {
    tags.push(`<link rel="alternate" hreflang="ar" href="${escHtml(canonical)}" />`);
    tags.push(`<link rel="alternate" hreflang="en" href="${escHtml(`${canonical}?lang=en`)}" />`);
    tags.push(`<link rel="alternate" hreflang="tr" href="${escHtml(`${canonical}?lang=tr`)}" />`);
    tags.push(`<link rel="alternate" hreflang="x-default" href="${escHtml(canonical)}" />`);
  }
  tags.push('<meta property="og:type" content="website" />');
  tags.push('<meta property="og:site_name" content="Sro Market" />');
  tags.push(`<meta property="og:title" content="${escHtml(title)}" />`);
  tags.push(`<meta property="og:description" content="${escHtml(desc)}" />`);
  tags.push(`<meta property="og:url" content="${escHtml(canonical)}" />`);
  tags.push(`<meta property="og:image" content="${escHtml(image)}" />`);
  tags.push('<meta property="og:image:width" content="1200" />');
  tags.push('<meta property="og:image:height" content="630" />');
  tags.push('<meta property="og:locale" content="ar_EG" />');
  tags.push('<meta property="og:locale:alternate" content="en_US" />');
  tags.push('<meta property="og:locale:alternate" content="tr_TR" />');
  tags.push('<meta name="twitter:card" content="summary_large_image" />');
  tags.push(`<meta name="twitter:title" content="${escHtml(title)}" />`);
  tags.push(`<meta name="twitter:description" content="${escHtml(desc)}" />`);
  tags.push(`<meta name="twitter:image" content="${escHtml(image)}" />`);
  const ld = [orgJsonLd(base), websiteJsonLd(base)];
  if (o.jsonld) ld.push(...[].concat(o.jsonld));
  if (!noindex && clean !== '/') ld.push(breadcrumbJsonLd(base, [{ name: 'الرئيسية', path: '/' }, { name: title.split(' · ')[0], path: clean === '/' ? '/' : clean }]));
  for (const item of ld) tags.push(jsonLdTag(item));
  return tags.join('\n');
}

// قشرة التطبيق (SPA): بنقرا index.html مرة وبنحط مكان العلامة الوسوم اللي تخص الصفحة.
let spaTemplate = { mtime: 0, pre: '', post: '' };
function spaShell(req, pathname, searchParams) {
  const file = path.join(publicDir, 'index.html');
  const st = fs.statSync(file);
  if (spaTemplate.mtime !== st.mtimeMs) {
    const html = fs.readFileSync(file, 'utf8');
    const parts = html.split('<!--SEO-->');
    spaTemplate = { mtime: st.mtimeMs, pre: parts[0], post: parts.slice(1).join('<!--SEO-->') };
  }
  const lang = SEO_LANGS.includes(searchParams && searchParams.get('lang')) ? searchParams.get('lang') : 'ar';
  let pre = spaTemplate.pre;
  pre = pre.replace('<html lang="ar" dir="rtl">', lang === 'ar' ? '<html lang="ar" dir="rtl">' : `<html lang="${lang}" dir="ltr">`);
  return `${pre}${seoHead(req, pathname)}${spaTemplate.post}`;
}

function assetVersion(name) {
  try {
    return String(Math.round(fs.statSync(path.join(publicDir, name)).mtimeMs));
  } catch (error) {
    return '1';
  }
}

function serveSpa(req, res, pathname, searchParams) {
  let html = '';
  try {
    html = spaShell(req, pathname, searchParams);
    // نسخة على اسم الملف: أي تحديث للتطبيق بيتحمّل من غير ما الكاش القديم يمسك.
    html = html
      .replace('/app.js"', `/app.js?v=${assetVersion('app.js')}"`)
      .replace('/i18n.js"', `/i18n.js?v=${assetVersion('i18n.js')}"`)
      .replace('/styles.css"', `/styles.css?v=${assetVersion('styles.css')}"`);
  } catch (error) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('shell error');
    return true;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(html);
  return true;
}

// ===== خرائط الموقع =====
async function sendSitemap(req, res, pathname) {
  const base = siteBase(req);
  const send = (xml) => {
    res.writeHead(200, { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' });
    res.end(xml);
  };
  const today = new Date().toISOString().slice(0, 10);
  if (pathname === '/sitemap.xml') {
    const kids = ['/sitemap-pages.xml', '/sitemap-ads.xml', '/sitemap-sellers.xml'];
    return send(`<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${kids.map((k) => `  <sitemap><loc>${base}${k}</loc><lastmod>${today}</lastmod></sitemap>`).join('\n')}\n</sitemapindex>\n`);
  }
  if (pathname === '/sitemap-pages.xml') {
    const pages = ['/', '/offers', '/market', '/download', '/faq', '/about', '/agreement', '/privacy', '/reviews'];
    const rows = pages.map((p) => `  <url><loc>${base}${p}</loc><lastmod>${today}</lastmod><changefreq>${p === '/' || p === '/offers' ? 'daily' : 'monthly'}</changefreq><priority>${p === '/' ? '1.0' : p === '/offers' || p === '/market' ? '0.9' : p === '/download' ? '0.8' : '0.5'}</priority></url>`).join('\n');
    return send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`);
  }
  if (pathname === '/sitemap-ads.xml') {
    const ads = await all("SELECT id, created_at FROM offers WHERE COALESCE(remaining, amount) > 0 ORDER BY id DESC LIMIT 5000");
    const rows = ads.map((a) => `  <url><loc>${base}/ad/${a.id}</loc><lastmod>${String(a.created_at || today).slice(0, 10)}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`).join('\n');
    return send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`);
  }
  const sellers = await all("SELECT DISTINCT u.name FROM users u JOIN offers o ON o.user_id = u.id WHERE COALESCE(o.remaining, o.amount) > 0 AND u.deleted_at IS NULL ORDER BY u.name LIMIT 5000");
  const rows = sellers.map((u) => `  <url><loc>${base}/u/${encodeURIComponent(u.name)}</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>`).join('\n');
  return send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`);
}

function pageShell({ title, description, image, url, body, jsonld }) {
  return `<!doctype html>
<html lang="ar" dir="rtl"><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${escHtml(title)}</title>
<meta name="description" content="${escHtml(description)}" />
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1" />
<link rel="canonical" href="${escHtml(url)}" />
<link rel="alternate" hreflang="ar" href="${escHtml(url)}" />
<link rel="alternate" hreflang="x-default" href="${escHtml(url)}" />
${(jsonld || []).map((item) => jsonLdTag(item)).join('\n')}
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Sro Market" />
<meta property="og:title" content="${escHtml(title)}" />
<meta property="og:description" content="${escHtml(description)}" />
<meta property="og:url" content="${escHtml(url)}" />
<meta property="og:image" content="${escHtml(image)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="theme-color" content="#0e1116" />
<link rel="icon" type="image/svg+xml" href="/logo.svg" />
<link rel="manifest" href="/manifest.webmanifest" />
<style>
  :root { --page:#0e1116; --card:#171c23; --ink:#eef1f5; --ink-2:#99a3ae; --hairline:#232a33; --red:#f4514a; --gold:#e5b95f; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--page); color:var(--ink); font-family:-apple-system,"Segoe UI",Tahoma,system-ui,sans-serif; }
  .wrap { max-width:640px; margin:0 auto; padding:18px 16px 40px; }
  .brand { display:flex; align-items:center; justify-content:center; gap:8px; margin:6px 0 18px; text-decoration:none; color:var(--ink); }
  .brand img { width:30px; height:30px; }
  .brand b { font-size:17px; letter-spacing:.08em; }
  .card { background:var(--card); border:1px solid var(--hairline); border-radius:16px; padding:16px; margin-bottom:12px; }
  h1 { font-size:20px; margin:0 0 6px; }
  h2 { font-size:16px; margin:18px 0 8px; }
  p { line-height:1.75; color:var(--ink-2); margin:6px 0; font-size:14px; }
  .price { font-size:24px; font-weight:800; color:var(--gold); }
  .meta { font-size:13px; color:var(--ink-2); }
  .row { display:flex; justify-content:space-between; gap:10px; padding:8px 0; border-bottom:1px solid var(--hairline); font-size:14px; }
  .row:last-child { border-bottom:0; }
  .row span { color:var(--ink-2); }
  .row b { font-weight:700; }
  .cta { display:block; text-align:center; text-decoration:none; background:var(--red); color:#fff; font-weight:700; border-radius:12px; padding:14px; margin-top:14px; }
  .ghost { display:block; text-align:center; text-decoration:none; color:var(--ink); border:1px solid var(--hairline); border-radius:12px; padding:12px; margin-top:8px; }
  .thumb { width:100%; max-height:280px; object-fit:cover; border-radius:12px; margin-bottom:12px; }
  .chip { display:inline-block; font-size:12px; padding:3px 10px; border-radius:999px; border:1px solid var(--hairline); color:var(--ink-2); margin-inline-end:6px; }
  .empty { text-align:center; padding:26px 10px; color:var(--ink-2); font-size:14px; }
  ul { margin:6px 0 10px; padding-inline-start:20px; }
  li { color:var(--ink-2); font-size:14px; line-height:1.8; margin-bottom:4px; }
  .foot { text-align:center; font-size:12px; color:var(--ink-2); margin-top:18px; }
</style>
</head><body><div class="wrap">
<a class="brand" href="/"><img src="/logo.svg" alt="" /><b>SRO MARKET</b></a>
${body}
<p class="foot">اول تطبيق وساطة لسيرفرات سيلك رود · السلك والفلوس عند الوسيط لحد ما الطرفين يخلصوا</p>
<p class="foot"><a href="/download" style="color:inherit">تحميل تطبيق Sro Market</a> · <a href="/offers" style="color:inherit">السوق</a> · <a href="/faq" style="color:inherit">أسئلة شائعة</a></p>
</div>
<script src="/i18n.js"></script>
<script>
(function () {
  try {
    var lang = new URLSearchParams(location.search).get('lang');
    if (!lang || lang === 'ar' || !window.I18N || !window.I18N[lang]) return;
    var table = window.I18N[lang];
    document.documentElement.lang = lang;
    document.documentElement.dir = 'ltr';
    function isArabic(ch) { var c = ch.charCodeAt(0); return c >= 1536 && c <= 1791; }
    function hasArabic(text) {
      for (var i = 0; i < text.length; i += 1) { if (isArabic(text.charAt(i))) return true; }
      return false;
    }
    function replaceWord(text, key, value) {
      var out = '';
      var i = 0;
      while (true) {
        var at = text.indexOf(key, i);
        if (at === -1) { out += text.slice(i); break; }
        var before = at > 0 ? text.charAt(at - 1) : ' ';
        var afterAt = at + key.length;
        var after = afterAt < text.length ? text.charAt(afterAt) : ' ';
        if (!isArabic(before) && !isArabic(after)) {
          out += text.slice(i, at) + value;
        } else {
          out += text.slice(i, afterAt);
        }
        i = afterAt;
      }
      return out;
    }
    function translateText(raw) {
      var text = String(raw);
      var trimmed = text.trim();
      if (!trimmed) return raw;
      if (table[trimmed]) return text.replace(trimmed, table[trimmed]);
      if (trimmed.length > 32 || /[،.؟!;:]/.test(trimmed)) return raw;
      var out = text;
      var keys = Object.keys(table).filter(function (k) { return k.length >= 3 && out.indexOf(k) !== -1; })
        .sort(function (a, b) { return b.length - a.length; });
      if (!keys.length) return raw;
      for (var i = 0; i < keys.length; i += 1) { out = replaceWord(out, keys[i], table[keys[i]]); }
      return out;
    }
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var nodes = [];
    while (walker.nextNode()) {
      var node = walker.currentNode;
      var tag = node.parentElement ? node.parentElement.tagName : '';
      if (tag === 'SCRIPT' || tag === 'STYLE') continue;
      if (node.nodeValue && hasArabic(node.nodeValue)) nodes.push(node);
    }
    for (var n = 0; n < nodes.length; n += 1) { nodes[n].nodeValue = translateText(nodes[n].nodeValue); }
    var attrs = document.querySelectorAll('[placeholder],[aria-label],[title]');
    for (var a = 0; a < attrs.length; a += 1) {
      ['placeholder', 'aria-label', 'title'].forEach(function (attr) {
        var value = attrs[a].getAttribute(attr);
        if (!value) return;
        var next = translateText(value);
        if (next !== value) attrs[a].setAttribute(attr, next);
      });
    }
  } catch (error) {}
})();
</script>
</body></html>`;
}

function moneyText(amount, cur) {
  const n = Number(amount) || 0;
  if (cur === 'USD') return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return `${n.toLocaleString('en-US')} ج.م`;
}

async function servePublicPage(req, res, pathname) {
  const base = siteBase(req);
  const send = (code, html) => {
    res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(html);
  };
  const copyBtn = `<button class="ghost" type="button" data-copy="1" style="width:100%;font:inherit;background:transparent">انسخ اللينك</button>`;
  const copyScript = `<script>document.querySelectorAll('[data-copy]').forEach(function(b){b.addEventListener('click',function(){navigator.clipboard.writeText(location.href).then(function(){b.textContent='اتنسخ';setTimeout(function(){b.textContent='انسخ اللينك';},1600);}).catch(function(){});});});</script>`;

  const adMatch = pathname.match(/^\/ad\/(\d+)\/?$/);
  const userMatch = pathname.match(/^\/u\/([^\/]+)\/?$/);

  if (adMatch) {
    const id = Number(adMatch[1]);
    const row = await prep(`
      SELECT of.*, u.name AS owner_name FROM offers of JOIN users u ON u.id = of.user_id WHERE of.id = ?
    `).get(id);
    if (!row) {
      return send(404, pageShell({ title: 'الإعلان مش موجود · Sro Market', description: 'الإعلان ده اتشال أو خلص.', image: `${base}/og.png`, url: `${base}${pathname}`, body: '<div class="card"><h1>الإعلان مش موجود</h1><p>يمكن صاحبه مسحه أو خلص السلك.</p><a class="cta" href="/">شوف السوق</a></div>' })) || true;
    }
    const unit = row.unit_price == null || !row.unit_price ? Math.round((row.price / row.amount) * 1000) : row.unit_price;
    const unitUsd = row.unit_price_usd == null || !Number(row.unit_price_usd) ? null : Number(row.unit_price_usd);
    const adItem = itemOf(row.item);
    const per = adItem === 'gold' ? '1b' : '1k';
    const kindText = row.kind === 'sell' ? `بيبيع ${itemLabel(adItem)}` : `بيشتري ${itemLabel(adItem)}`;
    const priceText = unitUsd ? `${moneyText(unitUsd, 'USD')} للـ${per}` : `${moneyText(unit, 'EGP')} للـ${per}`;
    const title = `${unitUsd ? moneyText(unitUsd, 'USD') : moneyText(unit, 'EGP')} / ${per} · ${row.server} · Sro Market`;
    const description = `${kindText} ${qtyText(adItem, row.amount)} على سيرفر ${row.server} مع وساطة مضمونة. البايع ${row.owner_name}.`;
    const deals = Number((await prep("SELECT COUNT(*) AS n FROM orders WHERE seller_id = ? AND status = 'done'").get(row.user_id)).n);
    const feePct = Number(await getSetting('fee_pct', '5'));
    const pays = String(row.payments || '').split(',').filter(Boolean).map((m) => (m === 'vodafone' ? 'فودافون كاش' : 'بينانس')).join(' · ') || '—';
    const body = `<div class="card">
      ${row.photo ? `<img class="thumb" src="/api/photo/${row.id}" alt="" />` : ''}
      <h1>${escHtml(kindText)} · ${escHtml(row.server)}</h1>
      <div class="price"><bdi>${escHtml(priceText)}</bdi></div>
      <div class="row"><span>الصنف</span><b>${escHtml(itemLabel(adItem))}</b></div>
      <p class="meta">الكمية المتاحة: <bdi>${escHtml(qtyText(adItem, row.remaining == null ? row.amount : row.remaining))}</bdi></p>
      <div class="row"><span>البايع</span><b><a href="/u/${encodeURIComponent(row.owner_name)}" style="color:var(--ink)">${escHtml(row.owner_name)}</a></b></div>
      <div class="row"><span>صفقات مكتملة للبايع</span><b><bdi>${deals}</bdi></b></div>
      <div class="row"><span>طرق الدفع</span><b>${escHtml(pays)}</b></div>
      <div class="row"><span>العمولة</span><b><bdi>${feePct}%</bdi> من اللي بيستلم الفلوس</b></div>
      ${row.note ? `<p>${escHtml(row.note)}</p>` : ''}
      <a class="cta" href="/?ad=${row.id}">افتح الإعلان في التطبيق</a>
      <div style="margin-top:8px">${copyBtn}</div>
      <a class="ghost" href="/market">شوف باقي السوق</a>
    </div>${copyScript}`;
    const adLd = [{
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: `${adItem === 'gold' ? 'جولد' : 'سلك'} سيلك رود · ${row.server}`,
      description,
      category: 'ألعاب أونلاين · عملات داخل اللعبة',
      brand: { '@type': 'Brand', name: 'Sro Market' },
      offers: {
        '@type': 'Offer',
        url: `${base}/ad/${row.id}`,
        price: String(unitUsd || unit),
        priceCurrency: unitUsd ? 'USD' : 'EGP',
        availability: 'https://schema.org/InStock',
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@type': 'Person', name: row.owner_name },
      },
    }, breadcrumbJsonLd(base, [{ name: 'الرئيسية', path: '/' }, { name: 'السوق', path: '/market' }, { name: row.server, path: `/market` }, { name: `إعلان #${row.id}`, path: `/ad/${row.id}` }])];
    return send(200, pageShell({ title, description, image: `${base}/og.png`, url: `${base}/ad/${row.id}`, body, jsonld: adLd })) || true;
  }

  if (userMatch) {
    const raw = decodeURIComponent(userMatch[1]).trim();
    const owner = await prep('SELECT id, name, created_at, role, deleted_at FROM users WHERE lower(name) = lower(?)').get(raw);
    if (!owner || owner.deleted_at) {
      return send(404, pageShell({ title: 'الحساب مش موجود · Sro Market', description: 'الحساب ده مش موجود.', image: `${base}/og.png`, url: `${base}${pathname}`, body: '<div class="card"><h1>الحساب مش موجود</h1><a class="cta" href="/">شوف السوق</a></div>' })) || true;
    }
    const offers = await prep('SELECT * FROM offers WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(owner.id);
    const deals = Number((await prep("SELECT COUNT(*) AS n FROM orders WHERE seller_id = ? AND status = 'done'").get(owner.id)).n);
    const buys = Number((await prep("SELECT COUNT(*) AS n FROM orders WHERE buyer_id = ? AND status = 'done'").get(owner.id)).n);
    const middled = Number((await prep("SELECT COUNT(*) AS n FROM orders WHERE middle_id = ? AND status = 'done'").get(owner.id)).n);
    const rateRow = await prep('SELECT COUNT(*) AS n, AVG(stars) AS avg FROM ratings WHERE ratee_id = ?').get(owner.id);
    const rateCount = Number(rateRow.n || 0);
    const rateAvg = rateRow.avg == null ? null : Math.round(Number(rateRow.avg) * 10) / 10;
    const since = owner.created_at ? String(owner.created_at).slice(0, 10) : '';
    const list = offers.length
      ? offers.map((o) => {
        const unit = o.unit_price == null || !o.unit_price ? Math.round((o.price / o.amount) * 1000) : o.unit_price;
        const unitUsd = o.unit_price_usd == null || !Number(o.unit_price_usd) ? null : Number(o.unit_price_usd);
        return `<a class="row" href="/ad/${o.id}" style="text-decoration:none;color:inherit">
          <span>${escHtml(o.kind === 'sell' ? 'بيع' : 'شراء')} · ${escHtml(o.server)} · <bdi>${escHtml(qtyText(o.item, o.remaining == null ? o.amount : o.remaining))}</bdi></span>
          <b><bdi>${unitUsd ? escHtml(moneyText(unitUsd, 'USD')) : escHtml(moneyText(unit, 'EGP'))}</bdi> للـ${o.item === 'gold' ? '1b' : '1k'}</b>
        </a>`;
      }).join('')
      : '<div class="empty">مفيش إعلانات شغالة دلوقتي.</div>';
    const title = `${owner.name} · Sro Market`;
    const description = `${deals} صفقة بيع و${buys} صفقة شراء${middled ? ` و${middled} صفقة وسّطها` : ''} مكتملة على Sro Market.`;
    const body = `<div class="card">
      <h1>${escHtml(owner.name)}</h1>
      <p class="meta">عضو من <bdi>${escHtml(since)}</bdi>${owner.role === 'middle' ? ' · وسيط مسؤول' : ''}</p>
      ${rateCount ? `<div class="row"><span>التقييم</span><b><bdi>${rateAvg}</bdi> / 5 <i style="font-style:normal;color:var(--ink-2);font-size:12px">· من <bdi>${rateCount}</bdi></i></b></div>` : ''}
      <div class="row"><span>صفقات باعها وخلصت</span><b><bdi>${deals}</bdi></b></div>
      <div class="row"><span>صفقات اشترى فيها وخلصت</span><b><bdi>${buys}</bdi></b></div>
      ${middled ? `<div class="row"><span>صفقات وسّطها وخلصت</span><b><bdi>${middled}</bdi></b></div>` : ''}
      <a class="cta" href="/">افتح السوق</a>
      <div style="margin-top:8px">${copyBtn}</div>
    </div>
    <h2>إعلاناته</h2>
    <div class="card">${list}</div>${copyScript}`;
    const uLd = [{
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      mainEntity: {
        '@type': 'Person',
        name: owner.name,
        url: `${base}/u/${encodeURIComponent(owner.name)}`,
        ...(rateCount ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: String(rateAvg), reviewCount: String(rateCount) } } : {}),
      },
    }, breadcrumbJsonLd(base, [{ name: 'الرئيسية', path: '/' }, { name: 'السوق', path: '/market' }, { name: owner.name, path: `/u/${encodeURIComponent(owner.name)}` }])];
    return send(200, pageShell({ title, description, image: `${base}/og.png`, url: `${base}/u/${encodeURIComponent(owner.name)}`, body, jsonld: uLd })) || true;
  }

  const receiptMatch = pathname.match(/^\/r\/([A-Za-z0-9\-]+)\/?$/);
  if (receiptMatch) {
    const code = decodeURIComponent(receiptMatch[1]).trim().toUpperCase();
    const row = await prep(`
      SELECT o.*, s.name AS seller_name, b.name AS buyer_name, m.name AS middle_name
      FROM orders o
      JOIN users s ON s.id = o.seller_id
      JOIN users b ON b.id = o.buyer_id
      JOIN users m ON m.id = o.middle_id
      WHERE upper(o.code) = ?
    `).get(code);
    if (!row) {
      return send(404, pageShell({ title: 'الإيصال مش موجود · Sro Market', description: 'مفيش أوردر بالكود ده.', image: `${base}/og.png`, url: `${base}${pathname}`, body: '<div class="card"><h1>الإيصال مش موجود</h1><p>اتأكد من كود الأوردر.</p><a class="cta" href="/market">شوف السوق</a></div>' })) || true;
    }
    const cur = row.currency || 'EGP';
    const fee = Math.round((Number(row.price) * Number(row.fee_pct)) / 100);
    const net = Number(row.price) - fee;
    const doneText = row.status === 'done' ? 'تم التسليم' : 'الأوردر لسه مفتوح';
    const when = row.status === 'done' && row.done_at ? String(row.done_at).slice(0, 10) : String(row.created_at || '').slice(0, 10);
    const title = `إيصال أوردر ${row.code} · Sro Market`;
    const description = `${qtyText(row.item, row.amount)} على ${row.server} · ${moneyText(row.price, cur)} · ${doneText}`;
    const body = `<div class="card">
      <h1>إيصال أوردر</h1>
      <p class="code" style="font-size:22px;font-weight:800;letter-spacing:.08em;direction:ltr;text-align:center;margin:6px 0 12px">${escHtml(row.code)}</p>
      <div class="row"><span>الحالة</span><b style="color:${row.status === 'done' ? '#5ed37a' : 'var(--gold)'}">${escHtml(doneText)}</b></div>
      <div class="row"><span>السيرفر</span><b>${escHtml(row.server)}</b></div>
      <div class="row"><span>الصنف</span><b>${escHtml(itemLabel(row.item))}</b></div>
      <div class="row"><span>الكمية</span><b><bdi>${escHtml(qtyText(row.item, row.amount))}</bdi></b></div>
      <div class="row"><span>السعر</span><b><bdi>${escHtml(moneyText(row.price, cur))}</bdi></b></div>
      <div class="row"><span>العمولة (${Number(row.fee_pct)}%)</span><b><bdi>${escHtml(moneyText(fee, cur))}</bdi></b></div>
      <div class="row"><span>صافي البايع</span><b><bdi>${escHtml(moneyText(net, cur))}</bdi></b></div>
      <div class="row"><span>البايع</span><b>${escHtml(row.seller_name)}</b></div>
      <div class="row"><span>المشتري</span><b>${escHtml(row.buyer_name)}</b></div>
      <div class="row"><span>الوسيط</span><b>${escHtml(row.middle_name)}</b></div>
      <div class="row"><span>التاريخ</span><b><bdi>${escHtml(when)}</bdi></b></div>
      <div style="margin-top:10px">${copyBtn}</div>
      <a class="cta" href="/">افتح التطبيق</a>
    </div>${copyScript}`;
    return send(200, pageShell({ title, description, image: `${base}/og.png`, url: `${base}/r/${encodeURIComponent(row.code)}`, body })) || true;
  }

  if (pathname === '/privacy' || pathname === '/privacy/') {
    const base = `${req.headers['x-forwarded-proto'] || 'https'}://${String(req.headers.host || 'sromarket.online').split(',')[0].trim()}`;
    const body = `<div class="card">${PRIVACY_BODY}</div><a class="ghost" href="/">رجوع للتطبيق</a>`;
    return send(200, pageShell({ title: 'سياسة الخصوصية · Sro Market', description: 'إيه البيانات اللي بنحفظها في Sro Market، ومين بيشوفها، وإزاي تحذف حسابك.', image: `${base}/og.png`, url: `${base}/privacy`, body })) || true;
  }

  if (pathname === '/market' || pathname === '/market/') {
    const perServer = await prep(`
      SELECT server, COALESCE(item, 'silk') AS item,
             COUNT(*) AS n,
             MIN(NULLIF(unit_price, 0)) AS best_egp,
             MIN(NULLIF(unit_price_usd, 0)) AS best_usd
      FROM offers
      WHERE COALESCE(remaining, amount) > 0
      GROUP BY server, COALESCE(item, 'silk') ORDER BY COUNT(*) DESC, server ASC
    `).all();
    const latest = await prep(`
      SELECT of.*, u.name AS owner_name FROM offers of JOIN users u ON u.id = of.user_id
      WHERE COALESCE(of.remaining, of.amount) > 0 ORDER BY of.id DESC LIMIT 20
    `).all();
    const serverRows = perServer.length
      ? perServer.map((r) => {
        const bits = [];
        if (r.best_egp) bits.push(`<bdi>${escHtml(moneyText(r.best_egp, 'EGP'))}</bdi>`);
        if (r.best_usd) bits.push(`<bdi>${escHtml(moneyText(r.best_usd, 'USD'))}</bdi>`);
        return `<div class="row"><span>${escHtml(r.server)} <i style="font-style:normal;color:var(--ink-2);font-size:12px">· ${escHtml(itemLabel(r.item))} · إعلانات: <bdi>${r.n}</bdi></i></span><b>${bits.join(' · ') || '—'} <i style="font-style:normal;color:var(--ink-2);font-size:12px">للـ${r.item === 'gold' ? '1b' : '1k'}</i></b></div>`;
      }).join('')
      : '<div class="empty">مفيش إعلانات شغالة دلوقتي. أول ما ينزل إعلان هيظهر هنا.</div>';
    const adRows = latest.map((o) => {
      const unit = o.unit_price == null || !o.unit_price ? Math.round((o.price / o.amount) * 1000) : o.unit_price;
      const unitUsd = o.unit_price_usd == null || !Number(o.unit_price_usd) ? null : Number(o.unit_price_usd);
      return `<a class="row" href="/ad/${o.id}" style="text-decoration:none;color:inherit">
        <span>${escHtml(o.kind === 'sell' ? 'بيع' : 'شراء')} · ${escHtml(itemLabel(o.item))} · ${escHtml(o.server)} · ${escHtml(o.owner_name)}</span>
        <b><bdi>${unitUsd ? escHtml(moneyText(unitUsd, 'USD')) : escHtml(moneyText(unit, 'EGP'))}</bdi> للـ${o.item === 'gold' ? '1b' : '1k'}</b>
      </a>`;
    }).join('');
    const body = `<div class="card">
      <h1>سوق السلك · Sro Market</h1>
      <p>وساطة مضمونة بين لاعبي السيرفرات: السلك بيتقفل عند الوسيط، والفلوس بتتقفل عنده، ومحدش بياخد حقه غير لما التاني يخلّص.</p>
      <a class="cta" href="/">افتح التطبيق</a>
      <div style="margin-top:8px">${copyBtn}</div>
    </div>
    <h2>أرخص سعر في كل سيرفر</h2>
    <div class="card">${serverRows}</div>
    <h2>أحدث الإعلانات</h2>
    <div class="card">${adRows || '<div class="empty">مفيش إعلانات لسه.</div>'}</div>${copyScript}`;
    const mkLd = [breadcrumbJsonLd(base, [{ name: 'الرئيسية', path: '/' }, { name: 'السوق', path: '/market' }])];
    if (latest.length) {
      mkLd.push({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: 'أحدث إعلانات السلك والجولد',
        numberOfItems: latest.length,
        itemListElement: latest.slice(0, 20).map((o, i) => ({ '@type': 'ListItem', position: i + 1, url: `${base}/ad/${o.id}`, name: `${o.kind === 'sell' ? 'بيع' : 'شراء'} ${itemLabel(itemOf(o.item))} · ${o.server}` })),
      });
    }
    return send(200, pageShell({
      title: 'سوق السلك والجولد · أرخص سعر في كل سيرفر · Sro Market',
      description: 'أرخص سعر للسلك والجولد في كل سيرفر من سيرفرات سيلك رود، وأحدث الإعلانات، مع وساطة مضمونة وعمولة 5% بس.',
      image: `${base}/og.png`,
      url: `${base}/market`,
      body,
      jsonld: mkLd,
    })) || true;
  }

  if (pathname === '/download' || pathname === '/download/') {
    let ver = {};
    try { ver = JSON.parse(fs.readFileSync(path.join(publicDir, 'app-version.json'), 'utf8')) || {}; } catch (error) { ver = {}; }
    const vName = String(ver.versionName || '1.0.11');
    const vSize = Number(ver.size) || 2130350;
    const sizeMb = (vSize / 1048576).toFixed(1);
    const body = `<div class="card">
  <h1>تحميل تطبيق Sro Market</h1>
  <p>Sro Market تطبيق وساطة للسلك والجولد على سيرفرات سيلك رود. الوسيط بيمسك السلك والفلوس لحد ما البايع والمشتري يخلصوا، والعمولة 5% بس على كل أوردر. نزّل التطبيق وابقى متابع إعلانات السوق وأوردراتك من الموبايل.</p>
  <div class="row"><span>النسخة</span><b>v${escHtml(vName)}</b></div>
  <div class="row"><span>حجم الملف</span><b><bdi>${escHtml(sizeMb)}</bdi> ميجا</b></div>
  <div class="row"><span>يشتغل على</span><b>أندرويد 6 أو أحدث</b></div>
  <div class="row"><span>السعر</span><b>مجاني</b></div>
  <a class="cta" href="/sromarket.apk" download>نزّل ملف APK</a>
</div>
<h2>إزاي تثبّت التطبيق على أندرويد</h2>
<div class="card"><ol>
  <li>اضغط «نزّل ملف APK» فوق، واستنى التحميل يخلص.</li>
  <li>افتح الملف من شريط التنزيلات في الموبايل.</li>
  <li>لو الموبايل سأل عن تثبيت من مصدر مش معروف، اسمح للتثبيت مرة واحدة.</li>
  <li>اضغط «تثبيت» وافتح التطبيق، واعمل حساب باسم وكلمة سر.</li>
</ol></div>
<h2>لو معاك آيفون</h2>
<div class="card"><p>افتح <bdi>sromarket.online</bdi> من سفاري، اضغط زرار المشاركة، واختار «إضافة إلى الشاشة الرئيسية». التطبيق هيشتغل زي التطبيقات العادية على شاشتك.</p></div>
<h2>أسئلة عن التطبيق</h2>
<div class="card">
  <p><b>التطبيق بفلوس؟</b> لأ، التحميل مجاني، والعمولة 5% بس بتتخصم من اللي بيستلم الفلوس وقت الأوردر.</p>
  <p><b>ينفع أشتري وأبيع من الموقع من غير ما أنزّل التطبيق؟</b> ينفع، <a href="/offers">السوق</a> شغال من المتصفح عادي، والتطبيق بيديك إشعارات أسرع.</p>
  <p><b>إيه اللي بيحصل لو حصل خلاف على أوردر؟</b> الوسيط بيوقف الأوردر لحد ما الطرفين يتفقوا، والفلوس والسلك بيفضلوا عنده.</p>
</div>
<a class="ghost" href="/offers">شوف السوق</a>`;
    const dlLd = [
      {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'Sro Market',
        alternateName: ['SRO MARKET', 'SroMarket'],
        applicationCategory: 'FinanceApplication',
        operatingSystem: 'Android 6.0+',
        softwareVersion: vName,
        fileSize: `${vSize} B`,
        downloadUrl: `${base}/sromarket.apk`,
        installUrl: `${base}/download`,
        inLanguage: ['ar', 'en', 'tr'],
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EGP' },
        publisher: { '@type': 'Organization', name: 'Sro Market', url: `${base}/` },
      },
      breadcrumbJsonLd(base, [{ name: 'الرئيسية', path: '/' }, { name: 'تحميل التطبيق', path: '/download' }]),
    ];
    return send(200, pageShell({
      title: 'تحميل تطبيق Sro Market · وساطة سلك وجولد في سيرفرات سيلك رود',
      description: 'نزّل تطبيق Sro Market للأندرويد: وساطة سلك وجولد على سيرفرات سيلك رود، عمولة 5% بس، وإشعارات أوردراتك على الموبايل. خطوات التثبيت ولو معاك آيفون.',
      image: `${base}/og.png`,
      url: `${base}/download`,
      body,
      jsonld: dlLd,
    })) || true;
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/google/') || url.pathname === '/verify' || url.pathname === '/confirm-password') {
      await handleApi(req, res, url.pathname);
      return;
    }
    if (url.pathname.startsWith('/uploads/') && serveUpload(res, url.pathname)) return;
    if (url.pathname === '/sitemap.xml' || url.pathname === '/sitemap-pages.xml' || url.pathname === '/sitemap-ads.xml' || url.pathname === '/sitemap-sellers.xml') {
      await sendSitemap(req, res, url.pathname);
      return;
    }
    if (await servePublicPage(req, res, url.pathname)) return;
    // صفحات التطبيق بتتخدم بنفس الهيدر بس بوسوم الصفحة الصح (عنوان/وصف/كانونيكال/hreflang/JSON-LD).
    if (url.pathname === '/' || url.pathname === '/index.html') {
      serveSpa(req, res, '/', url.searchParams);
      return;
    }
    if (serveStatic(req, res, url.pathname)) return;
    // أي مسار تاني من غير امتداد ملف = صفحة جوه التطبيق (SPA).
    if (!path.extname(url.pathname)) {
      serveSpa(req, res, url.pathname, url.searchParams);
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (error) {
    if (!res.headersSent) json(res, 500, { error: 'حصل خطأ في السيرفر.' });
    console.error(error);
  }
});

initDb()
  .then(() => initPush().catch((error) => console.error('push init failed', String(error && error.message))))
  .then(() => loadPaySettings().catch((error) => console.error('pay settings failed', String(error && error.message))))
  .then(() => {
    setInterval(() => {
      nudgeStalled().catch((error) => console.error('nudge failed', String(error && error.message)));
    }, 15 * 60 * 1000);
    setTimeout(() => {
      nudgeStalled().catch((error) => console.error('nudge failed', String(error && error.message)));
    }, 60 * 1000);
    server.listen(PORT, () => {
      console.log(`escrow app on http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error('db init failed', error);
    process.exit(1);
  });
