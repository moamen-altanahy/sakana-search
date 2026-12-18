'use strict';
// The in-app status page. It renders only what the API returns from status.json (written by CI)
// and the live health check; nothing on it is typed by hand.
function page(opts) {
  const o = opts || {};
  const name = o.name || 'Status';
  const nameAr = o.nameAr || 'حالة النظام';
  const home = o.home || '/';
  return `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} · Status</title>
<style>
:root{--ink:#1f2a30;--muted:#52636d;--line:#dbe3e6;--ok:#0f766e;--bad:#b42318;--bg:#f6f9f9}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,'Segoe UI',Arial,sans-serif;line-height:1.5}
main{max-width:860px;margin:0 auto;padding:28px 18px 60px}
a{color:var(--ok)}
h1{font-size:1.5rem;margin:0 0 2px}
h1 span{display:block;font-size:1.05rem;color:var(--muted);font-weight:600}
.sub{color:var(--muted);font-size:.9rem;margin:6px 0 22px}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 18px;margin:0 0 14px}
.card h2{font-size:1rem;margin:0 0 10px;letter-spacing:.01em}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}
.kpi{border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:#f8fbfb}
.kpi b{display:block;font-size:1.5rem;line-height:1.1}
.kpi small{display:block;color:var(--muted);font-size:.8rem;margin-top:4px}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--muted);margin-right:7px;vertical-align:middle}
.dot.ok{background:var(--ok)}.dot.bad{background:var(--bad)}
ul{margin:0;padding-left:18px}li{margin:4px 0;font-size:.92rem}
.muted{color:var(--muted);font-size:.85rem}
code{background:#eef4f4;padding:1px 5px;border-radius:5px;font-size:.85rem}
[dir=rtl]{text-align:right}
.row{display:flex;gap:14px;flex-wrap:wrap}
.row>div{flex:1 1 240px}
</style>
</head>
<body>
<main>
  <h1>${name} <span dir="rtl" lang="ar">${nameAr}</span></h1>
  <p class="sub">Every number below comes from the last CI run and from a live check made when this page loaded. <a href="${home}">Back to the app</a></p>

  <div class="card">
    <h2>Health</h2>
    <p><span class="dot" id="dot"></span><b id="health">checking…</b></p>
    <div class="grid" id="checks"></div>
    <p class="muted" id="checked"></p>
  </div>

  <div class="card">
    <h2>Tests and coverage</h2>
    <div class="grid" id="tests"></div>
    <p class="muted" id="ciLine"></p>
  </div>

  <div class="card">
    <h2>Response time</h2>
    <div class="grid" id="perf"></div>
    <p class="muted">The load test figure is measured by <code>scripts/load-test.mjs</code> in CI against the running app; the live figure is the database round trip for this page.</p>
  </div>

  <div class="card">
    <h2>Errors <span class="muted">(last 24 hours, reported by the browser and the server)</span></h2>
    <div class="grid" id="errors"></div>
  </div>

  <div class="card">
    <h2>What's new <span class="muted" dir="rtl" lang="ar">الجديد</span></h2>
    <ul id="whatsnew" dir="rtl" lang="ar"></ul>
  </div>
</main>
<script>
function el(tag, cls, text){var n=document.createElement(tag); if(cls)n.className=cls; if(text!=null)n.textContent=text; return n;}
function kpi(label, value, note){
  var d=el('div','kpi'); d.appendChild(el('b',null,String(value))); d.appendChild(el('small',null,label));
  if(note) d.appendChild(el('small',null,note)); return d;
}
function put(id, nodes){var box=document.getElementById(id); box.innerHTML=''; nodes.forEach(function(n){box.appendChild(n);});}
fetch('/api/status').then(function(r){return r.json();}).then(function(s){
  var ci=s.ci||{}, live=s.live||{}, t=ci.tests||{}, c=ci.coverage||{}, l=ci.load||{};
  var healthy=live.status==='ok';
  document.getElementById('dot').className='dot '+(healthy?'ok':'bad');
  document.getElementById('health').textContent=healthy?'All checks passed':'Degraded';
  var checks=[];
  Object.keys(live.checks||{}).forEach(function(k){
    var v=live.checks[k]; checks.push(kpi(k, v.ok?'ok':'failed', (v.ms!=null?v.ms+' ms':'')+(v.error?' · '+v.error:'')));
  });
  put('checks', checks.length?checks:[kpi('dependencies','none','this app has no external dependency to check')]);
  document.getElementById('checked').textContent='Checked '+(live.checkedAt||'')+(live.commit?' · commit '+String(live.commit).slice(0,7):'');
  put('tests', [
    kpi('automated tests', t.total==null?'0':t.total, t.failed?t.failed+' failed':'all passing'),
    kpi('coverage (lines)', (c.lines==null?0:c.lines)+'%', 'statements '+(c.statements==null?0:c.statements)+'%')
  ]);
  var runLine = ci.generated
    ? 'Last CI run '+(ci.runId||'')+' on '+ci.branch+' at '+String(ci.generatedAt||'').slice(0,19).replace('T',' ')+' UTC, commit '+String(ci.commit||'').slice(0,7)
    : 'No CI run has written the numbers yet.';
  document.getElementById('ciLine').innerHTML = ci.runUrl ? runLine+' · <a href="'+ci.runUrl+'">open the run</a>' : runLine;
  put('perf', [
    kpi('p95 under load', (l.p95Ms==null?'—':l.p95Ms+' ms'), (l.requests||0)+' requests, '+(l.errors||0)+' errors'),
    kpi('live database round trip', (live.dbMs==null?'—':live.dbMs+' ms'), 'measured for this page')
  ]);
  put('errors', [kpi('reported errors', s.errors24h==null?'—':s.errors24h, 'stored in the database, not a third party')]);
  var list=document.getElementById('whatsnew');
  (s.whatsNew||[]).forEach(function(item){list.appendChild(el('li',null,item));});
  if(!list.children.length) list.appendChild(el('li',null,'—'));
}).catch(function(e){
  document.getElementById('health').textContent='Status endpoint did not answer';
  document.getElementById('dot').className='dot bad';
});
</script>
</body>
</html>`;
}
module.exports = { page: page };
