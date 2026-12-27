import type {APIRequestContext} from '@playwright/test'

import {expect, test} from './fixtures'
import {api, makeSampleDashboard} from './setup'

async function prefs(request: APIRequestContext): Promise<Record<string, unknown>> {
    return (await request.get('/api/frontend/prefs')).json()
}

/** Forget the ports prefs, keeping the rest, so tests don't see each other's filters. */
async function resetPortsPrefs(request: APIRequestContext): Promise<void> {
    const rest = await prefs(request)
    delete rest.ports
    await api(request, 'PUT', '/frontend/prefs', rest)
}

test.beforeEach(async ({page, request}) => {
    await makeSampleDashboard(request)
    await resetPortsPrefs(request)
    await page.goto('/ui/ports')
    await page.locator('[data-device]').first().click()
})

test.afterEach(async ({request}) => {
    await resetPortsPrefs(request)
})

test('lists the main device, opens its ports and shows the device in the breadcrumbs', async ({page}) => {
    await expect(page).toHaveURL(/\/ui\/ports\/[^/]+$/)
    await expect(page.getByTestId('breadcrumbs').getByRole('link')).toHaveCount(2)
    await expect(page.locator('[data-port="relay1"]')).toBeVisible()
    await expect(page.locator('[data-port="temp1"]')).toBeVisible()
})

test('shows the writable and virtual badges', async ({page}) => {
    const row = page.locator('[data-port="relay1"]')
    await expect(row.locator('[data-badge="W"]')).toBeVisible()
    await expect(row.locator('[data-badge="V"]')).toBeVisible()
    await expect(row.locator('[data-status="online"]')).toBeVisible()
})

test('shows values and sorts the table by a column', async ({page, request}) => {
    // Other tests on this worker's server change these values, so set the ones checked here.
    await api(request, 'PATCH', '/ports/relay1/value', false)
    await api(request, 'PATCH', '/ports/temp1/value', 21)
    const order = async () => (await page.locator('[data-port]').evaluateAll(
        rows => rows.map(row => row.getAttribute('data-port'))
    )).filter(id => id === 'relay1' || id === 'temp1')
    await expect(page.locator('[data-port="relay1"] [data-cell="value"]')).toHaveText('Off')
    await expect(page.locator('[data-port="temp1"] [data-cell="value"]')).toHaveText('21')
    await expect(page.getByTestId('sort-label').locator('xpath=..')).toHaveAttribute('aria-sort', 'ascending')
    expect(await order()).toEqual(['relay1', 'temp1'])

    await page.getByTestId('sort-value').click()
    await expect(page.getByTestId('sort-value').locator('xpath=..')).toHaveAttribute('aria-sort', 'ascending')
    expect(await order()).toEqual(['relay1', 'temp1'])
    await page.getByTestId('sort-value').click()
    await expect(page.getByTestId('sort-value').locator('xpath=..')).toHaveAttribute('aria-sort', 'descending')
    expect(await order()).toEqual(['temp1', 'relay1'])

    await page.getByTestId('sort-label').click()
    await page.getByTestId('sort-label').click()
    expect(await order()).toEqual(['temp1', 'relay1'])
    await page.getByTestId('sort-type').click()
    expect(await order()).toEqual(['relay1', 'temp1'])

    await page.locator('[data-port="temp1"]').click()
    await expect(page).toHaveURL(/\/temp1$/)
})

test('narrows the list by search', async ({page}) => {
    await page.getByTestId('port-search').fill('temp')
    await expect(page.locator('[data-port="temp1"]')).toBeVisible()
    await expect(page.locator('[data-port="relay1"]')).toBeHidden()
    await page.getByTestId('port-search').fill('nothing like it')
    await expect(page.getByText('Nothing matches.')).toBeVisible()
})

test('keeps the search after opening a port and going back', async ({page}) => {
    await page.getByTestId('port-search').fill('temp')
    await page.locator('[data-port="temp1"]').click()
    await expect(page).toHaveURL(/\/temp1$/)
    await page.goBack()
    await expect(page.getByTestId('port-search')).toHaveValue('temp')
    await expect(page.locator('[data-port="relay1"]')).toBeHidden()

    // Going up through the breadcrumbs keeps it too.
    await page.locator('[data-port="temp1"]').click()
    await page.getByTestId('breadcrumbs').getByRole('link').last().click()
    await expect(page.getByTestId('port-search')).toHaveValue('temp')
})

test('brings back the scroll position when going back, and opens new pages at the top', async ({page}) => {
    // In the small window, the missing admin password toast covers the last row. Playwright then scrolls the row
    // again before each try, so the page is no longer at the offset read below when it leaves.
    const warning = page.getByRole('region', {name: 'Notifications (F8)'}).locator('li', {hasText: 'administrator'})
    await warning.getByRole('button', {name: 'Close'}).click()
    await expect(warning).toHaveCount(0)
    await page.setViewportSize({width: 800, height: 220})
    const scroller = page.locator('.app-scroll')
    await expect.poll(() => scroller.evaluate(e => e.scrollHeight - e.clientHeight)).toBeGreaterThan(20)
    // The page's entrance animation moves it, which briefly makes the scroll range larger.
    await expect(page.locator('.page-enter-active')).toHaveCount(0)
    await scroller.evaluate((e) => {
        e.scrollTop = e.scrollHeight
    })
    const offset = await scroller.evaluate(e => e.scrollTop)

    await page.locator('[data-port]').last().click()
    await expect(page).not.toHaveURL(/\/ui\/ports\/[^/]+$/)
    await expect.poll(() => scroller.evaluate(e => e.scrollTop)).toBe(0)

    await page.goBack()
    await expect.poll(() => scroller.evaluate(e => e.scrollTop)).toBe(offset)
})

test('renders only the rows in view of a long list, and the rest while scrolling', async ({page, request}) => {
    const ids = Array.from({length: 120}, (_, i) => `many${String(i + 1).padStart(3, '0')}`)
    await Promise.all(ids.map(id => api(request, 'POST', '/ports', {id, type: 'boolean'})))
    try {
        await page.getByTestId('port-search').fill('many')
        await expect(page.locator('[data-port="many001"]')).toBeVisible()
        expect(await page.locator('[data-port]').count()).toBeLessThan(60)

        await page.locator('.app-scroll').evaluate((e) => {
            e.scrollTop = e.scrollHeight
        })
        await expect(page.locator('[data-port="many120"]')).toBeVisible()
        await expect(page.locator('[data-port="many001"]')).toHaveCount(0)
    }
    finally {
        await Promise.all(ids.map(id => api(request, 'DELETE', `/ports/${id}`)))
    }
})

test('filters by type, saves the filter and keeps it after a reload', async ({page, request}) => {
    await page.getByTestId('filters-button').click()
    await page.getByTestId('filter-type').getByRole('tab', {name: 'Number'}).click()
    await expect(page.locator('[data-port="relay1"]')).toBeHidden()
    await expect(page.locator('[data-port="temp1"]')).toBeVisible()
    await expect(page.getByTestId('filters-count')).toHaveText('1')
    await expect.poll(async () => ((await prefs(request)).ports as Record<string, string>)?.filter_type)
        .toBe('number')

    await page.reload()
    await expect(page.locator('[data-port="temp1"]')).toBeVisible()
    await expect(page.locator('[data-port="relay1"]')).toBeHidden()
    await expect(page.getByTestId('filters-count')).toHaveText('1')

    await page.getByTestId('filters-button').click()
    await page.getByTestId('filters-reset').click()
    await expect(page.locator('[data-port="relay1"]')).toBeVisible()
    await expect(page.getByTestId('filters-count')).toBeHidden()
})

const LAMP = {driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_lamp', display_name: 'Lamp',
    params: {port_ids: ['relay', 'fan']}}

test('shows the peripheral of each port, following its changes, and finds ports by it', async ({page, request}) => {
    await expect(page.locator('[data-port="relay1"]')).toBeVisible()
    await expect(page.getByTestId('sort-peripheral')).toHaveCount(0)

    await api(request, 'POST', '/peripherals', LAMP)
    try {
        await expect(page.locator('[data-port="relay1"] [data-cell="peripheral"]')).toHaveText('')
        // The peripheral's ports are in a group named after it.
        await page.locator('[data-group="e2e_lamp"]').click()
        const cell = page.locator('[data-port="e2e_lamp.relay"] [data-cell="peripheral"]')
        await expect(cell).toHaveText('Lamp')

        await api(request, 'PATCH', '/peripherals/e2e_lamp', {driver: LAMP.driver, display_name: 'Lamp 2'})
        await expect(cell).toHaveText('Lamp 2')

        await page.getByTestId('port-search').fill('lamp 2')
        await expect(page.locator('[data-port]')).toHaveCount(2)
        await page.getByTestId('port-search').fill('')

        await page.getByTestId('sort-peripheral').click()
        await expect(page.locator('[data-port]').first()).toHaveAttribute('data-port', 'e2e_lamp.fan')
        await page.getByTestId('sort-peripheral').click()
        await expect(page.locator('[data-port]').first()).toHaveAttribute('data-port', 'e2e_lamp.fan')

        await cell.getByRole('link').click()
        await expect(page).toHaveURL(/\/ui\/peripherals\/e2e_lamp$/)
        await page.goBack()

        await request.delete('/api/peripherals/e2e_lamp')
        await expect(page.locator('[data-port="e2e_lamp.relay"]')).toHaveCount(0)
        await expect(page).not.toHaveURL(/group=/)
        await expect(page.getByTestId('sort-peripheral')).toHaveCount(0)
    }
    finally {
        await request.delete('/api/peripherals/e2e_lamp')
    }
})

test.describe('on a phone', () => {
    test.use({viewport: {width: 390, height: 844}})

    test('shows the peripheral under the port name', async ({page, request}) => {
        await api(request, 'POST', '/peripherals', LAMP)
        try {
            await expect(page.locator('[data-port="relay1"] [data-cell="peripheral"]')).toHaveCount(0)
            await page.locator('[data-group="e2e_lamp"]').click()
            await expect(page.locator('[data-port="e2e_lamp.relay"] [data-cell="peripheral"]')).toHaveText('Lamp')
        }
        finally {
            await request.delete('/api/peripherals/e2e_lamp')
        }
    })

    test('shows the filters in a modal that the Back button closes', async ({page}) => {
        const url = page.url()
        await page.getByTestId('filters-button').click()
        const dialog = page.getByRole('dialog')
        await expect(dialog.getByTestId('filters')).toBeVisible()
        await dialog.getByTestId('filter-type').getByRole('tab', {name: 'Number'}).click()
        await expect(page.getByTestId('filters-count')).toHaveText('1')
        await page.goBack()
        await expect(dialog).toHaveCount(0)
        await expect(page).toHaveURL(url)
    })
})

test.describe('adding a virtual port', () => {
    test.afterEach(async ({request}) => {
        await request.delete('/api/ports/added1')
        await request.delete('/api/ports/added2')
    })

    test('adds a port that then shows in the list', async ({page}) => {
        await page.getByTestId('add-port').click()
        await page.getByTestId('add-port-id').fill('added1')
        await page.getByTestId('add-port-submit').click()
        await expect(page.getByTestId('add-port-form')).toBeHidden()
        await expect(page.getByText('Port added1 has been added.').first()).toBeVisible()
        await expect(page).toHaveURL(/\/ui\/ports\/[^/]+\/added1$/)
        await expect(page.getByTestId('port-title')).toHaveText('added1')
        await expect(page.getByTestId('attr-virtual').locator('[data-static]')).toHaveText('Yes')
        await page.getByTestId('breadcrumbs').getByRole('link').last().click()
        const row = page.locator('[data-port="added1"]')
        await expect(row).toBeVisible()
        await expect(row.locator('[data-badge="V"]')).toBeVisible()
    })

    test('adds a number port with limits', async ({page, request}) => {
        await page.getByTestId('add-port').click()
        await page.getByTestId('add-port-id').fill('added2')
        await page.getByRole('tab', {name: 'Number', exact: true}).click()
        await expect(page.getByTestId('add-port-step')).toBeHidden()
        await page.getByTestId('add-port-min').fill('0')
        await page.getByTestId('add-port-max').fill('10')
        await expect(page.getByTestId('add-port-step')).toBeVisible()
        await page.getByTestId('add-port-submit').click()
        await expect(page).toHaveURL(/\/ui\/ports\/[^/]+\/added2$/)
        const port = await (await request.get('/api/ports')).json()
        expect(port.find((p: {id: string}) => p.id === 'added2')).toMatchObject({type: 'number', min: 0, max: 10})
    })

    test('refuses an invalid id', async ({page}) => {
        await page.getByTestId('add-port').click()
        await page.getByTestId('add-port-id').fill('1bad id')
        await expect(page.getByTestId('add-port-id-error')).toHaveText(/Only letters, digits/)
        await expect(page.getByTestId('add-port-submit')).toBeDisabled()
    })

    test('shows the server\'s error for an id that exists', async ({page}) => {
        await page.getByTestId('add-port').click()
        await page.getByTestId('add-port-id').fill('relay1')
        await page.getByTestId('add-port-submit').click()
        await expect(page.getByTestId('add-port-error')).toBeVisible()
        await expect(page.getByTestId('add-port-form')).toBeVisible()
    })
})

test('searches the device chooser and hides nothing else for the main device', async ({page, request}) => {
    await page.goto('/ui/ports')
    await expect(page.locator('[data-device] [data-status="main"]')).toBeVisible()
    await page.getByTestId('device-search').fill('no such device')
    await expect(page.getByText('No devices match.')).toBeVisible()
    await page.getByTestId('device-search').fill('')

    // The main device stays when offline devices are hidden.
    await page.getByTestId('show-offline').click()
    await expect(page.locator('[data-device]')).toHaveCount(1)
    await expect.poll(async () => ((await prefs(request)).ports as Record<string, boolean>)?.show_offline_devices)
        .toBe(false)
})

test('sends an unknown device back to the chooser', async ({page}) => {
    await page.goto('/ui/ports/no-such-device')
    await expect(page.getByText('Page not found.').first()).toBeVisible()
    await expect(page).toHaveURL(/\/ui\/ports$/)
})

test('links a port to its page', async ({page}) => {
    await page.locator('[data-port="relay1"]').click()
    await expect(page).toHaveURL(/\/ui\/ports\/[^/]+\/relay1$/)
})

test('shows the hand over the label of a switch, but not over the name of a field', async ({page}) => {
    await page.getByTestId('add-port').click()
    const form = page.getByTestId('add-port-form')
    await form.getByText('Number', {exact: true}).click()
    const minimum = form.locator('label', {hasText: 'Minimum'})
    await expect(minimum).toHaveCSS('cursor', 'default')
    await expect(form.locator('label', {hasText: 'Integer'})).toHaveCSS('cursor', 'pointer')

    // It still leads to its field, as for screen readers
    await minimum.click()
    await expect(form.getByTestId('add-port-min')).toBeFocused()
})

test('closes the add port dialog with Back or Escape, and submits it with Enter', async ({page, request}) => {
    await page.getByTestId('add-port').click()
    await expect(page.getByTestId('add-port-form')).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('add-port-form')).toBeHidden()
    await expect(page).toHaveURL(/\/ui\/ports\/[^/]+$/)

    await page.getByTestId('add-port').click()
    await page.getByTestId('add-port-id').press('Escape')
    await expect(page.getByTestId('add-port-form')).toBeHidden()

    await page.getByTestId('add-port').click()
    await page.getByTestId('add-port-id').fill('added1')
    await page.getByTestId('add-port-id').press('Enter')
    await expect(page).toHaveURL(/\/ui\/ports\/[^/]+\/added1$/)
    // Back from the new port is the list, not the dialog that added it.
    await page.goBack()
    await expect(page).toHaveURL(/\/ui\/ports\/[^/]+$/)
    await expect(page.getByTestId('add-port-form')).toBeHidden()
    await request.delete('/api/ports/added1')
})

test('says that hyphens are allowed in a port id', async ({page}) => {
    await page.getByTestId('add-port').click()
    await page.getByTestId('add-port-id').fill('1bad id')
    await expect(page.getByTestId('add-port-id-error')).toContainText('hyphens')
    await page.getByTestId('add-port-id').fill('with-hyphen')
    await expect(page.getByTestId('add-port-id-error')).toBeHidden()
})

test('keeps the cells under their headers when a row is hovered', async ({page}) => {
    const row = page.locator('[data-port="temp1"]')
    await row.hover()
    const cell = (await row.locator('[data-cell="value"]').boundingBox())!
    const header = (await page.getByTestId('sort-value').locator('xpath=..').boundingBox())!
    expect(cell.x).toBe(header.x)
    // The highlight is inset from the row's top and bottom.
    const highlight = await row.locator('td').first()
        .evaluate(e => e.ownerDocument.defaultView!.getComputedStyle(e, '::before').top)
    expect(highlight).toBe('4px')
})

test('centers the page on wide screens', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 800})
    const list = (await page.getByTestId('port-list').boundingBox())!
    const body = await page.locator('.app-scroll').evaluate((e) => {
        const r = e.getBoundingClientRect()
        return {left: r.left, right: r.left + e.clientWidth}
    })
    expect(list.x - body.left).toBeGreaterThan(200)
    expect(Math.abs((list.x - body.left) - (body.right - list.x - list.width))).toBeLessThan(2)
})

test('keeps the filters popover in place when the count shows and hides', async ({page}) => {
    // Wide enough that the popover doesn't touch the window's edge, which would hold it in place anyway.
    await page.setViewportSize({width: 1920, height: 800})
    await page.getByTestId('filters-button').click()
    const popover = page.getByTestId('filters')
    const left = async () => (await popover.boundingBox())!.x
    // Let the opening animation finish, so the box isn't measured while it scales in. Canceled ones don't matter.
    await popover.evaluate(e => Promise.all(e.ownerDocument.getAnimations()
        .map((a: {finished: Promise<unknown>}) => a.finished.catch(() => null))))
    const before = await left()
    await page.getByTestId('filter-type').getByRole('tab', {name: 'Number'}).click()
    await expect(page.getByTestId('filters-count')).toHaveText('1')
    await expect.poll(left).toBe(before)
    await page.getByTestId('filters-reset').click()
    await expect(page.getByTestId('filters-count')).toBeHidden()
    await expect.poll(left).toBe(before)
})
