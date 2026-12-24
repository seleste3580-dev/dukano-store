import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const url = process.env.SITE_URL ?? 'http://localhost:8080/';
mkdirSync('screenshots', { recursive: true });
const browser = await chromium.launch();

for (const [name, width, height] of [['desktop', 1366, 850], ['mobile', 390, 844]]) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const shot = (label, options) => page.screenshot({ path: `screenshots/${name}-${label}.png`, ...options });

  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await shot('page', { fullPage: true });
  assert.equal(await page.textContent('#result-count'), '16 products');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} scrolls sideways`);

  await page.fill('#search', 'kettle');
  assert.equal(await page.textContent('#result-count'), '1 product');
  await page.click('#grid [data-save]');
  await page.click('#grid [data-add]');
  await page.click('#grid [data-quick]');
  await shot('quick-view');
  await page.click('#quick [data-add]');

  await page.reload();
  assert.equal(await page.textContent('#saved-count'), '1');
  assert.equal(await page.textContent('#cart-count'), '2');
  await page.click('#cart-btn');
  await shot('cart');
  await page.click('#cart [data-step="-1"]');
  await page.click('#cart [data-step="-1"]');
  assert.match(await page.textContent('#cart-items'), /empty/);
  assert.deepEqual(errors, []);
  await context.close();
}

await browser.close();
console.log('Browser checks passed');
