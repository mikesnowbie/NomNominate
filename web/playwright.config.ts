import { defineConfig, devices } from '@playwright/test';

/**
 * Emulator smoke suite: one spec, chromium only, run inside
 * `firebase emulators:exec` (see the test:e2e script). The webServer serves
 * the emulator-flagged build (dist-emu) — VITE_* vars are baked at build
 * time, so the deployable production build is never pointed at emulators.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: 1,
  workers: 1,
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  use: {
    baseURL: 'http://localhost:4173',
  },
  webServer: {
    command: 'vite preview --outDir dist-emu --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
