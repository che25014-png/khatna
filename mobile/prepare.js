// يجهز محتوى التطبيق قبل البناء
//   node prepare.js demo  → نسخة العرض: تشتغل بدون إنترنت وبيها بيانات تجريبية ولوحة التجربة
//   ALMASAR_API=https://api.example.com node prepare.js live → نسخة المتاجر: الواجهة داخل التطبيق، والبيانات من السيرفر
//   ENABLE_PUSH=1 → يفعّل إشعارات الموبايل (لازم google-services.json بمجلد android/app)
const fs = require('fs');
const path = require('path');

const mode = process.argv[2] || 'demo';
const root = path.join(__dirname, '..');
const www = path.join(__dirname, 'www');
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });
const cfgPath = path.join(__dirname, 'capacitor.config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
cfg.server = cfg.server || {};
delete cfg.server.url; // المحتوى دائماً داخل التطبيق (آبل ترفض التطبيق اللي بس يفتح موقع)

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}

if (mode === 'demo') {
  const src = path.join(root, 'dist', 'almasar-mvp.html');
  if (!fs.existsSync(src)) { console.error('ابني نسخة التجربة أولاً: npm run build:demo (من مجلد المشروع)'); process.exit(1); }
  fs.copyFileSync(src, path.join(www, 'index.html'));
  console.log('✓ نسخة العرض (بدون إنترنت)');
} else if (mode === 'live') {
  const api = (process.env.ALMASAR_API || '').replace(/\/$/, '');
  if (!/^https:\/\/[^/]+/.test(api) && !(process.env.ALLOW_HTTP_API === '1' && /^http:\/\/localhost/.test(api))) { console.error('حط ALMASAR_API (رابط السيرفر، لازم يبدي بـ https://)'); process.exit(1); }
  copyDir(path.join(root, 'public'), www);
  const leaflet = path.join(path.dirname(require.resolve('leaflet/package.json', { paths: [root] })), 'dist');
  copyDir(leaflet, path.join(www, 'vendor', 'leaflet'));
  const push = process.env.ENABLE_PUSH === '1';
  const idx = path.join(www, 'index.html');
  let html = fs.readFileSync(idx, 'utf8');
  // خرائط: للإنتاج استخدم مزود خرائط بمفتاح (مثل MapTiler) بدل سيرفرات OpenStreetMap العامة
  const tiles = process.env.TILE_URL ? `window.ALMASAR_TILES=${JSON.stringify(process.env.TILE_URL)};window.ALMASAR_TILES_ATTR=${JSON.stringify(process.env.TILE_ATTR || '© OpenStreetMap')};` : '';
  const conf = `<script>window.ALMASAR_API=${JSON.stringify(api)};window.ALMASAR_PUSH=${push};window.ALMASAR_NATIVE=true;${tiles}</script>`;
  if (!html.includes('<script src="/app.js"></script>')) { console.error('index.html ما بيه app.js'); process.exit(1); }
  html = html.replace('<script src="/app.js"></script>', `${conf}\n  <script src="/app.js"></script>`).replace(/\s*<link rel="manifest"[^>]*>/, '');
  fs.writeFileSync(idx, html);
  console.log(`✓ نسخة المتاجر → ${api}${push ? ' (الإشعارات مفعلة)' : ''}`);
} else {
  console.error('الوضع لازم demo أو live'); process.exit(1);
}
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
