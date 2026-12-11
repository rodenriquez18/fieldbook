import { defineConfig, devices } from '@playwright/test';

/**
 * Device matrix from the spec ("Testing and QA" > Playwright device matrix).
 * Specs are named by QA id: e2e/qa-001-cross-tenant.spec.ts.
 */
const PORT = Number(process.env.E2E_PORT ?? 3000);
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;

// Only for sandboxes whose preinstalled Chromium differs from this Playwright version.
const chromiumExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const chromiumLaunch = chromiumExecutable ? { executablePath: chromiumExecutable } : {};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        // Fake camera, as on Pixel 7: the M3 slice takes in-app photos on desktop too.
        launchOptions: {
          ...chromiumLaunch,
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
        },
      },
    },
    {
      name: 'pixel-7',
      use: {
        ...devices['Pixel 7'],
        // Fake camera; prepared clips (good, dark, bright, blurry, label) arrive in M7.
        launchOptions: {
          ...chromiumLaunch,
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
        },
      },
    },
    { name: 'iphone-14', use: { ...devices['iPhone 14'] } },
    { name: 'ipad', use: { ...devices['iPad (gen 7)'] } },
  ],
  // Against a deployed preview (E2E_BASE_URL) no local server is started.
  ...(process.env.E2E_BASE_URL
    ? {}
    : {
        webServer: {
          command: `pnpm --filter @fieldbook/web start --port ${PORT}`,
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }),
});
