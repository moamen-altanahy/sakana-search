# سكنى — Sakana property search

Search, filter and compare real short-stay listings in Istanbul. Every number on the page is computed by SQL over a PostgreSQL database that holds real listing data — there is no hardcoded data and no fake totals.

- **Live app:** https://moamen-altanahy.github.io/sakana-search/
- **API:** https://sakana-search.vercel.app/api/meta

[![CI](https://github.com/moamen-altanahy/sakana-search/actions/workflows/ci.yml/badge.svg)](https://github.com/moamen-altanahy/sakana-search/actions/workflows/ci.yml)

**Stack:** TypeScript (strict) · Node 22 · PostgreSQL 16 · Jest · Playwright
**Tests:** 40 unit tests under Jest, 47 API end-to-end checks, 7 Playwright browser tests, all run on every push. The badge is the latest CI run; the app's own [/status](https://sakana-search.vercel.app/status) page prints the counts from that run.

## What it does

1. **Search** — 910 listings filtered by district, price range, guest capacity, room type, superhost status and free text, sorted five ways, 12 per page.
2. **Compare** — pick up to four listings and see price per night, total for a chosen number of nights (respecting each listing's minimum stay), price per guest, rating, capacity, the district median and how far the listing sits above or below it.
3. **Saved** — a shortlist stored server-side in PostgreSQL, keyed to a visitor id kept in the browser. It survives a reload and a different device can be reached by the same id.
4. **Districts** — market statistics computed with SQL: overall median and average nightly price, superhost count, average availability, median price per district and per room type.

## Layout

- `src/` — the TypeScript source: `src/lib/` (search maths, audit log, hardening, status page), `src/api/` (the routes the host deploys), `src/server.ts`, `src/ui.ts`.
- `npm run build` compiles `src/` to the paths the app and the host already use (`lib/`, `api/`, `ui.js`, `server.js`), so the routing and the static output do not change.
- `tests/` — Jest unit suites (`*.test.ts`), the API end-to-end suite (`api.e2e.mjs`) and the browser suite (`e2e/web.spec.ts`).

## Data

- **Source:** [Inside Airbnb — Istanbul, snapshot 2026-09-25](https://insideairbnb.com/get-the-data/) (`data.insideairbnb.com/turkey/marmara/istanbul/2026-09-25/data/listings.csv.gz`).
- 24,553 Istanbul listings in the snapshot. After dropping rows without a nightly price, a room type, coordinates, capacity or a resolved neighbourhood, 24,553 rows produced **910 listings** that carry every field the app uses, drawn deterministically (fixed seed, sorted by listing id) so the dataset is reproducible.
- Prices are the snapshot's nightly price in **Turkish lira (₺)**. Ratings, review counts, minimum nights, availability and superhost flags come from the same rows.
- District medians are computed from the data, not typed in.
- Reproduce: `scripts/fetch-data.py` (download + clean) then `scripts/seed.js` (load into Postgres).

## Core logic

`src/lib/calc.ts` (compiled to `lib/calc.js`) — pure functions, no I/O:

- `stayTotal(price, nights, minimumNights)` — a stay shorter than the minimum is priced at the minimum; otherwise price × nights.
- `perGuest(total, accommodates)` — total ÷ capacity.
- `vsDistrict(price, districtMedian)` — percentage difference, rounded to one decimal.
- `buildFilters(query)` — turns URL parameters into a whitelisted SQL WHERE clause and parameters (district and room type validated against the known values, prices parsed as positive numbers, sort whitelisted).
- `parseIds(raw, max)` — de-duplicated, numeric-only ids, capped at four.
- `pageWindow(page, pageSize)` — limit/offset with sane bounds.

`lib/db.js` — one pooled `pg` client, `DATABASE_URL` from the environment.

Covered by `tests/calc.test.js` (7 tests, `node --test tests/calc.test.js`) and by `scripts/verify-live.js`, which runs the whole flow against the deployed API: health, meta totals, default ordering, district filter, max-price filter, guest filter, detail lookup, compare totals against the minimum-stay rule, shortlist add → read → remove, district statistics ordering, and rejection of a malformed id.

## Run it locally

```bash
git clone https://github.com/moamen-altanahy/sakana-search
cd sakana-search
npm install
export DATABASE_URL="postgresql://user:pass@host/db?sslmode=require"
node scripts/init-db.js      # creates tables listings, districts, shortlist
node scripts/seed.js         # loads data/listings.json (910 rows)
node --test tests/calc.test.js
node server.js               # http://localhost:3000
node scripts/verify-live.js http://localhost:3000
```

Open `index.html` through the server, or the GitHub Pages build with the API base pointing at the Vercel deployment.

## Screenshots

- `docs/search.png` — search results at 390 px
- `docs/compare.png` — four-listing comparison
- `docs/districts.png` — district price table

## Stack

Static front end (no framework, RTL Arabic UI) on GitHub Pages · Node serverless functions on Vercel · PostgreSQL on Neon · `pg` for data access.

## Note

Inside Airbnb is an independent, non-commercial dataset published for research; listings are real and prices are the ones in the snapshot, not live availability.

## Production setup

- **Status page:** <https://sakana-search.vercel.app/status> — the test count, coverage, last CI run,
  health and measured response time, all read from `status.json` written by CI.
- **Health:** `GET /api/health` answers 200 without a login and 503 when the database does not answer.
- **Logs:** one JSON object per request on stdout (`lib/portfolio-kit.js`): request id, path, status, ms.
- **Rate limits:** `READ_LIMIT` and `WRITE_LIMIT` from the environment, with `429` and `Retry-After`.
- **Errors:** the browser posts to `POST /api/errors`; the count for the last 24 hours is on the status page.
- **Audit log:** every shortlist add or remove writes a row in `audit_log`.
- **CI:** `.github/workflows/ci.yml` runs the unit tests with coverage, the end-to-end suite against a
  running app on a real PostgreSQL, the load test, the backup-and-restore drill, then writes
  `status.json` and commits it back with `[skip ci]`.
- **Docs:** [architecture](docs/ARCHITECTURE.md) · [decisions](docs/DECISIONS.md) ·
  [runbook](docs/RUNBOOK.md) · [case study](docs/CASE-STUDY.md) · [standard](docs/STANDARD.md)
