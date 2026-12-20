# API reference — Sakana property search

Base URL: https://sakana-search.vercel.app. Every answer is JSON with `Cache-Control: no-store`, except the read endpoints
listed as cached. Every answer carries an `X-Request-Id` header, and every error carries the same id
in the body as `request_id`, so a report can be traced to one request.

Errors: `400` for a bad request (the body says which field), `401` for a missing or wrong key,
`404` for an unknown route or record, `429` with `Retry-After` when a limit is hit, `503` when the
database does not answer.

## Pages

| Path | What it is |
|---|---|
| `/` | the app |
| `/status` | the status page: one row per item of the standard, with its evidence |
| `/demo` | the guided demo: every button sends a real request and prints the real answer |

## Endpoints

| Method | Path | What it returns | Notes |
|---|---|---|---|
| GET | `/api/health` | liveness and readiness: one check per dependency, `503` if one fails | no cache |
| GET | `/api/ops/status` | the CI numbers from `status.json` and the live check | no cache |
| GET | `/api/audit` | the newest audit rows: who, what, record, when, IP, request id | `X-Admin-Key`; `401` without it |
| GET | `/api/meta` | the catalogue count, districts and room types | cached 60 s |
| GET | `/api/listings` | a page of listings with filters and sorting | cached 60 s |

`/api/listings` filters, all optional: `min` / `max` (price in EGP, `minPrice` / `maxPrice` are accepted
as aliases), `district`, `guests`, `room_type`, `superhost=1`, `q` (text), `sort` (`rating`, `price_asc`,
`price_desc`, …), `page`. A filter that cannot match anything answers `200` with `total: 0` and an empty
`listings` array, never an error; a `sort` outside the list falls back to `price_asc`.
| GET | `/api/listing` | one listing and similar listings | cached 60 s |
| GET | `/api/compare` | stay totals for up to four listings | cached 60 s |
| GET | `/api/stats` | district and room-type aggregates | cached 60 s |
| GET | `/api/shortlist` | a visitor's saved listings |  |
| POST | `/api/shortlist` | save or unsave a listing | rate limited; the audit log records it |
| POST | `/api/errors` | a browser error report | stored in the database, not a third party |

## Authentication

`X-Admin-Key` reads the audit log, and with no key configured the route answers `401` rather than opening.

## Limits

Reads are limited loosely and writes to 30 an hour per client, with `429` and `Retry-After`.

## Data source

Every number comes from Postgres through SQL. Search, filters, sorting and every aggregate are SQL over the listings table.
