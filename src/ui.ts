// The browser side of Sakana: it renders the search, the comparison, the saved shortlist and the
// district numbers from the real API, and it keeps no copy of the data. Typed, so the shape the API
// returns is checked where it is used.
interface Listing {
  id: string;
  name: string;
  neighbourhood: string;
  room_type: string;
  accommodates: number;
  bedrooms: number | null;
  bathrooms: number | null;
  price: number;
  rating: number | null;
  number_of_reviews: number | null;
  minimum_nights: number;
  picture_url: string;
  per_guest: number | null;
  vs_district: number | null;
  district_median: number | null;
  stay_total?: number;
}

interface RoomType { room_type: string; n: number; listings?: number; avg_price?: number }
interface DistrictAgg { name: string; listings: number; median_price: number; mean_price?: number }
interface Meta { total: number; min_price: number; max_price: number; avg_price: number; room_types: RoomType[]; districts: DistrictAgg[]; page_size: number; max_compare: number }
interface ResultPage { total: number; page: number; page_size: number; pages: number; listings: Listing[] }
interface Comparison { nights: number; listings: Listing[] }
interface Stats {
  overall: { listings: number; avg_price: number; median_price: number; superhosts: number; avg_available_days: number };
  districts: Array<{ name: string; listings: number; avg_price: number; median_price: number; avg_rating: number | null; avg_guests: number | null }>;
  rooms: RoomType[];
}
interface Filters { district: string; min: string; max: string; guests: string; room_type: string; superhost: boolean; sort: string; q: string }
type Tab = 'search' | 'compare' | 'saved' | 'districts';
interface State {
  tab: Tab;
  meta: Meta | null;
  filters: Filters;
  page: number;
  result: ResultPage | null;
  compare: string[];
  nights: number | string;
  comparison: Comparison | null;
  shortlist: Listing[] | null;
  stats: Stats | null;
  error: string;
  loading: boolean;
}

const app = document.getElementById('app') as HTMLElement;
const VISITOR_KEY = 'sakana_visitor_v1';
const API_BASE = location.hostname.endsWith('github.io') ? 'https://sakana-search.vercel.app' : '';

const state: State = {
  tab: 'search',
  meta: null,
  filters: { district: 'all', min: '', max: '', guests: '', room_type: 'all', superhost: false, sort: 'rating', q: '' },
  page: 1,
  result: null,
  compare: [],
  nights: 7,
  comparison: null,
  shortlist: null,
  stats: null,
  error: '',
  loading: false
};

function visitor(): string {
  let v = localStorage.getItem(VISITOR_KEY);
  if (!v) { v = 'v-' + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(VISITOR_KEY, v); }
  return v;
}
const tl = (n: number | null | undefined): string => Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ₺';
const money = (n: number | null | undefined): string => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ₺';

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(API_BASE + '/api/' + path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || 'خطأ في الاتصال');
  return data as T;
}
function toast(msg: string): void {
  let el = document.querySelector('.toast') as (HTMLDivElement & { _t?: ReturnType<typeof setTimeout> }) | null;
  if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el!.classList.remove('show'), 1800);
}
function queryString(): string {
  const f = state.filters;
  const p = new URLSearchParams();
  if (f.district !== 'all') p.set('district', f.district);
  if (f.min) p.set('min', f.min);
  if (f.max) p.set('max', f.max);
  if (f.guests) p.set('guests', f.guests);
  if (f.room_type !== 'all') p.set('room_type', f.room_type);
  if (f.superhost) p.set('superhost', '1');
  if (f.q) p.set('q', f.q);
  p.set('sort', f.sort);
  p.set('page', String(state.page));
  return p.toString();
}
function setTab(tab: Tab): void {
  state.tab = tab; state.error = '';
  document.querySelectorAll('#tabbar button').forEach(b => b.classList.toggle('active', (b as HTMLElement).dataset.tab === tab));
  render();
  if (tab === 'compare') loadCompare();
  if (tab === 'saved') loadShortlist();
  if (tab === 'districts') loadStats();
  window.scrollTo({ top: 0 });
}

function card(l: Listing): string {
  const inCompare = state.compare.includes(l.id);
  const badge = l.vs_district === null ? '' : `<span class="tag ${l.vs_district <= 0 ? 'good' : 'warn'}">${l.vs_district > 0 ? '+' : ''}${l.vs_district}% عن وسيط ${l.neighbourhood}</span>`;
  return `<article class="listing">
    <img src="${l.picture_url}" alt="${l.name}" loading="lazy">
    <div class="body">
      <h3>${l.name || 'عقار'}</h3>
      <div class="meta">${l.neighbourhood} · ${l.room_type === 'Entire home/apt' ? 'شقة كاملة' : l.room_type} · ${l.accommodates} ضيف · ${l.bedrooms || 1} غرفة</div>
      <div class="meta">${l.rating ? '⭐ ' + l.rating + ' · ' + l.number_of_reviews + ' تقييم' : 'بدون تقييمات'} · أقل إقامة ${l.minimum_nights} ليلة</div>
      <div class="row">
        <div class="price">${money(l.price)}<small> / ليلة</small><br>${badge}</div>
      </div>
      <div class="row">
        <button class="add" data-compare="${l.id}">${inCompare ? 'شيل من المقارنة' : 'قارن'}</button>
        <button class="ghost" data-save="${l.id}">احفظ</button>
      </div>
    </div>
  </article>`;
}

function renderSearch(): string {
  const m = state.meta;
  const r = state.result;
  return `<div class="section-title"><h2>عقارات إسطنبول</h2><span>${m ? m.total + ' عقار حقيقي' : '...'}</span></div>
  <div class="card">
    <div class="grid2">
      <div><label>الحي</label><select id="fDistrict"><option value="all">كل الأحياء</option>${(m ? m.districts : []).map(d => `<option value="${d.name}" ${state.filters.district === d.name ? 'selected' : ''}>${d.name} (${d.listings})</option>`).join('')}</select></div>
      <div><label>نوع العقار</label><select id="fRoom"><option value="all">الكل</option>${(m ? m.room_types : []).map(t => `<option value="${t.room_type}" ${state.filters.room_type === t.room_type ? 'selected' : ''}>${t.room_type === 'Entire home/apt' ? 'شقة كاملة' : t.room_type} (${t.n})</option>`).join('')}</select></div>
      <div><label>أقل سعر (₺)</label><input id="fMin" inputmode="numeric" value="${state.filters.min}"></div>
      <div><label>أعلى سعر (₺)</label><input id="fMax" inputmode="numeric" value="${state.filters.max}"></div>
      <div><label>عدد الضيوف</label><input id="fGuests" inputmode="numeric" value="${state.filters.guests}" placeholder="2"></div>
      <div><label>بحث بالاسم</label><input id="fQ" value="${state.filters.q}" placeholder="sea view"></div>
    </div>
    <label style="display:flex;align-items:center;gap:8px;margin-top:12px"><input type="checkbox" id="fSuper" ${state.filters.superhost ? 'checked' : ''} style="width:auto"> مضيف سوبر هوست فقط</label>
    <button class="primary" id="apply">اعرض النتائج</button>
  </div>
  <div class="chips">${[['price_asc', 'الأرخص'], ['price_desc', 'الأغلى'], ['rating', 'الأعلى تقييماً'], ['reviews', 'الأكثر تقييمات'], ['guests', 'الأكبر للضيوف']].map(s => `<button class="chip ${state.filters.sort === s[0] ? 'active' : ''}" data-sort="${s[0]}">${s[1]}</button>`).join('')}</div>
  ${state.loading ? '<div class="empty">جاري البحث…</div>' : ''}
  ${r ? `<div class="section-title"><h2>النتائج</h2><span>${r.total} عقار · صفحة ${r.page} من ${r.pages || 1}</span></div>
  <div class="listing-grid">${r.listings.map(card).join('') || '<div class="empty">مفيش نتائج بالفلاتر دي. وسّع المدى السعري.</div>'}</div>
  <div class="pager">
    <button class="ghost" id="prev" ${r.page <= 1 ? 'disabled' : ''}>السابق</button>
    <span>${r.page} / ${r.pages || 1}</span>
    <button class="ghost" id="next" ${r.page >= r.pages ? 'disabled' : ''}>التالي</button>
  </div>` : ''}`;
}

function renderCompare(): string {
  const c = state.comparison;
  if (!state.compare.length) return `<div class="section-title"><h2>المقارنة</h2></div><div class="empty">اختار عقارين أو أكثر من تاب البحث واضغط "قارن".</div>`;
  if (!c) return `<div class="section-title"><h2>المقارنة</h2></div><div class="empty">جاري التحميل…</div>`;
  const cheapest = Math.min(...c.listings.map(l => l.stay_total ?? 0));
  return `<div class="section-title"><h2>المقارنة</h2><span>${c.listings.length} عقار</span></div>
  <div class="card"><label>عدد الليالي</label><input id="nights" inputmode="numeric" value="${c.nights}"><button class="primary" id="recalc">احسب الإجمالي</button></div>
  ${c.listings.map(l => `<div class="card cmp">
    <div class="khead"><b>${l.neighbourhood} · ${l.room_type === 'Entire home/apt' ? 'شقة كاملة' : l.room_type}</b><button class="mini" data-drop="${l.id}">شيل</button></div>
    <img class="cmpimg" src="${l.picture_url}" alt="">
    <div class="cmprow"><span>السعر لليلة</span><b>${money(l.price)}</b></div>
    <div class="cmprow"><span>إجمالي ${Math.max(c.nights, l.minimum_nights)} ليالي${l.minimum_nights > c.nights ? ' (أقل إقامة)' : ''}</span><b>${money(l.stay_total)}${l.stay_total === cheapest && c.listings.length > 1 ? ' <i class="tag good">الأرخص</i>' : ''}</b></div>
    <div class="cmprow"><span>للفرد لليلة</span><b>${money(l.per_guest)}</b></div>
    <div class="cmprow"><span>التقييم</span><b>${l.rating || 'بدون'}</b></div>
    <div class="cmprow"><span>يستوعب</span><b>${l.accommodates} ضيف</b></div>
    <div class="cmprow"><span>غرف نوم</span><b>${l.bedrooms || '—'}</b></div>
    <div class="cmprow"><span>أقل إقامة</span><b>${l.minimum_nights} ليلة</b></div>
    <div class="cmprow"><span>وسيط الحي</span><b>${tl(l.district_median)}</b></div>
    <div class="cmprow"><span>الفرق عن الحي</span><b class="${(l.vs_district ?? 0) <= 0 ? 'good' : 'warn'}">${((l.vs_district ?? 0) > 0 ? '+' : '') + (l.vs_district ?? 0)}%</b></div>
  </div>`).join('')}`;
}

function renderSaved(): string {
  const s = state.shortlist;
  if (s === null) return `<div class="section-title"><h2>محفوظاتي</h2></div><div class="empty">جاري التحميل…</div>`;
  return `<div class="section-title"><h2>محفوظاتي</h2><span>${s.length} عقار</span></div>
  ${s.length ? s.map(l => `<div class="card">
      <div class="khead"><b>${l.neighbourhood} · ${l.accommodates} ضيف</b><span class="tag">${money(l.price)} / ليلة</span></div>
      <div class="kitems">${l.name || ''}</div>
      <div class="kitems">${l.rating ? '⭐ ' + l.rating : 'بدون تقييم'} · إجمالي أسبوع ${money(l.price * Math.max(7, l.minimum_nights))}</div>
      <div class="kactions"><button class="bad" data-save="${l.id}">شيل من المحفوظات</button></div>
    </div>`).join('') : '<div class="empty">لسه مفيش عقارات محفوظة. اضغط "احفظ" على أي عقار.</div>'}`;
}

function renderDistricts(): string {
  const s = state.stats;
  if (!s) return `<div class="section-title"><h2>الأحياء</h2></div><div class="empty">جاري التحميل…</div>`;
  const max = Math.max(...s.districts.map(d => d.median_price));
  return `<div class="section-title"><h2>أرقام السوق</h2><span>محسوبة من ${s.overall.listings} عقار</span></div>
  <div class="kpis">
    <div class="kpi"><span>وسيط السعر لليلة</span><b>${tl(s.overall.median_price)}</b></div>
    <div class="kpi"><span>متوسط السعر</span><b>${tl(s.overall.avg_price)}</b></div>
    <div class="kpi"><span>سوبر هوست</span><b>${s.overall.superhosts}</b></div>
    <div class="kpi"><span>متوسط أيام متاحة</span><b>${s.overall.avg_available_days}</b></div>
  </div>
  <div class="card">
    <div class="section-title"><h2>وسيط السعر حسب الحي</h2><span>الأرخص أولاً</span></div>
    ${s.districts.map(d => `<div class="drow"><span class="dname">${d.name}</span><span class="dbar"><i style="width:${Math.round(d.median_price / max * 100)}%"></i></span><b>${tl(d.median_price)}</b><small>${d.listings}</small></div>`).join('')}
  </div>
  <div class="card">
    <div class="section-title"><h2>حسب نوع العقار</h2><span></span></div>
    ${s.rooms.map(r => `<div class="top-item"><span>${r.room_type === 'Entire home/apt' ? 'شقة كاملة' : r.room_type}</span><b>${r.listings} · ${tl(r.avg_price)}</b></div>`).join('')}
  </div>`;
}

function render(): void {
  const views: Record<Tab, () => string> = { search: renderSearch, compare: renderCompare, saved: renderSaved, districts: renderDistricts };
  app.innerHTML = (views[state.tab] || renderSearch)();
  bind();
}

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const val = (id: string): string => byId<HTMLInputElement>(id).value.trim();

function bind(): void {
  const apply = document.getElementById('apply');
  if (apply) apply.onclick = () => {
    state.filters.district = byId<HTMLSelectElement>('fDistrict').value;
    state.filters.room_type = byId<HTMLSelectElement>('fRoom').value;
    state.filters.min = val('fMin');
    state.filters.max = val('fMax');
    state.filters.guests = val('fGuests');
    state.filters.q = val('fQ');
    state.filters.superhost = byId<HTMLInputElement>('fSuper').checked;
    state.page = 1;
    loadListings();
  };
  document.querySelectorAll('[data-sort]').forEach(b => (b as HTMLElement).onclick = () => {
    state.filters.sort = (b as HTMLElement).dataset.sort || 'rating';
    state.page = 1;
    loadListings();
  });
  const prev = document.getElementById('prev');
  if (prev) prev.onclick = () => { state.page = Math.max(1, state.page - 1); loadListings(); };
  const next = document.getElementById('next');
  if (next) next.onclick = () => { state.page = state.page + 1; loadListings(); };
  document.querySelectorAll('[data-compare]').forEach(b => (b as HTMLElement).onclick = () => {
    const id = (b as HTMLElement).dataset.compare as string;
    const i = state.compare.indexOf(id);
    if (i >= 0) state.compare.splice(i, 1);
    else if (state.compare.length >= 4) { toast('المقارنة بتشيل 4 عقارات بالكتير'); return; }
    else state.compare.push(id);
    state.comparison = null;
    render();
  });
  document.querySelectorAll('[data-save]').forEach(b => (b as HTMLElement).onclick = async () => {
    try {
      const r = await api<{ saved: boolean }>('shortlist', { method: 'POST', body: JSON.stringify({ visitor: visitor(), listing_id: (b as HTMLElement).dataset.save }) });
      toast(r.saved ? 'تم الحفظ' : 'اتشال من المحفوظات');
      if (state.tab === 'saved') loadShortlist();
    } catch (e) { toast((e as Error).message); }
  });
  document.querySelectorAll('[data-drop]').forEach(b => (b as HTMLElement).onclick = () => {
    state.compare = state.compare.filter(x => x !== (b as HTMLElement).dataset.drop);
    state.comparison = null;
    render(); loadCompare();
  });
  const recalc = document.getElementById('recalc');
  if (recalc) recalc.onclick = () => { state.nights = val('nights'); loadCompare(); };
}

async function loadListings(): Promise<void> {
  state.loading = true; state.error = ''; render();
  try { state.result = await api<ResultPage>('listings?' + queryString()); } catch (e) { state.error = (e as Error).message; state.result = null; }
  state.loading = false; render();
}
async function loadCompare(): Promise<void> {
  if (!state.compare.length) { state.comparison = null; render(); return; }
  try { state.comparison = await api<Comparison>('compare?ids=' + state.compare.join(',') + '&nights=' + (state.nights || 7)); }
  catch (e) { state.error = (e as Error).message; }
  if (state.tab === 'compare') render();
}
async function loadShortlist(): Promise<void> {
  try { const d = await api<{ listings: Listing[] }>('shortlist?visitor=' + encodeURIComponent(visitor())); state.shortlist = d.listings; }
  catch (e) { state.shortlist = []; state.error = (e as Error).message; }
  if (state.tab === 'saved') render();
}
async function loadStats(): Promise<void> {
  try { state.stats = await api<Stats>('stats'); } catch (e) { state.error = (e as Error).message; }
  if (state.tab === 'districts') render();
}

async function boot(): Promise<void> {
  try {
    state.meta = await api<Meta>('meta');
  } catch (e) {
    app.innerHTML = '<div class="empty">تعذر تحميل البيانات: ' + (e as Error).message + '</div>';
    return;
  }
  render();
  loadListings();
  const params = new URLSearchParams(location.search);
  const ids = params.get('ids');
  if (ids) {
    state.compare = ids.split(',').filter(Boolean).slice(0, 4);
    if (state.compare.length) { setTab('compare'); return; }
  }
  const t = params.get('tab');
  if (t && ['search', 'compare', 'saved', 'districts'].includes(t)) setTab(t as Tab);
}
document.querySelectorAll('#tabbar button').forEach(b => (b as HTMLElement).onclick = () => setTab((b as HTMLElement).dataset.tab as Tab));
boot();
