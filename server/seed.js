// بيانات تجريبية حتى تجرب التطبيق مباشرة: npm run seed
const fs = require('fs');
const path = require('path');
const db = require('./db');
const { hashPassword } = require('./app');
const { seedData } = require('./seed-data');

const UPLOAD_DIR = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'uploads');

(async () => {
  if (fs.existsSync(db.DB_FILE) && !process.argv.includes('--force')) {
    console.log('قاعدة البيانات موجودة. إذا تريد تمسحها وتعيد البيانات التجريبية: npm run seed -- --force');
    process.exit(0);
  }
  if (fs.existsSync(db.DB_FILE)) fs.unlinkSync(db.DB_FILE);
  await db.init();
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  seedData(db, hashPassword, (name, content) => fs.writeFileSync(path.join(UPLOAD_DIR, name), content));
  db.saveNow();
  console.log(`
✓ انضافت البيانات التجريبية. الرمز لكل الحسابات: 123456 (الإدارة: admin123)
  طالبة:       07711111111  (زهراء — مشتركة بخط أبو محمد)
  طالب:        07722222222
  طالبة جديدة: 07733333333  (بدون اشتراك — جرب البحث الذكي)
  ولي أمر:     07744444444  (مربوط بزهراء)
  سايق:        07801111111  (أبو محمد)
  سايقة:       07802222222  (أم علي — خط بنات)
  سايق جديد:   07804444444  (بانتظار التوثيق)
  الإدارة:     07700000000
`);
  process.exit(0);
})();
