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

test('shows the status of the main device as meters in the form', async ({page}) => {
    await fakeStats(page, STATS)
    await page.goto('/ui/settings')

    const cpu = page.getByTestId('attr-cpu_usage')
    await expect(cpu.getByTestId('meter-text')).toHaveText('42 %')
    await expect(cpu.getByTestId('meter-bar').locator('.bg-primary')).toBeVisible()
    await expect(page.getByTestId('attr-mem_usage').getByTestId('meter-bar').locator('.bg-warning')).toBeVisible()
    await expect(page.getByTestId('attr-storage_usage').getByTestId('meter-bar').locator('.bg-error')).toBeVisible()
    await expect(page.getByTestId('attr-battery_level').getByTestId('meter-bar').locator('.bg-warning'))
        .toBeVisible()
    await expect(page.getByTestId('attr-temperature').getByTestId('meter-text')).toHaveText('52.5 °C')
    await expect(page.getByTestId('attr-temperature').getByTestId('meter-dot')).toBeVisible()
    await expect(page.getByTestId('attr-wifi_signal_strength').getByTestId('meter-bars')).toBeVisible()
    await expect(page.getByTestId('attr-wifi_signal_strength').getByTestId('meter-text')).toHaveText('good')
})

test('shows the status of a slave device as meters in the form', async ({page, request, slave}) => {
    await prepareSlave(request, slave)
    await removeSlaves(request)
    await addSlave(request, slave)
    await fakeStats(page, STATS)
    await page.goto(`/ui/devices/${SLAVE_NAME}`)

    await expect(page.getByTestId('attr-mem_usage').getByTestId('meter-text')).toHaveText('80 %')
    await expect(page.getByTestId('attr-battery_level').getByTestId('meter-text')).toHaveText('20 %')
})
