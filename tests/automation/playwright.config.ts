import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { env } from './src/config/env.js';

/**
 * Output goes to PW_OUTPUT_DIR (set per run by the QA platform runner) or to
 * artifacts/playwright for local runs. Screenshots and traces are kept only
 * for failed tests. Retries are off: a flaky pass is not reported as a pass.
 */
const outputRoot = path.resolve(
  process.env.PW_OUTPUT_DIR || path.join(import.meta.dirname, '../../artifacts/playwright'),
);

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  retries: 0,
  forbidOnly: !!process.env.CI,
  // One worker by default: each worker runs its own Chromium, and the suite shares
  // one machine with the API, web and AI dev servers. CI sets PW_WORKERS=2.
  workers: Number(process.env.PW_WORKERS || 1),
  outputDir: path.join(outputRoot, 'test-results'),
  reporter: [
    ['list'],
    ['json', { outputFile: path.join(outputRoot, 'results.json') }],
    ['html', { outputFolder: path.join(outputRoot, 'html'), open: 'never' }],
  ],
  use: {
    baseURL: env.baseUrl,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
    actionTimeout: 10_000,
  },
  projects: [
    { name: 'api', testDir: './tests/api' },
    { name: 'ui', testDir: './tests/ui', use: { ...devices['Desktop Chrome'] } },
  ],
});
