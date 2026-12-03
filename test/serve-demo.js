// يخدم نسخة التجربة بنفس قيود صفحة الـ Artifact (CSP) حتى نختبرها
const http = require('http'); const fs = require('fs'); const path = require('path');
const CSP = "default-src 'none'; script-src 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data: blob:; connect-src 'none'";
http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP });
  res.end(fs.readFileSync(path.join(__dirname, '..', 'dist', 'almasar-mvp.html')));
}).listen(Number(process.env.PORT || 4000), () => console.log('demo on', process.env.PORT || 4000));
