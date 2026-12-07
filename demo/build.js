// يبني نسخة التجربة كملف HTML واحد: node demo/build.js
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const R = (...p) => path.join(__dirname, '..', ...p);
const shim = (n) => path.join(__dirname, 'shims', n);

(async () => {
  const out = await esbuild.build({
    entryPoints: [path.join(__dirname, 'server-entry.js')],
    bundle: true, platform: 'browser', format: 'iife', write: false, minify: true, target: 'es2019',
    alias: { express: shim('express.js'), fs: shim('fs.js'), path: shim('path.js'), crypto: shim('crypto.js'), 'sql.js': shim('sqljs.js') },
    inject: [shim('buffer-inject.js')],
    define: {
      'process.env': JSON.stringify({ NODE_ENV: 'test', DATA_DIR: '/data', TZ_OFFSET_MIN: '180', DISABLE_RATE_LIMIT: '1' }),
      __dirname: '"/srv/server"',
      // esbuild يحط production تلقائياً لما نصغّر الكود — لازم نثبّتها حتى تشتغل ساعة التجربة
      'process.env.NODE_ENV': '"test"',
    },
    logLevel: 'warning',
  });
  const serverJs = out.outputFiles[0].text;
  const js = (s) => s.replace(/<\/script/gi, '<\\/script');
  const css = (s) => s.replace(/<\/style/gi, '<\\/style');
  const read = (p) => fs.readFileSync(p, 'utf8');
  const leafletDir = path.join(path.dirname(require.resolve('leaflet/package.json')), 'dist');

  const PWA = process.argv.includes('--pwa');
  const pwaHead = PWA ? `<link rel="manifest" href="manifest.json">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="icon" href="icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<meta name="apple-mobile-web-app-title" content="المسار">` : '';
  const pwaScript = PWA ? `<script>if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));</script>` : '';
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1${PWA ? ', viewport-fit=cover' : ''}">
<meta name="theme-color" content="#1b1b1b">
${pwaHead}
<title>المسار — نسخة MVP</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap">
<style>${css(read(path.join(leafletDir, 'leaflet.css')))}</style>
<style>${css(read(R('public', 'styles.css')))}</style>
<style>${css(read(path.join(__dirname, 'demo.css')))}</style>
</head>
<body>
<div id="app"><div class="spinner" style="margin-top:40vh"></div><p class="muted" style="text-align:center">يحمّل المسار…</p></div>
<div id="toast" role="status" aria-live="polite"></div>
<div id="modal" class="modal" hidden></div>
<script>${js(read(path.join(leafletDir, 'leaflet.js')))}</script>
<script>${js(read(R('node_modules', 'sql.js', 'dist', 'sql-asm.js')))}</script>
<script>${js(serverJs)}</script>
<script>${js(read(path.join(__dirname, 'demo.js')))}</script>
<script>${js(read(R('public', 'app.js')))}</script>
${pwaScript}
</body>
</html>`;
  if (PWA) {
    // نسخة تنزل على الآيفون والأندرويد من المتصفح (إضافة للشاشة الرئيسية) وتشتغل بدون إنترنت
    const out = R('dist', 'pwa');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'index.html'), html);
    for (const f of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'icon.svg']) fs.copyFileSync(R('public', f), path.join(out, f));
    fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({
      name: 'المسار', short_name: 'المسار', dir: 'rtl', lang: 'ar', start_url: './', scope: './', display: 'standalone',
      background_color: '#f6f5f1', theme_color: '#1b1b1b',
      icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
    }, null, 2));
    const ver = require('crypto').createHash('sha1').update(html).digest('hex').slice(0, 10);
    fs.writeFileSync(path.join(out, 'sw.js'), `const C='almasar-${ver}';const F=['./','index.html','manifest.json','icon-192.png','icon-512.png','apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request).then(res=>{if(res.ok&&new URL(e.request.url).origin===location.origin){const cp=res.clone();caches.open(C).then(c=>c.put(e.request,cp))}return res}).catch(()=>caches.match('index.html'))))});
`);
    // صفحات سياسة الخصوصية والشروط وحذف الحساب
    const email = process.env.SUPPORT_EMAIL || '';
    const vars = {
      DEVELOPER: process.env.DEVELOPER_NAME || 'فريق المسار',
      DEVELOPER_EN: process.env.DEVELOPER_NAME_EN || 'the Al-Masar team',
      CONTACT: email ? `راسلنا على <a href="mailto:${email}">${email}</a>، أو من داخل التطبيق: حسابي ← «تواصل ويانه».` : 'من داخل التطبيق: حسابي ← «تواصل ويانه».',
      CONTACT_EN: email ? `<a href="mailto:${email}">${email}</a>, or in the app: Account → Contact us.` : 'in the app: Account → Contact us.',
      DATE: new Date().toISOString().slice(0, 10),
    };
    const fill = (t) => t.replace(/\{\{(\w+)\}\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
    const layout = read(R('legal', '_layout.html'));
    for (const [name, title] of [['privacy', 'سياسة الخصوصية'], ['terms', 'شروط الاستخدام'], ['delete-account', 'حذف الحساب']]) {
      const body = fill(read(R('legal', `${name}.md.html`)));
      fs.writeFileSync(path.join(out, `${name}.html`), fill(layout.replace('{{TITLE}}', title).replace('{{TITLE}}', title).replace('{{BODY}}', body)));
    }
    console.log('✓ dist/pwa (للرفع على GitHub Pages أو أي استضافة)');
    return;
  }
  fs.mkdirSync(R('dist'), { recursive: true });
  fs.writeFileSync(R('dist', 'almasar-mvp.html'), html);
  console.log(`✓ dist/almasar-mvp.html (${(html.length / 1024 / 1024).toFixed(2)} MB)`);
})().catch((e) => { console.error(e); process.exit(1); });
