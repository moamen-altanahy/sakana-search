// The audit log. Every create, update and delete of a stored record writes one row here: who did it,
// what they did, which record, when, from which IP and with which request id. The table refuses
// UPDATE and DELETE by trigger, and the only way to read it is the admin key on GET /api/audit.
import crypto from 'node:crypto';
import * as H from './hardening';
import type { Db } from './db';

export interface AuditEntry {
  actor?: string;
  action?: string;
  entity?: string;
  entityId?: string | number | null;
  ip?: string | null;
  requestId?: string | null;
  detail?: unknown;
}

export interface AuditRow {
  at: string;
  actor: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  ip: string | null;
  request_id: string | null;
  detail: unknown;
}

const DDL = [
  `create table if not exists audit_log (
     id bigserial primary key,
     at timestamptz not null default now(),
     actor text,
     action text not null,
     entity text not null,
     entity_id text,
     ip text,
     request_id text,
     detail jsonb
   )`,
  'create index if not exists audit_log_at_idx on audit_log (at desc)',
  'create index if not exists audit_log_entity_idx on audit_log (entity, entity_id)',
  `create or replace function audit_log_append_only() returns trigger as $$
   begin
     raise exception 'audit_log is append-only';
   end;
   $$ language plpgsql`,
  'drop trigger if exists audit_log_no_change on audit_log',
  `create trigger audit_log_no_change before update or delete on audit_log
     for each row execute function audit_log_append_only()`
];

let ready = false;

// The table and its trigger are created on first use, so a fresh database (a new staging
// deployment, a restored one) records audits without anyone running a migration by hand.
export async function ensure(db: Db): Promise<void> {
  if (ready) return;
  for (const sql of DDL) await db.query(sql);
  ready = true;
}

// One row per change. The caller passes the same connection it used for the change, so a write
// that cannot be audited can be rolled back instead of landing silently.
export async function record(db: Db, entry: AuditEntry): Promise<void> {
  await ensure(db);
  await db.query(
    'insert into audit_log (actor, action, entity, entity_id, ip, request_id, detail) values ($1,$2,$3,$4,$5,$6,$7)',
    [
      String(entry.actor || 'visitor').slice(0, 120),
      String(entry.action || '').slice(0, 60),
      String(entry.entity || '').slice(0, 60),
      entry.entityId === undefined || entry.entityId === null ? null : String(entry.entityId).slice(0, 120),
      entry.ip ? String(entry.ip).slice(0, 120) : null,
      entry.requestId ? String(entry.requestId).slice(0, 128) : null,
      entry.detail ? JSON.stringify(entry.detail).slice(0, 4000) : null
    ]
  );
}

// The key is compared in constant time. With no key configured the route stays shut: an unset
// setting must never turn into an open door.
export function isAdmin(req: H.RequestLike | undefined): boolean {
  const key = process.env.ADMIN_KEY;
  if (!key) return false;
  const headers = (req && req.headers) || {};
  const got = String(headers['x-admin-key'] || headers['X-Admin-Key'] || '');
  if (got.length !== key.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(key));
}

export function adminConfigured(): boolean {
  return Boolean(process.env.ADMIN_KEY);
}

export async function recent(db: Db, limit?: number): Promise<AuditRow[]> {
  await ensure(db);
  const n = Math.max(1, Math.min(Number(limit) || 50, 200));
  const { rows } = (await db.query(
    'select at, actor, action, entity, entity_id, ip, request_id, detail from audit_log order by at desc limit ' + n
  )) as { rows: AuditRow[] };
  return rows;
}

// Public and redacted: how many writes are recorded and the last one. No actor and no IP -
// those stay behind the admin key. This is the part anyone can check without the key.
export async function summary(db: Db): Promise<{ entries: number; last: unknown; note: string }> {
  await ensure(db);
  const total = (await db.query('select count(*)::int as n from audit_log')) as { rows: Array<{ n: number }> };
  const { rows } = await db.query(
    'select at, action, entity, entity_id, request_id from audit_log order by at desc limit 1'
  );
  return {
    entries: (total.rows[0] && total.rows[0].n) || 0,
    last: rows[0] || null,
    note: 'the full log, with the actor and the IP, is admin-key only at /api/audit',
  };
}

export const clientIp = H.clientKey;
