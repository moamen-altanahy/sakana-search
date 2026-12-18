# Runbook — Sakana property search

## Check the service

```bash
curl -s https://sakana-search.vercel.app/api/health | jq .        # 200 and every check ok
curl -s https://sakana-search.vercel.app/api/status | jq '.live'  # the numbers the page shows
```

## Run it locally

```bash
cp .env.example .env          # DATABASE_URL
npm ci
npm run db:init && npm run db:seed
npm run dev                   # http://localhost:3000
```

## Run the tests the way CI does

```bash
node --test --experimental-test-coverage tests/
npm run db:init && npm run db:seed && npm run dev &
BASE_URL=http://127.0.0.1:3000 node tests/api.e2e.mjs
node scripts/load-test.mjs
node scripts/backup-restore-drill.mjs
```

## Deploy

- `main` deploys to production; the deploy step runs only after the test job passes.
- After a deploy, open `/status` on the new deployment and confirm the numbers match the run.

## Backup and restore

```bash
pg_dump "$DATABASE_URL" -Fc -f backup-$(date +%F).dump      # export
node scripts/backup-restore-drill.mjs                       # restore into a scratch database and compare counts
pg_restore --clean --no-owner -d "$DATABASE_URL" backup-YYYY-MM-DD.dump   # only after the drill passed
```

## When something is wrong

| Symptom | First check | Then |
| --- | --- | --- |
| `/api/health` returns 503 | the `checks.db` object | is `DATABASE_URL` reachable? connection limit reached? |
| the status page shows old numbers | the last run on `main` | did the `[skip ci]` status commit land? re-run the workflow |
| 429 on normal use | `READ_LIMIT` / `WRITE_LIMIT` | raise it, or wait for the window |
| slow responses | the access log's `ms` and the load test p95 | missing index on the filtered column, or a cold start |

## Access and secrets

`DATABASE_URL` lives in the Vercel project environment and in the GitHub Actions secret of the same
name. `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` live in GitHub secrets. Nothing is
committed. Rotation: recreate the value at the provider, update both places, redeploy.
