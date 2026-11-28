import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Offline browser checks: an unconfigured server, no keys, no chain writes.
const dataDir = mkdtempSync(path.join(tmpdir(), 'sealed-offline-'));
export default defineConfig({
  testDir: '../browser', outputDir: '../../test-results', testMatch: 'offline.spec.js', workers: 1, retries: 0, reporter: 'list',
  use: { baseURL: 'http://localhost:18987', channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true, screenshot: 'only-on-failure' },
  webServer: { cwd: fileURLToPath(new URL('../..', import.meta.url)), command: 'node scripts/build-client.js && node server/index.js', url: 'http://localhost:18987/api/config', reuseExistingServer: false,
    env: { SOLANA_CLUSTER: 'devnet', PORT: '18987', DATA_DIR: dataDir, SEAL_PROGRAM_ID: '', SEAL_OPS_SECRET_KEY: '', SEAL_ESCROW_SECRET: '',
      SOLANA_RPC_URLS: 'https://api.devnet.solana.com' } },
});
