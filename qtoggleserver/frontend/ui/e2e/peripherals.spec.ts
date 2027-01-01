import type {APIRequestContext, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {chooseMenuAction} from './setup'

const DRIVER = 'e2e_peripherals.E2EPeripheral'
const METER = 'e2e_peripherals.E2EMeter'

interface PeripheralInfo {
    id: string
    name: string | null
    display_name: string
    driver: string
    params: Record<string, unknown>
    force_enabled: boolean | null
    enabled: boolean
    online: boolean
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
        await request.delete(`/api/peripherals/${peripheral.id}`)
    }
}

const row = (page: Page, id: string) => page.locator(`[data-peripheral="${id}"]`)
const field = (page: Page, name: string) => page.getByTestId(`peripheral-${name}`)
/** The input of a param. */
const param = (page: Page, name: string) => page.getByTestId(`attr-${name}`).locator('input, textarea').first()
const toast = (page: Page, text: string) => page.getByText(text).first()

async function pickDriver(page: Page, prefix: string, name: string): Promise<void> {
    await page.getByTestId(`${prefix}-driver`).click()
    await page.getByRole('option', {name}).click()
}

async function pickCustom(page: Page, prefix: string, path: string): Promise<void> {
    await pickDriver(page, prefix, 'Custom')
    await page.getByTestId(`${prefix}-driver-path`).fill(path)
}

test.beforeEach(async ({request}) => {
    await removeAll(request)
})

test.afterEach(async ({request}) => {
    await removeAll(request)
})

test('lists peripherals, also as they are added, with their status', async ({page, request}) => {
    await addPeripheral(request, 'e2e_fan', {display_name: 'Fan'})
    await page.goto('/ui/peripherals')
    await expect(row(page, 'e2e_fan')).toContainText('Fan')
    await expect(row(page, 'e2e_fan')).toContainText('E2EPeripheral')
    await expect(row(page, 'e2e_fan').locator('[data-status="online"]')).toBeVisible()

    await addPeripheral(request, 'e2e_lamp', {display_name: 'Lamp', force_enabled: false})
    await expect(row(page, 'e2e_lamp')).toContainText('Lamp')
    await expect(row(page, 'e2e_lamp').locator('[data-status="disabled"]')).toBeVisible()
    await expect(toast(page, 'Peripheral Lamp has been added.')).toBeVisible()
})

test('shows peripherals as cards or as a list, and remembers which', async ({page, request}) => {
    await addPeripheral(request, 'e2e_a', {display_name: 'Attic Fan'})
    await addPeripheral(request, 'e2e_b', {display_name: 'Boiler', force_enabled: false})
    await page.goto('/ui/peripherals')
    await expect(page.getByTestId('peripheral-cards')).toBeVisible()

    await page.getByTestId('view-button').click()
    await expect(page.getByTestId('peripheral-table')).toBeVisible()
    await expect(row(page, 'e2e_a')).toContainText('Attic Fan')
    await expect(row(page, 'e2e_a').locator('[data-cell="ports"]')).toHaveText('0 ports')
    await expect(row(page, 'e2e_b').locator('[data-cell="ports"]')).toHaveText('')
    const order = () => page.locator('[data-peripheral]').evaluateAll(
        rows => rows.map(r => r.getAttribute('data-peripheral'))
    )
    await expect.poll(order).toEqual(['e2e_a', 'e2e_b'])
    await page.getByTestId('sort-label').click()
    await expect.poll(order).toEqual(['e2e_b', 'e2e_a'])

    await page.reload()
    await expect(page.getByTestId('peripheral-table')).toBeVisible()
    await page.setViewportSize({width: 390, height: 844})
    await expect(page.getByTestId('peripheral-cards')).toBeVisible()
    await expect(page.getByTestId('view-button')).toHaveCount(0)
    await page.setViewportSize({width: 1280, height: 800})

    await row(page, 'e2e_a').locator('[data-cell="driver"]').click()
    await expect(page).toHaveURL(/\/peripherals\/e2e_a$/)
    await page.goBack()
    await page.getByTestId('view-button').click()
    await expect(page.getByTestId('peripheral-cards')).toBeVisible()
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

    await search.fill('e2e_fan')
    await expect(row(page, 'e2e_fan')).toBeVisible()
    await expect(row(page, 'e2e_lamp')).toBeHidden()

    await search.fill('e2e_peripherals')
    await expect(row(page, 'e2e_fan')).toBeVisible()
    await expect(row(page, 'e2e_lamp')).toBeVisible()

    await addPeripheral(request, 'e2e_meter', {driver: METER, params: {host: 'h', ports: {}}})
    await search.fill('e2e meter')
    await expect(row(page, 'e2e_meter').locator('[data-cell="driver"]')).toHaveText('E2E Meter')
    await expect(row(page, 'e2e_fan')).toBeHidden()

    await search.fill('nothing like this')
    await expect(page.getByText('No peripherals match.')).toBeVisible()
})

test('adds a peripheral on a page of its own and goes back to the list', async ({page, request}) => {
    await page.goto('/ui/peripherals')
    await page.getByTestId('add-peripheral').click()
    await expect(page).toHaveURL(/\/ui\/peripherals\/add\/new$/)
    await page.getByTestId('add-peripheral-name').fill('e2e_new')
    await page.getByTestId('add-peripheral-display-name').fill('New one')
    await pickDriver(page, 'add-peripheral', 'E2E Meter')
    await expect(page.getByTestId('add-peripheral-form')).toContainText('Reads a meter that does not exist.')
    await expect(page.getByTestId('form-section-title')).toHaveText(['General', 'Driver', 'Connection', 'Ports'])
    await expect(param(page, 'tcp_port')).toHaveAttribute('placeholder', 'Default (502)')

    await param(page, 'host').fill('meter.local')
    await param(page, 'password').fill('secret')
    await param(page, 'body').fill('{"a": [1]}')
    await page.getByTestId('attr-ports-add').click()
    const dialog = page.getByTestId('entry-dialog')
    await dialog.getByTestId('entry-key').locator('input').fill('energy')
    await dialog.getByTestId('attr-reg').getByRole('combobox').click()
    await page.getByRole('option', {name: 'Register 2'}).click()
    await page.getByTestId('entry-done').click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId('attr-ports').getByTestId('nested-open')).toHaveText('energy')
    await page.getByTestId('add-peripheral-submit').click()

    await expect(page).toHaveURL(/\/ui\/peripherals$/)
    await expect(toast(page, 'Peripheral New one has been added.')).toBeVisible()
    await page.locator('[data-peripheral="e2e_new"]').click()
    await expect(page.getByTestId('peripheral-title')).toHaveText('New one')
    await expect(page.getByTestId('peripheral-port-count')).toHaveText('1 port')
    const added = (await (await request.get('/api/peripherals?secrets=true')).json() as PeripheralInfo[])
        .find(p => p.id === 'e2e_new')
    expect(added).toMatchObject({name: 'e2e_new', display_name: 'New one', driver: METER})
    expect(added?.params).toEqual({
        host: 'meter.local', password: 'secret', body: {a: [1]}, ports: {energy: {reg: 'r2'}}
    })
})

test('shows what is missing only after trying to add', async ({page, request}) => {
    await page.goto('/ui/peripherals/add/new')
    const form = page.getByTestId('add-peripheral-form')
    await page.getByTestId('add-peripheral-submit').click()
    await expect(form).toContainText('This field is required.')

    await page.reload()
    await pickDriver(page, 'add-peripheral', 'E2E Meter')
    await expect(form).not.toContainText('This field is required.')
    await param(page, 'tcp_port').fill('70000')
    await param(page, 'tcp_port').press('Tab')
    await expect(page.getByTestId('attr-tcp_port')).toContainText('Value must be at most 65535.')
    await param(page, 'body').fill('{"a": ')
    await expect(page.getByTestId('attr-body')).toContainText('Enter valid JSON.')

    await page.getByTestId('add-peripheral-submit').click()
    await expect(page.getByTestId('attr-host')).toContainText('This field is required.')
    expect(await peripherals(request)).toHaveLength(0)
})

test('keeps the params that another driver takes too, and brings back the others', async ({page}) => {
    await page.goto('/ui/peripherals/add/new')
    await pickDriver(page, 'add-peripheral', 'E2E Meter')
    await param(page, 'host').fill('h')
    await param(page, 'dummy').fill('kept')
    await pickDriver(page, 'add-peripheral', 'E2EPeripheral')
    await expect(param(page, 'dummy')).toHaveValue('kept')
    await expect(page.getByTestId('attr-host')).toHaveCount(0)
    await pickDriver(page, 'add-peripheral', 'E2E Meter')
    await expect(param(page, 'host')).toHaveValue('h')

    await pickDriver(page, 'add-peripheral', 'Custom')
    await expect(page.getByTestId('add-peripheral-params')).toHaveValue(/"host": "h"/)
})

test('adds a peripheral without a name or parameters', async ({page, request}) => {
    await page.goto('/ui/peripherals/add/new')
    await pickDriver(page, 'add-peripheral', 'E2EPeripheral')
    await page.getByTestId('add-peripheral-submit').click()

    await expect(page).toHaveURL(/\/ui\/peripherals$/)
    const added = (await peripherals(request))[0]
    expect(added).toMatchObject({name: null, params: {}})
    expect(added!.id).toMatch(/^peripheral_[0-9a-f]{8}$/)
})

test('takes a custom driver with JSON params', async ({page, request}) => {
    await page.goto('/ui/peripherals/add/new')
    const form = page.getByTestId('add-peripheral-form')
    const submit = page.getByTestId('add-peripheral-submit')
    const params = page.getByTestId('add-peripheral-params')
    await pickCustom(page, 'add-peripheral', 'no.such.Driver')
    await params.fill('{"dummy": ')
    await expect(form).toContainText('Enter valid JSON.')
    await params.fill('[1, 2]')
    await expect(form).toContainText('Enter a JSON object')
    await submit.click()
    await expect(page).toHaveURL(/\/add\/new$/)
    await params.fill('{"dummy": "x"}')
    await submit.click()
    await expect(page.getByTestId('add-peripheral-error')).toHaveText('Requested driver does not exist.')

    await page.getByTestId('add-peripheral-driver-path').fill(DRIVER)
    await submit.click()
    await expect(page).toHaveURL(/\/ui\/peripherals$/)
    // The driver is a known one, so its page has fields.
    await page.locator('[data-peripheral]').click()
    await expect(param(page, 'dummy')).toHaveValue('x')
    expect((await peripherals(request))[0]).toMatchObject({driver: DRIVER, params: {dummy: 'x'}})
})

test('describes every driver in the list, if only by its path', async ({page}) => {
    await page.goto('/ui/peripherals/add/new')
    await page.getByTestId('add-peripheral-driver').click()
    const options = page.getByRole('option')
    await expect(options.filter({hasText: 'E2E Meter'})).toContainText('Reads a meter that does not exist.')
    await expect(options.filter({hasText: 'E2EPeripheral'})).toContainText(DRIVER)
    await expect(options.filter({hasText: 'NoSuchDriver'})).toContainText('e2e_peripherals.NoSuchDriver')
})

test('tells why a driver could not be loaded', async ({page}) => {
    await page.goto('/ui/peripherals/add/new')
    await pickDriver(page, 'add-peripheral', 'NoSuchDriver')
    await expect(page.getByTestId('add-peripheral-driver-error')).toContainText('This driver could not be loaded')
    await expect(page.getByTestId('add-peripheral-params')).toBeVisible()
})

test('refuses bad and used names', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp')
    await page.goto('/ui/peripherals/add/new')
    const form = page.getByTestId('add-peripheral-form')
    const submit = page.getByTestId('add-peripheral-submit')
    await pickDriver(page, 'add-peripheral', 'E2EPeripheral')
    await page.getByTestId('add-peripheral-name').fill('bad name')
    await expect(form).toContainText('Only letters, digits, hyphens, underscores and dots are permitted.')
    await submit.click()
    await expect(page).toHaveURL(/\/add\/new$/)

    await page.getByTestId('add-peripheral-name').fill('e2e_lamp')
    await submit.click()
    await expect(page.getByTestId('add-peripheral-error'))
        .toHaveText('The peripheral already exists, or its name is already in use.')
    expect(await peripherals(request)).toHaveLength(1)
})

test('asks before leaving a peripheral that was not added', async ({page}) => {
    await page.goto('/ui/peripherals/add/new')
    await page.getByTestId('add-peripheral-name').fill('e2e_new')
    await page.getByTestId('add-peripheral-cancel').click()
    await page.getByTestId('leave-confirm').click()
    await expect(page).toHaveURL(/\/ui\/peripherals$/)
})

test('edits everything as JSON, in step with the form', async ({page, request}) => {
    const params = {host: 'h', password: 'old', ports: {a: {reg: 'r1'}}}
    await addPeripheral(request, 'e2e_lamp', {driver: METER, display_name: 'Lamp', params})
    await page.goto('/ui/peripherals/e2e_lamp')
    const view = (name: string) => field(page, 'view').getByRole('tab', {name}).click()
    const json = field(page, 'json')
    const shown = async () => JSON.parse(await json.inputValue())

    // What the form changes shows in the JSON, and the other way around
    await param(page, 'host').fill('g')
    await view('JSON')
    expect(await shown()).toEqual({
        name: 'e2e_lamp', display_name: 'Lamp', driver: METER, force_enabled: null, profile_id: null,
        params: {host: 'g', password: 'set', ports: {a: {reg: 'r1'}}}
    })
    const changed = {...await shown(), display_name: 'Big Lamp', params: {...params, password: 'set', tcp_port: 99}}
    await json.fill(JSON.stringify(changed))
    await view('Form')
    await expect(field(page, 'display-name')).toHaveValue('Big Lamp')
    await expect(param(page, 'tcp_port')).toHaveValue('99')
    await expect(param(page, 'host')).toHaveValue('h')

    // Errors come with their place, and keep the changes from being applied
    await view('JSON')
    await json.fill(JSON.stringify({...changed, params: {...params, tcp_port: 'x'}}))
    await expect(field(page, 'problems')).toHaveText('params.tcp_port: This must be a number.')
    await field(page, 'apply').click()
    expect((await peripherals(request)).find(p => p.id === 'e2e_lamp')?.display_name).toBe('Lamp')
    await json.fill(JSON.stringify({...changed, params: {...params, host: ''}}))
    await expect(field(page, 'problems')).toHaveText('params.host: This field is required.')
    await json.fill(JSON.stringify(changed))
    await json.fill('{\n  "name": "x"\n  "driver": "y"\n}')
    await expect(field(page, 'problems')).toHaveText('Line 3: This is not valid JSON.')

    // Going back to the form with errors needs a confirmation, and shows the last good values
    await view('Form')
    await page.getByTestId('confirm-cancel').click()
    await expect(json).toBeVisible()
    await view('Form')
    await page.getByTestId('confirm-yes').click()
    await expect(param(page, 'tcp_port')).toHaveValue('99')

    // Applying and discarding stay in the JSON view
    await view('JSON')
    await field(page, 'apply').click()
    await expect(field(page, 'apply')).toBeHidden()
    expect(await shown()).toEqual(changed)
    await json.fill('{}')
    await field(page, 'discard').click()
    expect(await shown()).toEqual(changed)
    const saved = (await (await request.get('/api/peripherals?secrets=true')).json() as PeripheralInfo[])
        .find(p => p.id === 'e2e_lamp')
    expect(saved).toMatchObject({display_name: 'Big Lamp', params: {...params, tcp_port: 99}})
})

test('leaves the JSON text alone when the server has nothing new', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp', {display_name: 'Lamp'})
    await page.goto('/ui/peripherals/e2e_lamp')
    await field(page, 'view').getByRole('tab', {name: 'JSON'}).click()
    const text = `${await field(page, 'json').inputValue()}\n\n`
    await field(page, 'json').fill(text)
    // The server announces a change even when all stays the same
    const announced = page.waitForResponse(async response => (
        response.url().includes('/listen') && (await response.text()).includes('peripheral-update')
    ))
    await request.patch('/api/peripherals/e2e_lamp', {data: {driver: DRIVER, display_name: 'Lamp'}})
    await announced
    await page.waitForTimeout(300)
    await expect(field(page, 'json')).toHaveValue(text)
})

test('asks for the password when a peripheral is copied as JSON', async ({page, request}) => {
    await addPeripheral(request, 'e2e_meter', {driver: METER, params: {host: 'h', password: 'secret', ports: {}}})
    await page.goto('/ui/peripherals/e2e_meter')
    await field(page, 'view').getByRole('tab', {name: 'JSON'}).click()
    const copy = (await field(page, 'json').inputValue()).replace('e2e_meter', 'e2e_copy')

    await page.goto('/ui/peripherals/add/new')
    await page.getByTestId('add-peripheral-view').getByRole('tab', {name: 'JSON'}).click()
    const json = page.getByTestId('add-peripheral-json')
    await json.fill(copy)
    await expect(page.getByTestId('add-peripheral-problems')).toHaveText(/^params\.password: This only tells/)
    await json.fill(copy.replace('"set"', '"mine"'))
    await page.getByTestId('add-peripheral-submit').click()
    await expect(page).toHaveURL(/\/ui\/peripherals$/)

    const saved = await (await request.get('/api/peripherals?secrets=true')).json() as PeripheralInfo[]
    expect(saved.map(p => p.params.password).sort()).toEqual(['mine', 'secret'])
})

test('adds a peripheral from JSON', async ({page, request}) => {
    await page.goto('/ui/peripherals/add/new')
    await page.getByTestId('add-peripheral-view').getByRole('tab', {name: 'JSON'}).click()
    await expect(page.getByTestId('add-peripheral-problems')).toHaveCount(0)
    await page.getByTestId('add-peripheral-submit').click()
    await expect(page.getByTestId('add-peripheral-problems')).toHaveText('driver: This field is required.')
    await page.getByTestId('add-peripheral-json').fill(JSON.stringify({name: 'e2e_new', driver: DRIVER}))
    await page.getByTestId('add-peripheral-submit').click()
    await expect(page).toHaveURL(/\/ui\/peripherals$/)
    expect((await peripherals(request)).find(p => p.id === 'e2e_new')).toMatchObject({driver: DRIVER, params: {}})
})

test('keeps an untouched password, and takes a new one', async ({page, request}) => {
    const secret = async () => (await (await request.get('/api/peripherals?secrets=true')).json() as PeripheralInfo[])
        .find(p => p.id === 'e2e_lamp')?.params
    await addPeripheral(request, 'e2e_lamp', {params: {password: 'old'}})
    await page.goto('/ui/peripherals/e2e_lamp')
    await expect(param(page, 'password')).toHaveValue('*****')
    await param(page, 'dummy').fill('y')
    await field(page, 'apply').click()
    await expect(field(page, 'apply')).toBeHidden()
    expect(await secret()).toEqual({password: 'old', dummy: 'y'})

    await param(page, 'password').fill('new')
    await field(page, 'apply').click()
    await expect(field(page, 'apply')).toBeHidden()
    expect(await secret()).toEqual({password: 'new', dummy: 'y'})
})

test('edits a peripheral and applies the change', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp', {display_name: 'Lamp'})
    await page.goto('/ui/peripherals/e2e_lamp')
    await expect(field(page, 'id')).toHaveText('e2e_lamp')
    await expect(field(page, 'driver')).toContainText('E2EPeripheral')
    await expect(param(page, 'dummy')).toHaveValue('x')
    await expect(field(page, 'apply')).toBeHidden()

    await field(page, 'display-name').fill('Big lamp')
    await param(page, 'dummy').fill('y')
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

for (const subpage of ['', '/history']) {
    test(`keeps the page of a port open when its peripheral is renamed${subpage}`, async ({page, request}) => {
        await addPeripheral(request, 'e2e_lamp', {params: {port_ids: ['relay']}})
        const {name} = await (await request.get('/api/device')).json()
        await page.goto(`/ui/ports/${name}/e2e_lamp.relay${subpage}`)
        await expect(page.getByTestId('port-title')).toHaveText(/relay/)

        const data = {driver: DRIVER, name: 'e2e_lamp2', params: {port_ids: ['relay']}}
        expect((await request.patch('/api/peripherals/e2e_lamp', {data})).ok()).toBe(true)

        await expect(page).toHaveURL(new RegExp(`/e2e_lamp2\\.relay${subpage}$`))
        await expect(page.getByTestId('port-title')).toHaveText(/e2e_lamp2/)
        await expect(page.getByText('Page not found.')).toBeHidden()
    })
}

test('shows what the server refused when applying', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp')
    await page.goto('/ui/peripherals/e2e_lamp')
    await pickCustom(page, 'peripheral', 'no.such.Driver')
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

test('duplicates a peripheral as it is, with its secrets', async ({page, request}) => {
    await addPeripheral(request, 'e2e_lamp', {
        display_name: 'Lamp', force_enabled: false, params: {dummy: 'x', password: 'secret'}
    })
    await page.goto('/ui/peripherals/e2e_lamp')
    await chooseMenuAction(page, 'peripheral-duplicate')
    await expect(page).toHaveURL(/\/ui\/peripherals\/e2e_lamp\/duplicate$/)
    await page.getByTestId('add-peripheral-submit').click()
    await expect(page.getByTestId('add-peripheral-error')).toContainText('its name is already in use')

    await page.getByTestId('add-peripheral-name').fill('e2e_lamp2')
    await page.getByTestId('add-peripheral-submit').click()
    await expect(page).toHaveURL(/\/ui\/peripherals$/)
    const all = await (await request.get('/api/peripherals?secrets=true')).json()
    const same = {display_name: 'Lamp', force_enabled: false, params: {dummy: 'x', password: 'secret'}}
    expect(all).toMatchObject([{name: 'e2e_lamp', ...same}, {name: 'e2e_lamp2', ...same}])
})

test('tells which port of a copy clashes, and adds nothing until that is solved', async ({page, request}) => {
    const response = await request.post('/api/peripherals', {data: {driver: DRIVER, params: {port_ids: ['e2e_tap']}}})
    const {id} = await response.json()
    await page.goto(`/ui/peripherals/${id}/duplicate`)
    await page.getByTestId('add-peripheral-submit').click()
    await expect(page.getByTestId('add-peripheral-error')).toContainText('"e2e_tap" already exists')
    await expect(page.getByText(/has been (added|removed)/)).toHaveCount(0)
    expect(await peripherals(request)).toHaveLength(1)

    // Another param may be enough, so it needs no name
    await page.getByTestId('attr-port_ids').locator('input').fill('e2e_tap2')
    await page.getByTestId('add-peripheral-submit').click()
    await expect(page).toHaveURL(/\/ui\/peripherals$/)
    expect((await (await request.get('/api/peripherals')).json()).map((p: {ports: string[]}) => p.ports))
        .toEqual([['e2e_tap'], ['e2e_tap2']])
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

for (const [subpage, newSubpage] of [['', ''], ['/ports?group=e2e_multi.a', '/ports?group=e2e_multi2.a']]) {
    test(`follows a peripheral that is renamed elsewhere${subpage}`, async ({page, request}) => {
        const params = {port_ids: ['a.x', 'a.y', 'b.x', 'b.y']}
        await addPeripheral(request, 'e2e_multi', {params})
        await page.goto(`/ui/peripherals/e2e_multi${subpage}`)
        await expect(page.getByTestId('peripheral-title')).toHaveText('e2e_multi')

        const data = {driver: DRIVER, name: 'e2e_multi2', params}
        expect((await request.patch('/api/peripherals/e2e_multi', {data})).ok()).toBe(true)
        await expect(page.getByTestId('peripheral-title')).toHaveText('e2e_multi2')
        await expect(page).toHaveURL(url => url.href.endsWith(`/ui/peripherals/e2e_multi2${newSubpage}`))
        await expect(page.getByText('Page not found.')).toBeHidden()
    })
}

test('brings changes made elsewhere into a form that is being edited', async ({page, request}) => {
    const change = (data: object) => request.patch('/api/peripherals/e2e_lamp', {data: {driver: DRIVER, ...data}})
    await addPeripheral(request, 'e2e_lamp', {display_name: 'Lamp', params: {dummy: 'x'}})
    await page.goto('/ui/peripherals/e2e_lamp')
    await field(page, 'display-name').fill('My lamp')

    await change({params: {dummy: 'y'}})
    const dummy = page.getByTestId('attr-dummy').locator('input')
    await expect(dummy).toHaveValue('y')
    await expect(field(page, 'display-name')).toHaveValue('My lamp')
    await expect(field(page, 'conflict')).toHaveCount(0)

    // The JSON view gets them, too
    await field(page, 'view').getByRole('tab', {name: 'JSON'}).click()
    await change({params: {dummy: 'z'}})
    await expect(field(page, 'json')).toHaveValue(/"display_name": "My lamp"[^]*"dummy": "z"/)
    await field(page, 'view').getByRole('tab', {name: 'Form'}).click()

    await change({display_name: 'Their lamp'})
    await expect(field(page, 'conflict')).toBeVisible()
    await expect(field(page, 'display-name')).toHaveValue('My lamp')
    await field(page, 'apply').click()
    await expect(field(page, 'apply')).toBeHidden()
    await expect(field(page, 'conflict')).toHaveCount(0)
    const changed = (await peripherals(request)).find(p => p.id === 'e2e_lamp')
    expect(changed).toMatchObject({display_name: 'My lamp', params: {dummy: 'z'}})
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

test('shows a peripheral whose driver is missing, which can only be removed', async ({page, request}) => {
    await request.put('/api/peripherals', {data: [
        {driver: 'gone_addon.Gone', name: 'gone', display_name: 'Gone Box', params: {password: 'secret'}}
    ]})
    await page.goto('/ui/peripherals')
    await expect(row(page, 'gone')).toContainText('Not Available')
    await expect(row(page, 'gone').locator('[data-status]')).toHaveAttribute('data-status', 'unavailable')

    await row(page, 'gone').click()
    await expect(page.getByTestId('peripheral-unavailable')).toContainText('No module named \'gone_addon\'')
    await expect(field(page, 'driver')).toHaveCount(0)
    await expect(page.getByText('secret')).toHaveCount(0)
    await page.getByTestId('page-menu').click()
    await expect(page.getByTestId('peripheral-duplicate')).toHaveCount(0)
    await page.getByTestId('peripheral-remove').click()
    await page.getByTestId('confirm-yes').click()
    await expect(page.getByTestId('no-peripherals')).toBeVisible()
    expect(await peripherals(request)).toEqual([])
})
