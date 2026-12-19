# Staging — Sakana property search

Staging is a second deployment of the same code with its own database. It is not a preview: a
stranger can open it, and its `/api/health` answers 200 without a login.

## What it is

| | Production | Staging |
|---|---|---|
| Branch | `main` | `staging` |
| URL | <https://sakana-search.vercel.app> | its own project, not yet provisioned |
| Database | the production Neon database | its own Neon database, seeded from `scripts/seed.js` |
| Audit key | its own `ADMIN_KEY` | its own `ADMIN_KEY`, different from production |

The staging row on `/status` reads the `STAGING_URL` environment variable. Empty means the row
says Pending and why, which is the honest state until the second deployment exists.

## How it is deployed

A push to the `staging` branch starts the build. A deploy hook and a git push spend the same
allowance, and the programme allows roughly ten deployments a day across twenty-two projects, so
the rule is one push per project per day and only when the branch carries new work. A second
commit while a build is queued cancels the first one.

## Seed its database

```bash
DATABASE_URL=<staging url> npm run db:init
DATABASE_URL=<staging url> npm run db:seed
```

`db:init` creates the tables and the audit trigger; `db:seed` loads the listings, the districts
and the boundary rows the tests expect. Both print what they did, and the status page's ninth row
reads the row count back from the database rather than from the script's own claim.

## Check it

```bash
curl -s https://<staging>/api/health | jq .            # 200, checks.db.ok true
curl -s https://<staging>/api/status | jq '.ci.runId'  # the run that produced the numbers
curl -s -o /dev/null -w '%{http_code}\n' https://<staging>/status
curl -s -o /dev/null -w '%{http_code}\n' https://<staging>/demo
curl -s -o /dev/null -w '%{http_code}\n' https://<staging>/api/audit   # 401 without the key
```

## If the host sleeps

A free host that spins down after an idle period takes about a minute to answer the first
request. The status page names the host and says so, so a slow first load is read as the host
waking rather than as a broken deployment. Measure a p95 only after one warm-up request.
