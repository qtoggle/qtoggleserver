import type {APIRequestContext, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {chooseMenuAction} from './setup'

const DRIVER = 'e2e_peripherals.E2EPeripheral'
const STATIC = 'e2e_static'

interface PeripheralInfo {
    id: string
    name: string | null
    display_name: string
    driver: string
    params: Record<string, unknown>
    force_enabled: boolean | null
    enabled: boolean
    online: boolean
    static: boolean
}

async function peripherals(request: APIRequestContext): Promise<PeripheralInfo[]> {
    return (await request.get('/api/peripherals')).json()
}

async function addPeripheral(
    request: APIRequestContext, name: string, extra: Record<string, unknown> = {}
): Promise<void> {
    const data = {driver: DRIVER, name, params: {dummy: 'x'}, ...extra}
    const response = await request.post('/api/peripherals', {data})
    expect(response.ok(), `POST /peripherals: ${response.status()}`).toBe(true)
}

async function removeAll(request: APIRequestContext): Promise<void> {
    for (const peripheral of await peripherals(request)) {
        if (!peripheral.static) {
            await request.delete(`/api/peripherals/${peripheral.id}`)
        }
    }
}

const row = (page: Page, id: string) => page.locator(`[data-peripheral="${id}"]`)
const field = (page: Page, name: string) => page.getByTestId(`peripheral-${name}`)
const toast = (page: Page, text: string) => page.getByText(text).first()

test.beforeEach(async ({request}) => {
    await removeAll(request)
})

test.afterEach(async ({request}) => {
    await removeAll(request)
})

test('lists a static peripheral, the others as they are added, with their status', async ({page, request}) => {
    await page.goto('/ui/peripherals')
    await expect(row(page, STATIC)).toContainText('E2E Static')
    await expect(row(page, STATIC)).toContainText('E2EPeripheral')
    await expect(row(page, STATIC).locator('[data-status="online"]')).toBeVisible()

    await addPeripheral(request, 'e2e_lamp', {display_name: 'Lamp', force_enabled: false})
    await expect(row(page, 'e2e_lamp')).toContainText('Lamp')
    await expect(row(page, 'e2e_lamp').locator('[data-status="disabled"]')).toBeVisible()
    await expect(toast(page, 'Peripheral Lamp has been added.')).toBeVisible()
})

test('finds peripherals by their name, id or driver', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp', {display_name: 'Kitchen Lamp'})
    await addPeripheral(request, 'e2e_fan', {display_name: 'Bath Fan'})
    await page.goto('/ui/peripherals')
    const search = page.getByTestId('peripheral-search')
    await expect(row(page, 'e2e_lamp')).toBeVisible()

    await search.fill('kitchen')
    await expect(row(page, 'e2e_lamp')).toBeVisible()
    await expect(row(page, 'e2e_fan')).toBeHidden()
    await expect(row(page, STATIC)).toBeHidden()

    await search.fill('e2e_fan')
    await expect(row(page, 'e2e_fan')).toBeVisible()
    await expect(row(page, 'e2e_lamp')).toBeHidden()

    await search.fill('e2e_peripherals')
    await expect(row(page, 'e2e_fan')).toBeVisible()
    await expect(row(page, STATIC)).toBeVisible()

    await search.fill('nothing like this')
    await expect(page.getByText('No peripherals match.')).toBeVisible()
})

test('adds a peripheral and opens it', async ({page, request}) => {
    await page.goto('/ui/peripherals')
    await page.getByTestId('add-peripheral').click()
    await page.getByTestId('add-peripheral-name').fill('e2e_new')
    await page.getByTestId('add-peripheral-display-name').fill('New one')
    await page.getByTestId('add-peripheral-driver').fill(DRIVER)
    await page.getByTestId('add-peripheral-params').fill('{"dummy": "hello"}')
    await page.getByTestId('add-peripheral-submit').click()

    await expect(page).toHaveURL(/\/ui\/peripherals\/e2e_new$/)
    await expect(page.getByTestId('peripheral-title')).toHaveText('New one')
    await expect(toast(page, 'Peripheral New one has been added.')).toBeVisible()
    const added = (await peripherals(request)).find(p => p.id === 'e2e_new')
    expect(added).toMatchObject({name: 'e2e_new', display_name: 'New one', driver: DRIVER, params: {dummy: 'hello'}})
})

test('adds a peripheral without a name or parameters', async ({page, request}) => {
    await page.goto('/ui/peripherals')
    await page.getByTestId('add-peripheral').click()
    await expect(page.getByTestId('add-peripheral-submit')).toBeDisabled()
    await page.getByTestId('add-peripheral-driver').fill(DRIVER)
    await page.getByTestId('add-peripheral-submit').click()

    await expect(page).toHaveURL(/\/ui\/peripherals\/peripheral_[0-9a-f]+$/)
    const added = (await peripherals(request)).find(p => !p.static)
    expect(added).toMatchObject({name: null, params: {}})
})

test('checks the fields while typing and shows what the server refused', async ({page, request}) => {
    await page.goto('/ui/peripherals')
    await page.getByTestId('add-peripheral').click()
    const form = page.getByTestId('add-peripheral-form')
    const submit = page.getByTestId('add-peripheral-submit')
    await page.getByTestId('add-peripheral-driver').fill(DRIVER)
    await expect(submit).toBeEnabled()

    await page.getByTestId('add-peripheral-params').fill('{"dummy": ')
    await expect(form).toContainText('Enter a valid JSON')
    await expect(submit).toBeDisabled()
    await page.getByTestId('add-peripheral-params').fill('[1, 2]')
    await expect(form).toContainText('Enter a JSON object')
    await expect(submit).toBeDisabled()
    await page.getByTestId('add-peripheral-params').fill('{}')
    await expect(submit).toBeEnabled()

    await page.getByTestId('add-peripheral-name').fill('bad name')
    await expect(form).toContainText('Only letters, digits, hyphens, underscores and dots are permitted.')
    await expect(submit).toBeDisabled()

    await page.getByTestId('add-peripheral-name').fill(STATIC)
    await submit.click()
    await expect(page.getByTestId('add-peripheral-error'))
        .toHaveText('The peripheral already exists, or its name is already in use.')

    await page.getByTestId('add-peripheral-name').fill('')
    await page.getByTestId('add-peripheral-driver').fill('no.such.Driver')
    await submit.click()
    await expect(page.getByTestId('add-peripheral-error')).toHaveText('Requested driver does not exist.')
    expect((await peripherals(request)).filter(p => !p.static)).toHaveLength(0)
})

test('edits a peripheral and applies the change', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp', {display_name: 'Lamp'})
    await page.goto('/ui/peripherals/e2e_lamp')
    await expect(field(page, 'id')).toHaveText('e2e_lamp')
    await expect(field(page, 'driver')).toHaveValue(DRIVER)
    await expect(field(page, 'params')).toHaveValue('{\n    "dummy": "x"\n}')
    await expect(field(page, 'apply')).toBeHidden()

    await field(page, 'display-name').fill('Big lamp')
    await field(page, 'params').fill('{"dummy": "y"}')
    await field(page, 'apply').click()

    await expect(page.getByTestId('peripheral-title')).toHaveText('Big lamp')
    await expect(field(page, 'apply')).toBeHidden()
    await expect(toast(page, 'Peripheral Big lamp has been updated.')).toBeVisible()
    const changed = (await peripherals(request)).find(p => p.id === 'e2e_lamp')
    expect(changed).toMatchObject({display_name: 'Big lamp', params: {dummy: 'y'}})
})

test('follows a renamed peripheral to its new address', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp')
    await page.goto('/ui/peripherals/e2e_lamp')
    await field(page, 'name').fill('e2e_lamp2')
    await field(page, 'apply').click()

    await expect(page).toHaveURL(/\/ui\/peripherals\/e2e_lamp2$/)
    await expect(field(page, 'id')).toHaveText('e2e_lamp2')
    expect((await peripherals(request)).map(p => p.id)).not.toContain('e2e_lamp')

    await page.goto('/ui/peripherals')
    await expect(row(page, 'e2e_lamp2')).toBeVisible()
    await expect(row(page, 'e2e_lamp')).toBeHidden()
})

test('shows what the server refused when applying', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp')
    await page.goto('/ui/peripherals/e2e_lamp')
    await field(page, 'driver').fill('no.such.Driver')
    await field(page, 'apply').click()
    await expect(page.getByTestId('peripheral-error')).toContainText('Requested driver does not exist.')
    // The server put the old peripheral back.
    expect((await peripherals(request)).find(p => p.id === 'e2e_lamp')?.driver).toBe(DRIVER)
})

test('forces a peripheral to be disabled or enabled', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp')
    await page.goto('/ui/peripherals/e2e_lamp')
    const choices = field(page, 'force-enabled')
    await expect(choices.getByRole('tab', {name: 'Auto'})).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('peripheral-title').locator('[data-status="online"]')).toBeVisible()

    await choices.getByRole('tab', {name: 'Disabled'}).click()
    await field(page, 'apply').click()
    await expect(page.getByTestId('peripheral-title').locator('[data-status="disabled"]')).toBeVisible()
    expect((await peripherals(request)).find(p => p.id === 'e2e_lamp')).toMatchObject({
        force_enabled: false, enabled: false
    })

    await choices.getByRole('tab', {name: 'Enabled'}).click()
    await field(page, 'apply').click()
    await expect(page.getByTestId('peripheral-title').locator('[data-status="online"]')).toBeVisible()
    expect((await peripherals(request)).find(p => p.id === 'e2e_lamp')).toMatchObject({
        force_enabled: true, enabled: true
    })
})

test('removes a peripheral after asking', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp', {display_name: 'Lamp'})
    await page.goto('/ui/peripherals/e2e_lamp')
    await chooseMenuAction(page, 'peripheral-remove')
    await page.getByTestId('confirm-yes').click()

    await expect(page).toHaveURL(/\/ui\/peripherals$/)
    await expect(row(page, 'e2e_lamp')).toBeHidden()
    await expect(toast(page, 'Peripheral Lamp has been removed.')).toBeVisible()
    expect((await peripherals(request)).map(p => p.id)).not.toContain('e2e_lamp')
})

test('shows a peripheral from the configuration as read-only', async ({page}) => {
    await page.goto(`/ui/peripherals/${STATIC}`)
    await expect(field(page, 'static')).toContainText('defined in the server configuration')
    for (const name of ['name', 'display-name', 'driver', 'params']) {
        await expect(field(page, name)).toBeDisabled()
    }
    await expect(field(page, 'force-enabled').getByRole('tab', {name: 'Enabled'})).toBeDisabled()
    await expect(field(page, 'apply')).toBeHidden()
    // It cannot be removed, so it has no actions.
    await expect(page.getByTestId('page-menu')).toHaveCount(0)
})

test('goes back to the list for a peripheral that does not exist', async ({page}) => {
    await page.goto('/ui/peripherals/no_such_one')
    await expect(page).toHaveURL(/\/ui\/peripherals$/)
    await expect(toast(page, 'Page not found.')).toBeVisible()
})

test('asks before leaving with changes that were not applied', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp')
    await page.goto('/ui/peripherals/e2e_lamp')
    await field(page, 'display-name').fill('Changed')
    await page.getByTestId('breadcrumbs').getByRole('link', {name: 'Peripherals'}).click()
    await expect(page.getByRole('dialog').getByText('Unapplied Changes')).toBeVisible()
    await page.getByRole('button', {name: 'Stay'}).click()
    await expect(page).toHaveURL(/\/ui\/peripherals\/e2e_lamp$/)
    await expect(field(page, 'display-name')).toHaveValue('Changed')

    await page.getByTestId('breadcrumbs').getByRole('link', {name: 'Peripherals'}).click()
    await page.getByTestId('leave-confirm').click()
    await expect(page).toHaveURL(/\/ui\/peripherals$/)
    expect((await peripherals(request)).find(p => p.id === 'e2e_lamp')?.display_name).toBe('')
})

test('follows changes made elsewhere while open', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp', {display_name: 'Lamp'})
    await page.goto('/ui/peripherals/e2e_lamp')
    await expect(page.getByTestId('peripheral-title')).toHaveText('Lamp')

    await request.patch('/api/peripherals/e2e_lamp', {data: {driver: DRIVER, display_name: 'Lamp 2'}})
    await expect(page.getByTestId('peripheral-title')).toHaveText('Lamp 2')
    await expect(field(page, 'display-name')).toHaveValue('Lamp 2')

    await request.delete('/api/peripherals/e2e_lamp')
    await expect(page).toHaveURL(/\/ui\/peripherals$/)
    await expect(toast(page, 'Peripheral Lamp 2 has been removed.')).toBeVisible()
})

test('lists the ports of a peripheral, following its changes, and links them', async ({page, request}) => {
    await addPeripheral(request, 'e2e_multi', {display_name: 'Multi', params: {port_ids: ['a', 'b', 'c']}})
    await page.goto('/ui/peripherals/e2e_multi')
    await expect(page.getByTestId('peripheral-port-count')).toHaveText('3 ports')
    await page.getByTestId('peripheral-show-ports').click()
    await expect(page).toHaveURL(/\/ui\/peripherals\/e2e_multi\/ports$/)
    await expect(page.locator('[data-port]')).toHaveCount(3)
    await expect(page.getByTestId('sort-peripheral')).toHaveCount(0)

    await page.getByTestId('port-search').fill('multi.b')
    await expect(page.locator('[data-port]')).toHaveCount(1)
    await page.locator('[data-port="e2e_multi.b"]').click()
    await expect(page).toHaveURL(/\/ui\/ports\/[^/]+\/e2e_multi\.b$/)
    await page.goBack()
    await expect(page.getByTestId('port-search')).toHaveValue('multi.b')
    await page.getByTestId('port-search').fill('')

    const data = {driver: DRIVER, params: {port_ids: ['a']}}
    const response = await request.patch('/api/peripherals/e2e_multi', {data})
    expect(response.ok()).toBe(true)
    await expect(page.locator('[data-port]')).toHaveCount(1)

    await page.getByTestId('peripheral-title').click()
    await expect(page).toHaveURL(/\/ui\/peripherals\/e2e_multi$/)
    await expect(page.getByTestId('peripheral-port-count')).toHaveText('1 port')
})

test('says when a peripheral has no ports, and leaves its ports page when it goes away', async ({page, request}) => {
    await addPeripheral(request, 'e2e_none')
    await page.goto('/ui/peripherals/e2e_none')
    await expect(page.getByTestId('peripheral-port-count')).toHaveText('This peripheral has no ports.')
    await expect(page.getByTestId('peripheral-show-ports')).toHaveCount(0)

    await addPeripheral(request, 'e2e_gone', {params: {port_ids: ['a']}})
    await page.goto('/ui/peripherals/e2e_gone/ports')
    await expect(page.locator('[data-port="e2e_gone.a"]')).toBeVisible()
    await request.delete('/api/peripherals/e2e_gone')
    await expect(page).toHaveURL(/\/ui\/peripherals$/)
})

test('describes the available drivers, even when a peripheral is named like that call', async ({request}) => {
    await addPeripheral(request, 'drivers')

    const drivers = await (await request.get('/api/peripherals/drivers')).json()
    expect(drivers).toContainEqual(expect.objectContaining({driver: DRIVER, params: expect.objectContaining({
        type: 'object', properties: expect.objectContaining({password: {type: 'string', sensitive: true, default: ''}})
    })}))

    const data = {driver: DRIVER, params: {dummy: 'y'}}
    expect((await request.patch('/api/peripherals/drivers', {data})).ok()).toBe(true)
    expect((await request.delete('/api/peripherals/drivers')).ok()).toBe(true)
    expect((await peripherals(request)).map(p => p.id)).not.toContain('drivers')
})
