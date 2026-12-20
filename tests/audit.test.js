'use strict';
// The audit log's access rule, tested where it can be tested without a database. The table's
// immutability and the row's contents are proven in tests/api.e2e.mjs against a real Postgres,
// because a trigger cannot be proven by a unit test.
const test = require('node:test');
const assert = require('node:assert');
const AUDIT = require('../lib/audit');

function req(headers) {
  return { headers: headers || {} };
}

test('with no key configured the route is shut, not open', () => {
  const previous = process.env.ADMIN_KEY;
  delete process.env.ADMIN_KEY;
  try {
    assert.equal(AUDIT.adminConfigured(), false);
    assert.equal(AUDIT.isAdmin(req({ 'x-admin-key': '' })), false);
    assert.equal(AUDIT.isAdmin(req({ 'x-admin-key': 'anything' })), false);
  } finally {
    if (previous !== undefined) process.env.ADMIN_KEY = previous;
  }
});

test('a configured key is required exactly', () => {
  const previous = process.env.ADMIN_KEY;
  process.env.ADMIN_KEY = 'correct-horse-9f2';
  try {
    assert.equal(AUDIT.adminConfigured(), true);
    assert.equal(AUDIT.isAdmin(req({ 'x-admin-key': 'correct-horse-9f2' })), true);
    assert.equal(AUDIT.isAdmin(req({ 'X-Admin-Key': 'correct-horse-9f2' })), true);
    assert.equal(AUDIT.isAdmin(req({ 'x-admin-key': 'correct-horse-9f' })), false);
    assert.equal(AUDIT.isAdmin(req({ 'x-admin-key': 'correct-horse-9f2 ' })), false);
    assert.equal(AUDIT.isAdmin(req({})), false);
  } finally {
    if (previous === undefined) delete process.env.ADMIN_KEY; else process.env.ADMIN_KEY = previous;
  }
});

test('the audit row keeps who, what, which record, where and which request', async () => {
  const seen = [];
  const db = {
    query: async (sql, params) => {
      seen.push({ sql: String(sql), params });
      if (/create table/i.test(String(sql)) || /create (or replace function|trigger|index)|drop trigger/i.test(String(sql))) return { rows: [] };
      return { rows: [] };
    }
  };
  await AUDIT.record(db, {
    actor: 'visitor-1', action: 'add', entity: 'shortlist', entityId: 42,
    ip: '203.0.113.9', requestId: 'rid-abc', detail: { visitor: 'visitor-1' }
  });
  const insert = seen.find((s) => /insert into audit_log/i.test(s.sql));
  assert.ok(insert, 'an insert was issued');
  assert.deepEqual(insert.params.slice(0, 6), ['visitor-1', 'add', 'shortlist', '42', '203.0.113.9', 'rid-abc']);
  assert.match(insert.params[6], /visitor-1/);
});

test('reading the log uses the same connection object and asks for the newest rows', async () => {
  const seen = [];
  const db = { query: async (sql) => { seen.push(String(sql)); return { rows: [{ actor: 'a' }] }; } };
  const rows = await AUDIT.recent(db, 5);
  assert.equal(rows.length, 1);
  assert.ok(seen.some((q) => /select at, actor, action/i.test(q)), 'selects the audit columns');
  assert.ok(seen.some((q) => /order by at desc limit 5/i.test(q)), 'newest first, with the limit');
});
