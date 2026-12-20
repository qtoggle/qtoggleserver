import type {APIRequestContext, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {api} from './setup'

const DRIVER = 'e2e_peripherals.E2EPeripheral'

async function addPorts(request: APIRequestContext, ids: string[]): Promise<void> {
    for (const id of ids) {
        await api(request, 'POST', '/ports', {id, type: 'boolean'})
    }
}

async function removePorts(request: APIRequestContext, ids: string[]): Promise<void> {
    for (const id of ids) {
        await request.delete(`/api/ports/${id}`)
    }
}

async function rows(page: Page): Promise<string[]> {
    return page.locator('[data-group], [data-port]').evaluateAll(elements => elements.map(
        e => e.hasAttribute('data-group') ? `group:${e.getAttribute('data-group')}` : e.getAttribute('data-port')!
    ))
}

async function openMainPorts(page: Page): Promise<void> {
    await page.goto('/ui/ports')
    await page.locator('[data-device]').first().click()
    await expect(page).toHaveURL(/\/ui\/ports\/[^/?]+$/)
}

const IDS = ['grp', 'grp.zone1', 'grp.zone2', 'grp.area1.armed']

test.afterEach(async ({request}) => {
    await removePorts(request, IDS)
    // Forget the filters, keeping the other prefs.
    const prefs = await (await request.get('/api/frontend/prefs')).json() as Record<string, unknown>
    delete prefs.ports
    await api(request, 'PUT', '/frontend/prefs', prefs)
})

test('opens groups made from port ids, with a path and Back', async ({page, request}) => {
    await addPorts(request, IDS)
    await openMainPorts(page)
    await expect(page.locator('[data-group="grp"] [data-cell="value"]')).toHaveText('4 ports')
    await expect(page.locator('[data-port="grp.zone1"]')).toHaveCount(0)
    await expect(page.getByTestId('group-path')).toHaveCount(0)

    await page.locator('[data-group="grp"]').click()
    await expect(page).toHaveURL(/\?group=grp$/)
    await expect(page.getByTestId('group-path')).toContainText('Grp')
    // The port named like the group comes first, then the subgroups, then the other ports.
    await expect.poll(() => rows(page)).toEqual(['grp', 'group:grp.area1', 'grp.zone1', 'grp.zone2'])
    await expect(page.locator('[data-group="grp.area1"]')).toContainText('Area1')

    await page.locator('[data-group="grp.area1"]').click()
    await expect(page).toHaveURL(/\?group=grp\.area1$/)
    await expect.poll(() => rows(page)).toEqual(['grp.area1.armed'])

    await page.getByTestId('group-path').getByRole('link', {name: 'Grp'}).click()
    await expect(page).toHaveURL(/\?group=grp$/)
    await page.goBack()
    await expect(page).toHaveURL(/\?group=grp\.area1$/)
    await page.goBack()
    await page.goBack()
    await expect(page).toHaveURL(/\/ui\/ports\/[^/?]+$/)
    await expect(page.locator('[data-group="grp"]')).toBeVisible()
})

test('goes up when the open group goes away, and opens a group from its link', async ({page, request}) => {
    await addPorts(request, IDS)
    await openMainPorts(page)
    await page.goto(`${page.url()}?group=grp.area1`)
    await expect.poll(() => rows(page)).toEqual(['grp.area1.armed'])

    await removePorts(request, ['grp.area1.armed'])
    await expect(page).toHaveURL(/\?group=grp$/)
    await expect.poll(() => rows(page)).toEqual(['grp', 'grp.zone1', 'grp.zone2'])
})

test('searches the rows shown, and hides groups the filters leave empty', async ({page, request}) => {
    await addPorts(request, IDS)
    await api(request, 'PATCH', '/ports/grp.zone1', {enabled: false})
    await openMainPorts(page)
    await page.locator('[data-group="grp"]').click()

    await page.getByTestId('port-search').fill('area')
    await expect.poll(() => rows(page)).toEqual(['group:grp.area1'])
    await page.locator('[data-group="grp.area1"]').click()
    // The search was for the group left behind.
    await expect(page.getByTestId('port-search')).toHaveValue('')
    await page.goBack()

    const prefs = await (await request.get('/api/frontend/prefs')).json() as Record<string, unknown>
    await api(request, 'PUT', '/frontend/prefs', {...prefs, ports: {filter_enabled: 'disabled'}})
    await page.reload()
    await expect.poll(() => rows(page)).toEqual(['grp.zone1'])
})

test('takes the peripheral name off its ports before grouping', async ({page, request}) => {
    const data = {driver: DRIVER, name: 'e2e_grp', params: {port_ids: ['power', 'bat.soc', 'bat.volt']}}
    expect((await request.post('/api/peripherals', {data})).ok()).toBe(true)
    try {
        await page.goto('/ui/peripherals/e2e_grp/ports')
        await expect.poll(() => rows(page)).toEqual(['group:e2e_grp.bat', 'e2e_grp.power'])
        await expect(page.locator('[data-group="e2e_grp.bat"]')).toContainText('Bat')

        await page.locator('[data-group="e2e_grp.bat"]').click()
        await expect(page.getByTestId('group-path')).toContainText('e2e_grp')
        await expect.poll(() => rows(page)).toEqual(['e2e_grp.bat.soc', 'e2e_grp.bat.volt'])
    }
    finally {
        await request.delete('/api/peripherals/e2e_grp')
    }
})
