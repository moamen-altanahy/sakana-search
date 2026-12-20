# Runbook — Sakana

## 1. Check the service

```bash
curl -s https://sakana-search.vercel.app/api/health | jq .
curl -s https://sakana-search.vercel.app/api/meta | jq .
curl -s https://sakana-search.vercel.app/api/status | jq '.tests, .load.p95Ms'
```

`/api/health` checks the database on every call and answers 503 when it cannot reach it. `/api/meta`
returns the catalogue totals, the fastest way to see that the seed landed.

## 2. Run it locally

```bash
npm ci
export DATABASE_URL="postgresql://user:pass@host/db?sslmode=require"
node scripts/init-db.js      # creates listings, districts, shortlist and the ops tables
node scripts/seed.js         # loads the 910 listings and the district medians
node server.js               # http://127.0.0.1:3000, API plus the static page
```

## 3. Environment

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | Postgres connection string, required |
| `APP_NAME`, `APP_VERSION` | reported on `/api/health` |
| `THROTTLE_LIMIT`, `READ_LIMIT`, `WRITE_LIMIT` | request budgets; CI raises all three |
| `PORT` | port for `server.js`, 3000 by default |

## 4. Tests, the way CI runs them

```bash
node --test --experimental-test-coverage tests/   # unit and hardening tests with coverage
node tests/api.e2e.mjs                            # end-to-end against a running app (BASE_URL)
node scripts/load-test.mjs                        # 300 requests, p95 budget 2000 ms
node scripts/backup-restore-drill.mjs             # dump → scratch DB → compare → drop
node scripts/verify-live.js                       # the whole flow against the deployed API
node scripts/status-report.mjs                    # writes status.json from those outputs
```

`npm test` runs `node --test tests/*.test.js`, which is the quick loop.

## 5. Deploy

Two deployments: push to `main` builds the API on Vercel, and the static page is published from the same
branch to GitHub Pages. `DATABASE_URL` and the limits live in the Vercel project. CI commits the fresh
`status.json`, and that commit is the deployment that carries the numbers.

## 6. Rollback

Revert the commit on `main` and push: Vercel redeploys the previous build and Pages republishes. The
database is external, so a rollback does not touch data, and `scripts/init-db.js` only creates tables.

## 7. Backup and restore

```bash
node scripts/backup-restore-drill.mjs                 # dump, restore into a scratch database, compare counts
pg_dump "$DATABASE_URL" -Fc > sakana-$(date +%F).dump
pg_restore -d "$DATABASE_URL" --clean --if-exists sakana-$(date +%F).dump
```

The drill is the only restore that is proven; keep an export off the host.

## 8. Data

`scripts/fetch-data.py` downloads the Inside Airbnb Istanbul snapshot (2026-09-25, 24,553 listings) and
cleans it; `scripts/seed.js` picks the 910 listings deterministically and loads them with the district
medians. Re-running the seed against the same snapshot produces the same 910 rows.

## 9. When something looks wrong

1. `curl -s <base>/api/health | jq .` — the database check is here.
2. `<base>/api/meta` — a zero count means the seed did not run.
3. `<base>/api/status` — the numbers of the last run, with the run link.
4. `X-Request-ID` from the response header, then grep the logs for it.
5. `curl -s <base>/api/errors/summary` — client-side errors in the last 24 hours.

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| CORS error in the browser | the page's origin is not in the allowlist | check `lib/hardening.js`; only the app origin and localhost are allowed |
| Every listing missing | seed not run, or `DATABASE_URL` wrong | re-run `node scripts/seed.js` |
| `429` on shortlist save | the write budget | wait; raise `WRITE_LIMIT` only for a test run |
| Stay total looks high | the listing has a minimum stay longer than the nights chosen | expected: `stayTotal` prices the minimum |
| Status numbers contradict each other | the committed `status.json` came from a bad run | re-run the pipeline; the file is generated, not typed |
