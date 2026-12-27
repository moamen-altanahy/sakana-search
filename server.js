"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// Local dev server: serves the static files and routes /api/* exactly like the deployed functions.
const node_http_1 = __importDefault(require("node:http"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const index = require("./api/index");
const meta = require("./api/meta");
const listings = require("./api/listings");
const listing = require("./api/listing");
const compare = require("./api/compare");
const stats = require("./api/stats");
const shortlist = require("./api/shortlist");
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const API = { meta, listings, listing, compare, stats, shortlist, index };
node_http_1.default.createServer((req, res) => {
    const u = new URL(String(req.url || '/'), 'http://localhost');
    if (u.pathname.startsWith('/api/')) {
        req.query = Object.fromEntries(u.searchParams.entries());
        const name = u.pathname.replace(/^\/api\/?/, '').split('/')[0];
        return API[API[name] ? name : 'index'](req, res);
    }
    // /status and /demo are rendered by the function, exactly as they are on the deployed host,
    // so the local server and the e2e suite see the same pages a stranger sees.
    if (u.pathname === '/status' || u.pathname === '/demo' || u.pathname === '/status.json')
        return index(req, res);
    const file = u.pathname === '/' ? '/index.html' : u.pathname;
    const p = node_path_1.default.join(__dirname, file.replace(/\.\./g, ''));
    node_fs_1.default.readFile(p, (err, buf) => {
        if (err) {
            res.statusCode = 404;
            return res.end('not found');
        }
        res.setHeader('Content-Type', TYPES[node_path_1.default.extname(p)] || 'application/octet-stream');
        res.end(buf);
    });
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
