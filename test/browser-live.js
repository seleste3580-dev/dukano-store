import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

// Needs a running server with the admin account below and no other changes.
const url = process.env.LIVE_URL ?? 'http://localhost:8090';
const admin = { email: 'admin@test.dev', password: process.env.ADMIN_PASSWORD ?? 'admin-pass-1' };
mkdirSync('screenshots', { recursive: true });
const browser = await chromium.launch();
const errors = [];

async function open(width = 1366, height = 850) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  return page;
}
const shot = (page, label) => page.screenshot({ path: `screenshots/live-${label}.png` });
const fits = async (page, label) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} scrolls sideways`);

const boss = await open();
await boss.goto(`${url}/admin/`);
await boss.fill('[name=email]', admin.email);
await boss.fill('[name=password]', admin.password);
await boss.click('#login-form .btn');
await boss.click('#nav a[href="#settings"]');
await boss.fill('[name=storeName]', 'Test Shop');
await boss.selectOption('[name=currency]', 'KES');
await boss.fill('[name=whatsapp]', '254712345678');
await boss.click('[data-form=settings] .btn');
await boss.getByText('Settings saved').waitFor();
await boss.click('#nav a[href="#coupons"]');
await boss.click('[data-act=new-coupon]');
await boss.fill('[name=code]', 'HELLO');
await boss.fill('[name=value]', '10');
await boss.click('#editor-save');
await boss.getByRole('cell', { name: 'HELLO' }).waitFor();
await boss.click('#nav a[href="#products"]');
await boss.click('[data-act=new-product]');
await boss.fill('[name=name]', 'Tea <mug>');
await boss.fill('[name=category]', 'Home');
await boss.fill('[name=price]', '12');
await boss.fill('[name=stock]', '4');
const png = await boss.locator('#editor').screenshot();
await boss.setInputFiles('[name=photo]', { name: 'mug.png', mimeType: 'image/png', buffer: png });
await shot(boss, 'admin-product');
await boss.click('#editor-save');
await boss.getByText('Tea <mug>').waitFor();

const buyer = await open(390, 844);
await buyer.goto(url);
await buyer.getByRole('heading', { name: 'Tea <mug>' }).waitFor();
assert.match(await buyer.title(), /Test Shop/);
await fits(buyer, 'live store');
await buyer.click('#account-btn');
await buyer.click('[data-open=register]');
await buyer.fill('#panel [name=name]', 'Asha Kim');
await buyer.fill('#panel [name=email]', 'asha@test.dev');
await buyer.fill('#panel [name=password]', 'password1');
await buyer.click('[data-form=register] .btn');
await buyer.getByText('Your orders will show up here.').waitFor();
await buyer.click('#panel [data-close]');
await buyer.fill('#search', 'mug');
await buyer.click('#grid [data-add]');
await buyer.click('#cart-btn');
await buyer.click('#checkout');
await buyer.fill('#panel [name=coupon]', 'hello');
await buyer.click('[data-form=coupon] .btn');
await buyer.locator('#quote').getByText('Discount').waitFor();
await buyer.fill('#panel [name=phone]', '0712345678');
await buyer.fill('#panel [name=address]', '1 Main Street');
await buyer.fill('#panel [name=city]', 'Nairobi');
await shot(buyer, 'checkout');
await buyer.check('[value=whatsapp]');
await buyer.click('[data-form=checkout] .btn');
await buyer.getByText('Send order on WhatsApp').waitFor();
await shot(buyer, 'order-placed');

await boss.click('#nav a[href="#orders"]');
await boss.selectOption('[data-status]', 'delivered');
await boss.getByText('Order updated').waitFor();
await shot(boss, 'admin-orders');
await buyer.click('#panel [data-close]');
await buyer.click('#account-btn');
await buyer.click('[data-review]');
await buyer.fill('#panel textarea', 'Lovely mug');
await buyer.click('[data-form=review] .btn');
await buyer.getByText('Your review will appear once approved').waitFor();
await boss.click('#nav a[href="#reviews"]');
await boss.click('[data-act=review]');
await boss.getByRole('cell', { name: 'approved' }).waitFor();
await buyer.reload();
await buyer.fill('#search', 'mug');
await buyer.click('#grid [data-quick]');
await buyer.getByText('Lovely mug').waitFor();
await shot(buyer, 'review');

await boss.click('#nav a[href="#dashboard"]');
await boss.getByText('Best sellers').waitFor();
await shot(boss, 'admin-dashboard');
await boss.setViewportSize({ width: 390, height: 844 });
await fits(boss, 'admin');
await shot(boss, 'admin-mobile');

const desktop = await open();
await desktop.goto(url);
await desktop.getByRole('heading', { name: 'Tea <mug>' }).waitFor();
await shot(desktop, 'store');

assert.deepEqual(errors, []);
await browser.close();
console.log('Live store checks passed');
