import {readFile} from 'node:fs/promises'

import type {APIRequestContext, Page, Route} from '@playwright/test'

import type {Slave} from './fixtures'
import {expect, test} from './fixtures'
import {addSlave, chooseMenuAction, confirmTyped, prepareSlave, removeSlaves, SLAVE_NAME, slaveDevices} from './setup'

// Routes cannot see requests that a service worker handles.
test.use({serviceWorkers: 'block'})

const tool = (page: Page, name: string) => page.getByTestId(`tool-${name}`)
const today = () => new Date().toLocaleDateString('sv')

async function mainName(request: APIRequestContext): Promise<string> {
    return ((await (await request.get('/api/device')).json()) as {name: string}).name
}

async function slaveAttrs(request: APIRequestContext, slave: Slave): Promise<Record<string, unknown>> {
    return (await request.get(`${slave.api}/device`)).json()
}

async function openSlave(page: Page): Promise<void> {
    await page.goto(`/ui/devices/${SLAVE_NAME}`)
    await expect(page.getByTestId('device-form')).toBeVisible()
}

async function openSettings(page: Page): Promise<void> {
    await page.goto('/ui/settings')
    await expect(page.getByTestId('main-device-form')).toBeVisible()
}

/** Download a backup of the open device with the given endpoints turned off, and return the file. */
async function downloadBackup(
    page: Page, skip: string[] = []
): Promise<{name: string, content: Record<string, unknown>}> {
    await chooseMenuAction(page, 'tool-backup')
    await expect(page.getByTestId('endpoint-device')).toBeVisible()
    for (const endpoint of skip) {
        await page.getByTestId(`endpoint-${endpoint}`).getByRole('switch').uncheck()
    }
    const download = page.waitForEvent('download')
    await page.getByTestId('backup-create').click()
    const file = await download
    const content = JSON.parse(await readFile((await file.path())!, 'utf8'))

    return {name: file.suggestedFilename(), content}
}

async function chooseFile(page: Page, content: unknown): Promise<void> {
    await page.getByTestId('restore-file').setInputFiles({
        name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content))
    })
}

test.beforeEach(async ({request, slave}) => {
    await prepareSlave(request, slave)
    await removeSlaves(request)
})

test.afterEach(async ({page, request, slave}) => {
    await page.unrouteAll({behavior: 'ignoreErrors'})
    await removeSlaves(request)
    await request.fetch(`${slave.api}/device`, {method: 'PATCH', data: {display_name: 'E2E Slave'}})
})

test('shows the tools of both forms, without firmware when unsupported', async ({page, request, slave}) => {
    await openSettings(page)
    await page.getByTestId('page-menu').click()
    for (const name of ['reboot', 'backup', 'restore', 'factory-reset']) {
        await expect(tool(page, name)).toBeEnabled()
    }
    await expect(tool(page, 'firmware')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByTestId('device-ports').click()
    await expect(page).toHaveURL(new RegExp(`/ui/ports/${await mainName(request)}$`))

    await addSlave(request, slave)
    await openSlave(page)
    await page.getByTestId('page-menu').click()
    await expect(tool(page, 'reboot')).toBeEnabled()
    await expect(page.getByTestId('device-remove')).toBeEnabled()
    await expect(tool(page, 'firmware')).toHaveCount(0)
    await expect(page.getByTestId('device-ports')).toBeVisible()
})

test('backs up a slave device through the master into a file', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openSlave(page)
    const {name, content} = await downloadBackup(page)

    expect(name).toBe(`backup-${SLAVE_NAME}-${today()}.json`)
    expect(Object.keys(content)).toEqual(expect.arrayContaining(['device', 'ports', 'peripherals']))
    expect(content.device).toMatchObject({name: SLAVE_NAME, display_name: 'E2E Slave'})
    expect(Object.keys(content.device as object).filter(k => /^(wifi|ip)_/.test(k))).toEqual([])
    await expect(page.getByTestId('endpoint-device')).toHaveAttribute('data-status', 'done')
})

test('backs up the secrets of peripherals, which are hidden elsewhere', async ({page, request, slave}) => {
    const driver = 'e2e_peripherals.E2EPeripheral'
    const secret = {driver, name: 'secret', params: {password: 'the-secret'}}
    await request.post(`${slave.api}/peripherals`, {data: secret})
    try {
        await addSlave(request, slave)
        const shown = await (await request.get(`/api/devices/${SLAVE_NAME}/forward/peripherals`)).json()
        expect(shown).toContainEqual(expect.objectContaining({name: 'secret', params: {password: 'set'}}))

        await openSlave(page)
        const {content} = await downloadBackup(page)
        expect(content.peripherals).toContainEqual(expect.objectContaining(secret))
    }
    finally {
        await request.delete(`${slave.api}/peripherals/secret`)
    }
})

test('leaves out what is not chosen for the backup', async ({page}) => {
    await openSettings(page)
    const {name, content} = await downloadBackup(page, ['ports', 'peripherals'])

    expect(name).toMatch(/^backup-.+\.json$/)
    expect(content.device).toBeDefined()
    expect(content.ports).toBeUndefined()
    expect(content.peripherals).toBeUndefined()
})

test('restores a backup on a slave device and shows each part done', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openSlave(page)
    const {content} = await downloadBackup(page, ['ports'])
    await page.getByTestId('backup-close').click()

    await request.fetch(`${slave.api}/device`, {method: 'PATCH', data: {display_name: 'Changed'}})
    await chooseMenuAction(page, 'tool-restore')
    await chooseFile(page, content)
    await expect(page.getByTestId('endpoint-device')).toBeVisible()
    await expect(page.getByTestId('endpoint-ports')).toHaveCount(0)
    // Restoring the system configuration would rewrite the slave's config file in the repository.
    await page.getByTestId('endpoint-system').getByRole('switch').uncheck()
    await page.getByTestId('restore-reboot').click()
    await page.getByTestId('restore-start').click()

    await expect(page.getByText('Configuration has been restored.').first()).toBeVisible()
    await expect(page.getByTestId('restore-dialog')).toBeHidden()
    expect((await slaveAttrs(request, slave)).display_name).toBe('E2E Slave')
})

test('refuses a file that is not a backup', async ({page}) => {
    await openSettings(page)
    await chooseMenuAction(page, 'tool-restore')
    await chooseFile(page, {nothing: 'useful'})
    await expect(page.getByText('Please supply a valid backup file!')).toBeVisible()
    await expect(page.getByTestId('restore-start')).toBeDisabled()

    await chooseFile(page, {device: {name: 'x'}})
    await expect(page.getByText('Please supply a valid backup file!')).toBeHidden()
    await expect(page.getByTestId('restore-start')).toBeEnabled()
})

test('marks what failed and skips the rest when a restore is refused', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openSlave(page)
    await chooseMenuAction(page, 'tool-restore')
    await chooseFile(page, {device: {name: 'bad name!'}, ports: []})
    await page.getByTestId('restore-reboot').click()
    await page.getByTestId('restore-start').click()

    await expect(page.getByTestId('endpoint-device')).toHaveAttribute('data-status', 'failed')
    await expect(page.getByTestId('endpoint-ports')).toHaveAttribute('data-status', 'skipped')
    await expect(page.getByTestId('endpoint-ports')).toContainText('Restore has been skipped.')
    await expect(page.getByTestId('restore-dialog')).toBeVisible()
    expect((await slaveAttrs(request, slave)).name).toBe(SLAVE_NAME)
})

/** Fake a device that goes away and comes back: requests to the server fail for a while after `trigger`. */
async function fakeRestart(
    page: Page, request: APIRequestContext, resetUrl: string, bodies: unknown[], down = 2500
): Promise<void> {
    let blocked = false
    await page.route(resetUrl, (route: Route) => {
        bodies.push(route.request().postDataJSON())
        blocked = true
        // Wakes the pending listen request; the next ones are refused until the device is "back".
        setTimeout(() => request.patch('/api/device', {data: {display_name: 'wake'}}), 100)
        setTimeout(() => {
            blocked = false
        }, down)
        return route.fulfill({status: 204})
    })
    await page.route(/\/api\/listen/, (route: Route) => blocked ? route.abort() : route.continue())
}

test('reboots the main device after asking, and waits for it to drop and return', async ({page, request}) => {
    const original = (await (await request.get('/api/device')).json()) as {display_name: string}
    const bodies: unknown[] = []
    await fakeRestart(page, request, '**/api/reset', bodies)
    await openSettings(page)
    await chooseMenuAction(page, 'tool-reboot')
    await expect(page.getByTestId('confirm-title')).toHaveText(/^Reboot device .+\?$/)
    await page.getByTestId('confirm-yes').click()

    await expect(page.getByTestId('device-progress')).toHaveText(/Waiting for the device to reconnect/)
    await expect(page.getByText('Device has been rebooted.').first()).toBeVisible({timeout: 15000})
    await expect(page.getByTestId('device-progress')).toHaveCount(0)
    await expect(page.getByTestId('tools-error')).toHaveCount(0)
    expect(bodies).toEqual([{}])
    await request.patch('/api/device', {data: {display_name: original.display_name}})
})

test('does not reboot when the question is declined', async ({page}) => {
    const bodies: unknown[] = []
    await page.route('**/api/reset', (route) => {
        bodies.push(route.request().postDataJSON())
        return route.fulfill({status: 204})
    })
    await openSettings(page)
    await chooseMenuAction(page, 'tool-reboot')
    await page.getByTestId('confirm-cancel').click()
    await expect(page.getByTestId('confirm-yes')).toBeHidden()
    await expect(page.getByTestId('device-progress')).toHaveCount(0)
    expect(bodies).toEqual([])
})

test('resets the main device to factory defaults after a warning, until it disconnects', async ({page, request}) => {
    const original = (await (await request.get('/api/device')).json()) as {display_name: string}
    const bodies: unknown[] = []
    await fakeRestart(page, request, '**/api/reset', bodies)
    await openSettings(page)
    await chooseMenuAction(page, 'tool-factory-reset')
    await expect(page.getByTestId('confirm-title')).toHaveText(/^Reset device .+\?$/)
    await confirmTyped(page)

    await expect(page.getByText('Device has been reset.').first()).toBeVisible({timeout: 15000})
    expect(bodies).toEqual([{factory: true}])
    await request.patch('/api/device', {data: {display_name: original.display_name}})
})

test('reports a device that never disconnects after a factory reset', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await page.clock.install()
    await page.route(`**/api/devices/${SLAVE_NAME}/forward/reset`, route => route.fulfill({status: 204}))
    await openSlave(page)
    await chooseMenuAction(page, 'tool-factory-reset')
    await confirmTyped(page)
    await expect(page.getByTestId('device-progress')).toHaveText(/Waiting for the device to disconnect/)
    await page.clock.fastForward(21000)
    await expect(page.getByTestId('tools-error')).toHaveText('Timeout waiting for device to disconnect.')
    await expect(page.getByTestId('device-progress')).toHaveCount(0)
})

test('reboots a slave device through the master and waits until it is back', async ({page, request, slave}) => {
    await addSlave(request, slave)
    const {poll_interval, listen_enabled} = (await slaveDevices(request))[0]!
    const settings = {poll_interval, listen_enabled}
    const bodies: unknown[] = []
    await page.route(`**/api/devices/${SLAVE_NAME}/forward/reset`, (route) => {
        bodies.push(route.request().postDataJSON())
        // The master notices the slave is gone and later that it is back.
        setTimeout(async () => {
            const url = `/api/devices/${SLAVE_NAME}`
            await request.patch(url, {data: {...settings, enabled: false}})
            await new Promise(resolve => setTimeout(resolve, 1500))
            await request.patch(url, {data: {...settings, enabled: true}})
        }, 300)
        return route.fulfill({status: 204})
    })
    await openSlave(page)
    await chooseMenuAction(page, 'tool-reboot')
    await page.getByTestId('confirm-yes').click()
    await expect(page.getByTestId('device-progress')).toHaveText(/Waiting for the device to reconnect/)
    await expect(page.getByText('Device has been rebooted.').first()).toBeVisible({timeout: 30000})
    expect(bodies).toEqual([{}])
})

// The test servers have no firmware driver, so the device is faked to have one.
async function fakeFirmware(page: Page, statuses: Record<string, unknown>[], patches: unknown[]): Promise<void> {
    const fakeFlags = (attrs: Record<string, unknown>) => ({
        ...attrs, flags: [...(attrs.flags as string[]), 'firmware']
    })
    await page.route('**/api/device', async (route) => {
        const response = await route.fetch()
        await route.fulfill({response, json: fakeFlags(await response.json())})
    })
    await page.route(/\/api\/listen/, async (route) => {
        const response = await route.fetch()
        const events: {type: string, params: Record<string, unknown>}[] = await response.json()
        await route.fulfill({
            response, json: events.map(e => e.type === 'device-update' ? {...e, params: fakeFlags(e.params)} : e)
        })
    })
    await page.route('**/api/firmware', (route) => {
        if (route.request().method() === 'PATCH') {
            patches.push(route.request().postDataJSON())
            return route.fulfill({status: 204})
        }
        const next = statuses.length > 1 ? statuses.shift() : statuses[0]
        return route.fulfill({json: next})
    })
}

test('updates the firmware of the main device, polling until done and reloading the page', async ({page}) => {
    const patches: unknown[] = []
    const info = {version: '1.0', latest_version: '2.0', latest_date: '2024-05-01', latest_url: 'http://x/fw'}
    await fakeFirmware(page, [
        {...info, status: 'idle'}, {...info, status: 'downloading'}, {...info, status: 'flashing'},
        {...info, status: 'idle', version: '2.0'}
    ], patches)
    await openSettings(page)
    await chooseMenuAction(page, 'tool-firmware')

    await expect(page.getByTestId('firmware-current')).toHaveText('1.0')
    await expect(page.getByTestId('firmware-latest')).toHaveText('2.0')
    await expect(page.getByTestId('firmware-date')).toHaveText('2024-05-01')
    await expect(page.getByTestId('firmware-status')).toHaveAttribute('data-status', 'updatable')
    await page.getByTestId('firmware-update').click()
    await expect(page.getByTestId('firmware-status')).toHaveAttribute('data-status', 'downloading')
    await expect(page.getByTestId('firmware-close')).toBeDisabled()
    await expect(page.getByTestId('firmware-status')).toHaveAttribute('data-status', 'uptodate', {timeout: 15000})
    await expect(page.getByText('Firmware has been updated.').first()).toBeVisible()
    expect(patches).toEqual([{version: '2.0'}])

    const reloaded = page.waitForEvent('load')
    await page.getByTestId('firmware-close').click()
    await reloaded
    await expect(page.getByTestId('main-device-form')).toBeVisible()
})

test('updates to a chosen version or URL in advanced mode, but not both', async ({page}) => {
    const patches: unknown[] = []
    const info = {version: '2.0', latest_version: '2.0', latest_url: 'http://x/fw', status: 'idle'}
    await fakeFirmware(page, [info], patches)
    await openSettings(page)
    await chooseMenuAction(page, 'tool-firmware')
    await expect(page.getByTestId('firmware-status')).toHaveAttribute('data-status', 'uptodate')
    await expect(page.getByTestId('firmware-update')).toBeDisabled()

    await page.getByTestId('firmware-advanced').click()
    // The URL of the latest firmware is filled in from the start.
    await expect(page.getByTestId('firmware-url')).toHaveValue('http://x/fw')
    await page.getByTestId('firmware-version').fill('1.5')
    await expect(page.getByText('Version and URL cannot be both given!')).toBeVisible()
    await expect(page.getByTestId('firmware-update')).toBeDisabled()
    await page.getByTestId('firmware-url').fill('')
    await expect(page.getByTestId('firmware-update')).toBeEnabled()
    await page.getByTestId('firmware-update').click()
    await expect.poll(() => patches).toEqual([{version: '1.5'}])
})

test('shows what went wrong with a firmware update and lets it be tried again', async ({page}) => {
    const info = {version: '1.0', latest_version: '2.0'}
    await fakeFirmware(page, [{...info, status: 'error'}], [])
    await openSettings(page)
    await chooseMenuAction(page, 'tool-firmware')
    await expect(page.getByTestId('firmware-status')).toHaveAttribute('data-status', 'error')
    await expect(page.getByTestId('firmware-update')).toBeEnabled()
})
