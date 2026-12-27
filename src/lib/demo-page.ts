// The guided demo, served by the app at /demo. Every button sends a real request to the live API and
// prints the real answer. The probes are the cases a company tests before trusting an app: a
// permission refusal, invalid input, the boundary values, a duplicate, an empty result, a write that
// is rolled back, and the health check. Nothing here creates, changes or deletes a real record.

// Each probe is browser code, so it lives here as a string and runs in the page.
export interface Probe { id: string; title: string; note: string; run: string }
export interface PageOptions { name?: string; nameAr?: string; repo?: string }

export const PROBES: Probe[] = [
  {
    id: 'permission',
    title: '1. A permission refusal',
    note: 'The audit log needs an admin key. Called without it, the API refuses with 401.',
    run: `show('permission', await call('/api/audit'))`
  },
  {
    id: 'validation',
    title: '2. Invalid input',
    note: 'A listing id that is not a number. The API refuses it with 400 and says why.',
    run: `show('validation', await call('/api/listing?id=abc'))`
  },
  {
    id: 'boundary',
    title: '3. The boundary values and the company limits',
    note: 'A guest count of zero, five listings in one comparison where the maximum is four, and the limits printed from the database.',
    run: `{
      const limits = await (await fetch('/api/limits')).json();
      const meta = await (await fetch('/api/meta')).json();
      const zero = await call('/api/listings?guests=0');
      const five = await call('/api/compare?ids=1,2,3,4,5');
      show('boundary', 'the limits the app enforces:\\n' + JSON.stringify(limits, null, 2) + '\\n\\nthe catalogue the app reads: ' + meta.total + ' listings in ' + meta.districts.length + ' districts\\n\\nguests=0 -> ' + zero.slice(0, 200) + '\\nfive listings in one compare -> ' + five);
    }`
  },
  {
    id: 'duplicate',
    title: '4. A duplicate save',
    note: 'Saving the same listing twice is a toggle, not a second row: the second press removes it and says so.',
    run: `{
      const visitor = 'demo-' + Date.now();
      const first = await call('/api/shortlist', { method: 'POST', body: JSON.stringify({ visitor, listing_id: '1' }) });
      const second = await call('/api/shortlist', { method: 'POST', body: JSON.stringify({ visitor, listing_id: '1' }) });
      const left = await (await fetch('/api/shortlist?visitor=' + visitor)).json();
      show('duplicate', 'first:  ' + first + '\\nsecond: ' + second + '\\nrows left for this visitor: ' + (left.listings || []).length);
    }`
  },
  {
    id: 'empty',
    title: '5. An empty result',
    note: 'A filter that cannot match returns an empty page with total 0, not an error and not a made-up row.',
    run: `show('empty', await call('/api/listings?maxPrice=1'))`
  },
  {
    id: 'rollback',
    title: '6. A write that is refused leaves nothing behind',
    note: 'Counts the saved listings, sends a save the API must refuse, counts again. The counts match.',
    run: `{
      const visitor = 'demo-rollback-' + Date.now();
      const before = await (await fetch('/api/shortlist?visitor=' + visitor)).json();
      const refused = await call('/api/shortlist', { method: 'POST', body: JSON.stringify({ visitor, listing_id: 'not-a-number' }) });
      const after = await (await fetch('/api/shortlist?visitor=' + visitor)).json();
      show('rollback', 'before: ' + (before.listings || []).length + ' rows\\nrefused: ' + refused.split('\\n')[0] + '\\nafter:  ' + (after.listings || []).length + ' rows\\nunchanged: ' + ((before.listings || []).length === (after.listings || []).length));
    }`
  },
  {
    id: 'health',
    title: '7. Monitoring',
    note: 'The health check that reads the database, and the status page with the CI numbers.',
    run: `show('health', await call('/api/health'))`
  },
  {
    id: 'audit',
    title: '8. The audit log records every write',
    note: 'A public, redacted count of the writes that are recorded and the last one. The full log, with the actor and the IP, needs the admin key.',
    run: `show('audit', await call('/api/audit/summary'))`
  }
];

export function page(opts?: PageOptions): string {
  const o: PageOptions = opts || {};
  const name = o.name || 'Guided demo';
  const nameAr = o.nameAr || '';
  const repo = o.repo || '';
  const cards = PROBES.map((p: Probe) => `<section class="card"><h2>${p.title}</h2>
<p class="note">${p.note}</p><button data-probe="${p.id}">Try it</button> <pre id="out-${p.id}">not run yet</pre></section>`).join('\n');
  const cases = PROBES.map((p: Probe) => `      if (which === '${p.id}') { ${p.run} }`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Guided demo - ${name}</title><style>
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
<h1>Guided demo - ${name}</h1>
<p class="note" dir="rtl" lang="ar">${nameAr}</p>
<div class="banner"><b>This is a guided demo, not the product.</b> Each button sends a real request to the live API and prints the real
answer. Every probe is a request the API is supposed to refuse, or a read of what is already stored, so pressing all of them leaves
no data behind.</div>
${cards}
<p class="note"><a href="/status">Status page</a>${repo ? ` &middot; <a href="${repo}/tree/main/docs" rel="noopener">Documentation</a> &middot; <a href="${repo}/blob/main/docs/CASE-STUDY.md" rel="noopener">Case study</a>` : ''}</p>
<script>
function show(id, text) { document.getElementById('out-' + id).textContent = text; }
async function call(path, options) {
  const res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options || {}));
  const body = await res.text();
  return res.status + ' ' + res.statusText + (res.headers.get('retry-after') ? ' (Retry-After ' + res.headers.get('retry-after') + ')' : '') + '\\n' + body.slice(0, 700);
}
document.querySelectorAll('button[data-probe]').forEach(function (b) {
  b.addEventListener('click', async function () {
    const which = b.dataset.probe;
    b.disabled = true;
    try {
${cases}
    } catch (e) { show(which, 'request failed: ' + e.message); }
    b.disabled = false;
  });
});
</script>
</main></body></html>`;
}

