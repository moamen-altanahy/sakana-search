'use strict';
// The guided demo, served by the app at /demo. Every button sends a real request to the live API
// and prints the real answer. Nothing here creates, changes or deletes a record: each probe is a
// request the API is supposed to refuse, or a read of data that is already there.
const BANNER = '<b>This is a guided demo, not the product.</b> Each button sends a real request to the live API and prints the real answer. Nothing here creates, changes or deletes a real record: every probe is a request the API is supposed to refuse, or a read of what is already stored.';

const sections = [
  ['permission', '1. A permission refusal', 'The audit log is read with an admin key. Called without one, the deployed API refuses.'],
  ['validation', '2. A validation error', 'A listing id that is not a number. The API refuses it and says why.'],
  ['catalogue', '3. Real data, not a fixture', 'The catalogue count, the districts and one live listing read from the database on this request.'],
  ['health', '4. Monitoring', 'The health check that looks at the database, and the status page with the CI numbers.']
];

function page(opts) {
  const o = opts || {};
  const repo = o.repo || 'https://github.com/moamen-altanahy/sakana-search';
  const cards = sections.map(([key, title, note]) => `<section class="card"><h2>${title}</h2>
<p class="note">${note}</p><button data-probe="${key}">Try it</button> <pre id="out-${key}">not run yet</pre></section>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Guided demo - Sakana</title><style>
body{margin:0;background:#f7fafb;color:#14212b;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:880px;margin:0 auto;padding:28px 18px 60px}h1{font-size:1.45rem;margin:0 0 4px}
.banner{background:#fff4d6;border:1px solid #efd79a;border-radius:12px;padding:12px 14px;margin:14px 0 18px;color:#6b4b00}
.card{background:#fff;border:1px solid #dfe7ea;border-radius:14px;padding:16px 18px;margin:0 0 14px}
.card h2{font-size:1.05rem;margin:0 0 6px}
button{font:inherit;padding:8px 14px;border-radius:9px;border:1px solid #0f766e;background:#0f766e;color:#fff;cursor:pointer}
button.ghost{background:#fff;color:#0f766e}button[disabled]{opacity:.6;cursor:default}
pre{background:#0f172a;color:#d7e3ea;padding:12px;border-radius:10px;overflow:auto;font-size:.84rem}
code{background:#eef3f4;padding:1px 5px;border-radius:5px}.note{color:#5b6b76;font-size:.85rem}a{color:#0f766e}
</style></head><body><main>
<a class="note" href="/">&larr; Back to the app</a>
<h1>Guided demo - Sakana property search</h1>
<p class="note" dir="rtl" lang="ar">سكنى — عرض تجريبي موجّه</p>
<div class="banner">${BANNER}</div>
${cards}
<p class="note"><a href="/status">Status page</a> &middot; <a href="${repo}/tree/main/docs" rel="noopener">Documentation</a> &middot;
<a href="${repo}/blob/main/docs/CASE-STUDY.md" rel="noopener">Case study</a></p>
<script>
function show(id, text) { document.getElementById('out-' + id).textContent = text; }
async function call(path, options) {
  const res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options || {}));
  const body = await res.text();
  return res.status + ' ' + res.statusText + '\\n' + body.slice(0, 700);
}
document.querySelectorAll('button[data-probe]').forEach(function (b) {
  b.addEventListener('click', async function () {
    const which = b.dataset.probe;
    b.disabled = true;
    try {
      if (which === 'permission') show(which, await call('/api/audit'));
      if (which === 'validation') show(which, await call('/api/listing?id=abc'));
      if (which === 'catalogue') {
        const meta = await fetch('/api/meta').then(function (r) { return r.json(); });
        const first = meta.districts && meta.districts[0];
        const page = await fetch('/api/listings' + (first ? '?district=' + encodeURIComponent(first.name) : '')).then(function (r) { return r.json(); });
        const one = page.listings && page.listings[0];
        const detail = one ? await fetch('/api/listing?id=' + one.id).then(function (r) { return r.json(); }) : null;
        show(which, JSON.stringify({
          catalogue_rows: meta.total,
          districts: (meta.districts || []).length,
          page_total: page.total,
          first_listing: detail && detail.listing ? {
            name: detail.listing.name, district: detail.listing.neighbourhood, price: detail.listing.price,
            per_guest: detail.listing.per_guest, vs_district: detail.listing.vs_district
          } : null
        }, null, 2));
      }
      if (which === 'health') show(which, await call('/api/health'));
    } catch (e) { show(which, 'request failed: ' + e.message); }
    b.disabled = false;
  });
});
</script>
</main></body></html>
`;
}

module.exports = { page };
