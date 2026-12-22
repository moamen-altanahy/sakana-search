'use strict';
// Pieces every deployment in this family carries: one JSON log line per request, a health check
// that looks at its dependencies, a status page fed by the CI run, an internal error sink and an
// audit log. The numbers on the status page are read from status.json, which CI writes from the
// real test, coverage and load output; nothing here invents a number.
const fs = require('fs');
const path = require('path');
const H = require('./hardening');

const ROOT = path.join(__dirname, '..');
const APP = process.env.APP_NAME || 'app';

function log(level, msg, fields) {
  try {
    process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: level, msg: msg, ...(fields || {}) }) + '\n');
  } catch (e) {
    /* logging must never take the request down */
  }
}

function elapsedMs(startedAt) {
  return Math.round(Number(process.hrtime.bigint() - startedAt) / 1e5) / 10;
}

// One line per request: who called, what they asked for, what they got and how long it took.
// Server-side latency, measured in the process that answers the requests: the load test gives a p95
// for a burst, this gives the p50 and p95 real visitors got since this instance started.
const LATENCY = [];
function recordLatency(ms) {
  LATENCY.push(Number(ms));
  if (LATENCY.length > 500) LATENCY.shift();
}
function latencySummary() {
  if (!LATENCY.length) return { samples: 0, p50Ms: null, p95Ms: null, maxMs: null };
  const s = LATENCY.slice().sort((a, b) => a - b);
  const at = (q) => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10;
  return { samples: s.length, p50Ms: at(0.5), p95Ms: at(0.95), maxMs: Math.round(s[s.length - 1] * 10) / 10 };
}

function accessLog(req, res, rid, startedAt, extra) {
  const ms = elapsedMs(startedAt);
  recordLatency(ms);
  const status = res.statusCode || 0;
  log(status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info', 'request', {
    app: APP,
    requestId: rid,
    method: req.method,
    path: String(req.url || '').split('?')[0],
    status: status,
    ms: ms,
    ip: H.clientKey(req),
    ...(extra || {})
  });
  return ms;
}

function readJson(rel, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(ROOT, rel), 'utf8'));
  } catch (e) {
    return fallback;
  }
}

function statusNumbers() {
  // STATUS_FILE lets a test point at its own fixture instead of whatever is committed in the tree.
  const file = readJson(process.env.STATUS_FILE || 'status.json', null);
  return file || { generated: false, tests: { total: 0 }, coverage: { lines: 0 }, load: {} };
}

function whatsNew() {
  return (readJson('docs/whats-new.json', { items: [] }).items || []).slice(0, 12);
}

function commit() {
  return process.env.VERCEL_GIT_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || process.env.GITHUB_SHA || 'dev';
}

// Liveness plus readiness: every dependency is asked, and one failure makes the answer 503.
async function healthPayload(checks) {
  const out = {};
  for (const name of Object.keys(checks || {})) {
    const fn = checks[name];
    if (typeof fn !== 'function') continue;
    const t = process.hrtime.bigint();
    try {
      await fn();
      out[name] = { ok: true, ms: elapsedMs(t) };
    } catch (e) {
      out[name] = { ok: false, error: String((e && e.message) || e).slice(0, 200), ms: elapsedMs(t) };
    }
  }
  const ok = Object.keys(out).every((k) => out[k].ok);
  return {
    ok: ok,
    status: ok ? 'ok' : 'degraded',
    app: APP,
    version: process.env.APP_VERSION || '1.1.0',
    commit: commit(),
    uptimeSeconds: Math.round(process.uptime()),
    checks: out
  };
}

async function errorCount24h(query) {
  const { rows } = await query("select count(*)::int as n from error_events where ts > now() - interval '24 hours'");
  return rows[0] ? rows[0].n : 0;
}

async function ensureErrorTable(query) {
  await query(
    'create table if not exists error_events (id bigserial primary key, ts timestamptz not null default now(),' +
      ' message text not null, stack text, url text, user_agent text, request_id text)'
  );
}

async function recordError(query, row) {
  await ensureErrorTable(query);
  await query('insert into error_events (message, stack, url, user_agent, request_id) values ($1,$2,$3,$4,$5)', [
    String(row.message || '').slice(0, 4000),
    String(row.stack || '').slice(0, 4000),
    String(row.url || '').slice(0, 500),
    String(row.userAgent || '').slice(0, 500),
    String(row.requestId || '').slice(0, 128)
  ]);
}

async function ensureAuditTable(query) {
  await query(
    'create table if not exists audit_log (id bigserial primary key, ts timestamptz not null default now(),' +
      ' actor text, entity text not null, action text not null, entity_id text, request_id text, detail jsonb)'
  );
}

// Every create, update and delete writes a row here: who, what, which record, which request.
async function audit(query, entry) {
  try {
    await ensureAuditTable(query);
    await query('insert into audit_log (actor, entity, action, entity_id, request_id, detail) values ($1,$2,$3,$4,$5,$6)', [
      String(entry.actor || 'visitor').slice(0, 120),
      String(entry.entity || '').slice(0, 60),
      String(entry.action || '').slice(0, 60),
      entry.entityId === undefined || entry.entityId === null ? null : String(entry.entityId).slice(0, 120),
      String(entry.requestId || '').slice(0, 128),
      entry.detail ? JSON.stringify(entry.detail).slice(0, 4000) : null
    ]);
  } catch (e) {
    log('error', 'audit_write_failed', { error: String((e && e.message) || e).slice(0, 200) });
  }
}

async function statusPayload(opts) {
  const o = opts || {};
  const health = o.health || (await healthPayload(o.checks || {}));
  const live = {
    checkedAt: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    status: health.status,
    checks: health.checks,
    commit: health.commit,
    latency: latencySummary()
  };
  let errors24h = null;
  if (typeof o.query === 'function') {
    const t = process.hrtime.bigint();
    try {
      live.dbMs = elapsedMs(t);
      errors24h = await errorCount24h(o.query);
    } catch (e) {
      live.dbMs = null;
    }
  }
  // The CI record at the top level, so a reader that opens /status.json finds coverage, load and
  // staging where the file puts them instead of behind an extra key. "ci" stays as the same object
  // for anything already reading it that way.
  const record = statusNumbers();
  return Object.assign({}, record, {
    app: APP, ci: record, live: live, errors24h: errors24h, whatsNew: whatsNew() || record.whatsNew,
  });
}

// A limit that comes from the environment, so CI can raise it and one route can be tighter.
function limiter(name, defaultLimit, defaultWindowMs) {
  const limit = Number(process.env[name + '_LIMIT'] || process.env.THROTTLE_LIMIT || defaultLimit);
  const windowMs = Number(process.env[name + '_WINDOW_MS'] || defaultWindowMs);
  return new H.WindowLimiter(limit, windowMs);
}

module.exports = { log, accessLog, recordLatency, latencySummary, elapsedMs, healthPayload, statusPayload, statusNumbers, whatsNew, limiter, recordError, errorCount24h, audit, commit, readJson };
