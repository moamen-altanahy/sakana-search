# Technical decisions — Sakana

Format: what was chosen, what was rejected, why, and what it costs. The file that carries each decision is
named so the reader can check it.

## D-001 — The UI is static and the API is a separate deployment

**Chosen.** `index.html` and `ui.js` on GitHub Pages, the API on Vercel, CORS restricted to the app origin
and localhost.
**Rejected.** Serving the page from the API function, one deploy unit.
**Why.** The page has no build step; keeping it static means a UI change never risks the API.
**Cost.** Two deploys to keep in step, and CORS has to be right or nothing works.

## D-002 — Filters are whitelisted in code

**Chosen.** `buildFilters` in `lib/calc.js` validates district and room type against known values, parses
prices as positive numbers, whitelists the sort, and builds the WHERE clause with parameters.
**Rejected.** Building the WHERE clause from the query string.
**Why.** The filter is the most attacked part of a search page; a whitelist makes an unexpected value fall
back to a default instead of reaching the database.
**Cost.** Adding a filter is a change in two places, not a parameter.

## D-003 — Minimum-stay pricing lives in one pure function

**Chosen.** `stayTotal(price, nights, minimumNights)` prices a stay shorter than the minimum at the minimum;
every screen uses it.
**Rejected.** Computing the total in SQL and again in the browser.
**Why.** Two implementations drift, and then the compare panel disagrees with the listing page about the
same four nights.
**Cost.** A change to the rule is a deploy of the API, not a config change.

## D-004 — District medians are a table, refreshed by the seed

**Chosen.** `districts` holds the count, median and mean nightly price per district, computed by SQL when
the seed runs.
**Rejected.** Computing the median per listing page, which turned one page into hundreds of queries.
**Why.** A page now costs a small constant number of queries instead of one per row.
**Cost.** The table is only as fresh as the last seed.

## D-005 — The shortlist belongs to a visitor id, not an account

**Chosen.** A shortlist row is (visitor id, listing id), the id kept in the browser; a unique index makes a
double save impossible, and an `audit_log` row records each change.
**Rejected.** Requiring registration to save a listing.
**Why.** The job is comparing flats, not managing an account; a login wall costs more users than the
shortlist gains.
**Cost.** No cross-device sync except by the same id; a cleared browser loses the shortlist.

## D-006 — Rate limits are budgets from the environment

**Chosen.** A read budget and a tighter write budget (`READ_LIMIT`, `WRITE_LIMIT`, `THROTTLE_LIMIT`), all
configurable so CI can raise them.
**Rejected.** One constant for everything.
**Why.** Reads are normal traffic, writes are the expensive ones, and CI has to run a load test.
**Cost.** Counters are per warm instance, so the effective limit is per instance.

## D-007 — Numbers on the status page are written by CI

**Chosen.** `scripts/status-report.mjs` reads the JUnit report, the coverage summary, the load output and
the drill output and writes `status.json`; `/status` renders it and CI commits it back.
**Rejected.** Numbers typed into the page.
**Why.** The page has to describe the run that produced the deployment.
**Cost.** CI needs write permission, and the status commit itself deploys. The committed file currently
contradicts itself (33 passed and 3 failed in the same run), which is exactly the defect the
generated-file rule is meant to expose.

## Limits of the free tier

- No staging deployment with its own database.
- Per-instance rate limits.
- No managed backups: the restore drill plus a `pg_dump` is the story.
- Coverage is measured only over the modules the tests load.
