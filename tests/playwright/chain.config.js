import { defineConfig } from '@playwright/test';

// Pages that read Solana directly. These tests assert that the Sealed API is never called,
// so the explorer and the verifier answer from the chain, not from the service.
// Needs the app running (npm start) and a deployed program in public/chain.json.
export default defineConfig({
  testDir: '../browser', outputDir: '../../test-results', testMatch: ['explorer.spec.js', 'verify.spec.js', 'plans.spec.js'], workers: 1, retries: 0, reporter: 'list', timeout: 180_000,
  use: { baseURL: process.env.SEALED_URL || 'http://localhost:8787', channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true, screenshot: 'only-on-failure' },
});
