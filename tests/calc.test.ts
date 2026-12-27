import * as C from '../src/lib/calc';

test('stay total uses the minimum nights when the stay is shorter', () => {
  expect(C.stayTotal(1000, 7, 3)).toBe(7000);
  expect(C.stayTotal(1000, 7, 10)).toBe(10000);
  expect(C.stayTotal(1000, 7, null)).toBe(7000);
});

test('price per guest handles zero capacity', () => {
  expect(C.perGuest(2000, 4)).toBe(500);
  expect(C.perGuest(2000, 0)).toBe(null);
});

test('value versus district median is a signed percentage', () => {
  expect(C.valueVsDistrict(4000, 4000)).toBe(0);
  expect(C.valueVsDistrict(4400, 4000)).toBe(10);
  expect(C.valueVsDistrict(3600, 4000)).toBe(-10);
  expect(C.valueVsDistrict(4000, 0)).toBe(null);
});

test('filters clamp and whitelist their inputs', () => {
  const f = C.parseFilters({ min: '-50', max: '99999999', guests: '99', page: '0', sort: 'hack; drop table', district: 'all' });
  expect(f.minPrice).toBe(0);
  expect(f.maxPrice).toBe(1000000);
  expect(f.guests).toBe(16);
  expect(f.page).toBe(1);
  expect(f.sort).toBe('price_asc');
  expect(f.district).toBe(null);
});

test('unknown sort falls back and known sorts map to fixed SQL', () => {
  expect(C.sortClause('rating')).toBe('rating DESC NULLS LAST');
  expect(C.sortClause('price_desc')).toBe('price DESC');
  expect(C.sortClause('; DROP TABLE listings')).toBe('price ASC');
});

test('compare ids are numeric, capped and de-duplicated by slicing', () => {
  expect(C.parseIds('12, 34,abc,56,78,90')).toEqual(['12', '34', '56']);
  expect(C.parseIds('')).toEqual([]);
});

test('page size is fixed so pagination is predictable', () => {
  expect(C.parseFilters({ page: '3' }).pageSize).toBe(12);
  expect(C.parseFilters({ page: '3' }).page).toBe(3);
});
