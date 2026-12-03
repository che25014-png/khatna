// يجهز محتوى التطبيق قبل البناء
//   node prepare.js demo  → نسخة العرض: تشتغل بدون إنترنت وبيها بيانات تجريبية ولوحة التجربة
//   APP_URL=https://almasar.example node prepare.js live → يفتح السيرفر الحقيقي
const fs = require('fs');
const path = require('path');
const mode = process.argv[2] || 'demo';
const www = path.join(__dirname, 'www');
fs.mkdirSync(www, { recursive: true });
const cfgPath = path.join(__dirname, 'capacitor.config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

if (mode === 'demo') {
  const src = path.join(__dirname, '..', 'dist', 'almasar-mvp.html');
  if (!fs.existsSync(src)) { console.error('ابني نسخة التجربة أولاً: npm run build:demo (من مجلد المشروع)'); process.exit(1); }
  fs.copyFileSync(src, path.join(www, 'index.html'));
  delete cfg.server.url;
  console.log('✓ نسخة العرض (بدون إنترنت)');
} else {
  const url = process.env.APP_URL;
  if (!url || !/^https:\/\//.test(url)) { console.error('حط APP_URL (لازم https)'); process.exit(1); }
  fs.writeFileSync(path.join(www, 'index.html'), '<!doctype html><meta charset="utf-8"><body style="font-family:Tahoma;text-align:center;padding-top:40vh;direction:rtl">المسار يحتاج إنترنت…</body>');
  cfg.server.url = url;
  console.log('✓ النسخة الحقيقية →', url);
}
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
