// إشعارات الموبايل (Firebase Cloud Messaging — HTTP v1)
// تشتغل لما تحط FCM_SERVICE_ACCOUNT (مسار ملف JSON أو محتواه) بالـ .env
const crypto = require('crypto');
const fs = require('fs');

let account = null, accessToken = null, tokenExp = 0;

function loadAccount() {
  if (account !== null) return account;
  const v = process.env.FCM_SERVICE_ACCOUNT;
  if (!v) { account = false; return account; }
  try { account = JSON.parse(v.trim().startsWith('{') ? v : fs.readFileSync(v, 'utf8')); }
  catch (e) { console.error('FCM: ملف حساب الخدمة غير صالح', e.message); account = false; }
  return account;
}
const enabled = () => !!loadAccount();
const b64url = (b) => Buffer.from(b).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

async function getAccessToken() {
  if (accessToken && Date.now() < tokenExp - 60000) return accessToken;
  const a = loadAccount();
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: a.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(a.private_key);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${b64url(sig)}` }),
  });
  const j = await res.json();
  if (!j.access_token) throw new Error('FCM token: ' + JSON.stringify(j));
  accessToken = j.access_token; tokenExp = Date.now() + j.expires_in * 1000;
  return accessToken;
}

// يرسل بالخلفية وما يوقف الطلب
function send(db, userId, title, body, kind) {
  if (!enabled()) return;
  const devices = db.all('SELECT token FROM devices WHERE user_id=?', [userId]);
  if (!devices.length) return;
  (async () => {
    try {
      const at = await getAccessToken();
      const a = loadAccount();
      for (const d of devices) {
        const r = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
          method: 'POST', headers: { authorization: `Bearer ${at}`, 'content-type': 'application/json' },
          body: JSON.stringify({ message: { token: d.token, notification: { title, body: body || '' }, data: { kind: String(kind || '') },
            android: { priority: 'high', notification: { sound: 'default', channel_id: 'trips' } }, apns: { payload: { aps: { sound: 'default' } } } } }),
        });
        if (r.status === 404 || r.status === 400) db.run('DELETE FROM devices WHERE token=?', [d.token]); // توكن منتهي
      }
    } catch (e) { console.error('FCM send failed:', e.message); }
  })();
}

module.exports = { send, enabled };
