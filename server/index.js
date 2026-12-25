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
const { createApp, hashPassword, checkPassword } = require('./app');

const PORT = Number(process.env.PORT || 3000);

async function start() {
  await db.init();
  // حساب الإدارة الافتراضي (غيّر الرمز من صفحة الحساب بعد أول دخول)
  const isProd = process.env.NODE_ENV === 'production';
  const adminPhone = process.env.ADMIN_PHONE || '07700000000';
  const adminPass = process.env.ADMIN_PASSWORD || '';
  // بالإنتاج: ما نشتغل بأسرار ضعيفة
  if (isProd && (process.env.OTP_SECRET || '').length < 16) {
    console.error('✗ OTP_SECRET لازم يكون 16 حرف أو أكثر بالإنتاج — السيرفر ما راح يشتغل');
    process.exit(1);
  }
  if (!db.get("SELECT id FROM users WHERE role='admin'")) {
    if (isProd && (adminPass.length < 12 || !process.env.ADMIN_PHONE)) {
      console.error('✗ حط ADMIN_PHONE و ADMIN_PASSWORD (12 حرف أو أكثر) قبل أول تشغيل — السيرفر ما راح يشتغل');
      process.exit(1);
    }
    db.run("INSERT INTO users (role,name,phone,pass_hash) VALUES ('admin','إدارة المسار',?,?)", [adminPhone, hashPassword(adminPass || 'admin123')]);
    // ما نطبع الرمز باللوگ أبداً
    console.log(`✓ انعمل حساب الإدارة: ${adminPhone}${isProd ? '' : ' (رمز التجربة: admin123 إذا ما حطيت ADMIN_PASSWORD)'}`);
  }
  // تحذير إذا حساب إدارة بعده على الرمز الافتراضي
  if (isProd) {
    for (const a of db.all("SELECT phone, pass_hash FROM users WHERE role='admin' AND blocked=0")) {
      if (checkPassword('admin123', a.pass_hash)) console.error(`⚠️⚠️ حساب الإدارة ${a.phone} بعده على الرمز admin123 — غيّره هسه!`);
    }
  }
  const app = createApp();
  const server = app.listen(PORT, () => console.log(`\n🚐 المسار شغال على: http://localhost:${PORT}\n`));
  // التسديد التلقائي: كل 10 دقايق يسدد الجديد ويجدد اللي ينتهي اليوم
  const bill = () => app.runBilling().then((r) => { if (r.charged || r.renewed || r.failed) console.log('💳 billing', r); }).catch((e) => console.error('billing', e));
  setTimeout(bill, 5000);
  setInterval(bill, Number(process.env.BILLING_INTERVAL_MIN || 10) * 60000);
  const shutdown = () => { try { db.saveNow(); } catch (e) {} server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

if (require.main === module) start();
module.exports = { start };
