import { defineConfig } from '@playwright/test';

// Smoke test against the deployed site. PROD_URL defaults to the production deployment.
export default defineConfig({
  testDir: '../browser', outputDir: '../../test-results', testMatch: 'prod-smoke.spec.js', workers: 1, retries: 0, reporter: 'list', timeout: 600_000,
  use: { baseURL: process.env.PROD_URL || 'https://sealed-solana.vercel.app', actionTimeout: 45_000,
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true, acceptDownloads: true, screenshot: 'only-on-failure' },
});
