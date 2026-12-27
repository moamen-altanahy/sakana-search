// Search, pricing and ranking maths for Sakana. Pure functions, unit tested.

export const SORTS: Record<string, string> = {
  price_asc: 'price ASC',
  price_desc: 'price DESC',
  rating: 'rating DESC NULLS LAST',
  reviews: 'number_of_reviews DESC',
  guests: 'accommodates DESC'
};

export const PAGE_SIZE = 12;
export const MAX_COMPARE = 4;

export interface Filters {
  district: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  guests: number | null;
  roomType: string | null;
  superhost: boolean;
  search: string | null;
  sort: string;
  page: number;
  pageSize: number;
}

export type QueryLike = Record<string, unknown>;

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// أقل مدة إقامة بتحكم الإجمالي: لو الحجز أقل من أقل مدة، بتتحسب أقل مدة
export function stayTotal(price: number, nights: number, minimumNights: number): number {
  const n = Math.max(Number(nights) || 0, Number(minimumNights) || 1);
  return round2(Number(price) * n);
}

export function perGuest(price: number, accommodates: number): number | null {
  const a = Number(accommodates) || 0;
  return a > 0 ? round2(Number(price) / a) : null;
}

// فرق السعر عن وسيط الحي بالنسبة المئوية (+ أغلى، - أرخص)
export function valueVsDistrict(price: number, median: number): number | null {
  const m = Number(median);
  if (!m) return null;
  return Math.round(((Number(price) - m) / m) * 1000) / 10;
}

export function clampInt(value: unknown, min: number, max: number, dflt: number | null): number | null {
  const n = parseInt(String(value), 10);
  if (Number.isNaN(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

export function parseFilters(query?: QueryLike | null): Filters {
  const q: QueryLike = query || {};
  // min/max are the documented names; minPrice/maxPrice are accepted too, because that is what a
  // visitor or an e2e check types first and an ignored filter returns every row instead of none.
  const minRaw = q.min !== undefined ? q.min : q.minPrice;
  const maxRaw = q.max !== undefined ? q.max : q.maxPrice;
  const minPrice = minRaw ? clampInt(minRaw, 0, 1000000, null) : null;
  const maxPrice = maxRaw ? clampInt(maxRaw, 0, 1000000, null) : null;
  const sortRaw = q.sort;
  const sort = (sortRaw === undefined || sortRaw === '')
    ? 'rating'
    : (SORTS[String(sortRaw)] ? String(sortRaw) : 'price_asc'); // a sort outside the whitelist falls back to price_asc, like sortClause
  const page = clampInt(q.page, 1, 200, 1) as number;
  return {
    district: q.district && q.district !== 'all' ? String(q.district) : null,
    minPrice,
    maxPrice,
    guests: q.guests ? clampInt(q.guests, 1, 16, null) : null,
    roomType: q.room_type && q.room_type !== 'all' ? String(q.room_type) : null,
    superhost: q.superhost === '1' || q.superhost === 'true',
    search: q.q ? String(q.q).trim().slice(0, 60) : null,
    sort,
    page,
    pageSize: PAGE_SIZE
  };
}

export function sortClause(sort: string): string {
  return SORTS[sort] || SORTS.price_asc;
}

export function parseIds(csv: unknown): string[] {
  const ids = String(csv || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, MAX_COMPARE);
  return ids.filter(id => /^\d+$/.test(id));
}
