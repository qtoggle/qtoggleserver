import type {Page, Route} from '@playwright/test'

import {expect, test} from './fixtures'
import {addSlave, prepareSlave, removeSlaves, SLAVE_NAME} from './setup'

// Routes cannot see requests that a service worker handles.
test.use({serviceWorkers: 'block'})

const STATS = {
    cpu_usage: 42, mem_usage: 80, storage_usage: 95, battery_level: 20, temperature: 52.5, wifi_signal_strength: 2
}

/** Make the main device and the slave report the given status attributes. */
async function fakeStats(page: Page, stats: Record<string, unknown>): Promise<void> {
    await page.route(/\/api\/device$/, async (route: Route) => {
        if (route.request().method() !== 'GET') {
            return route.continue()
        }
        const response = await route.fetch()
        await route.fulfill({response, json: {...await response.json(), ...stats}})
    })
    await page.route(/\/api\/devices$/, async (route: Route) => {
        if (route.request().method() !== 'GET') {
            return route.continue()
        }
        const response = await route.fetch()
        const devices: {attrs?: Record<string, unknown>}[] = await response.json()
        await route.fulfill({response, json: devices.map(d => ({...d, attrs: {...d.attrs, ...stats}}))})
    })
    // The server's own events would otherwise bring the real attributes back.
    await page.route(/\/api\/listen/, async (route: Route) => {
        const response = await route.fetch()
        const events: {type: string, params: {attrs?: Record<string, unknown>}}[] = await response.json()
        await route.fulfill({
            response,
            json: events.map((e) => {
                if (e.type === 'device-update') {
                    return {...e, params: {...e.params, ...stats}}
                }

                return e.type === 'slave-device-update'
                    ? {...e, params: {...e.params, attrs: {...e.params.attrs, ...stats}}}
                    : e
            })
        })
    })
}

test.afterEach(async ({page, request}) => {
    await page.unrouteAll({behavior: 'ignoreErrors'})
    await removeSlaves(request)
})

test('shows the status of the main device as tiles, not as fields', async ({page}) => {
    await fakeStats(page, STATS)
    await page.goto('/ui/settings')
    await expect(page.getByTestId('device-stats')).toBeVisible()

    await expect(page.getByTestId('stat-cpu_usage').getByTestId('stat-value')).toHaveText('42')
    await expect(page.getByTestId('stat-temperature').getByTestId('stat-dot')).toBeVisible()
    await expect(page.getByTestId('stat-wifi_signal_strength').getByTestId('stat-bars')).toBeVisible()
    await expect(page.getByTestId('stat-wifi_signal_strength').getByTestId('stat-value')).toHaveText('good')
    await expect(page.getByTestId('stat-storage_usage').getByTestId('stat-meter')).toBeVisible()
    await expect(page.getByTestId('attr-cpu_usage')).toHaveCount(0)
    await expect(page.getByTestId('attr-wifi_signal_strength')).toHaveCount(0)
})

test('hides the tiles when the device reports no status', async ({page}) => {
    // The real test server reports some of them, so they are blanked out.
    await fakeStats(page, Object.fromEntries(Object.keys(STATS).map(name => [name, null])))
    await page.goto('/ui/settings')
    await expect(page.getByTestId('main-device-form')).toBeVisible()
    await expect(page.getByTestId('device-stats')).toHaveCount(0)
})

test('shows the status of a slave device as tiles', async ({page, request, slave}) => {
    await prepareSlave(request, slave)
    await removeSlaves(request)
    await addSlave(request, slave)
    await fakeStats(page, STATS)
    await page.goto(`/ui/devices/${SLAVE_NAME}`)
    await expect(page.getByTestId('device-stats')).toBeVisible()

    await expect(page.getByTestId('stat-mem_usage').getByTestId('stat-value')).toHaveText('80')
    await expect(page.getByTestId('stat-battery_level').getByTestId('stat-value')).toHaveText('20')
    await expect(page.getByTestId('attr-mem_usage')).toHaveCount(0)
})
