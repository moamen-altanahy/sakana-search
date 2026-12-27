import { test, expect } from '@playwright/test';

// The browser suite drives the page a visitor gets: the search, the comparison, the saved shortlist
// and the district numbers. Every assertion is about something the page shows after a real request
// to the real API, so a broken endpoint fails here as a visible missing card rather than a silent
// 500 in a log.

test('the search page lists real listings from the API', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /عقارات إسطنبول/ })).toBeVisible();
  const cards = page.locator('.listing');
  await expect(cards.first()).toBeVisible();
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  // The card carries a price in lira and the neighbourhood the API returned.
  await expect(cards.first().locator('.price')).toContainText('₺');
});

test('a filter narrows the results and the page says how many it found', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.listing').first()).toBeVisible();
  const total = await page.locator('.section-title span').first().innerText();

  await page.selectOption('#fDistrict', { index: 1 });
  await page.locator('#apply').click();
  await expect(page.locator('.section-title', { hasText: 'النتائج' })).toBeVisible();
  const after = await page.locator('.section-title', { hasText: 'النتائج' }).locator('span').innerText();
  expect(after).toMatch(/عقار/);
  expect(after).not.toBe(total);
});

test('a search that cannot match returns an empty page, not an error', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.listing').first()).toBeVisible();
  // The seed carries a listing priced 1.00 on purpose (a boundary case), so an impossible price is
  // not a filter that returns nothing. A name no listing has is.
  await page.fill('#fQ', 'zzzz-no-such-listing');
  await page.locator('#apply').click();
  await expect(page.locator('.empty')).toContainText('مفيش نتائج');
});

test('two listings can be compared and the totals come from the API', async ({ page }) => {
  await page.goto('/');
  const cards = page.locator('.listing');
  await expect(cards.first()).toBeVisible();
  await cards.nth(0).locator('[data-compare]').click();
  await cards.nth(1).locator('[data-compare]').click();
  await page.locator('#tabbar button[data-tab="compare"]').click();

  await expect(page.getByRole('heading', { name: 'المقارنة' })).toBeVisible();
  const rows = page.locator('.card.cmp');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('إجمالي');
  await expect(rows.first()).toContainText('₺');
});

test('saving a listing puts it in the shortlist, and saving it again takes it out', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('.listing').first();
  await expect(card).toBeVisible();
  await card.locator('[data-save]').click();
  await expect(page.locator('.toast')).toContainText('تم الحفظ');

  await page.locator('#tabbar button[data-tab="saved"]').click();
  await expect(page.locator('.card').first()).toBeVisible();
  await expect(page.locator('.kactions button')).toHaveCount(1);

  await page.locator('.kactions button').first().click();
  await expect(page.locator('.toast')).toContainText('اتشال من المحفوظات');
});

test('the district tab shows market numbers, not placeholders', async ({ page }) => {
  await page.goto('/');
  await page.locator('#tabbar button[data-tab="districts"]').click();
  await expect(page.getByRole('heading', { name: 'أرقام السوق' })).toBeVisible();
  await expect(page.locator('.kpi').first()).toContainText('₺');
  const bars = page.locator('.drow');
  await expect(bars.first()).toBeVisible();
  expect(await bars.count()).toBeGreaterThan(3);
});

test('the status page reads its numbers from the CI record and the demo page calls the live API', async ({ page }) => {
  await page.goto('/status');
  await expect(page.getByRole('heading', { name: /Status - / })).toBeVisible();
  // Nine rows of the standard, one per item, in the client's order.
  await expect(page.locator('tr')).toHaveCount(9);

  await page.goto('/demo');
  await expect(page.getByRole('heading', { name: /Guided demo/ })).toBeVisible();
  await page.locator('button[data-probe="validation"]').click();
  await expect(page.locator('#out-validation')).toContainText('400');
  await page.locator('button[data-probe="health"]').click();
  await expect(page.locator('#out-health')).toContainText('200');
});
