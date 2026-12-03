import {cpus} from 'node:os'

import {defineConfig, devices} from '@playwright/test'

// Every worker starts its own servers (see e2e/fixtures.ts), so tests can run side by side, even within a file.
const LOCAL_WORKERS = Math.max(1, Math.min(8, Math.floor(cpus().length / 2)))
// CI runners have 4 vCPUs; tests spend much of their time waiting, so 6 workers still finish sooner than 4.
const CI_WORKERS = 6

export default defineConfig({
    testDir: 'e2e',
    workers: process.env.CI ? CI_WORKERS : LOCAL_WORKERS,
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    reporter: process.env.CI ? 'github' : 'list',
    use: {trace: 'retain-on-failure'},
    projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}]
})
