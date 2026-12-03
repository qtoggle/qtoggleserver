import {defineConfig, devices} from '@playwright/test'

export const BASE_URL = 'http://127.0.0.1:8899'
/** A second server, which the device tests add as a slave device. */
export const SLAVE_URL = 'http://127.0.0.1:8897'

// Tests share one server and its data, so they run one at a time.
export default defineConfig({
    testDir: 'e2e',
    workers: 1,
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    reporter: process.env.CI ? 'github' : 'list',
    use: {baseURL: BASE_URL, trace: 'retain-on-failure'},
    projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
    webServer: [
        {command: 'sh e2e/serve.sh', url: `${BASE_URL}/ui/`, reuseExistingServer: false, timeout: 60000},
        {command: 'sh e2e/serve-slave.sh', url: `${SLAVE_URL}/api/device`, reuseExistingServer: false, timeout: 60000}
    ]
})
