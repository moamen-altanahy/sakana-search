// Pieces every deployment in this family carries: one JSON log line per request, a health check
// that looks at its dependencies, a status page fed by the CI run, an internal error sink and an
// audit log. The numbers on the status page are read from status.json, which CI writes from the
// real test, coverage and load output; nothing here invents a number.
import fs from 'node:fs';
import path from 'node:path';
import type { ServerResponse } from 'node:http';
import * as H from './hardening';
import { repoRoot } from './paths';

const ROOT = repoRoot();
const APP = process.env.APP_NAME || 'app';

export type LogFields = Record<string, unknown>;
export type QueryFn = (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;
export type Check = () => unknown | Promise<unknown>;
export type Checks = Record<string, Check>;

export interface LatencySummary { samples: number; p50Ms: number | null; p95Ms: number | null; maxMs: number | null }
export interface CheckResult { ok: boolean; error?: string; ms: number }
export interface HealthPayload {
  ok: boolean;
  status: 'ok' | 'degraded';
  app: string;
  version: string;
  commit: string;
  uptimeSeconds: number;
  checks: Record<string, CheckResult>;
}
export interface StatusRecord {
  generated?: boolean;
  tests?: { total?: number; [key: string]: unknown };
  coverage?: { lines?: number | null; [key: string]: unknown };
  load?: Record<string, unknown>;
  whatsNew?: string[];
  [key: string]: unknown;
}
export interface LivePayload {
  checkedAt: string;
  uptimeSeconds: number;
  status: string;
  checks: Record<string, CheckResult>;
  commit: string;
  latency: LatencySummary;
  dbMs?: number | null;
}
export interface StatusPayload extends StatusRecord {
  app: string;
  ci: StatusRecord;
  live: LivePayload;
  errors24h: number | null;
  whatsNew: string[];
}
export interface ErrorRow { message?: string; stack?: string; url?: string; userAgent?: string; requestId?: string }
export interface KitAuditEntry {
  actor?: string;
  entity?: string;
  action?: string;
  entityId?: string | number | null;
  requestId?: string | null;
  detail?: unknown;
}

export function log(level: string, msg: string, fields?: LogFields): void {
  try {
    process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: level, msg: msg, ...(fields || {}) }) + '\n');
  } catch (e) {
    /* logging must never take the request down */
  }
}

export function elapsedMs(startedAt: bigint): number {
  return Math.round(Number(process.hrtime.bigint() - startedAt) / 1e5) / 10;
}

// One line per request: who called, what they asked for, what they got and how long it took.
// Server-side latency, measured in the process that answers the requests: the load test gives a p95
// for a burst, this gives the p50 and p95 real visitors got since this instance started.
const LATENCY: number[] = [];
export function recordLatency(ms: number): void {
  LATENCY.push(Number(ms));
  if (LATENCY.length > 500) LATENCY.shift();
}
export function latencySummary(): LatencySummary {
  if (!LATENCY.length) return { samples: 0, p50Ms: null, p95Ms: null, maxMs: null };
  const s = LATENCY.slice().sort((a, b) => a - b);
  const at = (q: number): number => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10;
  return { samples: s.length, p50Ms: at(0.5), p95Ms: at(0.95), maxMs: Math.round(s[s.length - 1] * 10) / 10 };
}

export function accessLog(
  req: H.RequestLike & { method?: string; url?: string },
  res: ServerResponse,
  rid: string,
  startedAt: bigint,
  extra?: LogFields
): number {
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

export function readJson<T>(rel: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(ROOT, rel), 'utf8')) as T;
  } catch (e) {
    return fallback;
  }
}

export function statusNumbers(): StatusRecord {
  // STATUS_FILE lets a test point at its own fixture instead of whatever is committed in the tree.
  const file = readJson<StatusRecord | null>(process.env.STATUS_FILE || 'status.json', null);
  return file || { generated: false, tests: { total: 0 }, coverage: { lines: 0 }, load: {} };
}

export function whatsNew(): string[] {
  return (readJson<{ items?: string[] }>('docs/whats-new.json', { items: [] }).items || []).slice(0, 12);
}

export function commit(): string {
  return process.env.VERCEL_GIT_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || process.env.GITHUB_SHA || 'dev';
}

// Liveness plus readiness: every dependency is asked, and one failure makes the answer 503.
export async function healthPayload(checks: Checks): Promise<HealthPayload> {
  const out: Record<string, CheckResult> = {};
  for (const name of Object.keys(checks || {})) {
    const fn = checks[name];
    if (typeof fn !== 'function') continue;
    const t = process.hrtime.bigint();
    try {
      await fn();
      out[name] = { ok: true, ms: elapsedMs(t) };
    } catch (e) {
      const err = e as Error;
      out[name] = { ok: false, error: String((err && err.message) || e).slice(0, 200), ms: elapsedMs(t) };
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

export async function errorCount24h(query: QueryFn): Promise<number> {
  const { rows } = await query("select count(*)::int as n from error_events where ts > now() - interval '24 hours'");
  return rows[0] ? rows[0].n : 0;
}

export async function ensureErrorTable(query: QueryFn): Promise<void> {
  await query(
    'create table if not exists error_events (id bigserial primary key, ts timestamptz not null default now(),' +
      ' message text not null, stack text, url text, user_agent text, request_id text)'
  );
}

export async function recordError(query: QueryFn, row: ErrorRow): Promise<void> {
  await ensureErrorTable(query);
  await query('insert into error_events (message, stack, url, user_agent, request_id) values ($1,$2,$3,$4,$5)', [
    String(row.message || '').slice(0, 4000),
    String(row.stack || '').slice(0, 4000),
    String(row.url || '').slice(0, 500),
    String(row.userAgent || '').slice(0, 500),
    String(row.requestId || '').slice(0, 128)
  ]);
}

export async function ensureAuditTable(query: QueryFn): Promise<void> {
  await query(
    'create table if not exists audit_log (id bigserial primary key, ts timestamptz not null default now(),' +
      ' actor text, entity text not null, action text not null, entity_id text, request_id text, detail jsonb)'
  );
}

// Every create, update and delete writes a row here: who, what, which record, which request.
export async function audit(query: QueryFn, entry: KitAuditEntry): Promise<void> {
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
    const err = e as Error;
    log('error', 'audit_write_failed', { error: String((err && err.message) || e).slice(0, 200) });
  }
}

export async function statusPayload(opts: { health?: HealthPayload; checks?: Checks; query?: QueryFn }): Promise<StatusPayload> {
  const o = opts || {};
  const health = o.health || (await healthPayload(o.checks || {}));
  const live: LivePayload = {
    checkedAt: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    status: health.status,
    checks: health.checks,
    commit: health.commit,
    latency: latencySummary()
  };
  let errors24h: number | null = null;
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
    app: APP,
    ci: record,
    live: live,
    errors24h: errors24h,
    whatsNew: whatsNew() || record.whatsNew || []
  }) as StatusPayload;
}

// A limit that comes from the environment, so CI can raise it and one route can be tighter.
export function limiter(name: string, defaultLimit: number, defaultWindowMs: number): H.WindowLimiter {
  const limit = Number(process.env[name + '_LIMIT'] || process.env.THROTTLE_LIMIT || defaultLimit);
  const windowMs = Number(process.env[name + '_WINDOW_MS'] || defaultWindowMs);
  return new H.WindowLimiter(limit, windowMs);
}
