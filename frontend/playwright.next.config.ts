import { defineConfig, devices } from '@playwright/test'
import { nextTestOrigin } from './tests/next/run-proof'

export default defineConfig({
  testDir: './tests/next',
  globalSetup: './tests/next/run-proof.setup.ts',
  outputDir: './test-results/next',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 12_000 },
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: nextTestOrigin,
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
    screenshot: 'only-on-failure',
    trace: 'off',
    video: 'off',
  },
})
