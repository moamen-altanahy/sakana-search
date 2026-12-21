// Local dev server: serves the static files and routes /api/* exactly like the deployed functions.
const http = require('http');
const fs = require('fs');
const path = require('path');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const apiFor = name => require(path.join(__dirname, 'api', name + '.js'));
const KNOWN = ['meta', 'listings', 'listing', 'compare', 'stats', 'shortlist'];

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname.startsWith('/api/')) {
    req.query = Object.fromEntries(u.searchParams.entries());
    const name = u.pathname.replace(/^\/api\/?/, '').split('/')[0];
    return apiFor(KNOWN.includes(name) ? name : 'index')(req, res);
  }
  // /status and /demo are rendered by the function, exactly as they are on the deployed host,
  // so the local server and the e2e suite see the same pages a stranger sees.
  if (u.pathname === '/status' || u.pathname === '/demo' || u.pathname === '/status.json') return apiFor('index')(req, res);
  const file = u.pathname === '/' ? '/index.html' : u.pathname;
  const p = path.join(__dirname, file.replace(/\.\./g, ''));
  fs.readFile(p, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(p)] || 'application/octet-stream');
    res.end(buf);
  });
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
