"use strict";
// Search, pricing and ranking maths for Sakana. Pure functions, unit tested.
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_COMPARE = exports.PAGE_SIZE = exports.SORTS = void 0;
exports.round2 = round2;
exports.stayTotal = stayTotal;
exports.perGuest = perGuest;
exports.valueVsDistrict = valueVsDistrict;
exports.clampInt = clampInt;
exports.parseFilters = parseFilters;
exports.sortClause = sortClause;
exports.parseIds = parseIds;
exports.SORTS = {
    price_asc: 'price ASC',
    price_desc: 'price DESC',
    rating: 'rating DESC NULLS LAST',
    reviews: 'number_of_reviews DESC',
    guests: 'accommodates DESC'
};
exports.PAGE_SIZE = 12;
exports.MAX_COMPARE = 4;
function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
}
// أقل مدة إقامة بتحكم الإجمالي: لو الحجز أقل من أقل مدة، بتتحسب أقل مدة
function stayTotal(price, nights, minimumNights) {
    const n = Math.max(Number(nights) || 0, Number(minimumNights) || 1);
    return round2(Number(price) * n);
}
function perGuest(price, accommodates) {
    const a = Number(accommodates) || 0;
    return a > 0 ? round2(Number(price) / a) : null;
}
// فرق السعر عن وسيط الحي بالنسبة المئوية (+ أغلى، - أرخص)
function valueVsDistrict(price, median) {
    const m = Number(median);
    if (!m)
        return null;
    return Math.round(((Number(price) - m) / m) * 1000) / 10;
}
function clampInt(value, min, max, dflt) {
    const n = parseInt(String(value), 10);
    if (Number.isNaN(n))
        return dflt;
    return Math.min(max, Math.max(min, n));
}
function parseFilters(query) {
    const q = query || {};
    // min/max are the documented names; minPrice/maxPrice are accepted too, because that is what a
    // visitor or an e2e check types first and an ignored filter returns every row instead of none.
    const minRaw = q.min !== undefined ? q.min : q.minPrice;
    const maxRaw = q.max !== undefined ? q.max : q.maxPrice;
    const minPrice = minRaw ? clampInt(minRaw, 0, 1000000, null) : null;
    const maxPrice = maxRaw ? clampInt(maxRaw, 0, 1000000, null) : null;
    const sortRaw = q.sort;
    const sort = (sortRaw === undefined || sortRaw === '')
        ? 'rating'
        : (exports.SORTS[String(sortRaw)] ? String(sortRaw) : 'price_asc'); // a sort outside the whitelist falls back to price_asc, like sortClause
    const page = clampInt(q.page, 1, 200, 1);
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
        pageSize: exports.PAGE_SIZE
    };
}
function sortClause(sort) {
    return exports.SORTS[sort] || exports.SORTS.price_asc;
}
function parseIds(csv) {
    const ids = String(csv || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, exports.MAX_COMPARE);
    return ids.filter(id => /^\d+$/.test(id));
}
