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
