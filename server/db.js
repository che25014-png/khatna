// طبقة قاعدة البيانات — SQLite عن طريق sql.js (ما يحتاج تنصيب أي شي إضافي على ويندوز أو ماك)
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'almasar.sqlite');

let db = null;
let saveTimer = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK (role IN ('student','driver','parent','admin')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  gender TEXT CHECK (gender IN ('male','female')),
  university TEXT,
  area TEXT,
  home_lat REAL, home_lng REAL,
  live_lat REAL, live_lng REAL, live_at TEXT,
  link_code TEXT,
  wallet INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS drivers (
  user_id INTEGER PRIMARY KEY,
  car_model TEXT, car_color TEXT, plate TEXT,
  seats INTEGER NOT NULL DEFAULT 4,
  id_photo TEXT, face_photo TEXT, car_photo TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reject_reason TEXT,
  rating_sum INTEGER NOT NULL DEFAULT 0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  missed_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  driver_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  area TEXT NOT NULL,
  start_lat REAL NOT NULL, start_lng REAL NOT NULL,
  university TEXT NOT NULL,
  uni_lat REAL NOT NULL, uni_lng REAL NOT NULL,
  depart_time TEXT NOT NULL,
  return_time TEXT,
  days TEXT NOT NULL DEFAULT '0,1,2,3,4',
  seats INTEGER NOT NULL,
  gender_policy TEXT NOT NULL DEFAULT 'mixed' CHECK (gender_policy IN ('mixed','female','male')),
  price_monthly INTEGER, price_weekly INTEGER, price_daily INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  line_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('monthly','weekly','daily')),
  price INTEGER NOT NULL,
  commission INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  pickup_lat REAL, pickup_lng REAL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','rejected','cancelled','ended','waitlist')),
  paid INTEGER NOT NULL DEFAULT 0,
  is_alternate INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  line_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('go','return')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','started','completed','missed','cancelled')),
  started_at TEXT, ended_at TEXT,
  UNIQUE (line_id, date, direction)
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER,
  line_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  direction TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('absent','picked','arrived','no_show')),
  at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (line_id, student_id, date, direction)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subscription_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  commission INTEGER NOT NULL,
  wallet_used INTEGER NOT NULL DEFAULT 0,
  method TEXT NOT NULL DEFAULT 'cash',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wallet_tx (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS missed_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  line_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  direction TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','rejected')),
  credit INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (line_id, student_id, date, direction)
);

CREATE TABLE IF NOT EXISTS ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  driver_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  line_id INTEGER NOT NULL,
  stars INTEGER NOT NULL,
  punctuality INTEGER, safety INTEGER, cleanliness INTEGER,
  comment TEXT,
  week TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (student_id, line_id, week)
);

CREATE TABLE IF NOT EXISTS line_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  area TEXT NOT NULL,
  lat REAL, lng REAL,
  university TEXT NOT NULL,
  depart_time TEXT NOT NULL,
  gender_pref TEXT NOT NULL DEFAULT 'mixed',
  plan TEXT NOT NULL DEFAULT 'monthly',
  max_price INTEGER,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','fulfilled','closed')),
  fulfilled_line_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  kind TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  line_id INTEGER,
  target_id INTEGER,
  body TEXT,
  lat REAL, lng REAL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS parent_links (
  parent_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (parent_id, student_id)
);

CREATE TABLE IF NOT EXISTS commission_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  driver_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS holidays (
  date TEXT PRIMARY KEY,
  title TEXT
);

CREATE TABLE IF NOT EXISTS trip_alerts (
  trip_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (trip_id, student_id, kind)
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS devices (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  platform TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payment_methods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  token TEXT NOT NULL,
  brand TEXT,
  last4 TEXT,
  exp_month INTEGER, exp_year INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS driver_payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  driver_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_codes(phone, purpose);
CREATE INDEX IF NOT EXISTS idx_subs_line ON subscriptions(line_id, status);
CREATE INDEX IF NOT EXISTS idx_subs_student ON subscriptions(student_id, status);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read);
`;

async function init() {
  const SQL = await initSqlJs();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    db = new SQL.Database(fs.readFileSync(DB_FILE));
  } else {
    db = new SQL.Database();
  }
  db.run('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // ترحيلات لقواعد البيانات القديمة (نضيف أعمدة إذا ناقصة)
  const MIGRATIONS = [
    "ALTER TABLE users ADD COLUMN rider_type TEXT NOT NULL DEFAULT 'student'",
    "ALTER TABLE users ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE lines ADD COLUMN audience TEXT NOT NULL DEFAULT 'all'",
    // التسديد التلقائي بالبطاقة
    'ALTER TABLE subscriptions ADD COLUMN auto_renew INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE subscriptions ADD COLUMN payment_method_id INTEGER',
    'ALTER TABLE subscriptions ADD COLUMN payer_id INTEGER',
    'ALTER TABLE subscriptions ADD COLUMN fail_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE subscriptions ADD COLUMN last_bill_attempt TEXT',
    'ALTER TABLE subscriptions ADD COLUMN renewed INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE subscriptions ADD COLUMN renewed_from INTEGER',
    'ALTER TABLE payments ADD COLUMN provider_ref TEXT',
    // الجلسات صارت تنخزن كبصمة sha256 (64 حرف) — نمسح الجلسات القديمة غير المشفرة
    'DELETE FROM sessions WHERE length(token) <> 64',
  ];
  for (const m of MIGRATIONS) { try { db.exec(m); } catch (e) { /* العمود موجود */ } }
  saveNow();
  return db;
}

function saveNow() {
  if (!db) return;
  const data = db.export();
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, Buffer.from(data));
  fs.renameSync(tmp, DB_FILE);
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; try { saveNow(); } catch (e) { console.error('save failed', e); } }, 300);
}

function all(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally { stmt.free(); }
}

function get(sql, params = []) {
  return all(sql, params)[0] || null;
}

function run(sql, params = []) {
  db.run(sql, params);
  const changes = db.getRowsModified();
  const id = get('SELECT last_insert_rowid() AS id').id;
  scheduleSave();
  return { id, changes };
}

function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    scheduleSave();
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { init, all, get, run, tx, saveNow, DB_FILE };
