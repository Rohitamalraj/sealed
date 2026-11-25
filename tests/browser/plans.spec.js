import { test, expect } from '@playwright/test';
test('plans page shows a Solana Pay QR for SOL and USDC', async ({ page }) => {
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto('/app#plans');
  await expect(page.locator('#payQr svg')).toBeVisible({ timeout: 30000 });
  console.log('price      :', await page.locator('#planPrice').innerText());
  console.log('pay url    :', await page.locator('#payUrlText').innerText());
  await page.selectOption('#planMonths', '3');
  await expect(page.locator('#payUrlText')).toHaveText(/months=3/, { timeout: 15000 });
  await page.check('input[name=payWith][value=usdc]');
  await expect(page.locator('#payUrlText')).toHaveText(/token=usdc/, { timeout: 15000 });
  console.log('usdc url   :', await page.locator('#payUrlText').innerText());
  console.log('usdc note  :', (await page.locator('#payQrNote').innerText()).slice(0, 60));
  expect(errs).toEqual([]);
});
