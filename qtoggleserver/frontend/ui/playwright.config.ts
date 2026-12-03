import {cpus} from 'node:os'

import {defineConfig, devices} from '@playwright/test'

// Every worker starts its own servers (see e2e/fixtures.ts), so files can run side by side.
const LOCAL_WORKERS = Math.max(1, Math.min(8, Math.floor(cpus().length / 2)))

export default defineConfig({
    testDir: 'e2e',
    workers: process.env.CI ? 4 : LOCAL_WORKERS,
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    reporter: process.env.CI ? 'github' : 'list',
    use: {trace: 'retain-on-failure'},
    projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}]
})
