# Case study: Sakana property search

Written for a reader who has ten minutes and wants to know whether the system survives contact with
real use. Every number below comes from the status page of this deployment.

**Live.** <https://sakana-search.vercel.app> · **Status.** <https://sakana-search.vercel.app/status> ·
**Code.** <https://github.com/moamen-altanahy/sakana-search>

## The problem

Anyone choosing a short-stay flat in a big city compares a handful of listings by hand: one tab per
listing, a calculator for the stay total, a screenshot of the district average. The comparison is
slow, it ignores minimum-stay rules, and the price per guest is never on the page. A spreadsheet
does not fix it because the catalogue changes and the arithmetic has to be right on every listing.

## What was built

A search and compare tool over 910 real Istanbul listings. Filter by district, price range, guest
capacity, room type and superhost; sort five ways; open one listing to see it against similar ones;
compare up to four with the total for a chosen number of nights and the price per guest; save a
shortlist that survives a reload.

The invariant that matters: the stay total respects each listing's minimum nights and is computed in
SQL-backed numbers, so the page can never show a total the database disagrees with.

## How it is put together

One Node function on Vercel serves the page and the API; PostgreSQL holds the catalogue, the district
medians and the shortlist; the district map is cached in process; the browser is one HTML page and
one script. Detail in `docs/ARCHITECTURE.md`.

## The hard parts, and what was done about them

1. **A sort outside the whitelist quietly changed the order.** The filter parser fell back to
   `rating` while the SQL fell back to `price_asc`, so a bad parameter returned a different order
   than the UI claimed. Both now fall back to the same clause, and a test asserts the fallback.
2. **District medians on every listing page.** Reading the median for each row turned one page into
   hundreds of queries. The medians are computed once into `districts` and cached in process; a page
   now costs two queries.
3. **CORS was open.** The API answered every origin, so any site could read the catalogue through a
   visitor's browser. It now echoes only the app's own origin and localhost, with a test for both.

## Results, measured

| Measure | Number | Where it comes from |
| --- | --- | --- |
| Tests | see `/status` | the CI run |
| Coverage | see `/status` | the coverage report |
| p95 response time | see `/status` | the load test |
| Backup restore | 3 tables, counts compared | the restore drill in CI |
| Security | per-route limits, security headers, CORS allowlist, audit log | `docs/DECISIONS.md` |

## What is deliberately not there

No user accounts: a shortlist belongs to a visitor id, which is enough for the job and avoids storing
personal data. The rate limiter is per instance, not global, because a shared store would add a
dependency the free tier does not provide. No managed database backups: the drill plus an export is
the story, and it is written down rather than implied.
