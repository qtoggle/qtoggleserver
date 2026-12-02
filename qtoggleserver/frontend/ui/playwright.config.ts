import {defineConfig, devices} from '@playwright/test'

export const BASE_URL = 'http://127.0.0.1:8899'

// Tests share one server and its data, so they run one at a time.
export default defineConfig({
    testDir: 'e2e',
    workers: 1,
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    reporter: process.env.CI ? 'github' : 'list',
    use: {baseURL: BASE_URL, trace: 'retain-on-failure'},
    projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
    webServer: {command: 'sh e2e/serve.sh', url: `${BASE_URL}/ui/`, reuseExistingServer: false, timeout: 60000}
})
