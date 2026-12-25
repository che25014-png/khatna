// المسار — الباك إند الكامل (Express)
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const geo = require('./geo');
const { UNIVERSITIES, AREAS, PLAN_DAYS, PLAN_LABEL, COMMISSION_RATE, LEGAL } = require('./constants');
const push = require('./push');
const otp = require('./otp');
const gateway = require('./gateway');

const UPLOAD_DIR = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'uploads');
const TZ_OFFSET_MIN = Number(process.env.TZ_OFFSET_MIN || 180); // بغداد UTC+3
const IS_TEST = process.env.NODE_ENV === 'test';

// ───────────────────────── أدوات عامة ─────────────────────────
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const wrap = (fn) => (req, res, next) => { try { const r = fn(req, res, next); if (r && r.then) r.catch(next); } catch (e) { next(e); } };

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return `${salt}:${h}`;
}
function checkPassword(pw, stored) {
  const [salt, h] = String(stored).split(':');
  if (!salt || !h) return false;
  const h2 = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(h2, 'hex'));
}

// الجلسات: بقاعدة البيانات نخزن بصمة التوكن (sha256) مو التوكن نفسه،
// حتى لو أحد سرق ملف القاعدة ما يكدر يدخل بحسابات الناس
const sessionKey = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
function issueSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.run('INSERT INTO sessions (token,user_id) VALUES (?,?)', [sessionKey(token), userId]);
  return token;
}

// قفل الحساب بعد محاولات دخول غلط كثيرة (ضد تخمين الرمز حتى لو المهاجم يبدل IP)
const LOGIN_MAX_FAILS = 10, LOGIN_WINDOW_MS = 15 * 60000;
const loginFails = new Map();
function loginLocked(phone) {
  if (process.env.DISABLE_RATE_LIMIT === '1') return false;
  const f = loginFails.get(phone);
  return !!(f && f.until > Date.now());
}
function loginFailed(phone) {
  const now = Date.now();
  const f = loginFails.get(phone) || { n: 0, first: now, until: 0 };
  if (now - f.first > LOGIN_WINDOW_MS) { f.n = 0; f.first = now; }
  f.n++;
  if (f.n >= LOGIN_MAX_FAILS) f.until = now + LOGIN_WINDOW_MS;
  loginFails.set(phone, f);
}

// إحداثيات صحيحة بس (غيرها يصير null)
const latOf = (v) => { const n = num(v); return isNum(n) && Math.abs(n) <= 90 ? n : null; };
const lngOf = (v) => { const n = num(v); return isNum(n) && Math.abs(n) <= 180 ? n : null; };

// الوقت المحلي (بغداد). بالاختبارات نكدر نثبت الوقت بهيدر x-test-now
function localNow(req) {
  let ms = Date.now();
  if (IS_TEST && req && req.headers['x-test-now']) ms = Date.parse(req.headers['x-test-now']);
  return new Date(ms + TZ_OFFSET_MIN * 60000); // نستخدم دوال UTC عليه
}
const ymd = (d) => d.toISOString().slice(0, 10);
const todayStr = (req) => ymd(localNow(req));
const hhmm = (req) => localNow(req).toISOString().slice(11, 16);
const nowMin = (req) => { const d = localNow(req); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
function addDays(dateStr, n) { const d = new Date(dateStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return ymd(d); }
function dayOfWeek(dateStr) { return new Date(dateStr + 'T00:00:00Z').getUTCDay(); }
function isoWeek(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const wk = 1 + Math.round(((d - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(wk).padStart(2, '0')}`;
}
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const num = (v) => (v === '' || v == null ? null : Number(v));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const cleanStr = (s, max = 200) => String(s ?? '').trim().slice(0, max);
const normPhone = (p) => String(p || '').replace(/[\s-]/g, '').replace(/^\+964/, '0').replace(/^964/, '0');
const randCode = (n = 6) => { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < n; i++) s += c[crypto.randomInt(c.length)]; return s; };

// المستمعين المباشرين (SSE) لكل مستخدم
const listeners = new Map();
function notify(userId, title, body = '', kind = 'info') {
  const { id } = db.run('INSERT INTO notifications (user_id,title,body,kind) VALUES (?,?,?,?)', [userId, title, body, kind]);
  const msg = { id, title, body, kind, created_at: new Date().toISOString().slice(0, 19).replace('T', ' ') };
  const ls = listeners.get(userId);
  if (ls) for (const r of ls) { try { r.write(`event: notification\ndata: ${JSON.stringify(msg)}\n\n`); } catch (e) { /* انقطع */ } }
  push.send(db, userId, title, body, kind);
}
function notifyParents(studentId, title, body, kind) {
  db.all('SELECT parent_id FROM parent_links WHERE student_id=?', [studentId]).forEach((p) => notify(p.parent_id, title, body, kind));
}
function notifyAdmins(title, body, kind) {
  db.all("SELECT id FROM users WHERE role='admin'").forEach((a) => notify(a.id, title, body, kind));
}

function saveImage(dataUrl, name) {
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) fail(400, 'الصورة غير صالحة');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 3 * 1024 * 1024) fail(400, 'حجم الصورة كبير (الحد 3 ميگا)');
  const ext = m[1] === 'jpg' ? 'jpeg' : m[1];
  // نتأكد إنها صورة فعلاً من أول بايتات الملف (مو بس من الاسم)
  const magic = {
    png: buf.length > 8 && buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG',
    jpeg: buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
    webp: buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP',
  };
  if (!magic[ext]) fail(400, 'الصورة غير صالحة');
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const file = `${name}.${ext}`;
  // نمسح أي نسخة قديمة بامتداد ثاني
  for (const e of ['png', 'jpeg', 'webp', 'svg']) { const f = path.join(UPLOAD_DIR, `${name}.${e}`); if (fs.existsSync(f) && e !== ext) fs.unlinkSync(f); }
  fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
  return file;
}

// ───────────────────────── منطق الأعمال ─────────────────────────
const commissionOf = (price) => Math.round(price * COMMISSION_RATE);

function priceFor(line, plan) {
  return { monthly: line.price_monthly, weekly: line.price_weekly, daily: line.price_daily }[plan] ?? null;
}

// قيمة يوم واحد من الخط — نستخدمها للخصم والتعويض
function dayValue(line, plan) {
  if (plan === 'daily' && line.price_daily) return line.price_daily;
  if (plan === 'weekly' && line.price_weekly) return Math.round(line.price_weekly / 5);
  if (plan === 'monthly' && line.price_monthly) return Math.round(line.price_monthly / 22);
  return line.price_daily || Math.round((line.price_weekly || 0) / 5) || Math.round((line.price_monthly || 0) / 22);
}
function tripCredit(line, plan) {
  const v = dayValue(line, plan);
  return line.return_time ? Math.round(v / 2) : v;
}

function seatsTakenOn(lineId, date, excludeSubId = 0) {
  return db.get(
    "SELECT COUNT(*) AS c FROM subscriptions WHERE line_id=? AND status='active' AND start_date<=? AND end_date>=? AND id<>?",
    [lineId, date, date, excludeSubId]
  ).c;
}
function maxSeatsTaken(lineId, start, end, excludeSubId = 0) {
  let max = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) max = Math.max(max, seatsTakenOn(lineId, d, excludeSubId));
  return max;
}
function seatsLeft(line, date) { return Math.max(0, line.seats - seatsTakenOn(line.id, date)); }

function lineRunsOn(line, date) {
  if (db.get('SELECT 1 AS x FROM holidays WHERE date=?', [date])) return false;
  return String(line.days).split(',').map(Number).includes(dayOfWeek(date));
}

const AUDIENCE_LABEL = { all: 'الكل', students: 'طلاب فقط', staff: 'تدريسيين فقط' };
function audienceOk(audience, riderType) {
  if (!audience || audience === 'all') return true;
  return audience === 'students' ? riderType !== 'staff' : riderType === 'staff';
}
function genderOk(policy, gender) {
  if (policy === 'mixed') return true;
  return policy === gender;
}

function driverPublic(driverId) {
  const u = db.get('SELECT id,name,phone,gender FROM users WHERE id=?', [driverId]);
  const d = db.get('SELECT * FROM drivers WHERE user_id=?', [driverId]);
  if (!u || !d) return null;
  return {
    id: u.id, name: u.name, gender: u.gender,
    verified: d.status === 'approved',
    rating: d.rating_count ? Math.round((d.rating_sum / d.rating_count) * 10) / 10 : null,
    rating_count: d.rating_count,
    missed_count: d.missed_count,
    car_model: d.car_model, car_color: d.car_color, plate: d.plate,
    face_photo: d.face_photo ? `/api/files/face/${u.id}` : null,
    car_photo: d.car_photo ? `/api/files/car/${u.id}` : null,
  };
}

function expireSubs(req) {
  const t = todayStr(req);
  db.run("UPDATE subscriptions SET status='ended' WHERE status IN ('active','pending','waitlist') AND end_date < ?", [t]);
}

function lineView(line, req, extra = {}) {
  const t = todayStr(req);
  return {
    ...line,
    seats_left: seatsLeft(line, t),
    plans: ['monthly', 'weekly', 'daily'].filter((p) => priceFor(line, p)).map((p) => ({ plan: p, label: PLAN_LABEL[p], price: priceFor(line, p) })),
    driver: driverPublic(line.driver_id),
    ...extra,
  };
}

// المطابقة الذكية (السمارت ماتج): نحسب نقاط لكل خط حسب قربه، وقته، سعره، تقييمه، والمقاعد
function smartMatch({ lat, lng, university, time, plan, gender, riderType, date }, req) {
  const lines = db.all(
    "SELECT l.* FROM lines l JOIN drivers d ON d.user_id=l.driver_id JOIN users du ON du.id=l.driver_id WHERE l.active=1 AND d.status='approved' AND du.blocked=0"
  );
  const me = { lat, lng };
  const wantMin = geo.timeToMin(time);
  const results = [];
  for (const line of lines) {
    if (university && line.university !== university) continue;
    if (gender && !genderOk(line.gender_policy, gender)) continue;
    if (!audienceOk(line.audience, riderType)) continue;
    if (plan && !priceFor(line, plan)) continue;
    const usePlan = plan || ['monthly', 'weekly', 'daily'].find((p) => priceFor(line, p));
    const price = priceFor(line, usePlan);
    // سعر مكافئ شهري حتى نقارن الخطوط حتى لو أنواع اشتراكها مختلفة
    const monthlyEq = usePlan === 'monthly' ? price : usePlan === 'weekly' ? Math.round(price * 4.3) : price * 22;
    const start = { lat: line.start_lat, lng: line.start_lng };
    const uni = { lat: line.uni_lat, lng: line.uni_lng };
    const hasLoc = isNum(lat) && isNum(lng);
    const fromStart = hasLoc ? geo.distanceKm(me, start) : null;
    const fromRoute = hasLoc ? geo.distanceToSegmentKm(me, start, uni) : null;
    const pickupKm = hasLoc ? Math.min(fromStart, fromRoute) : null;
    if (hasLoc && pickupKm > 8) continue; // بعيد جداً
    const timeDiff = wantMin != null ? Math.abs(geo.timeToMin(line.depart_time) - wantMin) : 0;
    const left = seatsLeft(line, date);
    const dp = driverPublic(line.driver_id);
    // النقاط من 100: القرب 40، الوقت 20، التقييم 15، السعر 10 (ينضاف تحت)، الالتزام 15
    let score = 0;
    const reasons = [];
    score += pickupKm != null ? Math.max(0, 40 - pickupKm * 8) : 25;
    if (pickupKm != null && pickupKm <= 1) reasons.push('يمر قريب منك');
    score += wantMin != null ? Math.max(0, 20 - timeDiff / 3) : 15;
    if (wantMin != null && timeDiff <= 15) reasons.push('نفس وقت دوامك');
    score += dp.rating ? Math.max(0, (dp.rating - 2) * 5) : 8;
    if (dp.rating >= 4.5) reasons.push('تقييم عالي');
    score += 15;
    score -= Math.min(15, dp.missed_count * 3);
    if (left === 0) score -= 40; else if (left <= 1) reasons.push('باقي مقعد واحد');
    results.push({
      ...lineView(line, req),
      seats_left: left,
      price, plan: usePlan, plan_label: PLAN_LABEL[usePlan], monthly_eq: monthlyEq,
      pickup_km: pickupKm != null ? Math.round(pickupKm * 10) / 10 : null,
      time_diff_min: timeDiff,
      score: Math.round(Math.max(0, Math.min(100, score))),
      reasons,
    });
  }
  // نضيف نقاط السعر نسبياً (الأرخص ياخذ أكثر)
  const prices = results.map((r) => r.monthly_eq).filter(Boolean);
  if (prices.length) {
    const min = Math.min(...prices), max = Math.max(...prices);
    results.forEach((r) => {
      r.score = Math.round(Math.max(0, Math.min(100, r.score + (max > min ? 10 * (1 - (r.monthly_eq - min) / (max - min)) : 10))));
      if (r.monthly_eq === min && prices.length > 1) r.reasons.push('الأرخص');
    });
  }
  const available = results.filter((r) => r.seats_left > 0);
  const byScore = [...results].sort((a, b) => b.score - a.score);
  return {
    best: byScore,
    nearest: hasLocList(results) ? [...available].sort((a, b) => a.pickup_km - b.pickup_km) : [],
    cheapest: [...available].sort((a, b) => a.monthly_eq - b.monthly_eq),
    available: [...available].sort((a, b) => b.score - a.score),
    total: results.length,
  };
}
const hasLocList = (rs) => rs.length && rs[0].pickup_km != null;

function creditStudent(studentId, amount, reason, ref) {
  if (amount <= 0) return;
  db.run('UPDATE users SET wallet = wallet + ? WHERE id=?', [amount, studentId]);
  db.run('INSERT INTO wallet_tx (user_id,amount,reason,ref) VALUES (?,?,?,?)', [studentId, amount, reason, ref]);
}

// فلوس السايق: الطلاب يدفعون بالبطاقة للمسار. حصته = المبلغ كامل (بطاقة + رصيد تعويض) ناقص 5%،
// وينخصم منها تعويض الرحلات اللي فاتته (هذا التعويض يروح للخط البديل).
function driverMoney(driverId) {
  const p = db.get(`SELECT COALESCE(SUM(p.amount),0) AS card, COALESCE(SUM(p.amount + p.wallet_used - p.commission),0) AS net
    FROM payments p JOIN subscriptions s ON s.id=p.subscription_id JOIN lines l ON l.id=s.line_id WHERE l.driver_id=? AND p.method<>'cash'`, [driverId]);
  const deductions = db.get("SELECT COALESCE(SUM(m.credit),0) AS c FROM missed_reports m JOIN lines l ON l.id=m.line_id WHERE l.driver_id=? AND m.status='approved'", [driverId]).c;
  const paidOut = db.get('SELECT COALESCE(SUM(amount),0) AS c FROM driver_payouts WHERE driver_id=?', [driverId]).c;
  return { card_total: p.card, card_net: p.net, deductions, paid_out: paidOut, payout_due: p.net - deductions - paidOut };
}

function activeSubsOn(lineId, date) {
  return db.all(
    "SELECT s.*, u.name AS student_name, u.phone AS student_phone, u.live_lat, u.live_lng, u.live_at, u.home_lat, u.home_lng FROM subscriptions s JOIN users u ON u.id=s.student_id WHERE s.line_id=? AND s.status='active' AND s.start_date<=? AND s.end_date>=? ORDER BY s.id",
    [lineId, date, date]
  );
}

function attendanceOf(lineId, studentId, date, direction) {
  return db.get('SELECT * FROM attendance WHERE line_id=? AND student_id=? AND date=? AND direction=?', [lineId, studentId, date, direction]);
}
function setAttendance(trip, lineId, studentId, date, direction, status) {
  const ex = attendanceOf(lineId, studentId, date, direction);
  if (ex) db.run('UPDATE attendance SET status=?, trip_id=COALESCE(?,trip_id), at=datetime(\'now\') WHERE id=?', [status, trip ? trip.id : null, ex.id]);
  else db.run('INSERT INTO attendance (trip_id,line_id,student_id,date,direction,status) VALUES (?,?,?,?,?,?)', [trip ? trip.id : null, lineId, studentId, date, direction, status]);
}

function getTrip(lineId, date, direction) {
  return db.get('SELECT * FROM trips WHERE line_id=? AND date=? AND direction=?', [lineId, date, direction]);
}
function ensureTrip(lineId, date, direction) {
  let t = getTrip(lineId, date, direction);
  if (!t) { db.run('INSERT INTO trips (line_id,date,direction) VALUES (?,?,?)', [lineId, date, direction]); t = getTrip(lineId, date, direction); }
  return t;
}

// موقع السايق ينحسب بس إذا جديد (حتى ما نبين موقع قديم من رحلة سابقة)
const DRIVER_LIVE_MS = 30 * 60000;
const isFresh = (at, ms) => !!at && (Date.now() - Date.parse(String(at).replace(' ', 'T') + 'Z')) < ms;
function stopPoint(s, req) {
  const fresh = isFresh(s.live_at, 15 * 60000);
  if (fresh && s.live_lat != null) return { lat: s.live_lat, lng: s.live_lng, src: 'live' };
  if (s.pickup_lat != null) return { lat: s.pickup_lat, lng: s.pickup_lng, src: 'pickup' };
  if (s.home_lat != null) return { lat: s.home_lat, lng: s.home_lng, src: 'home' };
  return null;
}

// أقصر طريق لرحلة اليوم
function buildRoute(line, date, direction, req) {
  const driver = db.get('SELECT live_lat, live_lng, live_at FROM users WHERE id=?', [line.driver_id]);
  const uni = { lat: line.uni_lat, lng: line.uni_lng, label: line.university };
  const lineStart = { lat: line.start_lat, lng: line.start_lng, label: line.area };
  const subs = activeSubsOn(line.id, date).filter((s) => {
    const a = attendanceOf(line.id, s.student_id, date, direction);
    return !a || !['absent', 'arrived', 'no_show'].includes(a.status);
  });
  const stops = subs.map((s) => {
    const p = stopPoint(s, req);
    return p ? { ...p, student_id: s.student_id, name: s.student_name, phone: s.student_phone, subscription_id: s.id,
      picked: (attendanceOf(line.id, s.student_id, date, direction) || {}).status === 'picked' } : null;
  }).filter(Boolean);
  const pending = stops.filter((s) => !s.picked);
  const driverLoc = driver && driver.live_lat != null && isFresh(driver.live_at, DRIVER_LIVE_MS) ? { lat: driver.live_lat, lng: driver.live_lng, label: 'السايق' } : null;
  let start, end;
  if (direction === 'go') { start = driverLoc || lineStart; end = uni; }
  else { start = driverLoc || uni; end = null; }
  const r = geo.optimizeRoute(start, pending, end);
  let cum = 0, prev = start;
  const ordered = r.order.map((s, i) => { cum += geo.distanceKm(prev, s); prev = s; return { ...s, seq: i + 1, eta_min: geo.etaMinutes(cum), km_from_start: Math.round(cum * 10) / 10 }; });
  const totalKm = Math.round(r.distanceKm * 10) / 10;
  return { start, end, stops: ordered, picked: stops.filter((s) => s.picked), total_km: totalKm, total_eta_min: geo.etaMinutes(r.distanceKm) };
}

// ── التنبيهات حسب موقع السايق: قريب منك / وصل عندك / وصل الجامعة / وصل البيت ──
const NEAR_KM = 1.0, AT_KM = 0.15, UNI_KM = 0.3;
function alertOnce(tripId, studentId, kind) {
  if (db.get('SELECT 1 AS x FROM trip_alerts WHERE trip_id=? AND student_id=? AND kind=?', [tripId, studentId, kind])) return false;
  db.run('INSERT INTO trip_alerts (trip_id,student_id,kind) VALUES (?,?,?)', [tripId, studentId, kind]);
  return true;
}
function checkProximity(driverId, pos, req) {
  const t = todayStr(req);
  const fired = [];
  const trips = db.all("SELECT tr.* FROM trips tr JOIN lines l ON l.id=tr.line_id WHERE l.driver_id=? AND tr.date=? AND tr.status='started'", [driverId, t]);
  for (const trip of trips) {
    const line = db.get('SELECT * FROM lines WHERE id=?', [trip.line_id]);
    const subs = activeSubsOn(line.id, t);
    for (const s of subs) {
      const a = attendanceOf(line.id, s.student_id, t, trip.direction);
      const st = a ? a.status : null;
      if (st === 'absent' || st === 'arrived' || st === 'no_show') continue;
      const p = stopPoint(s, req);
      if (!p) continue;
      const km = geo.distanceKm(pos, p);
      if (trip.direction === 'go') {
        if (st === 'picked') continue;
        if (km <= AT_KM) {
          if (alertOnce(trip.id, s.student_id, 'at')) {
            notify(s.student_id, 'الخط وصل عندك 🚐 اطلع هسه', line.title, `at:${s.id}`);
            notifyParents(s.student_id, `الخط وصل عند ${s.student_name}`, line.title, `at:${s.id}`);
            fired.push({ kind: 'at', student_id: s.student_id });
          }
        } else if (km <= NEAR_KM && alertOnce(trip.id, s.student_id, 'near')) {
          const eta = geo.etaMinutes(km);
          notify(s.student_id, `الخط قريب منك — يوصل خلال ${eta} ${eta === 1 ? 'دقيقة' : 'دقايق'}`, 'جهّز نفسك واطلع لنقطة الصعود', `near:${s.id}`);
          fired.push({ kind: 'near', student_id: s.student_id });
        }
      } else if (st === 'picked' && km <= AT_KM && alertOnce(trip.id, s.student_id, 'home')) {
        setAttendance(trip, line.id, s.student_id, t, 'return', 'arrived');
        notify(s.student_id, 'وصلت البيت ✅ الحمد لله على السلامة', line.title, 'arrived');
        notifyParents(s.student_id, `${s.student_name} وصل/ت البيت ✅`, `${line.title} — ${hhmm(req)}`, 'arrived');
        fired.push({ kind: 'home', student_id: s.student_id });
      }
    }
    if (trip.direction === 'go' && geo.distanceKm(pos, { lat: line.uni_lat, lng: line.uni_lng }) <= UNI_KM && alertOnce(trip.id, 0, 'uni')) {
      for (const s of subs) {
        const a = attendanceOf(line.id, s.student_id, t, 'go');
        if (!a || a.status !== 'picked') continue;
        setAttendance(trip, line.id, s.student_id, t, 'go', 'arrived');
        notify(s.student_id, `وصلنا ${line.university} 🎓`, 'قيّم السايق إذا تحب', `rate:${line.id}`);
        notifyParents(s.student_id, `${s.student_name} وصل/ت ${line.university} ✅`, `${line.title} — ${hhmm(req)}`, 'arrived');
      }
      notify(driverId, 'وصلت الجامعة 🎓', 'انهي الرحلة من التطبيق', `trip:${trip.id}`);
      fired.push({ kind: 'uni' });
    }
  }
  return fired;
}

// ── التسديد التلقائي بالبطاقة ──
const fmtIqd = (n) => `${Number(n).toLocaleString('en')} د.ع`;
const cardLabel = (m) => (m ? `${m.brand === 'visa' ? 'فيزا' : 'ماستر'} •••• ${m.last4}` : '');
function payerMethod(s) {
  if (!s.payment_method_id) return null;
  return db.get('SELECT * FROM payment_methods WHERE id=? AND active=1', [s.payment_method_id]);
}
function stopAutopay(s, reason) {
  db.run('UPDATE subscriptions SET auto_renew=0 WHERE id=?', [s.id]);
  notify(s.student_id, 'توقف التسديد التلقائي', reason, `sub:${s.id}`);
  if (s.payer_id && s.payer_id !== s.student_id) notify(s.payer_id, 'توقف التسديد التلقائي', reason, 'pay');
}
// يسحب مبلغ اشتراك من البطاقة (بعد خصم رصيد التعويض). يرجع { ok, amount, wallet_used, error }
const charging = new Set(); // يمنع السحب مرتين لنفس الاشتراك بنفس اللحظة
async function chargeSubscription(s, line, reason) {
  if (charging.has(s.id)) return { ok: false, error: 'الدفع جاري هسه' };
  charging.add(s.id);
  try { return await chargeOnce(s, line, reason); } finally { charging.delete(s.id); }
}
async function chargeOnce(s, line, reason) {
  const method = payerMethod(s);
  if (!method) return { ok: false, error: 'ماكو بطاقة مربوطة' };
  const student = db.get('SELECT wallet, name FROM users WHERE id=?', [s.student_id]);
  const walletUsed = Math.min(student.wallet, s.price);
  const amount = s.price - walletUsed;
  let ref = null;
  if (amount > 0) {
    const r = await gateway.charge(method, amount, `sub-${s.id}-${Date.now()}`);
    if (!r.ok) return { ok: false, error: r.error, method };
    ref = r.ref;
  }
  db.tx(() => {
    if (walletUsed > 0) {
      db.run('UPDATE users SET wallet = wallet - ? WHERE id=?', [walletUsed, s.student_id]);
      db.run('INSERT INTO wallet_tx (user_id,amount,reason,ref) VALUES (?,?,?,?)', [s.student_id, -walletUsed, 'خصم من رصيد التعويض على الاشتراك', `sub:${s.id}`]);
    }
    db.run('INSERT INTO payments (subscription_id,amount,commission,wallet_used,method,provider_ref) VALUES (?,?,?,?,?,?)',
      [s.id, amount, s.commission, walletUsed, amount > 0 ? 'card' : 'wallet', ref]);
    db.run('UPDATE subscriptions SET paid=1, fail_count=0 WHERE id=?', [s.id]);
  });
  const what = `${line.title} — ${PLAN_LABEL[s.plan]} من ${s.start_date}${s.end_date !== s.start_date ? ` لحد ${s.end_date}` : ''}`;
  const body = `${amount ? `انسحب ${fmtIqd(amount)} من ${cardLabel(method)}` : 'انسدد من رصيد التعويض'}${walletUsed && amount ? ` (+ ${fmtIqd(walletUsed)} من رصيدك)` : ''} — ${what}`;
  const altNote = s.is_alternate && walletUsed ? ` — تعويض خطك (${fmtIqd(walletUsed)}) راح للخط البديل` : '';
  notify(s.student_id, s.is_alternate ? 'انحجز الخط البديل لليوم ✅' : reason === 'renew' ? 'تجدد اشتراكك تلقائياً ✅' : 'انسدد اشتراكك بالبطاقة ✅', body + altNote, 'pay');
  if (s.payer_id && s.payer_id !== s.student_id) notify(s.payer_id, `انسدد اشتراك ${student.name} ✅`, body, 'pay');
  notify(line.driver_id, `${student.name} سدد بالبطاقة`, `${what} — المبلغ يوصلك من المسار بعد خصم 5%`, 'pay');
  return { ok: true, amount, wallet_used: walletUsed, method };
}
function nextRunDay(line, fromDate, maxDays = 8) {
  for (let i = 0; i < maxDays; i++) { const d = addDays(fromDate, i); if (lineRunsOn(line, d)) return d; }
  return null;
}
let billingBusy = false;
// يشتغل كل شوية: يسدد الاشتراكات الجديدة اللي بيها تسديد تلقائي، ويجدد اللي تنتهي اليوم
async function runBilling(req) {
  if (billingBusy) return { skipped: true };
  billingBusy = true;
  const t = todayStr(req);
  const out = { charged: 0, renewed: 0, failed: 0, stopped: 0 };
  try {
    // 1) تسديد أول دفعة
    for (const s of db.all("SELECT * FROM subscriptions WHERE status='active' AND paid=0 AND end_date>=? AND payment_method_id IS NOT NULL AND (last_bill_attempt IS NULL OR last_bill_attempt < ?)", [t, t])) {
      const line = db.get('SELECT * FROM lines WHERE id=?', [s.line_id]);
      db.run('UPDATE subscriptions SET last_bill_attempt=? WHERE id=?', [t, s.id]);
      const r = await chargeSubscription(s, line, 'first');
      if (r.ok) { out.charged++; continue; }
      out.failed++;
      const fails = s.fail_count + 1;
      db.run('UPDATE subscriptions SET fail_count=? WHERE id=?', [fails, s.id]);
      if (fails >= 3) { cancelUnpaid(s, line, r.error); out.stopped++; }
      else failNotice(s, line, r.error);
    }
    // 2) التجديد: الاشتراك ينتهي اليوم (أو انتهى قريب والسيرفر كان طافي)
    const due = db.all("SELECT * FROM subscriptions WHERE status IN ('active','ended') AND auto_renew=1 AND renewed=0 AND end_date<=? AND end_date>=? AND (last_bill_attempt IS NULL OR last_bill_attempt < ?)", [t, addDays(t, -3), t]);
    for (const s of due) {
      db.run('UPDATE subscriptions SET last_bill_attempt=? WHERE id=?', [t, s.id]);
      const line = db.get('SELECT * FROM lines WHERE id=?', [s.line_id]);
      if (!line || !line.active) { stopAutopay(s, 'الخط تسكّر — دوّر على خط ثاني'); out.stopped++; continue; }
      const price = priceFor(line, s.plan);
      if (!price) { stopAutopay(s, `السايق شال الاشتراك ${PLAN_LABEL[s.plan]} من هذا الخط`); out.stopped++; continue; }
      let start = addDays(s.end_date, 1);
      if (start < t) start = t;
      if (s.plan === 'daily') start = nextRunDay(line, start);
      if (!start) { stopAutopay(s, 'الخط ما عنده أيام دوام قريبة'); out.stopped++; continue; }
      const end = addDays(start, PLAN_DAYS[s.plan] - 1);
      if (maxSeatsTaken(line.id, start, end) >= line.seats) { stopAutopay(s, 'الخط ممتلئ للفترة الجاية'); out.stopped++; continue; }
      const { id } = db.run(
        `INSERT INTO subscriptions (line_id,student_id,plan,price,commission,start_date,end_date,pickup_lat,pickup_lng,status,is_alternate,auto_renew,payment_method_id,payer_id,renewed_from)
         VALUES (?,?,?,?,?,?,?,?,?,'active',0,1,?,?,?)`,
        [line.id, s.student_id, s.plan, price, commissionOf(price), start, end, s.pickup_lat, s.pickup_lng, s.payment_method_id, s.payer_id, s.id]
      );
      const ns = db.get('SELECT * FROM subscriptions WHERE id=?', [id]);
      const r = await chargeSubscription(ns, line, 'renew');
      if (r.ok) { db.run('UPDATE subscriptions SET renewed=1 WHERE id=?', [s.id]); out.renewed++; }
      else {
        db.run('DELETE FROM subscriptions WHERE id=?', [id]); // ما انسحب → ما ننشئ الفترة الجاية
        const fails = s.fail_count + 1;
        db.run('UPDATE subscriptions SET fail_count=? WHERE id=?', [fails, s.id]);
        out.failed++;
        if (fails >= 3) { stopAutopay(s, `البطاقة انرفضت 3 مرات (${r.error}). حدّث البطاقة وفعّله مرة ثانية`); out.stopped++; }
        else failNotice(s, line, r.error, true);
      }
    }
  } finally { billingBusy = false; }
  return out;
}
// الدفع بالبطاقة فقط: اشتراك ما انسدد بعد 3 محاولات ينلغي ويفرغ مقعده
function cancelUnpaid(s, line, error) {
  db.run("UPDATE subscriptions SET status='cancelled', auto_renew=0 WHERE id=?", [s.id]);
  const msg = `${line.title}: البطاقة انرفضت 3 مرات (${error}). انلغى الاشتراك — ضيف بطاقة ثانية واشترك من جديد.`;
  notify(s.student_id, 'انلغى اشتراكك لأن الدفع ما تم', msg, `sub:${s.id}`);
  if (s.payer_id && s.payer_id !== s.student_id) notify(s.payer_id, 'انلغى الاشتراك لأن الدفع ما تم', msg, 'pay');
  notify(line.driver_id, 'مقعد صار فارغ', `اشتراك انلغى لأن الدفع ما تم — ${line.title}`, 'sub');
}
function failNotice(s, line, error, renewal) {
  const msg = `${line.title}: ${error}. راح نحاول مرة ثانية باچر — تأكد من رصيد البطاقة أو بدّلها.`;
  notify(s.student_id, renewal ? 'ما گدرنا نجدد اشتراكك' : 'ما گدرنا نسحب من البطاقة', msg, `sub:${s.id}`);
  if (s.payer_id && s.payer_id !== s.student_id) notify(s.payer_id, 'ما گدرنا نسحب من البطاقة', msg, 'pay');
}

// تحديد عدد الطلبات (ضد التخمين والإزعاج)
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  return (req, res, next) => {
    if (process.env.DISABLE_RATE_LIMIT === '1') return next();
    const id = `${key}:${req.ip || (req.headers && req.headers['x-forwarded-for']) || 'local'}`;
    const now = Date.now();
    const b = buckets.get(id) || { n: 0, reset: now + windowMs };
    if (now > b.reset) { b.n = 0; b.reset = now + windowMs; }
    b.n++; buckets.set(id, b);
    if (b.n > max) return next(new HttpError(429, 'طلبات كثيرة — انتظر شوية وحاول مرة ثانية'));
    next();
  };
}
// تنظيف دوري حتى الذاكرة ما تتعبى
{
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k);
    for (const [k, f] of loginFails) if (now - f.first > LOGIN_WINDOW_MS && f.until < now) loginFails.delete(k);
  }, 10 * 60000);
  if (sweep.unref) sweep.unref();
}

// سياسة أمان المحتوى (CSP): المتصفح ما يشغل أي سكربت غير ملفاتنا (ضد XSS)
const CSP = process.env.CSP || [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://router.project-osrm.org",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
// المسارات اللي تحتاج صور كبيرة (وثائق السايق) — الباقي حده صغير ضد إغراق السيرفر
const BIG_BODY_PATHS = new Set(['/api/auth/register', '/api/driver/docs']);

// ───────────────────────── التطبيق ─────────────────────────
function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', Number(process.env.TRUST_PROXY || 1)); // ورا nginx/Cloudflare
  const keepRaw = (req, res, buf) => { if (req.originalUrl === '/api/payments/webhook') req.rawBody = buf.toString('utf8'); };
  const bigJson = express.json({ limit: '12mb' });
  const smallJson = express.json({ limit: '256kb', verify: keepRaw });
  app.use((req, res, next) => (BIG_BODY_PATHS.has(req.path) ? bigJson : smallJson)(req, res, next));
  // CORS لتطبيق الموبايل (المحتوى داخل التطبيق والـ API على السيرفر)
  const corsOrigins = (process.env.CORS_ORIGINS || 'capacitor://localhost,https://localhost,http://localhost,ionic://localhost').split(',').map((x) => x.trim()).filter(Boolean);
  app.use('/api', (req, res, next) => {
    const origin = req.headers && req.headers.origin;
    if (origin && corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    if (req.method === 'OPTIONS') return res.status(204).send('');
    next();
  });
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (req.path && req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    if (req.headers && req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));
  // مكتبة الخريطة من السيرفر نفسه (أسرع وتشتغل حتى لو CDN محجوب)
  try { app.use('/vendor/leaflet', express.static(path.join(path.dirname(require.resolve('leaflet/package.json')), 'dist'), { maxAge: '7d' })); } catch (e) { /* نسخة المتصفح */ }

  // تحقق الدخول
  const auth = (...roles) => (req, res, next) => {
    const h = req.headers.authorization || '';
    let token = h.startsWith('Bearer ') ? h.slice(7) : null;
    // الصور تنفتح بـ <img> فنقبل التوكن بالرابط لهذا المسار بس
    if (!token && req.method === 'GET' && (req.originalUrl.startsWith('/api/files/') || req.originalUrl.startsWith('/api/stream')) && req.query.t) token = String(req.query.t);
    if (!token) return next(new HttpError(401, 'سجّل دخول أولاً'));
    const key = sessionKey(token);
    const s = db.get("SELECT user_id, julianday('now') - julianday(created_at) AS age FROM sessions WHERE token=?", [key]);
    if (!s) return next(new HttpError(401, 'انتهت الجلسة، سجّل دخول مرة ثانية'));
    if (s.age > Number(process.env.SESSION_DAYS || 90)) { db.run('DELETE FROM sessions WHERE token=?', [key]); return next(new HttpError(401, 'انتهت الجلسة، سجّل دخول مرة ثانية')); }
    const u = db.get('SELECT * FROM users WHERE id=?', [s.user_id]);
    if (!u) return next(new HttpError(401, 'الحساب غير موجود'));
    if (u.blocked) return next(new HttpError(403, 'حسابك موقوف — راجع إدارة المسار'));
    if (roles.length && !roles.includes(u.role)) return next(new HttpError(403, 'ما عندك صلاحية'));
    req.user = u; req.token = token;
    expireSubs(req);
    next();
  };
  const approvedDriver = (req) => {
    const d = db.get('SELECT * FROM drivers WHERE user_id=?', [req.user.id]);
    if (!d || d.status !== 'approved') fail(403, 'حسابك بانتظار التوثيق من الإدارة');
    return d;
  };

  const meView = (u) => {
    const out = { id: u.id, role: u.role, rider_type: u.rider_type || 'student', name: u.name, phone: u.phone, gender: u.gender, university: u.university, area: u.area,
      home_lat: u.home_lat, home_lng: u.home_lng, wallet: u.wallet };
    if (u.role === 'student') {
      out.link_code = u.link_code;
      out.parents = db.all('SELECT u.id,u.name,u.phone FROM parent_links p JOIN users u ON u.id=p.parent_id WHERE p.student_id=?', [u.id]);
    }
    if (u.role === 'driver') {
      const d = db.get('SELECT * FROM drivers WHERE user_id=?', [u.id]);
      out.driver = { ...driverPublic(u.id), status: d.status, reject_reason: d.reject_reason, seats: d.seats,
        id_photo: d.id_photo ? `/api/files/id/${u.id}` : null };
    }
    if (u.role === 'parent') {
      out.children = db.all('SELECT u.id,u.name,u.phone,u.university FROM parent_links p JOIN users u ON u.id=p.student_id WHERE p.parent_id=?', [u.id]);
    }
    return out;
  };

  app.get('/api/meta', (req, res) => res.json({ universities: UNIVERSITIES, areas: AREAS, plans: PLAN_LABEL, audiences: AUDIENCE_LABEL, commission_rate: COMMISSION_RATE, today: todayStr(req), otp: otp.enabled(), require_otp: otp.required(), legal: LEGAL, support_email: process.env.SUPPORT_EMAIL || '', payments: gateway.enabled(), demo_accounts: process.env.NODE_ENV !== 'production' }));
  app.get('/api/health', (req, res) => { db.get('SELECT 1 AS x'); res.json({ ok: true, time: new Date().toISOString() }); });

  // ── الحسابات ──
  app.post('/api/auth/register', rateLimit('register', 15, 10 * 60000), wrap((req, res) => {
    const b = req.body || {};
    const role = b.role;
    if (!['student', 'driver', 'parent'].includes(role)) fail(400, 'نوع الحساب غير صحيح');
    const name = cleanStr(b.name, 80);
    const phone = normPhone(b.phone);
    if (name.length < 2) fail(400, 'اكتب الاسم');
    if (!/^07\d{9}$/.test(phone)) fail(400, 'رقم الهاتف لازم يبدي بـ 07 ويكون 11 رقم');
    if (String(b.password || '').length < 6) fail(400, 'الرمز لازم 6 أحرف أو أكثر');
    if (db.get('SELECT id FROM users WHERE phone=?', [phone])) fail(409, 'هذا الرقم مسجل من قبل');
    if (otp.required() && !otp.useTicket(String(b.otp_ticket || ''), phone)) fail(400, 'أكّد رقمك برمز التحقق أولاً');
    const gender = ['male', 'female'].includes(b.gender) ? b.gender : null;
    if (role !== 'parent' && !gender) fail(400, 'اختار الجنس');
    if (role === 'driver') {
      const d = b.driver || {};
      if (!d.id_photo || !d.face_photo || !d.car_photo) fail(400, 'لازم ترفع صورة الهوية، صورتك، وصورة السيارة');
      if (!cleanStr(d.car_model) || !cleanStr(d.plate)) fail(400, 'اكتب نوع السيارة ورقم اللوحة');
      const seats = Number(d.seats);
      if (!Number.isInteger(seats) || seats < 1 || seats > 30) fail(400, 'عدد المقاعد غير صحيح');
    }
    const result = db.tx(() => {
      const { id } = db.run(
        'INSERT INTO users (role,name,phone,pass_hash,gender,university,area,home_lat,home_lng,link_code,rider_type) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [role, name, phone, hashPassword(b.password), gender, cleanStr(b.university, 80) || null, cleanStr(b.area, 80) || null,
          latOf(b.home_lat), lngOf(b.home_lng), role === 'student' ? randCode() : null, role === 'student' && b.rider_type === 'staff' ? 'staff' : 'student']
      );
      if (role === 'driver') {
        const d = b.driver;
        const idp = saveImage(d.id_photo, `id_${id}`), face = saveImage(d.face_photo, `face_${id}`), car = saveImage(d.car_photo, `car_${id}`);
        db.run('INSERT INTO drivers (user_id,car_model,car_color,plate,seats,id_photo,face_photo,car_photo) VALUES (?,?,?,?,?,?,?,?)',
          [id, cleanStr(d.car_model, 60), cleanStr(d.car_color, 30), cleanStr(d.plate, 30), Number(d.seats), idp, face, car]);
        notifyAdmins('سايق جديد بانتظار التوثيق', `${name} — ${phone}`, 'verify');
      }
      const token = issueSession(id);
      return { id, token };
    });
    const u = db.get('SELECT * FROM users WHERE id=?', [result.id]);
    res.status(201).json({ token: result.token, user: meView(u) });
  }));

  app.post('/api/auth/login', rateLimit('login', 30, 5 * 60000), wrap((req, res) => {
    const phone = normPhone(req.body?.phone);
    if (loginLocked(phone)) fail(429, 'محاولات دخول غلط كثيرة — انتظر 15 دقيقة أو غيّر الرمز من "نسيت الرمز"');
    const u = db.get('SELECT * FROM users WHERE phone=?', [phone]);
    if (!u || !checkPassword(req.body?.password || '', u.pass_hash)) { loginFailed(phone); fail(401, 'الرقم أو الرمز غلط'); }
    loginFails.delete(phone);
    if (u.blocked) fail(403, 'حسابك موقوف — راجع إدارة المسار');
    const token = issueSession(u.id);
    res.json({ token, user: meView(u) });
  }));

  // ── رمز التحقق (OTP) ──
  const otpErr = (e) => { if (e.status) throw new HttpError(e.status, e.message); throw e; };
  app.post('/api/auth/otp/request', rateLimit('otp', 10, 10 * 60000), wrap(async (req, res) => {
    const phone = normPhone(req.body?.phone);
    const purpose = ['login', 'register', 'reset'].includes(req.body?.purpose) ? req.body.purpose : 'login';
    if (!/^07\d{9}$/.test(phone)) fail(400, 'رقم الهاتف لازم يبدي بـ 07 ويكون 11 رقم');
    const exists = !!db.get('SELECT id FROM users WHERE phone=?', [phone]);
    if (purpose === 'register' && exists) fail(409, 'هذا الرقم مسجل من قبل — سجّل دخول');
    if (purpose !== 'register' && !exists) fail(404, 'ماكو حساب بهذا الرقم — سجّل جديد');
    let r;
    try { r = await otp.request(db, phone, purpose); } catch (e) { if (e.status) throw new HttpError(e.status, e.message); console.error(e); throw new HttpError(502, 'ما گدرنا نرسل الرمز، حاول بعد شوية'); }
    res.json({ ok: true, channel: otp.provider() === 'greenapi' ? 'whatsapp' : otp.provider() === 'webhook' ? 'sms' : 'dev', ...r });
  }));
  app.post('/api/auth/otp/verify', rateLimit('otpv', 30, 10 * 60000), wrap((req, res) => {
    const phone = normPhone(req.body?.phone);
    const purpose = ['login', 'register'].includes(req.body?.purpose) ? req.body.purpose : 'login';
    try { otp.verify(db, phone, req.body?.code, purpose); } catch (e) { otpErr(e); }
    if (purpose === 'register') return res.json({ ok: true, otp_ticket: otp.issueTicket(phone) });
    const u = db.get('SELECT * FROM users WHERE phone=?', [phone]);
    if (!u) fail(404, 'ماكو حساب بهذا الرقم');
    if (u.blocked) fail(403, 'حسابك موقوف — راجع إدارة المسار');
    const token = issueSession(u.id);
    res.json({ token, user: meView(u) });
  }));
  app.post('/api/auth/reset', rateLimit('otpv', 30, 10 * 60000), wrap((req, res) => {
    const phone = normPhone(req.body?.phone);
    if (String(req.body?.new_password || '').length < 6) fail(400, 'الرمز لازم 6 أحرف أو أكثر');
    const u = db.get('SELECT * FROM users WHERE phone=?', [phone]);
    if (!u) fail(404, 'ماكو حساب بهذا الرقم');
    try { otp.verify(db, phone, req.body?.code, 'reset'); } catch (e) { otpErr(e); }
    db.run('UPDATE users SET pass_hash=? WHERE id=?', [hashPassword(req.body.new_password), u.id]);
    db.run('DELETE FROM sessions WHERE user_id=?', [u.id]);
    loginFails.delete(phone); // تأكد رقمه بالـ OTP، فنفتح قفل الدخول
    const token = issueSession(u.id);
    res.json({ token, user: meView(u) });
  }));

  // ── إشعارات مباشرة (Server-Sent Events) ──
  app.get('/api/stream', auth(), (req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write(`event: hello\ndata: {"unread":${db.get('SELECT COUNT(*) AS c FROM notifications WHERE user_id=? AND read=0', [req.user.id]).c}}\n\n`);
    const uid = req.user.id;
    if (!listeners.has(uid)) listeners.set(uid, new Set());
    listeners.get(uid).add(res);
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 25000);
    req.on('close', () => { clearInterval(ping); const s = listeners.get(uid); if (s) { s.delete(res); if (!s.size) listeners.delete(uid); } });
  });

  // ── أجهزة الموبايل (لإشعارات Push) ──
  app.post('/api/devices', auth(), wrap((req, res) => {
    const token = cleanStr(req.body?.token, 400);
    if (token.length < 20) fail(400, 'توكن غير صالح');
    db.run('INSERT OR REPLACE INTO devices (token,user_id,platform) VALUES (?,?,?)', [token, req.user.id, cleanStr(req.body?.platform, 20) || null]);
    res.json({ ok: true, push: push.enabled() });
  }));
  app.delete('/api/devices/:token', auth(), wrap((req, res) => { db.run('DELETE FROM devices WHERE token=? AND user_id=?', [req.params.token, req.user.id]); res.json({ ok: true }); }));

  app.post('/api/auth/logout', auth(), wrap((req, res) => { db.run('DELETE FROM sessions WHERE token=?', [sessionKey(req.token)]); res.json({ ok: true }); }));

  app.get('/api/me', auth(), wrap((req, res) => res.json(meView(req.user))));

  app.put('/api/me', auth(), wrap((req, res) => {
    const b = req.body || {};
    const u = req.user;
    const name = b.name != null ? cleanStr(b.name, 80) : u.name;
    if (name.length < 2) fail(400, 'اكتب الاسم');
    db.run('UPDATE users SET name=?, university=?, area=?, home_lat=?, home_lng=? WHERE id=?', [
      name,
      b.university !== undefined ? (cleanStr(b.university, 80) || null) : u.university,
      b.area !== undefined ? (cleanStr(b.area, 80) || null) : u.area,
      b.home_lat !== undefined ? latOf(b.home_lat) : u.home_lat,
      b.home_lng !== undefined ? lngOf(b.home_lng) : u.home_lng,
      u.id,
    ]);
    if (b.new_password) {
      if (String(b.new_password).length < 6) fail(400, 'الرمز لازم 6 أحرف أو أكثر');
      if (!checkPassword(b.old_password || '', u.pass_hash)) fail(400, 'الرمز القديم غلط');
      db.run('UPDATE users SET pass_hash=? WHERE id=?', [hashPassword(b.new_password), u.id]);
    }
    res.json(meView(db.get('SELECT * FROM users WHERE id=?', [u.id])));
  }));

  // حذف الحساب نهائياً (شرط Google Play و App Store)
  // نحذف البيانات الشخصية ونلغي الاشتراكات. سجلات الدفع تبقى بدون اسم أو رقم لأغراض المحاسبة.
  app.delete('/api/me', auth(), rateLimit('delete', 10, 10 * 60000), wrap((req, res) => {
    const u = req.user;
    if (u.role === 'admin') fail(400, 'حساب الإدارة ما ينحذف من هنا');
    if (!checkPassword(req.body?.password || '', u.pass_hash)) fail(400, 'الرمز غلط');
    const t = todayStr(req);
    db.tx(() => {
      // اشتراكاته كراكب
      for (const s of db.all("SELECT s.*, l.driver_id, l.title FROM subscriptions s JOIN lines l ON l.id=s.line_id WHERE s.student_id=? AND s.status IN ('active','pending','waitlist')", [u.id])) {
        db.run("UPDATE subscriptions SET status='cancelled', auto_renew=0 WHERE id=?", [s.id]);
        notify(s.driver_id, 'راكب حذف حسابه', s.title, 'sub');
      }
      // خطوطه كسايق
      if (u.role === 'driver') {
        for (const l of db.all('SELECT * FROM lines WHERE driver_id=? AND active=1', [u.id])) {
          db.run('UPDATE lines SET active=0 WHERE id=?', [l.id]);
          for (const s of db.all("SELECT * FROM subscriptions WHERE line_id=? AND status IN ('active','pending','waitlist')", [l.id])) {
            db.run("UPDATE subscriptions SET status='cancelled', auto_renew=0 WHERE id=?", [s.id]);
            notify(s.student_id, 'السايق سكّر الخط', `${l.title} — دوّر على خط بديل من صفحة البحث`, 'line_closed');
          }
        }
        const d = db.get('SELECT * FROM drivers WHERE user_id=?', [u.id]);
        for (const k of ['id_photo', 'face_photo', 'car_photo']) {
          if (d && d[k]) { try { const fp = path.join(UPLOAD_DIR, path.basename(d[k])); if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch (e) { /* ignore */ } }
        }
        db.run("UPDATE drivers SET id_photo=NULL, face_photo=NULL, car_photo=NULL, plate=NULL, status='rejected', reject_reason='حساب محذوف' WHERE user_id=?", [u.id]);
      }
      db.run('UPDATE payment_methods SET active=0, token=? WHERE user_id=?', ['deleted', u.id]);
      db.run("UPDATE line_requests SET status='closed' WHERE student_id=?", [u.id]);
      db.run('DELETE FROM parent_links WHERE parent_id=? OR student_id=?', [u.id, u.id]);
      db.run('DELETE FROM devices WHERE user_id=?', [u.id]);
      db.run('DELETE FROM notifications WHERE user_id=?', [u.id]);
      db.run('DELETE FROM otp_codes WHERE phone=?', [u.phone]);
      db.run('DELETE FROM sessions WHERE user_id=?', [u.id]);
      db.run(`UPDATE users SET name='حساب محذوف', phone=?, pass_hash=?, university=NULL, area=NULL, home_lat=NULL, home_lng=NULL,
        live_lat=NULL, live_lng=NULL, live_at=NULL, link_code=NULL, blocked=1 WHERE id=?`, [`deleted-${u.id}-${Date.now()}`, hashPassword(crypto.randomBytes(16).toString('hex')), u.id]);
    });
    res.json({ ok: true, deleted_at: t });
  }));

  // الصور — صورة الهوية للإدارة وصاحبها بس، صورة السايق والسيارة لأي مستخدم مسجل
  app.get('/api/files/:kind/:uid', auth(), wrap((req, res) => {
    const { kind } = req.params; const uid = Number(req.params.uid);
    if (!['id', 'face', 'car'].includes(kind)) fail(404, 'غير موجود');
    if (kind === 'id' && req.user.role !== 'admin' && req.user.id !== uid) fail(403, 'ما عندك صلاحية');
    const d = db.get('SELECT * FROM drivers WHERE user_id=?', [uid]);
    const file = d && d[`${kind}_photo`];
    if (!file) fail(404, 'غير موجود');
    const fp = path.join(UPLOAD_DIR, path.basename(file));
    if (!fs.existsSync(fp)) fail(404, 'غير موجود');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.sendFile(fp);
  }));

  // ── السايق ──
  app.post('/api/driver/docs', auth('driver'), wrap((req, res) => {
    const b = req.body || {};
    const d = db.get('SELECT * FROM drivers WHERE user_id=?', [req.user.id]);
    const upd = {};
    if (b.id_photo) upd.id_photo = saveImage(b.id_photo, `id_${req.user.id}`);
    if (b.face_photo) upd.face_photo = saveImage(b.face_photo, `face_${req.user.id}`);
    if (b.car_photo) upd.car_photo = saveImage(b.car_photo, `car_${req.user.id}`);
    const seats = b.seats != null ? Number(b.seats) : d.seats;
    if (!Number.isInteger(seats) || seats < 1 || seats > 30) fail(400, 'عدد المقاعد غير صحيح');
    db.run(`UPDATE drivers SET car_model=?, car_color=?, plate=?, seats=?, id_photo=?, face_photo=?, car_photo=?, status='pending', reject_reason=NULL WHERE user_id=?`, [
      cleanStr(b.car_model ?? d.car_model, 60), cleanStr(b.car_color ?? d.car_color, 30), cleanStr(b.plate ?? d.plate, 30), seats,
      upd.id_photo || d.id_photo, upd.face_photo || d.face_photo, upd.car_photo || d.car_photo, req.user.id]);
    notifyAdmins('سايق حدّث وثائقه', req.user.name, 'verify');
    res.json(meView(req.user));
  }));

  function validateLine(b, driver) {
    const out = {
      title: cleanStr(b.title, 80), area: cleanStr(b.area, 80), university: cleanStr(b.university, 80),
      start_lat: latOf(b.start_lat), start_lng: lngOf(b.start_lng), uni_lat: latOf(b.uni_lat), uni_lng: lngOf(b.uni_lng),
      depart_time: b.depart_time, return_time: b.return_time || null,
      days: [...new Set((Array.isArray(b.days) ? b.days : String(b.days || '0,1,2,3,4').split(',')).map(Number))].filter((x) => Number.isInteger(x) && x >= 0 && x <= 6).sort().join(','),
      seats: Number(b.seats), gender_policy: b.gender_policy || 'mixed', audience: b.audience || 'all',
      price_monthly: num(b.price_monthly), price_weekly: num(b.price_weekly), price_daily: num(b.price_daily),
    };
    if (!out.area || !out.university) fail(400, 'حدد المنطقة والجامعة');
    if (!out.title) out.title = `${out.area} ← ${out.university}`;
    const uniDef = UNIVERSITIES.find((u) => u.name === out.university);
    if (out.uni_lat == null && uniDef) { out.uni_lat = uniDef.lat; out.uni_lng = uniDef.lng; }
    const areaDef = AREAS.find((a) => a.name === out.area);
    if (out.start_lat == null && areaDef) { out.start_lat = areaDef.lat; out.start_lng = areaDef.lng; }
    if (![out.start_lat, out.start_lng, out.uni_lat, out.uni_lng].every(isNum)) fail(400, 'حدد موقع البداية والجامعة على الخريطة');
    if (!isTime(out.depart_time)) fail(400, 'وقت الانطلاق غير صحيح');
    if (out.return_time && !isTime(out.return_time)) fail(400, 'وقت الرجعة غير صحيح');
    if (!out.days) fail(400, 'اختار أيام الدوام');
    if (!Number.isInteger(out.seats) || out.seats < 1 || out.seats > driver.seats) fail(400, `عدد المقاعد لازم بين 1 و ${driver.seats}`);
    if (!['mixed', 'female', 'male'].includes(out.gender_policy)) fail(400, 'نوع الخط غير صحيح');
    if (!['all', 'students', 'staff'].includes(out.audience)) fail(400, 'فئة الركاب غير صحيحة');
    for (const k of ['price_monthly', 'price_weekly', 'price_daily']) {
      if (out[k] != null && (!Number.isInteger(out[k]) || out[k] < 250 || out[k] > 5000000)) fail(400, 'السعر غير صحيح');
    }
    if (out.price_monthly == null && out.price_weekly == null && out.price_daily == null) fail(400, 'حط سعر واحد على الأقل (شهري، أسبوعي، أو يومي)');
    return out;
  }

  app.post('/api/lines', auth('driver'), wrap((req, res) => {
    const driver = approvedDriver(req);
    const v = validateLine(req.body || {}, driver);
    const { id } = db.run(
      `INSERT INTO lines (driver_id,title,area,start_lat,start_lng,university,uni_lat,uni_lng,depart_time,return_time,days,seats,gender_policy,price_monthly,price_weekly,price_daily,audience)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [req.user.id, v.title, v.area, v.start_lat, v.start_lng, v.university, v.uni_lat, v.uni_lng, v.depart_time, v.return_time, v.days, v.seats, v.gender_policy, v.price_monthly, v.price_weekly, v.price_daily, v.audience]
    );
    const line = db.get('SELECT * FROM lines WHERE id=?', [id]);
    // نبلغ الطلاب اللي طالبين خط يشبهه
    const reqs = db.all("SELECT r.*, u.gender, u.rider_type FROM line_requests r JOIN users u ON u.id=r.student_id WHERE r.status='open' AND r.university=?", [line.university]);
    let matched = 0;
    for (const r of reqs) {
      const near = r.lat != null ? Math.min(geo.distanceKm(r, { lat: line.start_lat, lng: line.start_lng }), geo.distanceToSegmentKm(r, { lat: line.start_lat, lng: line.start_lng }, { lat: line.uni_lat, lng: line.uni_lng })) <= 3 : r.area === line.area;
      const timeOk = Math.abs(geo.timeToMin(r.depart_time) - geo.timeToMin(line.depart_time)) <= 45;
      if (near && timeOk && genderOk(line.gender_policy, r.gender) && audienceOk(line.audience, r.rider_type)) {
        db.run("UPDATE line_requests SET status='fulfilled', fulfilled_line_id=? WHERE id=?", [id, r.id]);
        notify(r.student_id, 'انفتح خط يناسب طلبك 🎉', `${line.title} — الساعة ${line.depart_time}`, `line:${id}`);
        matched++;
      }
    }
    res.status(201).json({ ...lineView(line, req), matched_requests: matched });
  }));

  app.put('/api/lines/:id', auth('driver'), wrap((req, res) => {
    const driver = approvedDriver(req);
    const line = db.get('SELECT * FROM lines WHERE id=? AND driver_id=?', [Number(req.params.id), req.user.id]);
    if (!line) fail(404, 'الخط غير موجود');
    const v = validateLine({ ...line, ...req.body }, driver);
    const taken = seatsTakenOn(line.id, todayStr(req));
    if (v.seats < taken) fail(400, `عندك ${taken} طلاب مشتركين، ما تكدر تقلل المقاعد أقل من هذا`);
    db.run(`UPDATE lines SET title=?,area=?,start_lat=?,start_lng=?,university=?,uni_lat=?,uni_lng=?,depart_time=?,return_time=?,days=?,seats=?,gender_policy=?,price_monthly=?,price_weekly=?,price_daily=?,audience=? WHERE id=?`,
      [v.title, v.area, v.start_lat, v.start_lng, v.university, v.uni_lat, v.uni_lng, v.depart_time, v.return_time, v.days, v.seats, v.gender_policy, v.price_monthly, v.price_weekly, v.price_daily, v.audience, line.id]);
    res.json(lineView(db.get('SELECT * FROM lines WHERE id=?', [line.id]), req));
  }));

  app.delete('/api/lines/:id', auth('driver'), wrap((req, res) => {
    const line = db.get('SELECT * FROM lines WHERE id=? AND driver_id=?', [Number(req.params.id), req.user.id]);
    if (!line) fail(404, 'الخط غير موجود');
    const subs = db.all("SELECT * FROM subscriptions WHERE line_id=? AND status IN ('active','pending','waitlist')", [line.id]);
    db.tx(() => {
      db.run('UPDATE lines SET active=0 WHERE id=?', [line.id]);
      for (const s of subs) {
        db.run("UPDATE subscriptions SET status='cancelled' WHERE id=?", [s.id]);
        notify(s.student_id, 'السايق سكّر الخط', `${line.title} — دوّر على خط بديل من صفحة البحث`, 'line_closed');
      }
    });
    res.json({ ok: true });
  }));

  app.get('/api/lines/:id', auth(), wrap((req, res) => {
    const line = db.get('SELECT * FROM lines WHERE id=?', [Number(req.params.id)]);
    if (!line) fail(404, 'الخط غير موجود');
    const reviews = db.all('SELECT r.stars,r.punctuality,r.safety,r.cleanliness,r.comment,r.created_at,u.name FROM ratings r JOIN users u ON u.id=r.student_id WHERE r.driver_id=? ORDER BY r.id DESC LIMIT 10', [line.driver_id]);
    res.json(lineView(line, req, { reviews }));
  }));

  app.get('/api/driver/lines', auth('driver'), wrap((req, res) => {
    const t = todayStr(req);
    const lines = db.all('SELECT * FROM lines WHERE driver_id=? AND active=1 ORDER BY id DESC', [req.user.id]);
    res.json(lines.map((l) => lineView(l, req, {
      members: db.all("SELECT s.id,s.plan,s.price,s.commission,s.start_date,s.end_date,s.paid,s.status,s.is_alternate,s.auto_renew,u.id AS student_id,u.name,CASE WHEN s.status='active' THEN u.phone ELSE NULL END AS phone FROM subscriptions s JOIN users u ON u.id=s.student_id WHERE s.line_id=? AND s.status IN ('active','pending','waitlist') ORDER BY s.status, s.id", [l.id]),
      runs_today: lineRunsOn(l, t),
    })));
  }));

  // ── المطابقة الذكية ──
  app.get('/api/student/match', auth('student'), wrap((req, res) => {
    const q = req.query;
    const date = isDate(q.date) ? q.date : todayStr(req);
    const lat = q.lat != null && q.lat !== '' ? Number(q.lat) : req.user.home_lat;
    const lng = q.lng != null && q.lng !== '' ? Number(q.lng) : req.user.home_lng;
    const plan = ['monthly', 'weekly', 'daily'].includes(q.plan) ? q.plan : null;
    const university = q.university === 'all' ? null : (q.university || req.user.university || null);
    const r = smartMatch({ lat, lng, university, time: isTime(q.time) ? q.time : null, plan, gender: req.user.gender, riderType: req.user.rider_type, date }, req);
    res.json(r);
  }));

  // ── الاشتراكات ──
  app.post('/api/subscriptions', auth('student'), wrap(async (req, res) => {
    const b = req.body || {};
    const line = db.get("SELECT l.* FROM lines l JOIN drivers d ON d.user_id=l.driver_id JOIN users du ON du.id=l.driver_id WHERE l.id=? AND l.active=1 AND d.status='approved' AND du.blocked=0", [Number(b.line_id)]);
    if (!line) fail(404, 'الخط غير موجود');
    // الخط البديل: يوم واحد بس (اليوم)، ما يتجدد، واشتراكك الأصلي يبقى مثل ما هو
    const alternate = !!b.is_alternate;
    if (alternate) b.plan = 'daily';
    if (!['monthly', 'weekly', 'daily'].includes(b.plan)) fail(400, 'اختار نوع الاشتراك');
    const price = alternate ? (line.price_daily || dayValue(line, 'daily')) : priceFor(line, b.plan);
    if (!price) fail(400, 'هذا الخط ما بيه هذا النوع من الاشتراك');
    if (!genderOk(line.gender_policy, req.user.gender)) fail(403, line.gender_policy === 'female' ? 'هذا الخط للبنات فقط' : 'هذا الخط للأولاد فقط');
    if (!audienceOk(line.audience, req.user.rider_type)) fail(403, line.audience === 'staff' ? 'هذا الخط للتدريسيين فقط' : 'هذا الخط للطلاب فقط');
    const t = todayStr(req);
    const start = alternate ? t : (isDate(b.start_date) ? b.start_date : t);
    if (start < t) fail(400, 'تاريخ البداية لازم اليوم أو بعده');
    if (start > addDays(t, 60)) fail(400, 'تاريخ البداية بعيد');
    const end = addDays(start, PLAN_DAYS[b.plan] - 1);
    if (b.plan === 'daily' && !lineRunsOn(line, start)) fail(400, 'الخط ما يشتغل بهذا اليوم');
    const overlap = db.get("SELECT id FROM subscriptions WHERE line_id=? AND student_id=? AND status IN ('active','pending','waitlist') AND start_date<=? AND end_date>=?", [line.id, req.user.id, end, start]);
    if (overlap) fail(409, 'عندك اشتراك بهذا الخط بنفس الفترة');
    const pickupLat = latOf(b.pickup_lat) ?? req.user.home_lat, pickupLng = lngOf(b.pickup_lng) ?? req.user.home_lng;
    const full = maxSeatsTaken(line.id, start, end) >= line.seats;
    if (alternate && full) fail(409, 'الخط البديل امتلأ — جرب خط ثاني');
    let status = full ? 'waitlist' : (alternate ? 'active' : 'pending');
    // الدفع بالبطاقة (ماستر/فيزا) فقط
    if (!gateway.enabled()) fail(503, 'الدفع بالبطاقة راح يتفعل قريباً — الاشتراك مو متوفر حالياً');
    if (!b.payment_method_id) fail(400, 'اختار بطاقة ماستر أو فيزا للدفع');
    const pm = db.get('SELECT * FROM payment_methods WHERE id=? AND user_id=? AND active=1', [Number(b.payment_method_id), req.user.id]);
    if (!pm) fail(400, 'البطاقة غير موجودة');
    const renew = alternate || b.auto_renew === false ? 0 : 1;
    const { id } = db.run(
      'INSERT INTO subscriptions (line_id,student_id,plan,price,commission,start_date,end_date,pickup_lat,pickup_lng,status,is_alternate,auto_renew,payment_method_id,payer_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [line.id, req.user.id, b.plan, price, commissionOf(price), start, end, pickupLat, pickupLng, status, alternate ? 1 : 0, renew, pm.id, req.user.id]
    );
    if (status === 'active') { // الخط البديل لليوم: إذا البطاقة انرفضت ما ينحجز المقعد
      const r = await chargeSubscription(db.get('SELECT * FROM subscriptions WHERE id=?', [id]), line, 'first');
      if (!r.ok) { db.run('DELETE FROM subscriptions WHERE id=?', [id]); fail(402, `ما انحجز الخط البديل: ${r.error}`); }
    }
    const msg = `${req.user.name} — ${PLAN_LABEL[b.plan]} (${price.toLocaleString('en')} د.ع)`;
    if (status === 'pending') notify(line.driver_id, 'طلب انضمام جديد', msg, `sub:${id}`);
    else if (status === 'active') notify(line.driver_id, 'راكب بديل لليوم', msg + ' — حجز تلقائي لأن خطه تعطل', `sub:${id}`);
    else notify(line.driver_id, 'طالب بقائمة الانتظار', msg, `sub:${id}`);
    res.status(201).json(db.get('SELECT * FROM subscriptions WHERE id=?', [id]));
  }));

  const subForDriver = (req) => {
    const s = db.get('SELECT s.*, l.driver_id, l.seats, l.title FROM subscriptions s JOIN lines l ON l.id=s.line_id WHERE s.id=?', [Number(req.params.id)]);
    if (!s || s.driver_id !== req.user.id) fail(404, 'الاشتراك غير موجود');
    return s;
  };

  app.post('/api/subscriptions/:id/accept', auth('driver'), wrap(async (req, res) => {
    approvedDriver(req);
    const s = subForDriver(req);
    if (!['pending', 'waitlist'].includes(s.status)) fail(400, 'هذا الطلب مو بانتظار الموافقة');
    // إذا السايق تأخر بالموافقة، الفترة تبدي من اليوم حتى الطالب ياخذ أيامه كاملة
    const t = todayStr(req);
    if (s.plan !== 'daily' && s.start_date < t) { s.start_date = t; s.end_date = addDays(t, PLAN_DAYS[s.plan] - 1); }
    if (maxSeatsTaken(s.line_id, s.start_date, s.end_date, s.id) >= s.seats) fail(409, 'الخط ممتلئ بهذي الفترة');
    db.run("UPDATE subscriptions SET status='active', start_date=?, end_date=? WHERE id=?", [s.start_date, s.end_date, s.id]);
    notify(s.student_id, 'تمت الموافقة على اشتراكك ✅', `${s.title} — يبدي من ${s.start_date}`, `sub:${s.id}`);
    notifyParents(s.student_id, 'اشترك ابنكم/بنتكم بخط', s.title, 'sub');
    let payment = null;
    if (s.payment_method_id && !s.paid) {
      const fresh = db.get('SELECT * FROM subscriptions WHERE id=?', [s.id]);
      const line = db.get('SELECT * FROM lines WHERE id=?', [s.line_id]);
      payment = await chargeSubscription(fresh, line, 'first');
      if (!payment.ok) failNotice(fresh, line, payment.error);
      payment = { ok: payment.ok, amount: payment.amount, error: payment.error };
    }
    res.json({ ok: true, payment });
  }));

  app.post('/api/subscriptions/:id/reject', auth('driver'), wrap((req, res) => {
    const s = subForDriver(req);
    if (!['pending', 'waitlist'].includes(s.status)) fail(400, 'هذا الطلب مو بانتظار الموافقة');
    db.run("UPDATE subscriptions SET status='rejected' WHERE id=?", [s.id]);
    notify(s.student_id, 'السايق اعتذر عن طلبك', `${s.title} — جرب خط ثاني`, `sub:${s.id}`);
    res.json({ ok: true });
  }));

  app.post('/api/subscriptions/:id/cancel', auth('student'), wrap((req, res) => {
    const s = db.get('SELECT s.*, l.driver_id, l.title, l.seats FROM subscriptions s JOIN lines l ON l.id=s.line_id WHERE s.id=? AND s.student_id=?', [Number(req.params.id), req.user.id]);
    if (!s) fail(404, 'الاشتراك غير موجود');
    if (!['active', 'pending', 'waitlist'].includes(s.status)) fail(400, 'الاشتراك منتهي أصلاً');
    db.run("UPDATE subscriptions SET status='cancelled' WHERE id=?", [s.id]);
    notify(s.driver_id, 'طالب لغى اشتراكه', `${req.user.name} — ${s.title}`, 'sub');
    // أول واحد بقائمة الانتظار نبلغه ونبلغ السايق
    if (s.status === 'active') {
      const w = db.get("SELECT * FROM subscriptions WHERE line_id=? AND status='waitlist' ORDER BY id LIMIT 1", [s.line_id]);
      if (w) { notify(s.driver_id, 'انفتح مقعد — أكو طالب بالانتظار', 'وافق عليه من صفحة خطوطك', `sub:${w.id}`); notify(w.student_id, 'انفتح مقعد بالخط اللي تنتظره', s.title, `sub:${w.id}`); }
    }
    res.json({ ok: true });
  }));

  app.get('/api/student/subscriptions', auth('student'), wrap((req, res) => res.json(studentSubs(req.user.id, req))));

  function studentSubs(studentId, req) {
    const t = todayStr(req);
    const subs = db.all("SELECT * FROM subscriptions WHERE student_id=? AND status IN ('active','pending','waitlist') ORDER BY start_date", [studentId]);
    return subs.map((s) => {
      const line = db.get('SELECT * FROM lines WHERE id=?', [s.line_id]);
      const today = s.status === 'active' && s.start_date <= t && s.end_date >= t && lineRunsOn(line, t);
      const dirs = {};
      for (const dir of ['go', 'return']) {
        if (dir === 'return' && !line.return_time) continue;
        const trip = getTrip(line.id, t, dir);
        const att = attendanceOf(line.id, studentId, t, dir);
        const rep = db.get('SELECT status,credit FROM missed_reports WHERE line_id=? AND student_id=? AND date=? AND direction=?', [line.id, studentId, t, dir]);
        dirs[dir] = { trip_status: trip ? trip.status : 'scheduled', attendance: att ? att.status : null, missed_report: rep };
      }
      const rated = db.get('SELECT id FROM ratings WHERE student_id=? AND line_id=? AND week=?', [studentId, line.id, isoWeek(t)]);
      const pm = s.payment_method_id ? db.get('SELECT id,brand,last4,user_id FROM payment_methods WHERE id=?', [s.payment_method_id]) : null;
      const payer = s.payer_id ? db.get('SELECT id,name,role FROM users WHERE id=?', [s.payer_id]) : null;
      const next = s.auto_renew ? db.get("SELECT id,start_date,end_date FROM subscriptions WHERE renewed_from=?", [s.id]) : null;
      return { ...s, plan_label: PLAN_LABEL[s.plan], line: lineView(line, req), today, today_status: dirs, rated_this_week: !!rated,
        autopay: { enabled: !!s.auto_renew, card: pm ? { id: pm.id, label: cardLabel(pm) } : null, payer: payer ? { id: payer.id, name: payer.name, role: payer.role } : null,
          renews_on: s.auto_renew && !next ? s.end_date : null, fail_count: s.fail_count } };
    });
  }

  // ── الغياب / الوصول ──
  const subForStudentOrParent = (req, subId) => {
    const s = db.get('SELECT * FROM subscriptions WHERE id=?', [Number(subId)]);
    if (!s) fail(404, 'الاشتراك غير موجود');
    if (req.user.role === 'student' && s.student_id !== req.user.id) fail(404, 'الاشتراك غير موجود');
    if (req.user.role === 'parent' && !db.get('SELECT 1 AS x FROM parent_links WHERE parent_id=? AND student_id=?', [req.user.id, s.student_id])) fail(404, 'الاشتراك غير موجود');
    return s;
  };

  app.post('/api/attendance/absent', auth('student', 'parent'), wrap((req, res) => {
    const b = req.body || {};
    const s = subForStudentOrParent(req, b.subscription_id);
    if (s.status !== 'active') fail(400, 'الاشتراك مو فعال');
    const line = db.get('SELECT * FROM lines WHERE id=?', [s.line_id]);
    const t = todayStr(req);
    const date = isDate(b.date) ? b.date : t;
    if (date < t || date < s.start_date || date > s.end_date) fail(400, 'التاريخ خارج فترة الاشتراك');
    const dirs = b.direction === 'both' || !b.direction ? (line.return_time ? ['go', 'return'] : ['go']) : [b.direction];
    const undo = !!b.undo;
    for (const dir of dirs) {
      if (dir === 'return' && !line.return_time) continue;
      if (date === t) {
        const tr = getTrip(line.id, t, dir);
        if (tr && tr.status !== 'scheduled') fail(400, 'الرحلة بدت، ما تكدر تغير هسه');
      }
      const ex = attendanceOf(line.id, s.student_id, date, dir);
      if (undo) { if (ex && ex.status === 'absent') db.run('DELETE FROM attendance WHERE id=?', [ex.id]); }
      else setAttendance(null, line.id, s.student_id, date, dir, 'absent');
    }
    const student = db.get('SELECT name FROM users WHERE id=?', [s.student_id]);
    const dirTxt = dirs.length === 2 ? 'ذهاب ورجعة' : dirs[0] === 'go' ? 'ذهاب' : 'رجعة';
    notify(line.driver_id, undo ? `${student.name} رجع يروح` : `${student.name} ما رايح`, `${date === t ? 'اليوم' : date} — ${dirTxt}`, 'absent');
    if (req.user.role === 'parent') notify(s.student_id, 'ولي أمرك سجّل غيابك', `${date} — ${dirTxt}`, 'absent');
    else notifyParents(s.student_id, undo ? `${student.name} لغى الغياب` : `${student.name} سجّل غياب`, `${date} — ${dirTxt}`, 'absent');
    res.json({ ok: true });
  }));

  // زر الوصول: الطالب يأكد وصوله والأهل يوصلهم إشعار
  app.post('/api/attendance/arrived', auth('student'), wrap((req, res) => {
    const b = req.body || {};
    const s = subForStudentOrParent(req, b.subscription_id);
    if (s.status !== 'active') fail(400, 'الاشتراك مو فعال');
    const line = db.get('SELECT * FROM lines WHERE id=?', [s.line_id]);
    const t = todayStr(req);
    const dir = b.direction === 'return' ? 'return' : 'go';
    const trip = getTrip(line.id, t, dir);
    setAttendance(trip, line.id, s.student_id, t, dir, 'arrived');
    const where = dir === 'go' ? line.university : 'البيت';
    notifyParents(s.student_id, `${req.user.name} وصل/ت ${where} بالسلامة ✅`, hhmm(req), 'arrived');
    notify(line.driver_id, `${req.user.name} أكد الوصول`, line.title, 'arrived');
    res.json({ ok: true });
  }));

  // الطالب يبلغ: الخط ما اجه ← خصم تلقائي إذا فات الوقت والسايق ما بدا الرحلة
  app.post('/api/missed', auth('student'), wrap((req, res) => {
    const b = req.body || {};
    const s = subForStudentOrParent(req, b.subscription_id);
    if (s.status !== 'active') fail(400, 'الاشتراك مو فعال');
    const line = db.get('SELECT * FROM lines WHERE id=?', [s.line_id]);
    const t = todayStr(req);
    const dir = b.direction === 'return' ? 'return' : 'go';
    if (dir === 'return' && !line.return_time) fail(400, 'الخط ما بيه رجعة');
    if (!(s.start_date <= t && s.end_date >= t) || !lineRunsOn(line, t)) fail(400, 'الخط ما عنده رحلة اليوم');
    const att = attendanceOf(line.id, s.student_id, t, dir);
    if (att && att.status === 'absent') fail(400, 'إنت مسجل غياب بهذي الرحلة');
    if (db.get('SELECT id FROM missed_reports WHERE line_id=? AND student_id=? AND date=? AND direction=?', [line.id, s.student_id, t, dir])) fail(409, 'بلّغت من قبل على هذي الرحلة');
    const trip = getTrip(line.id, t, dir);
    if (trip && trip.status === 'cancelled') fail(400, 'السايق لغى الرحلة وانحسب التعويض تلقائياً');
    const due = geo.timeToMin(dir === 'go' ? line.depart_time : line.return_time);
    const credit = tripCredit(line, s.plan);
    let status;
    if (trip && (trip.status === 'started' || trip.status === 'completed')) {
      status = 'open'; // السايق يگول اجه — الإدارة تراجع
      notifyAdmins('بلاغ "الخط ما اجه" يحتاج مراجعة', `${req.user.name} — ${line.title}`, 'missed');
      notify(line.driver_id, 'طالب بلّغ إنك ما وصلته', `${req.user.name} — الإدارة راح تراجع`, 'missed');
    } else if (nowMin(req) < due + 20) {
      fail(400, `انتظر شوية — الخط موعده ${dir === 'go' ? line.depart_time : line.return_time}. تكدر تبلغ بعد 20 دقيقة من الموعد`);
    } else {
      status = 'approved';
    }
    db.tx(() => {
      const { id } = db.run('INSERT INTO missed_reports (line_id,student_id,date,direction,status,credit) VALUES (?,?,?,?,?,?)', [line.id, s.student_id, t, dir, status, status === 'approved' ? credit : 0]);
      if (status === 'approved') {
        creditStudent(s.student_id, credit, 'تعويض: الخط ما اجه', `missed:${id}`);
        const tr = ensureTrip(line.id, t, dir);
        if (tr.status === 'scheduled') {
          db.run("UPDATE trips SET status='missed' WHERE id=?", [tr.id]);
          db.run('UPDATE drivers SET missed_count = missed_count + 1 WHERE user_id=?', [line.driver_id]);
        }
        notify(line.driver_id, 'رحلة فاتت — تنخصم من حصتك', `${req.user.name}: ${credit.toLocaleString('en')} د.ع تعويض يروح للخط البديل`, 'missed');
      }
    });
    notifyParents(s.student_id, `الخط ما اجه لـ ${req.user.name}`, 'شوفوا الخطوط البديلة بالتطبيق', 'missed');
    res.json({ status, credit: status === 'approved' ? credit : 0, alternates: alternatesFor(s, dir, req) });
  }));

  // الخط البديل
  function alternatesFor(s, dir, req) {
    const line = db.get('SELECT * FROM lines WHERE id=?', [s.line_id]);
    const student = db.get('SELECT * FROM users WHERE id=?', [s.student_id]);
    const t = todayStr(req);
    const me = { lat: s.pickup_lat ?? student.home_lat, lng: s.pickup_lng ?? student.home_lng };
    const others = db.all("SELECT l.* FROM lines l JOIN drivers d ON d.user_id=l.driver_id JOIN users du ON du.id=l.driver_id WHERE l.active=1 AND d.status='approved' AND du.blocked=0 AND l.id<>? AND l.driver_id<>? AND l.university=?", [line.id, line.driver_id, line.university]);
    const wantMin = geo.timeToMin(dir === 'go' ? line.depart_time : line.return_time);
    const out = [];
    for (const o of others) {
      if (!genderOk(o.gender_policy, student.gender) || !audienceOk(o.audience, student.rider_type) || !lineRunsOn(o, t)) continue;
      const left = seatsLeft(o, t);
      if (left <= 0) continue;
      const oMin = geo.timeToMin(dir === 'go' ? o.depart_time : o.return_time);
      if (oMin == null) continue;
      const diff = oMin - wantMin;
      if (diff < -30 || diff > 90) continue;
      const tr = getTrip(o.id, t, dir);
      if (tr && tr.status !== 'scheduled') continue; // تحرك
      const km = me.lat != null ? Math.min(geo.distanceKm(me, { lat: o.start_lat, lng: o.start_lng }), geo.distanceToSegmentKm(me, { lat: o.start_lat, lng: o.start_lng }, { lat: o.uni_lat, lng: o.uni_lng })) : null;
      if (km != null && km > 6) continue;
      const dp = Math.round(dayValue(o, 'daily'));
      out.push({ ...lineView(o, req), seats_left: left, pickup_km: km != null ? Math.round(km * 10) / 10 : null, time_diff_min: diff, day_price: o.price_daily || dp, has_daily: !!o.price_daily });
    }
    return out.sort((a, b) => (a.pickup_km ?? 0) + Math.abs(a.time_diff_min) / 15 - ((b.pickup_km ?? 0) + Math.abs(b.time_diff_min) / 15)).slice(0, 5);
  }

  app.get('/api/subscriptions/:id/alternates', auth('student'), wrap((req, res) => {
    const s = subForStudentOrParent(req, req.params.id);
    res.json(alternatesFor(s, req.query.direction === 'return' ? 'return' : 'go', req));
  }));

  // ── رحلات السايق ──
  app.get('/api/driver/today', auth('driver'), wrap((req, res) => {
    approvedDriver(req);
    const t = todayStr(req);
    const lines = db.all('SELECT * FROM lines WHERE driver_id=? AND active=1', [req.user.id]);
    res.json({
      date: t,
      lines: lines.map((line) => {
        const runs = lineRunsOn(line, t);
        const subs = activeSubsOn(line.id, t);
        const dirs = {};
        for (const dir of ['go', 'return']) {
          if (dir === 'return' && !line.return_time) continue;
          const trip = getTrip(line.id, t, dir);
          dirs[dir] = {
            time: dir === 'go' ? line.depart_time : line.return_time,
            trip,
            passengers: subs.map((s) => ({ subscription_id: s.id, student_id: s.student_id, name: s.student_name, phone: s.student_phone, plan: s.plan, is_alternate: s.is_alternate,
              status: (attendanceOf(line.id, s.student_id, t, dir) || {}).status || 'expected' })),
          };
        }
        return { id: line.id, title: line.title, university: line.university, runs_today: runs, directions: dirs };
      }),
    });
  }));

  const lineOfDriver = (req, lineId) => {
    const line = db.get('SELECT * FROM lines WHERE id=? AND driver_id=? AND active=1', [Number(lineId), req.user.id]);
    if (!line) fail(404, 'الخط غير موجود');
    return line;
  };

  app.post('/api/trips/start', auth('driver'), wrap((req, res) => {
    approvedDriver(req);
    const b = req.body || {};
    const line = lineOfDriver(req, b.line_id);
    const dir = b.direction === 'return' ? 'return' : 'go';
    const t = todayStr(req);
    if (!lineRunsOn(line, t)) fail(400, 'الخط ما يشتغل اليوم');
    const trip = ensureTrip(line.id, t, dir);
    if (trip.status === 'started') fail(400, 'الرحلة بادية أصلاً');
    if (trip.status === 'completed' || trip.status === 'cancelled') fail(400, 'الرحلة خالصة أو ملغية');
    // إذا كانت مأشرة "فاتت" بس السايق وصل متأخر، نخليها تبدي (التعويض اللي انحسب يبقى)
    db.run("UPDATE trips SET status='started', started_at=datetime('now') WHERE id=?", [trip.id]);
    if (isNum(num(b.lat)) && isNum(num(b.lng))) db.run("UPDATE users SET live_lat=?, live_lng=?, live_at=datetime('now') WHERE id=?", [num(b.lat), num(b.lng), req.user.id]);
    for (const s of activeSubsOn(line.id, t)) {
      const a = attendanceOf(line.id, s.student_id, t, dir);
      if (a && a.status === 'absent') continue;
      notify(s.student_id, dir === 'go' ? '🚐 الخط طلع هسه — جهّز نفسك' : '🚐 رحلة الرجعة طلعت', `${line.title} — ${hhmm(req)}`, `track:${s.id}`);
      notifyParents(s.student_id, `خط ${s.student_name} طلع هسه`, `${line.title} — ${hhmm(req)}`, `track:${s.id}`);
    }
    if (isNum(num(b.lat)) && isNum(num(b.lng))) checkProximity(req.user.id, { lat: num(b.lat), lng: num(b.lng) }, req);
    res.json({ trip: getTrip(line.id, t, dir), route: buildRoute(line, t, dir, req) });
  }));

  const tripOfDriver = (req) => {
    const trip = db.get('SELECT * FROM trips WHERE id=?', [Number(req.params.id)]);
    if (!trip) fail(404, 'الرحلة غير موجودة');
    const line = lineOfDriver(req, trip.line_id);
    return { trip, line };
  };

  app.get('/api/trips/:id/route', auth('driver'), wrap((req, res) => {
    const { trip, line } = tripOfDriver(req);
    res.json({ trip, route: buildRoute(line, trip.date, trip.direction, req) });
  }));

  app.post('/api/trips/:id/picked', auth('driver'), wrap((req, res) => {
    const { trip, line } = tripOfDriver(req);
    if (trip.status !== 'started') fail(400, 'ابدي الرحلة أولاً');
    const sid = Number(req.body?.student_id);
    const sub = activeSubsOn(line.id, trip.date).find((s) => s.student_id === sid);
    if (!sub) fail(404, 'الطالب مو مشترك بهذا الخط');
    setAttendance(trip, line.id, sid, trip.date, trip.direction, 'picked');
    notifyParents(sid, `${sub.student_name} صعد بالخط`, `${line.title} — ${hhmm(req)}`, 'picked');
    res.json({ route: buildRoute(line, trip.date, trip.direction, req) });
  }));

  app.post('/api/trips/:id/noshow', auth('driver'), wrap((req, res) => {
    const { trip, line } = tripOfDriver(req);
    if (trip.status !== 'started') fail(400, 'ابدي الرحلة أولاً');
    const sid = Number(req.body?.student_id);
    const sub = activeSubsOn(line.id, trip.date).find((s) => s.student_id === sid);
    if (!sub) fail(404, 'الطالب مو مشترك بهذا الخط');
    setAttendance(trip, line.id, sid, trip.date, trip.direction, 'no_show');
    notify(sid, 'السايق وصل وما لگاك', line.title, 'noshow');
    res.json({ route: buildRoute(line, trip.date, trip.direction, req) });
  }));

  app.post('/api/trips/:id/complete', auth('driver'), wrap((req, res) => {
    const { trip, line } = tripOfDriver(req);
    if (trip.status !== 'started') fail(400, 'الرحلة مو بادية');
    db.run("UPDATE trips SET status='completed', ended_at=datetime('now') WHERE id=?", [trip.id]);
    const where = trip.direction === 'go' ? line.university : 'مناطقهم';
    for (const s of activeSubsOn(line.id, trip.date)) {
      const a = attendanceOf(line.id, s.student_id, trip.date, trip.direction);
      if (a && a.status === 'picked') {
        setAttendance(trip, line.id, s.student_id, trip.date, trip.direction, 'arrived');
        notifyParents(s.student_id, `${s.student_name} وصل/ت ${where} ✅`, line.title, 'arrived');
        notify(s.student_id, 'وصلنا ✅ قيّم السايق إذا تحب', line.title, `rate:${line.id}`);
      }
    }
    res.json({ ok: true });
  }));

  // السايق يلغي رحلة اليوم (عاطل/ظرف) ← تعويض تلقائي لكل الطلاب + اقتراح خط بديل
  app.post('/api/trips/cancel', auth('driver'), wrap((req, res) => {
    approvedDriver(req);
    const b = req.body || {};
    const line = lineOfDriver(req, b.line_id);
    const dir = b.direction === 'return' ? 'return' : 'go';
    const t = todayStr(req);
    const trip = ensureTrip(line.id, t, dir);
    if (trip.status === 'started' || trip.status === 'completed') fail(400, 'الرحلة بدت، ما تكدر تلغيها');
    if (trip.status === 'cancelled') fail(400, 'ملغية من قبل');
    const reason = cleanStr(b.reason, 120) || 'ظرف طارئ';
    let affected = 0;
    db.tx(() => {
      db.run("UPDATE trips SET status='cancelled' WHERE id=?", [trip.id]);
      db.run('UPDATE drivers SET missed_count = missed_count + 1 WHERE user_id=?', [req.user.id]);
      for (const s of activeSubsOn(line.id, t)) {
        const a = attendanceOf(line.id, s.student_id, t, dir);
        if (a && a.status === 'absent') continue;
        if (db.get('SELECT id FROM missed_reports WHERE line_id=? AND student_id=? AND date=? AND direction=?', [line.id, s.student_id, t, dir])) continue;
        const credit = tripCredit(line, s.plan);
        const { id } = db.run("INSERT INTO missed_reports (line_id,student_id,date,direction,status,credit) VALUES (?,?,?,?,'approved',?)", [line.id, s.student_id, t, dir, credit]);
        creditStudent(s.student_id, credit, `تعويض: السايق لغى الرحلة (${reason})`, `missed:${id}`);
        notify(s.student_id, 'السايق لغى رحلة اليوم', `${reason} — انضافلك ${credit.toLocaleString('en')} د.ع تعويض ينخصم من الخط البديل لليوم. اشتراكك يبقى مثل ما هو`, `alt:${s.id}:${dir}`);
        notifyParents(s.student_id, `خط ${s.student_name} ملغي اليوم`, reason, 'missed');
        affected++;
      }
    });
    res.json({ ok: true, affected });
  }));

  // ── الموقع والتتبع ──
  app.post('/api/location', auth(), wrap((req, res) => {
    const lat = num(req.body?.lat), lng = num(req.body?.lng);
    if (!isNum(lat) || !isNum(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) fail(400, 'الموقع غير صحيح');
    db.run("UPDATE users SET live_lat=?, live_lng=?, live_at=datetime('now') WHERE id=?", [lat, lng, req.user.id]);
    const alerts = req.user.role === 'driver' ? checkProximity(req.user.id, { lat, lng }, req) : [];
    res.json({ ok: true, alerts });
  }));

  // تتبع الطالب/ولي الأمر للخط
  app.get('/api/track/:subId', auth('student', 'parent'), wrap((req, res) => {
    const s = subForStudentOrParent(req, req.params.subId);
    const line = db.get('SELECT * FROM lines WHERE id=?', [s.line_id]);
    const t = todayStr(req);
    const goTrip = getTrip(line.id, t, 'go'), retTrip = line.return_time ? getTrip(line.id, t, 'return') : null;
    const active = [retTrip, goTrip].find((x) => x && x.status === 'started') || null;
    const dir = active ? active.direction : (goTrip && goTrip.status === 'completed' && line.return_time ? 'return' : 'go');
    const driver = db.get('SELECT live_lat,live_lng,live_at FROM users WHERE id=?', [line.driver_id]);
    const student = db.get('SELECT id,name,live_lat,live_lng,live_at,home_lat,home_lng FROM users WHERE id=?', [s.student_id]);
    let my_stop = null, route = null;
    if (active) {
      route = buildRoute(line, t, active.direction, req);
      my_stop = route.stops.find((x) => x.student_id === s.student_id) || null;
    }
    const att = attendanceOf(line.id, s.student_id, t, dir);
    res.json({
      line: { id: line.id, title: line.title, university: line.university, uni_lat: line.uni_lat, uni_lng: line.uni_lng, start_lat: line.start_lat, start_lng: line.start_lng, depart_time: line.depart_time, return_time: line.return_time },
      driver: { ...driverPublic(line.driver_id), phone: db.get('SELECT phone FROM users WHERE id=?', [line.driver_id]).phone,
        live: active && driver.live_lat != null && isFresh(driver.live_at, DRIVER_LIVE_MS) ? { lat: driver.live_lat, lng: driver.live_lng, at: driver.live_at } : null },
      student: { id: student.id, name: student.name, live: student.live_lat != null ? { lat: student.live_lat, lng: student.live_lng, at: student.live_at } : null,
        pickup: { lat: s.pickup_lat ?? student.home_lat, lng: s.pickup_lng ?? student.home_lng } },
      trip: active, direction: dir, attendance: att ? att.status : null,
      my_stop, stops_before_me: my_stop ? my_stop.seq - 1 : null,
      route: route ? { stops: route.stops.map((x) => ({ lat: x.lat, lng: x.lng, seq: x.seq, me: x.student_id === s.student_id })), end: route.end } : null,
    });
  }));

  // ── طلب خط ──
  app.post('/api/requests', auth('student'), wrap((req, res) => {
    const b = req.body || {};
    const area = cleanStr(b.area || req.user.area, 80), university = cleanStr(b.university || req.user.university, 80);
    if (!area || !university) fail(400, 'حدد المنطقة والجامعة');
    if (!isTime(b.depart_time)) fail(400, 'حدد وقت الدوام');
    const plan = ['monthly', 'weekly', 'daily'].includes(b.plan) ? b.plan : 'monthly';
    const areaDef = AREAS.find((a) => a.name === area);
    const lat = num(b.lat) ?? req.user.home_lat ?? areaDef?.lat ?? null, lng = num(b.lng) ?? req.user.home_lng ?? areaDef?.lng ?? null;
    if (db.get("SELECT id FROM line_requests WHERE student_id=? AND status='open' AND university=? AND area=?", [req.user.id, university, area])) fail(409, 'عندك طلب مفتوح لنفس المنطقة والجامعة');
    const { id } = db.run('INSERT INTO line_requests (student_id,area,lat,lng,university,depart_time,gender_pref,plan,max_price) VALUES (?,?,?,?,?,?,?,?,?)',
      [req.user.id, area, lat, lng, university, b.depart_time, req.user.gender === 'female' && b.girls_only ? 'female' : 'mixed', plan, num(b.max_price)]);
    // إذا صاروا 3 أو أكثر بنفس المنطقة والجامعة والوقت، نبلغ السواق
    const group = demandGroups().find((g) => g.request_ids.includes(id));
    if (group && group.count >= 3 && group.count % 3 === 0) {
      db.all("SELECT user_id FROM drivers WHERE status='approved'").forEach((d) =>
        notify(d.user_id, `أكو ${group.count} طلاب ينتظرون خط 🔥`, `${group.area} ← ${group.university} الساعة ${group.time}`, 'demand'));
    }
    res.status(201).json({ id, group_count: group ? group.count : 1 });
  }));

  app.get('/api/student/requests', auth('student'), wrap((req, res) => {
    const rows = db.all("SELECT * FROM line_requests WHERE student_id=? AND status<>'closed' ORDER BY id DESC", [req.user.id]);
    const groups = demandGroups();
    res.json(rows.map((r) => ({ ...r, waiting_with: (groups.find((g) => g.request_ids.includes(r.id)) || { count: 1 }).count,
      line: r.fulfilled_line_id ? lineView(db.get('SELECT * FROM lines WHERE id=?', [r.fulfilled_line_id]), req) : null })));
  }));

  app.delete('/api/requests/:id', auth('student'), wrap((req, res) => {
    const r = db.run("UPDATE line_requests SET status='closed' WHERE id=? AND student_id=?", [Number(req.params.id), req.user.id]);
    if (!r.changes) fail(404, 'الطلب غير موجود');
    res.json({ ok: true });
  }));

  function demandGroups() {
    const rows = db.all("SELECT r.*, u.rider_type FROM line_requests r JOIN users u ON u.id=r.student_id WHERE r.status='open' ORDER BY r.depart_time");
    const groups = [];
    for (const r of rows) {
      const m = geo.timeToMin(r.depart_time);
      const aud = r.rider_type === 'staff' ? 'staff' : 'students';
      let g = groups.find((x) => x.university === r.university && x.area === r.area && Math.abs(x.min - m) <= 30 && x.gender === r.gender_pref && x.audience === aud);
      if (!g) { g = { key: `${r.area}|${r.university}|${r.depart_time}|${r.gender_pref}|${aud}`, area: r.area, university: r.university, time: r.depart_time, min: m, gender: r.gender_pref, audience: aud, count: 0, request_ids: [], lat: 0, lng: 0, max_prices: [], plans: {} }; groups.push(g); }
      g.count++; g.request_ids.push(r.id);
      if (r.lat != null) { g.lat += r.lat; g.lng += r.lng; }
      if (r.max_price) g.max_prices.push(r.max_price);
      g.plans[r.plan] = (g.plans[r.plan] || 0) + 1;
    }
    return groups.map((g) => ({ ...g, lat: g.lat / g.count || null, lng: g.lng / g.count || null, budget: g.max_prices.length ? Math.min(...g.max_prices) : null }));
  }

  app.get('/api/driver/demand', auth('driver'), wrap((req, res) => {
    res.json(demandGroups().sort((a, b) => b.count - a.count).map(({ request_ids, max_prices, min, ...g }) => g));
  }));

  // ── التقييم ──
  app.post('/api/ratings', auth('student'), wrap((req, res) => {
    const b = req.body || {};
    const lineId = Number(b.line_id);
    const line = db.get('SELECT * FROM lines WHERE id=?', [lineId]);
    if (!line) fail(404, 'الخط غير موجود');
    const had = db.get("SELECT id FROM subscriptions WHERE line_id=? AND student_id=? AND status IN ('active','ended') AND start_date<=?", [lineId, req.user.id, todayStr(req)]);
    if (!had) fail(403, 'تكدر تقيّم بس الخط اللي ركبت بيه');
    const stars = Number(b.stars);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail(400, 'التقييم من 1 إلى 5');
    const sub = (k) => { const v = Number(b[k]); return Number.isInteger(v) && v >= 1 && v <= 5 ? v : null; };
    const week = isoWeek(todayStr(req));
    if (db.get('SELECT id FROM ratings WHERE student_id=? AND line_id=? AND week=?', [req.user.id, lineId, week])) fail(409, 'قيّمت هذا الأسبوع، تكدر تقيم مرة ثانية الأسبوع الجاي');
    db.tx(() => {
      db.run('INSERT INTO ratings (driver_id,student_id,line_id,stars,punctuality,safety,cleanliness,comment,week) VALUES (?,?,?,?,?,?,?,?,?)',
        [line.driver_id, req.user.id, lineId, stars, sub('punctuality'), sub('safety'), sub('cleanliness'), cleanStr(b.comment, 300) || null, week]);
      db.run('UPDATE drivers SET rating_sum = rating_sum + ?, rating_count = rating_count + 1 WHERE user_id=?', [stars, line.driver_id]);
    });
    notify(line.driver_id, `وصلك تقييم ${'★'.repeat(stars)}`, cleanStr(b.comment, 80), 'rating');
    const d = db.get('SELECT rating_sum, rating_count FROM drivers WHERE user_id=?', [line.driver_id]);
    if (d.rating_count >= 5 && d.rating_sum / d.rating_count < 3.5) notifyAdmins('سايق تقييمه نزل تحت 3.5', `#${line.driver_id}`, 'rating');
    res.status(201).json({ ok: true });
  }));

  // ── ولي الأمر ──
  app.post('/api/parent/link', auth('parent'), rateLimit('link', 20, 10 * 60000), wrap((req, res) => {
    const code = cleanStr(req.body?.code, 10).toUpperCase();
    const st = db.get("SELECT id,name FROM users WHERE role='student' AND link_code=?", [code]);
    if (!st) fail(404, 'الكود غلط — اطلبه من صفحة حساب الطالب');
    db.run('INSERT OR IGNORE INTO parent_links (parent_id,student_id) VALUES (?,?)', [req.user.id, st.id]);
    notify(st.id, 'ولي أمر ربط حسابه بحسابك', req.user.name, 'parent');
    res.json({ ok: true, student: st });
  }));

  app.delete('/api/student/parents/:pid', auth('student'), wrap((req, res) => {
    db.run('DELETE FROM parent_links WHERE parent_id=? AND student_id=?', [Number(req.params.pid), req.user.id]);
    db.run('UPDATE users SET link_code=? WHERE id=?', [randCode(), req.user.id]); // كود جديد حتى ما يرجع يربط
    res.json({ ok: true });
  }));

  app.get('/api/parent/children', auth('parent'), wrap((req, res) => {
    const kids = db.all('SELECT u.id,u.name,u.phone,u.university,u.wallet,u.live_lat,u.live_lng,u.live_at FROM parent_links p JOIN users u ON u.id=p.student_id WHERE p.parent_id=?', [req.user.id]);
    res.json(kids.map((k) => ({ ...k, subscriptions: studentSubs(k.id, req) })));
  }));

  // ── الطوارئ والبلاغات ──
  app.post('/api/sos', auth('student'), wrap((req, res) => {
    const lat = num(req.body?.lat), lng = num(req.body?.lng);
    if (isNum(lat) && isNum(lng)) db.run("UPDATE users SET live_lat=?, live_lng=?, live_at=datetime('now') WHERE id=?", [lat, lng, req.user.id]);
    const sub = db.get("SELECT s.line_id, l.title, l.driver_id FROM subscriptions s JOIN lines l ON l.id=s.line_id WHERE s.student_id=? AND s.status='active' ORDER BY s.id DESC LIMIT 1", [req.user.id]);
    const dp = sub ? driverPublic(sub.driver_id) : null;
    const body = `${req.user.name} — ${req.user.phone}${dp ? ` | السايق: ${dp.name} ${dp.car_model || ''} ${dp.plate || ''}` : ''}${isNum(lat) ? ` | https://maps.google.com/?q=${lat},${lng}` : ''}`;
    db.run('INSERT INTO reports (reporter_id,kind,line_id,target_id,body,lat,lng) VALUES (?,?,?,?,?,?,?)', [req.user.id, 'sos', sub?.line_id ?? null, sub?.driver_id ?? null, body, lat, lng]);
    notifyParents(req.user.id, '🚨 نداء طوارئ', body, 'sos');
    notifyAdmins('🚨 نداء طوارئ', body, 'sos');
    res.json({ ok: true });
  }));

  app.post('/api/reports', auth(), wrap((req, res) => {
    const b = req.body || {};
    const body = cleanStr(b.body, 600);
    if (body.length < 3) fail(400, 'اكتب تفاصيل البلاغ');
    const kind = ['driver', 'student', 'app', 'other'].includes(b.kind) ? b.kind : 'other';
    db.run('INSERT INTO reports (reporter_id,kind,line_id,body) VALUES (?,?,?,?)', [req.user.id, kind, num(b.line_id), body]);
    notifyAdmins('بلاغ جديد', body.slice(0, 80), 'report');
    res.status(201).json({ ok: true });
  }));

  // ── الإشعارات والمحفظة ──
  app.get('/api/notifications', auth(), wrap((req, res) => {
    res.json({
      items: db.all('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50', [req.user.id]),
      unread: db.get('SELECT COUNT(*) AS c FROM notifications WHERE user_id=? AND read=0', [req.user.id]).c,
    });
  }));
  app.post('/api/notifications/read', auth(), wrap((req, res) => { db.run('UPDATE notifications SET read=1 WHERE user_id=?', [req.user.id]); res.json({ ok: true }); }));

  app.get('/api/wallet', auth('student'), wrap((req, res) => {
    res.json({ balance: req.user.wallet, tx: db.all('SELECT * FROM wallet_tx WHERE user_id=? ORDER BY id DESC LIMIT 50', [req.user.id]) });
  }));

  // ── البطاقات والتسديد التلقائي ──
  const methodView = (m) => ({ id: m.id, brand: m.brand, last4: m.last4, exp: `${String(m.exp_month).padStart(2, '0')}/${String(m.exp_year).slice(-2)}`, label: cardLabel(m), provider: m.provider });
  app.get('/api/payment-methods', auth('student', 'parent'), wrap((req, res) => {
    res.json({ provider: gateway.provider(), methods: db.all('SELECT * FROM payment_methods WHERE user_id=? AND active=1 ORDER BY id DESC', [req.user.id]).map(methodView) });
  }));
  app.post('/api/payment-methods/session', auth('student', 'parent'), wrap((req, res) => {
    try { res.json(gateway.createCardSession(req.user.id, `${req.protocol || 'https'}://${req.headers.host || ''}/#/account`)); }
    catch (e) { if (e.status) fail(e.status, e.message); throw e; }
  }));
  // بالتجربة بس: بطاقة ماستر تجريبية (ما ينكتب أي رقم بطاقة حقيقي)
  app.post('/api/payment-methods/demo', auth('student', 'parent'), wrap((req, res) => {
    if (!gateway.isDemo()) fail(404, 'غير موجود');
    if (db.get('SELECT COUNT(*) AS c FROM payment_methods WHERE user_id=? AND active=1', [req.user.id]).c >= 5) fail(400, 'عندك 5 بطاقات، احذف وحدة أولاً');
    const c = gateway.demoCard(req.body?.kind === 'decline' ? 'decline' : 'ok');
    const { id } = db.run('INSERT INTO payment_methods (user_id,provider,token,brand,last4,exp_month,exp_year) VALUES (?,?,?,?,?,?,?)', [req.user.id, c.provider, c.token, c.brand, c.last4, c.exp_month, c.exp_year]);
    res.status(201).json(methodView(db.get('SELECT * FROM payment_methods WHERE id=?', [id])));
  }));
  // إشعار البوابة الحقيقية لما المستخدم يحفظ بطاقته (موقّع بـ PAYMENT_WEBHOOK_SECRET)
  app.post('/api/payments/webhook', wrap((req, res) => {
    if (!gateway.verifyWebhook(req.rawBody || '', req.headers['x-signature'])) fail(401, 'توقيع غير صالح');
    const b = req.body || {};
    if (b.event === 'card.saved') {
      const uid = Number(b.customer || b.user_id);
      if (!db.get('SELECT id FROM users WHERE id=?', [uid])) fail(404, 'المستخدم غير موجود');
      db.run('INSERT INTO payment_methods (user_id,provider,token,brand,last4,exp_month,exp_year) VALUES (?,?,?,?,?,?,?)',
        [uid, gateway.provider(), cleanStr(b.token, 300), cleanStr(b.brand, 20).toLowerCase() || 'mastercard', cleanStr(b.last4, 4), Number(b.exp_month) || null, Number(b.exp_year) || null]);
      notify(uid, 'انضافت بطاقتك ✅', `${cleanStr(b.brand, 20)} •••• ${cleanStr(b.last4, 4)}`, 'pay');
    }
    res.json({ ok: true });
  }));
  app.delete('/api/payment-methods/:id', auth('student', 'parent'), wrap((req, res) => {
    const m = db.get('SELECT * FROM payment_methods WHERE id=? AND user_id=? AND active=1', [Number(req.params.id), req.user.id]);
    if (!m) fail(404, 'البطاقة غير موجودة');
    db.run('UPDATE payment_methods SET active=0 WHERE id=?', [m.id]);
    const subs = db.all("SELECT * FROM subscriptions WHERE payment_method_id=? AND auto_renew=1 AND status IN ('active','pending','waitlist')", [m.id]);
    subs.forEach((s) => stopAutopay(s, 'انحذفت البطاقة المربوطة بالاشتراك'));
    res.json({ ok: true, stopped: subs.length });
  }));
  // تشغيل/إيقاف التسديد التلقائي (الطالب أو ولي الأمر ببطاقته)
  app.post('/api/subscriptions/:id/autopay', auth('student', 'parent'), wrap(async (req, res) => {
    const s = subForStudentOrParent(req, req.params.id);
    if (!['active', 'pending', 'waitlist'].includes(s.status)) fail(400, 'الاشتراك منتهي');
    const line = db.get('SELECT * FROM lines WHERE id=?', [s.line_id]);
    if (req.body?.enabled === false) {
      db.run('UPDATE subscriptions SET auto_renew=0 WHERE id=?', [s.id]);
      return res.json({ ok: true, enabled: false });
    }
    const pm = db.get('SELECT * FROM payment_methods WHERE id=? AND user_id=? AND active=1', [Number(req.body?.payment_method_id), req.user.id]);
    if (!pm) fail(400, 'اختار بطاقة');
    db.run('UPDATE subscriptions SET auto_renew=1, payment_method_id=?, payer_id=?, fail_count=0, last_bill_attempt=NULL WHERE id=?', [pm.id, req.user.id, s.id]);
    let payment = null;
    const fresh = db.get('SELECT * FROM subscriptions WHERE id=?', [s.id]);
    if (fresh.status === 'active' && !fresh.paid) {
      const r = await chargeSubscription(fresh, line, 'first');
      if (!r.ok) failNotice(fresh, line, r.error);
      payment = { ok: r.ok, amount: r.amount, error: r.error };
    }
    if (req.user.role === 'parent') notify(s.student_id, 'ولي أمرك فعّل التسديد التلقائي ✅', `${line.title} — ${cardLabel(pm)}`, 'pay');
    res.json({ ok: true, enabled: true, payment });
  }));
  app.post('/api/admin/billing/run', auth('admin'), wrap(async (req, res) => res.json(await runBilling(req))));

  // ── أرباح السايق ──
  app.get('/api/driver/earnings', auth('driver'), wrap((req, res) => {
    const pays = db.all('SELECT p.*, s.plan, l.title, u.name FROM payments p JOIN subscriptions s ON s.id=p.subscription_id JOIN lines l ON l.id=s.line_id JOIN users u ON u.id=s.student_id WHERE l.driver_id=? ORDER BY p.id DESC', [req.user.id]);
    const unpaid = db.all("SELECT s.id,s.price,s.plan,s.start_date,u.name,l.title FROM subscriptions s JOIN lines l ON l.id=s.line_id JOIN users u ON u.id=s.student_id WHERE l.driver_id=? AND s.status='active' AND s.paid=0", [req.user.id]);
    const settled = db.get('SELECT COALESCE(SUM(amount),0) AS s FROM commission_settlements WHERE driver_id=?', [req.user.id]).s;
    const cashCommission = pays.filter((p) => p.method === 'cash').reduce((a, p) => a + p.commission, 0);
    const commission = pays.reduce((a, p) => a + p.commission, 0);
    const money = driverMoney(req.user.id);
    res.json({
      ...money,
      collected: pays.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amount, 0),
      commission_total: commission, commission_settled: settled, commission_due: cashCommission - settled,
      net: pays.reduce((a, p) => a + p.amount + p.wallet_used, 0) - commission,
      unpaid, unpaid_total: unpaid.reduce((a, u) => a + u.price, 0), payments: pays,
    });
  }));

  // ── الإدارة ──
  app.get('/api/admin/stats', auth('admin'), wrap((req, res) => {
    const c = (sql, p = []) => db.get(sql, p).c;
    const commission = db.get('SELECT COALESCE(SUM(commission),0) AS c FROM payments').c;
    const settled = db.get('SELECT COALESCE(SUM(amount),0) AS c FROM commission_settlements').c;
    const cashComm = db.get("SELECT COALESCE(SUM(commission),0) AS c FROM payments WHERE method='cash'").c;
    res.json({
      students: c("SELECT COUNT(*) AS c FROM users WHERE role='student' AND phone NOT LIKE 'deleted-%'"),
      parents: c("SELECT COUNT(*) AS c FROM users WHERE role='parent'"),
      drivers: c("SELECT COUNT(*) AS c FROM drivers WHERE status='approved'"),
      drivers_pending: c("SELECT COUNT(*) AS c FROM drivers WHERE status='pending'"),
      lines: c('SELECT COUNT(*) AS c FROM lines WHERE active=1'),
      subscriptions: c("SELECT COUNT(*) AS c FROM subscriptions WHERE status='active'"),
      subscriptions_value: db.get("SELECT COALESCE(SUM(price),0) AS c FROM subscriptions WHERE status='active'").c,
      commission_earned: commission, commission_settled: settled, commission_due: cashComm - settled,
      commission_expected: db.get("SELECT COALESCE(SUM(commission),0) AS c FROM subscriptions WHERE status='active' AND paid=0").c,
      card_collected: db.get("SELECT COALESCE(SUM(amount),0) AS c FROM payments WHERE method<>'cash'").c,
      payouts_due: db.all("SELECT user_id FROM drivers").reduce((a, d) => a + Math.max(0, driverMoney(d.user_id).payout_due), 0),
      autopay_subs: c("SELECT COUNT(*) AS c FROM subscriptions WHERE status='active' AND auto_renew=1"),
      open_reports: c("SELECT COUNT(*) AS c FROM reports WHERE status='open'"),
      open_missed: c("SELECT COUNT(*) AS c FROM missed_reports WHERE status='open'"),
      open_requests: c("SELECT COUNT(*) AS c FROM line_requests WHERE status='open'"),
      demand: demandGroups().sort((a, b) => b.count - a.count).slice(0, 10).map(({ request_ids, max_prices, min, ...g }) => g),
    });
  }));

  app.get('/api/admin/drivers', auth('admin'), wrap((req, res) => {
    const st = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    res.json(db.all("SELECT u.id,u.name,u.phone,u.gender,u.created_at,d.* FROM drivers d JOIN users u ON u.id=d.user_id WHERE d.status=? AND u.phone NOT LIKE 'deleted-%' ORDER BY u.id DESC", [st])
      .map((d) => ({ ...d, id_photo: `/api/files/id/${d.id}`, face_photo: `/api/files/face/${d.id}`, car_photo: `/api/files/car/${d.id}`,
        rating: d.rating_count ? Math.round((d.rating_sum / d.rating_count) * 10) / 10 : null })));
  }));

  app.post('/api/admin/drivers/:id/:action', auth('admin'), wrap((req, res) => {
    const id = Number(req.params.id);
    const d = db.get('SELECT * FROM drivers WHERE user_id=?', [id]);
    if (!d) fail(404, 'السايق غير موجود');
    if (req.params.action === 'approve') {
      db.run("UPDATE drivers SET status='approved', reject_reason=NULL WHERE user_id=?", [id]);
      notify(id, 'تم توثيق حسابك ✓', 'هسه تكدر تضيف خطوطك وتستقبل الطلاب', 'verify');
    } else if (req.params.action === 'reject') {
      const reason = cleanStr(req.body?.reason, 200) || 'الوثائق غير واضحة';
      db.run("UPDATE drivers SET status='rejected', reject_reason=? WHERE user_id=?", [reason, id]);
      notify(id, 'ما انقبل التوثيق', reason + ' — ارفع الوثائق مرة ثانية', 'verify');
    } else fail(404, 'غير موجود');
    res.json({ ok: true });
  }));

  app.get('/api/admin/reports', auth('admin'), wrap((req, res) => {
    res.json(db.all('SELECT r.*, u.name AS reporter, u.phone AS reporter_phone FROM reports r JOIN users u ON u.id=r.reporter_id ORDER BY (r.status=\'open\') DESC, r.id DESC LIMIT 100'));
  }));
  app.post('/api/admin/reports/:id/resolve', auth('admin'), wrap((req, res) => {
    db.run("UPDATE reports SET status='resolved' WHERE id=?", [Number(req.params.id)]); res.json({ ok: true });
  }));

  app.get('/api/admin/missed', auth('admin'), wrap((req, res) => {
    res.json(db.all("SELECT m.*, u.name AS student, l.title, l.driver_id, du.name AS driver FROM missed_reports m JOIN users u ON u.id=m.student_id JOIN lines l ON l.id=m.line_id JOIN users du ON du.id=l.driver_id ORDER BY (m.status='open') DESC, m.id DESC LIMIT 100"));
  }));
  app.post('/api/admin/missed/:id/:action', auth('admin'), wrap((req, res) => {
    const m = db.get('SELECT * FROM missed_reports WHERE id=?', [Number(req.params.id)]);
    if (!m) fail(404, 'غير موجود');
    if (m.status !== 'open') fail(400, 'تمت مراجعته من قبل');
    const line = db.get('SELECT * FROM lines WHERE id=?', [m.line_id]);
    if (req.params.action === 'approve') {
      const sub = db.get('SELECT plan FROM subscriptions WHERE line_id=? AND student_id=? ORDER BY id DESC LIMIT 1', [m.line_id, m.student_id]);
      const credit = tripCredit(line, sub ? sub.plan : 'monthly');
      db.tx(() => {
        db.run("UPDATE missed_reports SET status='approved', credit=? WHERE id=?", [credit, m.id]);
        creditStudent(m.student_id, credit, 'تعويض: الخط ما اجه (بعد المراجعة)', `missed:${m.id}`);
        db.run('UPDATE drivers SET missed_count = missed_count + 1 WHERE user_id=?', [line.driver_id]);
      });
      notify(m.student_id, 'انقبل بلاغك', `انضافلك ${credit.toLocaleString('en')} د.ع`, 'missed');
      notify(line.driver_id, 'الإدارة قبلت بلاغ "ما اجه"', m.date, 'missed');
    } else if (req.params.action === 'reject') {
      db.run("UPDATE missed_reports SET status='rejected' WHERE id=?", [m.id]);
      notify(m.student_id, 'ما انقبل بلاغك', 'حسب سجل الرحلة السايق وصل', 'missed');
    } else fail(404, 'غير موجود');
    res.json({ ok: true });
  }));

  app.get('/api/admin/commissions', auth('admin'), wrap((req, res) => {
    const rows = db.all(`SELECT u.id, u.name, u.phone,
      (SELECT COALESCE(SUM(p.commission),0) FROM payments p JOIN subscriptions s ON s.id=p.subscription_id JOIN lines l ON l.id=s.line_id WHERE l.driver_id=u.id AND p.method='cash') AS earned,
      (SELECT COALESCE(SUM(amount),0) FROM commission_settlements c WHERE c.driver_id=u.id) AS settled,
      0 AS x
      FROM users u JOIN drivers d ON d.user_id=u.id WHERE d.status='approved'`);
    res.json(rows.map(({ x, ...r }) => ({ ...r, ...driverMoney(r.id), due: r.earned - r.settled })));
  }));
  app.post('/api/admin/commissions/settle', auth('admin'), wrap((req, res) => {
    const did = Number(req.body?.driver_id), amount = Number(req.body?.amount);
    if (!db.get('SELECT user_id FROM drivers WHERE user_id=?', [did])) fail(404, 'السايق غير موجود');
    if (!Number.isInteger(amount) || amount <= 0) fail(400, 'المبلغ غير صحيح');
    db.run('INSERT INTO commission_settlements (driver_id,amount) VALUES (?,?)', [did, amount]);
    notify(did, 'تم استلام عمولة المسار', `${amount.toLocaleString('en')} د.ع — شكراً`, 'commission');
    res.json({ ok: true });
  }));

  // المسار يحوّل للسايق فلوس الدفع بالبطاقة بعد خصم العمولة
  app.post('/api/admin/payouts', auth('admin'), wrap((req, res) => {
    const did = Number(req.body?.driver_id), amount = Number(req.body?.amount);
    if (!db.get('SELECT user_id FROM drivers WHERE user_id=?', [did])) fail(404, 'السايق غير موجود');
    if (!Number.isInteger(amount) || amount <= 0) fail(400, 'المبلغ غير صحيح');
    const due = driverMoney(did).payout_due;
    if (amount > due) fail(400, `المبلغ أكثر من المستحق (${fmtIqd(Math.max(0, due))})`);
    db.run('INSERT INTO driver_payouts (driver_id,amount) VALUES (?,?)', [did, amount]);
    notify(did, 'وصلك تحويل من المسار 💰', `${fmtIqd(amount)} — فلوس الاشتراكات المدفوعة بالبطاقة`, 'payout');
    res.json({ ok: true });
  }));

  app.get('/api/admin/users', auth('admin'), wrap((req, res) => {
    const q = `%${cleanStr(req.query.q, 40)}%`;
    const role = ['student', 'driver', 'parent', 'admin'].includes(req.query.role) ? req.query.role : null;
    res.json(db.all(`SELECT id,role,rider_type,name,phone,gender,university,area,wallet,blocked,created_at FROM users WHERE phone NOT LIKE 'deleted-%' AND (name LIKE ? OR phone LIKE ?) ${role ? 'AND role=?' : ''} ORDER BY id DESC LIMIT 200`,
      role ? [q, q, role] : [q, q]));
  }));
  app.post('/api/admin/users/:id/block', auth('admin'), wrap((req, res) => {
    const u = db.get('SELECT * FROM users WHERE id=?', [Number(req.params.id)]);
    if (!u) fail(404, 'المستخدم غير موجود');
    if (u.role === 'admin') fail(400, 'ما تكدر توقف حساب إدارة');
    const blocked = req.body?.blocked === false ? 0 : 1;
    db.run('UPDATE users SET blocked=? WHERE id=?', [blocked, u.id]);
    if (blocked) db.run('DELETE FROM sessions WHERE user_id=?', [u.id]);
    res.json({ ok: true, blocked: !!blocked });
  }));

  app.get('/api/admin/holidays', auth('admin'), wrap((req, res) => res.json(db.all('SELECT * FROM holidays ORDER BY date'))));
  app.post('/api/admin/holidays', auth('admin'), wrap((req, res) => {
    if (!isDate(req.body?.date)) fail(400, 'التاريخ غير صحيح');
    db.run('INSERT OR REPLACE INTO holidays (date,title) VALUES (?,?)', [req.body.date, cleanStr(req.body.title, 80) || 'عطلة']);
    res.json({ ok: true });
  }));
  app.delete('/api/admin/holidays/:date', auth('admin'), wrap((req, res) => { db.run('DELETE FROM holidays WHERE date=?', [req.params.date]); res.json({ ok: true }); }));

  // ── أخطاء ──
  app.use('/api', (req, res) => res.status(404).json({ error: 'غير موجود' }));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'الملف كبير' });
    if (err instanceof SyntaxError && err.body) return res.status(400).json({ error: 'بيانات غير صالحة' });
    if (err instanceof HttpError || (err.status && err.status < 500)) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'صار خطأ بالسيرفر' });
  });
  // أي مسار ثاني يرجع الواجهة
  app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
  app.runBilling = runBilling;
  app.issueSession = issueSession; // لنسخة التجربة
  return app;
}

module.exports = { createApp, hashPassword, checkPassword };
