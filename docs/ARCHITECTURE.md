# Architecture — Sakana (سكنى) property search

**What it is.** Search, filter and compare over 910 real short-stay listings in Istanbul. A visitor filters
by district, price, guests, room type and superhost, sorts five ways, compares up to four listings with the
total for a chosen number of nights, and saves a shortlist that survives a reload. Every number on the page
comes from SQL over Postgres, not from a file in the page.

**Live app.** https://moamen-altanahy.github.io/sakana-search/ · **API.** https://sakana-search.vercel.app/api/meta ·
**Health.** https://sakana-search.vercel.app/api/health · **Status.** https://sakana-search.vercel.app/status ·
**Code.** https://github.com/moamen-altanahy/sakana-search

## Components

| Layer | Technology | Why |
| --- | --- | --- |
| API | Node 22, one handler per route under `api/` (`listings`, `listing`, `compare`, `shortlist`, `stats`, `meta`) plus `api/index.js` | the filters, the sort and the district medians are SQL, so the function stays thin |
| Data | PostgreSQL through one pooled `pg` client (`lib/db.js`) | a catalogue with district aggregates is a database question |
| Logic | `lib/calc.js`, pure functions: `stayTotal`, `perGuest`, `vsDistrict`, `buildFilters`, `parseIds`, `pageWindow` | pricing and filter rules are testable with `node --test` and no server |
| Hardening | `lib/hardening.js`, `lib/portfolio-kit.js`: request id, security headers, CORS allowlist, read and write budgets, JSON logs, error sink, status page | once, for every route |
| Frontend | `index.html`, `ui.js`, `styles.css` on GitHub Pages | a static page calling the API keeps UI and API deployable separately |
| Hosting | Vercel for the API, GitHub Pages for the page | each deploy is one thing, and the page has no build step |

## Request path

1. The page on GitHub Pages calls the API on Vercel; CORS answers only the app's own origin and localhost.
2. `lib/hardening.js` gives the request an id, sets the security headers, applies the read budget and the
   tighter write budget (`THROTTLE_LIMIT`, `READ_LIMIT`, `WRITE_LIMIT`) and writes one JSON log line.
3. The route validates its parameters (`buildFilters` whitelists district, room type, sort and page size),
   runs its SQL through `lib/db.js`, and answers JSON with the request id on every error.
4. Shortlist writes append an `audit_log` row with the visitor id, the listing and the request id.

## Data model

| Table | Carries |
| --- | --- |
| `listings` | the catalogue: price, capacity, room type, district, minimum nights, rating, reviews, superhost |
| `districts` | one row per district with the listing count and the median and mean nightly price |
| `shortlist` | visitor id plus listing id, one row per saved listing |
| `audit_log` | who changed what, when, under which request id |
| `error_events` | browser and server errors with the request id |

Invariants: a shortlist row is unique per visitor and listing; prices are `numeric`, never floats; the
minimum-stay rule is applied in `stayTotal`, so a three-night stay on a five-night minimum is reported as
such; district medians are computed from the data, not typed in.

## Data

Inside Airbnb, Istanbul snapshot 2026-09-25: 24,553 listings, reduced to the 910 that carry every field the
app uses, drawn deterministically (fixed seed, sorted by listing id) so the dataset is reproducible.
`scripts/fetch-data.py` downloads and cleans, `scripts/seed.js` loads Postgres. Prices are the snapshot's
nightly price in Turkish lira.

## Routes

- `GET /api/listings` (filters, sort, paging), `GET /api/listing?id=`, `GET /api/compare?ids=`,
  `GET /api/stats`, `GET /api/meta`
- `GET|POST|DELETE /api/shortlist`
- `GET /api/health`, `GET /api/status`, `GET /status`, `POST /api/errors`, `GET /api/errors/summary`

## Where the numbers on the status page come from

`.github/workflows/ci.yml` starts Postgres 16, runs `npm run db:init` and `db:seed`, then
`node --test --experimental-test-coverage` over `tests/` with a JUnit reporter, starts the app, runs
`tests/api.e2e.mjs`, `scripts/load-test.mjs` (300 requests, p95 budget 2000 ms) and the restore drill, and
`scripts/status-report.mjs` writes `status.json`, which `/status` renders. CI commits the file back.

The coverage figure that run prints is coverage of the files the test process loads
(`--experimental-test-coverage`), which is `lib/` and the test helpers, not every file in the repo.

## Known limits

- Coverage is measured over the modules the tests import, so it is not a whole-repo figure.
- The committed `status.json` (run 50415380143) reports 33 tests, 33 passed **and** 3 failed in the same
  run, which cannot both be true; the file needs regenerating from a clean run before the numbers are
  quoted as final.
- No staging deployment with its own database.
- The rate limiter counts per warm serverless instance, not globally.
- No managed database backups on the free tier: the restore drill plus a `pg_dump` is the story.
