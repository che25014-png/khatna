// تشغيل السيرفر
// نقرا .env إذا موجود (بدون مكتبات)
(function loadEnv() {
  const fs = require('fs'), path = require('path');
  const f = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
})();
const db = require('./db');
const { createApp, hashPassword } = require('./app');

const PORT = Number(process.env.PORT || 3000);

async function start() {
  await db.init();
  // حساب الإدارة الافتراضي (غيّر الرمز من صفحة الحساب بعد أول دخول)
  const adminPhone = process.env.ADMIN_PHONE || '07700000000';
  if (process.env.NODE_ENV === 'production' && (process.env.OTP_SECRET || '').length < 16) console.warn('⚠️  حط OTP_SECRET طويل بالـ .env قبل الإطلاق');
  if (!db.get("SELECT id FROM users WHERE role='admin'")) {
    db.run("INSERT INTO users (role,name,phone,pass_hash) VALUES ('admin','إدارة المسار',?,?)", [adminPhone, hashPassword(process.env.ADMIN_PASSWORD || 'admin123')]);
    console.log(`✓ انعمل حساب الإدارة: ${adminPhone} / ${process.env.ADMIN_PASSWORD || 'admin123'}`);
  }
  const app = createApp();
  const server = app.listen(PORT, () => console.log(`\n🚐 المسار شغال على: http://localhost:${PORT}\n`));
  const shutdown = () => { try { db.saveNow(); } catch (e) {} server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

if (require.main === module) start();
module.exports = { start };
