import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Live end-to-end test on Solana devnet. Uses the deployed program and operator from .env,
// spends a little devnet SOL, and takes about 3 minutes (it waits for real unlock times).
// Fixed path so the test can tamper with the stored encrypted file.
export const dataDir = path.join(tmpdir(), 'sealed-paper-e2e'); mkdirSync(dataDir, { recursive: true });
export default defineConfig({
  testDir: '../browser', outputDir: '../../test-results', testMatch: 'sealed-e2e.spec.js', workers: 1, retries: 0, reporter: 'list', timeout: 600_000,
  use: { actionTimeout: 30_000, baseURL: 'http://localhost:18988', channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true, acceptDownloads: true, screenshot: 'only-on-failure' },
  webServer: { cwd: fileURLToPath(new URL('../..', import.meta.url)), command: 'node --env-file=.env server/index.js', url: 'http://localhost:18988/api/config', reuseExistingServer: false,
    env: { PORT: '18988', DATA_DIR: dataDir, FREE_DAILY_LOCKS: '1000' } },
});
