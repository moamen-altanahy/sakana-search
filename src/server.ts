// Local dev server: serves the static files and routes /api/* exactly like the deployed functions.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { ApiRequest, ApiResponse } from './lib/http';
import index = require('./api/index');
import meta = require('./api/meta');
import listings = require('./api/listings');
import listing = require('./api/listing');
import compare = require('./api/compare');
import stats = require('./api/stats');
import shortlist = require('./api/shortlist');

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
type Handler = (req: ApiRequest, res: ApiResponse) => unknown;
const API: Record<string, Handler> = { meta, listings, listing, compare, stats, shortlist, index };

http.createServer((req, res) => {
  const u = new URL(String(req.url || '/'), 'http://localhost');
  if (u.pathname.startsWith('/api/')) {
    (req as ApiRequest).query = Object.fromEntries(u.searchParams.entries());
    const name = u.pathname.replace(/^\/api\/?/, '').split('/')[0];
    return API[API[name] ? name : 'index'](req as ApiRequest, res as ApiResponse);
  }
  // /status and /demo are rendered by the function, exactly as they are on the deployed host,
  // so the local server and the e2e suite see the same pages a stranger sees.
  if (u.pathname === '/status' || u.pathname === '/demo' || u.pathname === '/status.json') return index(req as ApiRequest, res as ApiResponse);
  const file = u.pathname === '/' ? '/index.html' : u.pathname;
  const p = path.join(__dirname, file.replace(/\.\./g, ''));
  fs.readFile(p, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(p)] || 'application/octet-stream');
    res.end(buf);
  });
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
