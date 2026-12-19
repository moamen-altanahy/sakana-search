# Technical decisions — Sakana property search

## D-001 — The status numbers are a file written by CI, never typed by hand

**Chosen:** `scripts/status-report.mjs` reads `junit.xml`, the coverage table, `load-results.json`
and the end-to-end log, and writes `status.json`; CI commits it back to `main` with `[skip ci]`.
**Rejected:** a status page with numbers in the HTML.
**Why:** a number a person can type drifts from the truth, and then every claim on the site is worth less.
**Cost:** the workflow needs write permission to push the file back.

## D-002 — The health check asks the database

**Chosen:** `/api/health` runs `select 1` and returns 503 with the failing check when it does not answer.
**Rejected:** a static `{ok:true}`.
**Why:** a process that is up while the database is down is not healthy, and a monitor that cannot
tell the difference is decoration.

## D-003 — Error tracking is internal

**Chosen:** the browser posts uncaught errors to `/api/errors`; the row keeps message, stack, url,
user agent and request id; the status page shows the 24-hour count.
**Rejected:** a third-party error service.
**Why:** same information at this scale, no account, no data leaving the deployment.

## D-004 — The audit log is a table

**Chosen:** every add or remove in the shortlist writes a row in `audit_log` with the visitor id, the
listing id and the request id.
**Rejected:** a text log.
**Why:** a row can be filtered, joined and kept; a line in stdout is gone when the instance recycles.

## D-005 — Rate limits are configuration

**Chosen:** `READ_LIMIT`, `WRITE_LIMIT` and their windows come from the environment.
**Rejected:** constants in the code.
**Why:** CI must be able to raise the limit to run the suite, and the write route keeps its own tighter budget.

## D-006 — The audit log is append-only and staff-only

**Chosen:** `GET /api/audit` requires `X-Admin-Key`, compared in constant time; with no key configured
the route answers 401 instead of opening; the `audit_log` table carries a trigger that raises on
UPDATE and DELETE. A shortlist change and its audit row commit in one transaction, so a write that
cannot be audited is rolled back.
**Rejected:** an audit write that logs its own failure and lets the change stand; an unauthenticated
read; a table protected only by the application never issuing UPDATE.
**Why:** a log a normal caller can read is a disclosure, and a log the application can edit is not
evidence. The end-to-end suite proves all three: the refusal, the row (who, what, record, when, IP,
request id) and the trigger's refusal of UPDATE and DELETE.

## D-007 — The status page has nine rows and no typed numbers

**Chosen:** one row per item of the production standard, rendered on the server from `status.json`
(written by CI from the runners' own output) plus one live check. A row without evidence reads
Pending and says what is missing. The staging row names the host and says when that host sleeps.
**Rejected:** a dashboard assembled by hand; a row that shows a number with no link to the run that
produced it; a staging row that prints a bare URL.
**Why:** the page is the record a stranger reads. A number nobody can trace is a claim, and a bare
staging URL makes a host's cold start look like a broken deployment.

## D-008 — The guided demo only sends requests the API should refuse

**Chosen:** `/demo` calls the live API: the audit route without a key, a listing id that is not a
number, the real catalogue, and the health check. It prints each real answer.
**Rejected:** a demo that writes records to prove a write works.
**Why:** a visitor can press every button without leaving data behind, and the refusals are the part
of the app worth seeing anyway.

## Limits of the free tier

- The limiter is per warm instance, not global (see `docs/ARCHITECTURE.md`).
- No managed Postgres backups: the restore drill in CI plus a scheduled `pg_dump` is the story.
- Cold starts add about a second to the first request after idle.

## Deploy budget

The host allows one hundred deployments a day across the whole programme, and a deploy hook and
a git push spend the same allowance. That is why this repository deploys once per project per
day, from a push to `main` (production) or `staging` (staging), and only when the work is
batched. No deploy is spent to look at a setting or a route: a change is checked locally or it
shows up on the next real deploy.
