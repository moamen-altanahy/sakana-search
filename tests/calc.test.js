const test = require('node:test');
const assert = require('node:assert');
const C = require('../lib/calc');

test('stay total uses the minimum nights when the stay is shorter', () => {
  assert.equal(C.stayTotal(1000, 7, 3), 7000);
  assert.equal(C.stayTotal(1000, 7, 10), 10000);
  assert.equal(C.stayTotal(1000, 7, null), 7000);
});

test('price per guest handles zero capacity', () => {
  assert.equal(C.perGuest(2000, 4), 500);
  assert.equal(C.perGuest(2000, 0), null);
});

test('value versus district median is a signed percentage', () => {
  assert.equal(C.valueVsDistrict(4000, 4000), 0);
  assert.equal(C.valueVsDistrict(4400, 4000), 10);
  assert.equal(C.valueVsDistrict(3600, 4000), -10);
  assert.equal(C.valueVsDistrict(4000, 0), null);
});

test('filters clamp and whitelist their inputs', () => {
  const f = C.parseFilters({ min: '-50', max: '99999999', guests: '99', page: '0', sort: 'hack; drop table', district: 'all' });
  assert.equal(f.minPrice, 0);
  assert.equal(f.maxPrice, 1000000);
  assert.equal(f.guests, 16);
  assert.equal(f.page, 1);
  assert.equal(f.sort, 'price_asc');
  assert.equal(f.district, null);
});

test('unknown sort falls back and known sorts map to fixed SQL', () => {
  assert.equal(C.sortClause('rating'), 'rating DESC NULLS LAST');
  assert.equal(C.sortClause('price_desc'), 'price DESC');
  assert.equal(C.sortClause('; DROP TABLE listings'), 'price ASC');
});

test('compare ids are numeric, capped and de-duplicated by slicing', () => {
  assert.deepEqual(C.parseIds('12, 34,abc,56,78,90'), ['12', '34', '56']);
  assert.deepEqual(C.parseIds(''), []);
});

test('page size is fixed so pagination is predictable', () => {
  assert.equal(C.parseFilters({ page: '3' }).pageSize, 12);
  assert.equal(C.parseFilters({ page: '3' }).page, 3);
});
