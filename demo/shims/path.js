// path بسيط
const join = (...p) => p.filter(Boolean).join('/').replace(/\/+/g, '/').replace(/\/\.\//g, '/');
module.exports = {
  join, resolve: join,
  dirname: (p) => String(p).split('/').slice(0, -1).join('/') || '/',
  basename: (p) => String(p).split('/').pop(),
  extname: (p) => { const m = /\.[^./]+$/.exec(String(p)); return m ? m[0] : ''; },
  sep: '/',
};
