// Smoke test against the deployed site (Vercel + Blob + Redis), not a local server.
//   PROD_URL=https://sealed-solana.vercel.app npx playwright test --config=tests/playwright/prod.config.js
// Locks a real file through the hosted app, checks the program refuses an early open and
// records it, then opens it on time. Spends a little devnet SOL from the deployed operator.
import { test, expect } from '@playwright/test';

const pad = (n) => String(n).padStart(2, '0');
const local = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const body = 'Board minutes: revenue up 18%. Embargoed until the bell.';

test('the hosted site locks a file, refuses an early open, and opens it on time', async ({ page, context }) => {
  const errors = [];
  context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  page.on('pageerror', (e) => errors.push(e.message));

  // The hosted app must be using cloud storage, or nothing can be locked on a serverless host.
  const cfg = await (await page.request.get('/api/config')).json();
  expect(cfg.storageReady, 'storageReady').toBe(true);
  expect(cfg.upload, 'uploads go to Blob').toBe('blob');
  expect(cfg.network).toBe('devnet');

  await page.goto('/app?t=' + Date.now() + '#seal');
  await page.setInputFiles('#file', { name: 'board-minutes.txt', mimeType: 'text/plain', buffer: Buffer.from(body) });
  await page.fill('#label', 'Prod smoke · board minutes');
  await page.check('input[name=mode][value=single]');
  const unlockAt = Math.ceil((Date.now() + 75_000) / 1000) * 1000;
  await page.selectOption('#tz', 'local');
  await page.fill('#unlockAt', local(unlockAt));
  await page.click('#sealBtn');
  await expect(page.locator('#sealed')).toBeVisible({ timeout: 180_000 });

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('sealed-paper:mine'))[0]);
  expect(saved.createTx, 'a real create transaction').toMatch(/^[1-9A-HJ-NP-Za-km-z]{60,}$/);
  const openUrl = `/s/${saved.sealId}${saved.secret ? '#k=' + saved.secret : ''}`;

  // Too early: the program refuses and the refusal is recorded, not thrown away.
  let p = await context.newPage();
  await p.goto(openUrl);
  await expect(p.locator('#title')).not.toHaveText('Loading…');
  await p.click('#openBtn');
  await expect(p.locator('#result.locked')).toBeVisible({ timeout: 120_000 });
  await expect(p.locator('#result h2')).toHaveText(/Still locked/i);
  await expect(p.locator('#result a[href*="explorer.solana.com"]')).toHaveAttribute('href', /cluster=devnet/);
  await p.close();

  // On time: the viewer presses Open, and the real file comes back.
  p = await context.newPage();
  await p.goto(openUrl);
  await expect(p.locator('#statusLine')).toContainText(/time has come/i, { timeout: 180_000 });
  await p.click('#openBtn');
  await expect(p.locator('#result.open')).toContainText(/Embargoed until the bell/, { timeout: 180_000 });
  await expect(p.locator('#result')).toContainText(/Checked: this is the same file/i);
  await p.close();

  // The attempt and the open are both on the proof page, with working devnet links.
  p = await context.newPage();
  await p.goto('/proof');
  // Wait for the real rows, not the "Loading..." placeholder the table starts with.
  await expect(p.locator('#rows a[href*="explorer.solana.com"]').first()).toBeVisible({ timeout: 60_000 });
  await expect(p.locator(`#rows a[href*="${saved.sealId}"]`).first()).toBeVisible();
  const links = await p.$$eval('a[href*="explorer.solana.com"]', (a) => a.map((x) => x.href));
  expect(links.length).toBeGreaterThan(0);
  expect(links.filter((h) => !h.includes('cluster=devnet')), 'every explorer link names the cluster').toEqual([]);
  expect(links.filter((h) => h.includes('/txns/')), 'transaction links use the /tx/ path').toEqual([]);
  await p.close();

  expect(errors, 'no uncaught page errors').toEqual([]);
});
