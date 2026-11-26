import { test, expect } from '@playwright/test';

test('pages load, explain locking, and refuse to seal without a deployed contract', async ({ page, request }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  for (const path of ['/', '/app', '/verify', '/s/abcdefgh', '/h/abcdefgh']) {
    const r = await request.get(path);
    expect(r.status(), path).toBe(200);
    expect(r.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
    // The app records voice notes and asks for location, so its own policy must permit both
    // for itself. microphone=() silently blocked recording before the user was ever asked.
    const pp = r.headers()['permissions-policy'];
    expect(pp, path).toContain('microphone=(self)');
    expect(pp, path).toContain('geolocation=(self)');
    expect(pp, path).toContain('camera=()');
  }
  await page.goto('/app#seal');
  await expect(page.locator('#view-seal')).toBeVisible();
  await page.setInputFiles('#file', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('secret') });
  await page.check('input[name=mode][value=split]'); await page.click('.preset[data-n="5"]');
  await expect(page.locator('#kHint')).toContainText('3 of them must say yes');
  await expect(page.locator('.holder-row:not(.hidden)')).toHaveCount(5);
  await page.click('#sealBtn');
  await expect(page.locator('.toast')).toContainText('Could not lock', { timeout: 20_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('open page for an unknown seal and the API refuse safely', async ({ page, request }) => {
  await page.goto('/s/doesnotexist1');
  await expect(page.locator('#title')).toHaveText(/could not find this file/);
  await expect(page.locator('#openBtn')).toBeDisabled();
  expect((await request.post('/api/seals/doesnotexist1/open', { data: {} })).status()).toBe(404);
  expect((await request.post('/api/seals', { data: 'x', headers: { 'content-type': 'text/plain' } })).status()).toBe(415);
  expect((await request.get('/../.env')).status()).toBe(404);
  await page.goto('/h/doesnotexist1');
  await expect(page.locator('#title')).toHaveText(/link is not complete/);
});

test('exam mode: setter, auditor and investigator in the browser', async ({ page }) => {
  await page.goto('/app#exam');
  const paper = ['Q: Which of the following is a prime number?\nA) 21\nB) 29 *\nC) 33\nD) 39',
    'Q: What is the value of 7 squared?\nA) 14\nB) 42\nC) 49 *\nD) 77',
    'Q: Calculate the total cost of 3 pens at Rs 15 each.\nA) Rs 30\nB) Rs 45 *\nC) Rs 50\nD) Rs 18'].join('\n\n');
  await page.fill('#examText', paper); await page.fill('#examTitleIn', 'Unit test'); await page.fill('#centres', '4'); await page.click('#genVersions');
  await expect(page.locator('#versions article')).toHaveCount(4);
  await expect(page.locator('#auditVerdict')).toContainText('Passed');
  const copy2 = await page.locator('#versions article').nth(1).locator('pre').innerText();
  await page.fill('#leakText', copy2.split('\n').slice(1).join('\n').toLowerCase());
  await page.click('#trace');
  await expect(page.locator('.trace-big')).toContainText(/Copy 2/);
  await page.locator('#versions article button', { hasText: 'Lock this copy' }).first().click();
  await expect(page.locator('#view-seal')).toBeVisible();
  await expect(page.locator('#fileInfo')).toContainText('Unit test - copy 1.txt');
});

test('playbook picker fills the whole form for a non-exam professional scenario', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/app#seal');
  await expect(page.locator('#view-seal')).toBeVisible();

  // The sectors cover professional work, not just the one exam example.
  const sectors = await page.locator('#pbSectors .pb-sector').allTextContents();
  expect(sectors).toEqual(expect.arrayContaining(['Company and finance', 'Government and public bodies', 'Legal', 'HR and people']));

  await page.click('#pbSectors .pb-sector:has-text("Legal")');
  await page.click('#pbGrid .pb-card:has-text("Will, read only when the executors agree")');

  await expect(page.locator('input[name=mode]:checked')).toHaveValue('split');
  await expect(page.locator('input[name=unlock]:checked')).toHaveValue('merge');
  await expect(page.locator('#label')).toHaveValue('Last will and testament');
  await expect(page.locator('#n')).toHaveValue('3');
  await expect(page.locator('#k')).toHaveValue('2');
  const names = await page.locator('.h-label').evaluateAll((els) => els.slice(0, 3).map((e) => e.value));
  expect(names).toEqual(['Executor', 'Solicitor', 'Second executor']);
  await expect(page.locator('#pbDetail')).toBeVisible();
  await expect(page.locator('#pbDetail')).toContainText('A will has no deadline');

  expect(errors).toEqual([]);
});

test('editor writes from a template, the helper edits it, and it hands over to the lock form', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/app#write');
  await expect(page.locator('#view-write')).toBeVisible();
  await page.click('#tplSectors .pb-sector:has-text("Legal")');
  await page.click('.tpl-card:has-text("Last will")');
  await expect(page.locator('#editor h1')).toHaveText('Last Will and Testament');
  await expect(page.locator('#docName')).toHaveValue('Last will and testament');

  await page.click('.helper-fab');
  await page.fill('.helper-in', 'replace [full name] with Asha Rao');
  await page.press('.helper-in', 'Enter');
  await expect(page.locator('.helper-msg.bot').last()).toContainText('Replaced 1 time');
  await expect(page.locator('#editor')).toContainText('I, Asha Rao, of');
  await page.fill('.helper-in', 'find placeholders');
  await page.press('.helper-in', 'Enter');
  await expect(page.locator('.helper-msg.bot').last()).toContainText('[address]');

  await page.click('#edLock');
  await expect(page.locator('#view-seal')).toBeVisible();
  await expect(page.locator('#fileInfo')).toContainText('Last will and testament.doc');
  await expect(page.locator('input[name=unlock]:checked')).toHaveValue('merge');
  await expect(page.locator('#n')).toHaveValue('3');
  expect(errors).toEqual([]);
});

test('the helper is on every page and navigates', async ({ page }) => {
  for (const path of ['/', '/verify', '/proof', '/explorer']) {
    await page.goto(path);
    await expect(page.locator('.helper-fab'), path).toBeVisible();
  }
  await page.click('.helper-fab');
  await page.fill('.helper-in', 'I am a teacher');
  await page.press('.helper-in', 'Enter');
  await page.click('.helper-acts button:has-text("Question paper")');
  await expect(page).toHaveURL(/\/app#write$/);
  await expect(page.locator('#editor')).toContainText('Maximum marks');
});

test('the chat writes text, then inserts it into the document without running markup', async ({ page }) => {
  await page.route('**/api/config', async (route) => { const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), ai: true } }); });
  await page.route('**/api/assistant', (route) => route.fulfill({ contentType: 'text/plain', body: 'Science - Class 8\n\n1. Define force.\n<img src=x onerror=alert(1)>' }));
  await page.goto('/app#write');
  await page.click('.helper-fab');
  await expect(page.locator('.helper-head')).toContainText('requests go to Claude');
  await page.fill('.helper-in', 'create a question paper for class 8 science');
  await page.press('.helper-in', 'Enter');
  await expect(page.locator('.helper-msg.bot').last()).toContainText('1. Define force.');
  await expect(page.locator('.helper-acts button:has-text("Copy")')).toBeVisible();
  await page.click('.helper-acts button:has-text("Insert into document")');
  await expect(page.locator('#editor')).toContainText('1. Define force.');
  await expect(page.locator('#editor img')).toHaveCount(0);
});
