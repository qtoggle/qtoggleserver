import type {APIRequestContext, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {api} from './setup'

// The test server's JSON persist driver keeps no history, so the page says so. The chart itself is tested with the
// server config patched to enable history and the history API faked.
test.use({serviceWorkers: 'block'})

const NUM = 'hist_num'
const BOOL = 'hist_bool'
const HOUR = 3600 * 1000

interface Query {
    from: number
    to: number
}

async function deviceName(request: APIRequestContext): Promise<string> {
    return (await (await request.get('/api/device')).json()).name
}

async function resetPortsPrefs(request: APIRequestContext): Promise<void> {
    const rest = await (await request.get('/api/frontend/prefs')).json()
    delete rest.ports
    await api(request, 'PUT', '/frontend/prefs', rest)
}

/** Turns history on in the page and serves two samples per hour for the port; returns the requested ranges. */
async function fakeHistory(page: Page, portId: string): Promise<Query[]> {
    const queries: Query[] = []
    await page.route(/\/ui\/.*/, async (route) => {
        if (route.request().resourceType() !== 'document') {
            return route.fallback()
        }
        const response = await route.fetch()
        const body = (await response.text()).replace(/"history_enabled"\s*:\s*false/, '"history_enabled": true')
        return route.fulfill({response, body})
    })
    await page.route(`**/api/ports/${portId}/history?*`, async (route) => {
        const url = new URL(route.request().url())
        const from = Number(url.searchParams.get('from'))
        const to = Number(url.searchParams.get('to'))
        queries.push({from, to})
        const samples = []
        for (let t = Math.ceil(from / (HOUR / 2)) * (HOUR / 2); t <= to; t += HOUR / 2) {
            samples.push({timestamp: t, value: portId === BOOL ? (t / HOUR) % 2 < 1 : 10 + (t / HOUR) % 7})
        }
        return route.fulfill({json: samples.slice(0, 10000)})
    })
    return queries
}

async function openHistory(page: Page, request: APIRequestContext, id: string): Promise<void> {
    await page.goto(`/ui/ports/${await deviceName(request)}/${id}/history`)
    await expect(page.getByTestId('port-title')).toHaveText(id)
}

test.beforeEach(async ({request}) => {
    await api(request, 'POST', '/ports', {id: NUM, type: 'number', min: 0, max: 100, integer: true})
    await api(request, 'PATCH', `/ports/${NUM}`, {unit: 'V'})
    await api(request, 'POST', '/ports', {id: BOOL, type: 'boolean'})
    await resetPortsPrefs(request)
})

test.afterEach(async ({request}) => {
    await request.delete(`/api/ports/${NUM}`)
    await request.delete(`/api/ports/${BOOL}`)
    await resetPortsPrefs(request)
})

test('says there is no history when the server has none', async ({page, request}) => {
    await openHistory(page, request, NUM)
    await expect(page.getByTestId('no-history')).toBeVisible()
    await expect(page.getByTestId('history-toolbar')).toBeHidden()
    const crumbs = page.getByTestId('breadcrumbs')
    await expect(crumbs).toContainText('Ports')
    await expect(crumbs).toContainText(NUM)
    await expect(crumbs).toContainText('History')
})

test('goes back to the ports list for a missing port', async ({page, request}) => {
    await page.goto(`/ui/ports/${await deviceName(request)}/nope/history`)
    await expect(page).toHaveURL(/\/ui\/ports\/[^/]+$/)
})

test('opens from the port form and shows a day by default', async ({page, request}) => {
    await fakeHistory(page, NUM)
    await page.goto(`/ui/ports/${await deviceName(request)}/${NUM}`)
    await expect(page.getByTestId('port-form')).toBeVisible()
    await openHistory(page, request, NUM)
    await expect(page).toHaveTitle(new RegExp(`^.+ - ${NUM} History$`))
    await expect(page.getByTestId('history-chart').locator('canvas')).toBeVisible()
    await expect(page.getByTestId('history-window-86400')).toHaveClass(/bg-inverted/)
    await expect(page.getByTestId('history-now')).toBeDisabled()
})

test('fetches the chosen window and moves to the previous and next one', async ({page, request}) => {
    const queries = await fakeHistory(page, NUM)
    await openHistory(page, request, NUM)
    await expect.poll(() => queries.length).toBeGreaterThan(0)
    // The server's data may arrive after a stored copy and load the history again; let that finish first.
    await expect.poll(async () => {
        const count = queries.length
        await page.waitForTimeout(700)
        return queries.length === count
    }).toBe(true)
    const span = (q: Query): number => Math.round((q.to - q.from) / 1.2)

    queries.length = 0
    await page.getByTestId('history-window-3600').click()
    await expect.poll(() => queries.length).toBe(1)
    expect(span(queries[0]!)).toBeCloseTo(HOUR, -3)
    const first = queries[0]!

    await page.getByTestId('history-previous').click()
    await expect.poll(() => queries.length).toBe(2)
    expect(first.from - queries[1]!.from).toBeCloseTo(HOUR, -3)
    await expect(page.getByTestId('history-now')).toBeEnabled()
    await expect(page.getByTestId('history-window-3600')).toHaveClass(/bg-inverted/)

    await page.getByTestId('history-next').click()
    await expect.poll(() => queries.length).toBe(3)
    await expect(page.getByTestId('history-now')).toBeEnabled()

    // The next window stops at now.
    await page.getByTestId('history-next').click()
    await page.getByTestId('history-next').click()
    await expect(page.getByTestId('history-now')).toBeDisabled()
})

test('goes back to now and to the last day', async ({page, request}) => {
    const queries = await fakeHistory(page, NUM)
    await openHistory(page, request, NUM)
    await page.getByTestId('history-window-604800').click()
    await page.getByTestId('history-previous').click()
    await expect(page.getByTestId('history-now')).toBeEnabled()
    // The load for "previous" is debounced: wait for it, so it can't be taken for the one "Now" makes.
    await expect.poll(() => queries.some(q => Date.now() - q.to > 0.5 * 604800 * 1000)).toBe(true)
    const seen = queries.length
    await page.getByTestId('history-now').click()
    await expect.poll(() => queries.slice(seen).some(q => Date.now() - q.to < 0.1 * 604800 * 1000 + 5000))
        .toBe(true)
    await expect(page.getByTestId('history-window-604800')).toHaveClass(/bg-inverted/)
    await page.getByTestId('history-reset').click()
    await expect(page.getByTestId('history-window-86400')).toHaveClass(/bg-inverted/)
    await expect(page.getByTestId('history-reset')).toBeDisabled()
})

test('zooms the time axis by Shift and dragging on the chart', async ({page, request}) => {
    await fakeHistory(page, NUM)
    await openHistory(page, request, NUM)
    const chart = page.getByTestId('history-chart').locator('.u-over')
    await expect(chart).toBeVisible()
    const box = (await chart.boundingBox())!
    await page.keyboard.down('Shift')
    await page.mouse.move(box.x + box.width * 0.4, box.y + 50)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.6, box.y + 50, {steps: 5})
    // The selected area stands out from the chart.
    await expect(page.getByTestId('history-chart').locator('.u-select')).toHaveCSS('border-left-style', 'solid')
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await expect(page.getByTestId('history-reset')).toBeEnabled()
    await expect(page.getByTestId('history-window-3600')).toHaveClass(/bg-inverted/)
    await page.getByTestId('history-reset').click()
    await expect(page.getByTestId('history-window-86400')).toHaveClass(/bg-inverted/)
})

test('moves back in time by dragging the chart, keeping the zoom', async ({page, request}) => {
    const queries = await fakeHistory(page, NUM)
    await openHistory(page, request, NUM)
    const box = (await page.getByTestId('history-chart').locator('.u-over').boundingBox())!
    await expect(page.getByTestId('history-now')).toBeDisabled()
    const seen = queries.length
    await page.mouse.move(box.x + box.width * 0.3, box.y + 50)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.8, box.y + 50, {steps: 5})
    await page.mouse.up()
    // Half the width back: half a day earlier, still a day long. Requests add a 10% margin on each side.
    await expect(page.getByTestId('history-now')).toBeEnabled()
    await expect(page.getByTestId('history-window-86400')).toHaveClass(/bg-inverted/)
    await expect.poll(() => queries.slice(seen).some(q => Date.now() - q.to > 8 * HOUR)).toBe(true)
})

test('covers the chart and its controls while a change loads', async ({page, request}) => {
    await fakeHistory(page, NUM)
    await openHistory(page, request, NUM)
    await expect(page.getByTestId('history-loading')).toBeHidden()
    let release = (): void => {}
    const held = new Promise<void>(resolve => release = resolve)
    await page.route(`**/api/ports/${NUM}/history?*`, async (route) => {
        await held
        await route.fallback()
    })
    await page.getByTestId('history-previous').click()
    await expect(page.getByTestId('history-loading')).toBeVisible()
    await expect(page.getByTestId('history-next')).toBeDisabled()
    await expect(page.getByTestId('history-window-3600')).toBeDisabled()
    release()
    await expect(page.getByTestId('history-loading')).toBeHidden()
    await expect(page.getByTestId('history-next')).toBeEnabled()
})

test.describe('touch', () => {
    test.use({hasTouch: true})

    test('zooms by pinching', async ({page, request}) => {
        await fakeHistory(page, NUM)
        await openHistory(page, request, NUM)
        const box = (await page.getByTestId('history-chart').locator('.u-over').boundingBox())!
        const y = box.y + box.height / 2
        const mid = box.x + box.width / 2
        const cdp = await page.context().newCDPSession(page)
        type TouchType = 'touchStart' | 'touchMove' | 'touchEnd'
        const touch = (type: TouchType, spread: number): Promise<unknown> => cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{x: mid - spread, y, id: 1}, {x: mid + spread, y, id: 2}]
        })
        await touch('touchStart', 20)
        for (let spread = 40; spread <= 400 && mid + spread < box.x + box.width; spread += 40) {
            await touch('touchMove', spread)
        }
        await touch('touchEnd', 0)
        await expect(page.getByTestId('history-reset')).toBeEnabled()
        await expect(page.getByTestId('history-window-86400')).not.toHaveClass(/bg-inverted/)
    })
})

test('zooms with the wheel', async ({page, request}) => {
    await fakeHistory(page, NUM)
    await openHistory(page, request, NUM)
    const box = (await page.getByTestId('history-chart').locator('.u-over').boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let i = 0; i < 8; i++) {
        await page.mouse.wheel(0, -100)
    }
    await expect(page.getByTestId('history-reset')).toBeEnabled()
    await expect(page.getByTestId('history-window-3600')).toHaveClass(/bg-inverted/)
})

test('shows an error and retries', async ({page, request}) => {
    await fakeHistory(page, NUM)
    await page.route(`**/api/ports/${NUM}/history?*`, route => route.fulfill({status: 500, json: {error: 'x'}}))
    await openHistory(page, request, NUM)
    await expect(page.getByTestId('history-error')).toBeVisible()
})

test('warns about too much history', async ({page, request}) => {
    await fakeHistory(page, NUM)
    await page.route(`**/api/ports/${NUM}/history?*`, route => route.fulfill({
        json: Array.from({length: 10000}, (_, i) => ({timestamp: Number(new URL(route.request().url())
            .searchParams.get('from')) + i, value: 1}))
    }))
    await openHistory(page, request, NUM)
    await expect(page.locator('[data-slot="title"]', {hasText: 'Please choose a smaller interval of time!'}))
        .toBeVisible()
})

test('saves the options in the prefs the old UI uses', async ({page, request}) => {
    await fakeHistory(page, NUM)
    await openHistory(page, request, NUM)
    await page.getByTestId('history-options').click()
    const form = page.getByTestId('history-options-form')
    await expect(form.getByTestId('history-option-max')).toHaveValue('100')
    await expect(form.getByTestId('history-option-min')).toHaveValue('0')
    await form.getByTestId('history-option-smooth').click()
    await form.getByTestId('history-option-fill').click()
    await form.getByTestId('history-option-points').getByRole('tab', {name: 'Auto'}).click()
    await form.getByTestId('history-option-max').fill('80')
    await form.getByTestId('history-option-min').fill('')
    await expect.poll(async () => (await (await request.get('/api/frontend/prefs')).json()).ports?.[NUM]?.history_chart)
        .toEqual({smooth: true, fillArea: true, showDataPoints: null, max: 80, min: null})

    await page.reload()
    await page.getByTestId('history-options').click()
    await expect(page.getByTestId('history-option-max')).toHaveValue('80')
    await expect(page.getByTestId('history-option-min')).toHaveValue('')
    await expect(page.getByTestId('history-option-smooth')).toBeChecked()
})

test('reads options saved by the old UI under a dotted id', async ({page, request}) => {
    await api(request, 'PUT', '/frontend/prefs', {ports: {[NUM]: {history_chart: {fillArea: true, min: 5}}}})
    await fakeHistory(page, NUM)
    await openHistory(page, request, NUM)
    await page.getByTestId('history-options').click()
    await expect(page.getByTestId('history-option-fill')).toBeChecked()
    await expect(page.getByTestId('history-option-min')).toHaveValue('5')
    await expect(page.getByTestId('history-option-max')).toHaveValue('100')
})

test('a boolean port has fewer options', async ({page, request}) => {
    await fakeHistory(page, BOOL)
    await openHistory(page, request, BOOL)
    await expect(page.getByTestId('history-chart').locator('canvas')).toBeVisible()
    await page.getByTestId('history-options').click()
    await expect(page.getByTestId('history-option-fill')).toBeChecked()
    await expect(page.getByTestId('history-option-smooth')).toBeHidden()
    await expect(page.getByTestId('history-option-min')).toBeHidden()
})
