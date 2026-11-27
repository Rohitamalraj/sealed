import { test, expect } from '@playwright/test';
// The verifier must answer from Solana alone: no call to the Sealed API while checking.
test('verify page checks a real seal without asking the Sealed API', async ({ page }) => {
  const api = []; page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) api.push(u.pathname); });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto('/explorer');
  await expect(page.locator('.seal-card').first()).toBeVisible({ timeout: 30000 });
  const href = await page.locator('.seal-card a[href^="/verify"]').first().getAttribute('href');
  await page.goto(href);
  await expect(page.locator('#rpcUrl')).toHaveText(/devnet/, { timeout: 20000 });
  await expect(page.locator('#verdict')).toBeVisible({ timeout: 40000 });
  console.log('verdict    :', (await page.locator('#verdict').innerText()).replace(/\n/g, ' '));
  console.log('seal acct  :', await page.locator('#sealAddr').innerText());
  console.log('attempts   :', await page.locator('#log li').count());
  console.log('API calls  :', api.length ? api.join(', ') : 'NONE (chain only)');
  expect(errs).toEqual([]);
  expect(api, 'the verifier must not call the Sealed API').toEqual([]);
});
