import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: 'http://localhost:4337' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    // Reading files is where browsers differ.
    { name: 'firefox', use: devices['Desktop Firefox'], testMatch: 'open.spec.ts' },
    { name: 'webkit', use: devices['Desktop Safari'], testMatch: 'open.spec.ts' },
  ],
  webServer: [
    // The public demo.
    { command: 'npx vite preview --port 4337 --strictPort --bypass-lock', port: 4337 },
    // The local server, for which the demo's sessions are someone's own.
    { command: 'node tests/e2e/serve.ts 4338', port: 4338 },
  ],
})
