# Architecture — Sakana property search

**What it is.** A search, filter and compare tool over 910 real short-stay listings in Istanbul. A
visitor filters by district, price, guests, room type and superhost, compares up to four listings
with the total for a chosen number of nights, and saves a shortlist that survives a reload.

**Live.** <https://sakana-search.vercel.app> · **Status.** <https://sakana-search.vercel.app/status>
· **Health.** <https://sakana-search.vercel.app/api/health> · **Code.**
<https://github.com/moamen-altanahy/sakana-search>

## Components

| Layer | Technology | Why |
| --- | --- | --- |
| API | Node 22, one Vercel function (`api/index.js`) | one deploy unit, no framework to keep in sync |
| Database | PostgreSQL | the filters, the sort and the district medians are SQL, not JavaScript |
| Cache | in-process district map | the district medians are read on every listing page |
| Frontend | one HTML page + `ui.js` | served by the same function, so there is no second deploy |
| Hosting | Vercel | the repo is the deployment |

## Request path

Browser → Vercel → `api/index.js` → PostgreSQL.

Inside the handler, in this order: request id (`lib/hardening.js`) → security headers and CORS →
access log line (`lib/portfolio-kit.js`) → read or write rate limit → route → SQL → JSON with the
request id in the body of every error. Writes also append a row to `audit_log`.

## Data model

| Table | Carries |
| --- | --- |
| `listings` | the catalogue: price, capacity, room type, district, minimum nights, rating, superhost |
| `districts` | one row per district with the listing count and the median and mean price |
| `shortlist` | a visitor id and a listing id, one row per saved listing |
| `audit_log` | who changed what, when, and under which request id |
| `error_events` | browser and server errors, with the request id |

Invariants: a shortlist row is unique per visitor and listing; prices are `numeric`, never floats;
`minimum_nights` is enforced in the stay total, so a three-night stay on a five-night minimum is
reported as such instead of being silently priced.

## Where the numbers on the status page come from

| Number | Source |
| --- | --- |
| test count | `junit.xml` written by `node --test --test-reporter=junit`, read by `scripts/status-report.mjs` |
| coverage | the table `node --test --experimental-test-coverage` prints, parsed by `scripts/coverage-summary.mjs` |
| last CI run | `GITHUB_RUN_ID`, `GITHUB_SHA` and `GITHUB_REF_NAME` of the run that wrote `status.json` |
| response time | `scripts/load-test.mjs` (p95) and the live database round trip measured on `/api/status` |
| health | a live `select 1` against PostgreSQL on every `/api/health` call |
| errors | `error_events` rows in the last 24 hours |

## Known limits

- The rate limiter counts per warm serverless instance, not globally, and it resets when an instance
  is recycled. A global limit would need a shared store; this deployment does not claim one.
- No managed database backups on the free tier: the restore drill in CI plus a `pg_dump` export is
  the backup story. See `docs/RUNBOOK.md`.
- Cold starts on the free tier add roughly a second to the first request after idle.
