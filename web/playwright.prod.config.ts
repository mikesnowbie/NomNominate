import { defineConfig, devices } from '@playwright/test';

/**
 * Post-deploy production boot check: read-only, no sign-in, no writes.
 * Catches the green-pipeline/broken-prod blind spot a bare HTTP 200 curl
 * would miss (mis-mapped VITE_FIREBASE_* secret, client boot crash).
 */
export default defineConfig({
  testDir: './e2e-prod',
  timeout: 60_000,
  retries: 1,
  workers: 1,
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  use: {
    baseURL: process.env.PROD_URL ?? 'https://nomnominate-prod.web.app',
  },
});
