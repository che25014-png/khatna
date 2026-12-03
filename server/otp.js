// رمز التحقق (OTP) — يرسل بالواتساب (Green API) أو SMS (webhook) أو يطبع بالكونسول للتجربة
// OTP_PROVIDER = console | greenapi | webhook
const crypto = require('crypto');

const provider = () => process.env.OTP_PROVIDER || 'console';
const enabled = () => true;
const required = () => process.env.REQUIRE_OTP === '1';
const isProd = () => process.env.NODE_ENV === 'production';
const SECRET = () => process.env.OTP_SECRET || 'almasar-dev-secret';
const TTL_MS = 5 * 60 * 1000;
const COOLDOWN_MS = 60 * 1000;

const hash = (phone, code) => crypto.createHash('sha256').update(`${SECRET()}|${phone}|${code}`).digest('hex');
const intlPhone = (p) => '964' + String(p).replace(/^0/, ''); // 07xx → 9647xx

async function deliver(phone, code) {
  const message = `رمز التحقق بالمسار: ${code}\nلا تشاركه ويه أحد. ينتهي بعد 5 دقايق.`;
  const p = provider();
  if (p === 'greenapi') {
    const id = process.env.GREEN_API_INSTANCE, token = process.env.GREEN_API_TOKEN;
    const host = process.env.GREEN_API_HOST || 'https://api.green-api.com';
    const r = await fetch(`${host}/waInstance${id}/sendMessage/${token}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chatId: `${intlPhone(phone)}@c.us`, message }),
    });
    if (!r.ok) throw new Error('Green API ' + r.status);
  } else if (p === 'webhook') {
    const r = await fetch(process.env.OTP_WEBHOOK_URL, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(process.env.OTP_WEBHOOK_KEY ? { authorization: `Bearer ${process.env.OTP_WEBHOOK_KEY}` } : {}) },
      body: JSON.stringify({ phone, phone_intl: intlPhone(phone), message, code }),
    });
    if (!r.ok) throw new Error('webhook ' + r.status);
  } else {
    console.log(`[OTP] ${phone}: ${code}`);
  }
}

// يرجع { dev_code } بس بوضع التجربة (console وغير production)
async function request(db, phone, purpose) {
  const last = db.get('SELECT * FROM otp_codes WHERE phone=? AND purpose=? ORDER BY id DESC LIMIT 1', [phone, purpose]);
  if (last && Date.now() - Date.parse(String(last.created_at).replace(' ', 'T') + 'Z') < COOLDOWN_MS) {
    const e = new Error('انتظر دقيقة قبل ما تطلب رمز جديد'); e.status = 429; throw e;
  }
  const hourCount = db.get("SELECT COUNT(*) AS c FROM otp_codes WHERE phone=? AND created_at > datetime('now','-1 hour')", [phone]).c;
  if (hourCount >= 5) { const e = new Error('طلبت رموز كثيرة، حاول بعد ساعة'); e.status = 429; throw e; }
  const code = String(crypto.randomInt(1000000)).padStart(6, '0');
  db.run('INSERT INTO otp_codes (phone,code_hash,purpose,expires_at) VALUES (?,?,?,?)', [phone, hash(phone, code), purpose, Date.now() + TTL_MS]);
  await deliver(phone, code);
  return provider() === 'console' && !isProd() ? { dev_code: code } : {};
}

function verify(db, phone, code, purpose) {
  const row = db.get('SELECT * FROM otp_codes WHERE phone=? AND purpose=? AND used=0 ORDER BY id DESC LIMIT 1', [phone, purpose]);
  const bad = (msg, st = 400) => { const e = new Error(msg); e.status = st; throw e; };
  if (!row) bad('اطلب رمز أولاً');
  if (row.expires_at < Date.now()) bad('الرمز انتهى، اطلب رمز جديد');
  if (row.attempts >= 5) bad('محاولات كثيرة، اطلب رمز جديد', 429);
  if (row.code_hash !== hash(phone, String(code || '').trim())) {
    db.run('UPDATE otp_codes SET attempts = attempts + 1 WHERE id=?', [row.id]);
    bad('الرمز غلط');
  }
  db.run('UPDATE otp_codes SET used=1 WHERE id=?', [row.id]);
  return true;
}

// تذكرة قصيرة بعد التحقق حتى يكمل التسجيل
const tickets = new Map();
function issueTicket(phone) {
  const t = crypto.randomBytes(16).toString('hex');
  tickets.set(t, { phone, exp: Date.now() + 15 * 60 * 1000 });
  return t;
}
function useTicket(t, phone) {
  const v = tickets.get(t);
  if (!v || v.exp < Date.now() || v.phone !== phone) return false;
  tickets.delete(t);
  return true;
}

module.exports = { request, verify, issueTicket, useTicket, enabled, required, provider };
