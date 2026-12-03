// نسخة صغيرة من Express تشتغل بالمتصفح — نفس الراوتات ونفس الكود بدون تغيير
function compile(p) {
  if (p === '*') return { re: /^.*$/, keys: [] };
  const keys = [];
  const src = p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; });
  return { re: new RegExp('^' + src + '/?$'), keys };
}

function express() {
  const stack = [];
  const add = (method, p, fns) => { const c = compile(p); fns.flat().forEach((fn) => stack.push({ method, ...c, fn })); };
  const app = {
    disable() {},
    set() {},
    use(...a) {
      const prefix = typeof a[0] === 'string' ? a.shift() : null;
      a.flat().forEach((fn) => stack.push({ method: null, prefix, fn }));
    },
    get: (p, ...f) => add('GET', p, f),
    post: (p, ...f) => add('POST', p, f),
    put: (p, ...f) => add('PUT', p, f),
    delete: (p, ...f) => add('DELETE', p, f),
    listen() { return { close() {}, address: () => ({ port: 0 }) }; },
    // يعالج طلب ويرجع { status, body | file }
    handle({ method, url, headers = {}, body }) {
      return new Promise((resolve) => {
        const u = new URL(url, 'http://local');
        const req = {
          method, url, originalUrl: url, path: u.pathname,
          headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
          query: Object.fromEntries(u.searchParams.entries()), body: body || {}, params: {},
        };
        let done = false;
        const finish = (r) => { if (!done) { done = true; resolve(r); } };
        const res = {
          statusCode: 200, headers: {},
          status(c) { this.statusCode = c; return this; },
          setHeader(k, v) { this.headers[k] = v; },
          json(o) { finish({ status: this.statusCode, body: o }); },
          send(o) { finish({ status: this.statusCode, body: o }); },
          sendFile(fp) { finish({ status: 200, file: fp }); },
        };
        let i = 0;
        const next = (err) => {
          while (i < stack.length) {
            const L = stack[i++];
            if (L.method && L.method !== method) continue;
            if (L.method || L.re) {
              const m = L.re.exec(req.path);
              if (!m) continue;
              req.params = {}; L.keys.forEach((k, j) => (req.params[k] = decodeURIComponent(m[j + 1])));
            } else if (L.prefix && !(req.path === L.prefix || req.path.startsWith(L.prefix + '/'))) continue;
            const isErr = L.fn.length === 4;
            try {
              if (err) { if (isErr) return L.fn(err, req, res, next); continue; }
              if (isErr) continue;
              const r = L.fn(req, res, next);
              if (r && r.catch) r.catch(next);
              return;
            } catch (e) { err = e; }
          }
          finish({ status: err ? 500 : 404, body: { error: err ? 'صار خطأ' : 'غير موجود' } });
        };
        next();
      });
    },
  };
  return app;
}
express.json = () => (req, res, next) => next();
express.static = () => (req, res, next) => next();
module.exports = express;
