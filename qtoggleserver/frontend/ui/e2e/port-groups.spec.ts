import type {APIRequestContext, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {api, chooseMenuAction} from './setup'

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
    await api(request, 'PUT', '/frontend/settings', {})
})

test('opens groups made from port ids, with a path and Back', async ({page, request}) => {
    await addPorts(request, IDS)
    await openMainPorts(page)
    await expect(page.locator('[data-group="grp"] [data-cell="value"]')).toHaveText('4 ports')
    await expect(page.locator('[data-group="grp"] [data-cell="type"]')).toHaveText('Group')
    await expect(page.locator('[data-port="grp.zone1"]')).toHaveCount(0)
    await expect(page.getByTestId('breadcrumbs')).not.toContainText('Grp')

    await page.locator('[data-group="grp"]').click()
    await expect(page).toHaveURL(/\?group=grp$/)
    await expect(page.getByTestId('breadcrumbs')).toContainText('Grp')
    // The port named like the group comes first, then the subgroups, then the other ports.
    await expect.poll(() => rows(page)).toEqual(['grp', 'group:grp.area1', 'grp.zone1', 'grp.zone2'])
    await expect(page.locator('[data-group="grp.area1"]')).toContainText('Area1')

    await page.locator('[data-group="grp.area1"]').click()
    await expect(page).toHaveURL(/\?group=grp\.area1$/)
    await expect.poll(() => rows(page)).toEqual(['grp.area1.armed'])

    await page.getByTestId('breadcrumbs').getByRole('link', {name: 'Grp'}).click()
    await expect(page).toHaveURL(/\?group=grp$/)
    await page.goBack()
    await expect(page).toHaveURL(/\?group=grp\.area1$/)
    await page.goBack()
    await page.goBack()
    await expect(page).toHaveURL(/\/ui\/ports\/[^/?]+$/)
    await expect(page.locator('[data-group="grp"]')).toBeVisible()
})

test('shows the groups of a port in its breadcrumbs, and goes up one group on phones', async ({page, request}) => {
    await addPorts(request, IDS)
    await openMainPorts(page)
    const list = page.url()
    await page.goto(`${list}/grp.area1.armed`)
    const crumbs = page.getByTestId('breadcrumbs')
    await expect(crumbs).toContainText('Grp')
    await expect(crumbs).toContainText('Area1')
    await crumbs.getByRole('link', {name: 'Area1'}).click()
    await expect(page).toHaveURL(/\?group=grp\.area1$/)
    await expect.poll(() => rows(page)).toEqual(['grp.area1.armed'])

    await page.setViewportSize({width: 400, height: 700})
    await page.getByTestId('up').click()
    await expect(page).toHaveURL(/\?group=grp$/)
    await page.getByTestId('up').click()
    await expect(page).toHaveURL(new RegExp(`${list.replace(/[.?]/g, '\\$&')}$`))
})

test('adds a virtual port into the open group', async ({page, request}) => {
    await addPorts(request, IDS)
    try {
        await openMainPorts(page)
        await page.getByTestId('add-port').click()
        await expect(page.getByTestId('add-port-prefix')).toHaveCount(0)
        await page.keyboard.press('Escape')

        await page.locator('[data-group="grp"]').click()
        await page.locator('[data-group="grp.area1"]').click()
        await page.getByTestId('add-port').click()
        await expect(page.getByTestId('add-port-prefix')).toHaveText('grp.area1.')
        await page.getByTestId('add-port-id').fill('zone3')
        await page.getByTestId('add-port-submit').click()
        await expect(page).toHaveURL(/\/grp\.area1\.zone3$/)
        await expect(page.getByTestId('breadcrumbs')).toContainText('Area1')
        const ids = ((await (await request.get('/api/ports')).json()) as {id: string}[]).map(p => p.id)
        expect(ids).toContain('grp.area1.zone3')
    }
    finally {
        await removePorts(request, ['grp.area1.zone3'])
    }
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

test('follows the open group when its ports are renamed', async ({page, request}) => {
    const peripheral = (name: string) => ({data: {
        driver: 'e2e_peripherals.E2EPeripheral', name, params: {port_ids: ['relay', 'led']}
    }})
    expect((await request.post('/api/peripherals', peripheral('e2e.pump'))).ok()).toBe(true)
    try {
        await openMainPorts(page)
        await page.goto(`${page.url()}?group=e2e.pump`)
        await expect.poll(() => rows(page)).toEqual(['e2e.pump.led', 'e2e.pump.relay'])

        expect((await request.patch('/api/peripherals/e2e.pump', peripheral('garden.pump'))).ok()).toBe(true)
        await expect(page).toHaveURL(/\?group=garden\.pump$/)
        await expect.poll(() => rows(page)).toEqual(['garden.pump.led', 'garden.pump.relay'])
    }
    finally {
        for (const name of ['e2e.pump', 'garden.pump']) {
            await request.delete(`/api/peripherals/${name}`)
        }
    }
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
        await expect(page.getByTestId('breadcrumbs')).toContainText('Bat')
        await expect.poll(() => rows(page)).toEqual(['e2e_grp.bat.soc', 'e2e_grp.bat.volt'])
    }
    finally {
        await request.delete('/api/peripherals/e2e_grp')
    }
})

test('renames a group for everyone, on both pages, and resets the name', async ({page, request}) => {
    const data = {driver: DRIVER, name: 'e2e_grp', params: {port_ids: ['power', 'bat.soc', 'bat.volt']}}
    expect((await request.post('/api/peripherals', {data})).ok()).toBe(true)
    try {
        const other = await page.context().newPage()
        await other.goto('/ui/peripherals/e2e_grp/ports')
        await expect(other.locator('[data-group="e2e_grp.bat"]')).toContainText('Bat')

        await openMainPorts(page)
        await page.goto(`${page.url()}?group=e2e_grp.bat`)
        await expect(page.getByTestId('add-port')).toBeVisible()
        await page.getByTestId('page-menu').click()
        await expect(page.getByTestId('reset-group-name')).toHaveCount(0)
        await page.getByTestId('rename-group').click()
        await expect(page.getByTestId('group-name')).toHaveAttribute('placeholder', 'Bat')
        await page.getByTestId('group-name').fill('Battery')
        await page.getByTestId('group-name-save').click()
        await expect(page.getByTestId('rename-group-form')).toHaveCount(0)
        await expect(page.getByTestId('breadcrumbs')).toContainText('Battery')

        // Another session sees the name at once, on the peripheral's page.
        await expect(other.locator('[data-group="e2e_grp.bat"]')).toContainText('Battery')
        expect(await (await request.get('/api/frontend/settings')).json()).toEqual(
            {port_groups: {'e2e_grp.bat': {display_name: 'Battery'}}})

        await chooseMenuAction(page, 'reset-group-name')
        await expect(page.getByTestId('breadcrumbs')).not.toContainText('Battery')
        await expect(other.locator('[data-group="e2e_grp.bat"]')).not.toContainText('Battery')
        expect(await (await request.get('/api/frontend/settings')).json()).toEqual({port_groups: {}})
        await other.close()
    }
    finally {
        await request.delete('/api/peripherals/e2e_grp')
    }
})

test('shows no group actions at the top of the list', async ({page}) => {
    await openMainPorts(page)
    await expect(page.getByTestId('add-port')).toBeVisible()
    await expect(page.getByTestId('page-menu')).toHaveCount(0)
})

test('searches all groups below the open one, showing where each row is', async ({page, request}) => {
    await addPorts(request, IDS)
    await api(request, 'PUT', '/frontend/settings', {port_groups: {'grp.area1': {display_name: 'Upstairs'}}})
    await openMainPorts(page)

    // At first the search only goes through the rows shown.
    await page.getByTestId('port-search').fill('zone')
    await expect.poll(() => rows(page)).toEqual([])
    await page.getByTestId('search-all').click()
    await expect(page.getByTestId('search-all')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => rows(page)).toEqual(['grp.zone1', 'grp.zone2'])
    await expect(page.locator('[data-port="grp.zone1"] [data-cell="group-trail"]')).toHaveText('Grp')

    // Group names count, so a port is found by the groups it is in.
    await page.getByTestId('port-search').fill('upstairs')
    await expect.poll(() => rows(page)).toEqual(['group:grp.area1', 'grp.area1.armed'])
    await expect(page.locator('[data-port="grp.area1.armed"] [data-cell="group-trail"]'))
        .toHaveText('Grp › Upstairs')

    await page.locator('[data-group="grp.area1"]').click()
    await expect(page).toHaveURL(/\?group=grp\.area1$/)
    await expect(page.getByTestId('port-search')).toHaveValue('')
    // A group without subgroups has nothing more to search.
    await expect(page.getByTestId('search-all')).toHaveCount(0)

    await page.goBack()
    await expect(page.getByTestId('search-all')).toHaveAttribute('aria-pressed', 'true')
})
