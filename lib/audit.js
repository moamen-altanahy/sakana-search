"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.clientIp = void 0;
exports.ensure = ensure;
exports.record = record;
exports.isAdmin = isAdmin;
exports.adminConfigured = adminConfigured;
exports.recent = recent;
exports.summary = summary;
// The audit log. Every create, update and delete of a stored record writes one row here: who did it,
// what they did, which record, when, from which IP and with which request id. The table refuses
// UPDATE and DELETE by trigger, and the only way to read it is the admin key on GET /api/audit.
const node_crypto_1 = __importDefault(require("node:crypto"));
const H = __importStar(require("./hardening"));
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
async function ensure(db) {
    if (ready)
        return;
    for (const sql of DDL)
        await db.query(sql);
    ready = true;
}
// One row per change. The caller passes the same connection it used for the change, so a write
// that cannot be audited can be rolled back instead of landing silently.
async function record(db, entry) {
    await ensure(db);
    await db.query('insert into audit_log (actor, action, entity, entity_id, ip, request_id, detail) values ($1,$2,$3,$4,$5,$6,$7)', [
        String(entry.actor || 'visitor').slice(0, 120),
        String(entry.action || '').slice(0, 60),
        String(entry.entity || '').slice(0, 60),
        entry.entityId === undefined || entry.entityId === null ? null : String(entry.entityId).slice(0, 120),
        entry.ip ? String(entry.ip).slice(0, 120) : null,
        entry.requestId ? String(entry.requestId).slice(0, 128) : null,
        entry.detail ? JSON.stringify(entry.detail).slice(0, 4000) : null
    ]);
}
// The key is compared in constant time. With no key configured the route stays shut: an unset
// setting must never turn into an open door.
function isAdmin(req) {
    const key = process.env.ADMIN_KEY;
    if (!key)
        return false;
    const headers = (req && req.headers) || {};
    const got = String(headers['x-admin-key'] || headers['X-Admin-Key'] || '');
    if (got.length !== key.length)
        return false;
    return node_crypto_1.default.timingSafeEqual(Buffer.from(got), Buffer.from(key));
}
function adminConfigured() {
    return Boolean(process.env.ADMIN_KEY);
}
async function recent(db, limit) {
    await ensure(db);
    const n = Math.max(1, Math.min(Number(limit) || 50, 200));
    const { rows } = (await db.query('select at, actor, action, entity, entity_id, ip, request_id, detail from audit_log order by at desc limit ' + n));
    return rows;
}
// Public and redacted: how many writes are recorded and the last one. No actor and no IP -
// those stay behind the admin key. This is the part anyone can check without the key.
async function summary(db) {
    await ensure(db);
    const total = (await db.query('select count(*)::int as n from audit_log'));
    const { rows } = await db.query('select at, action, entity, entity_id, request_id from audit_log order by at desc limit 1');
    return {
        entries: (total.rows[0] && total.rows[0].n) || 0,
        last: rows[0] || null,
        note: 'the full log, with the actor and the IP, is admin-key only at /api/audit',
    };
}
exports.clientIp = H.clientKey;
