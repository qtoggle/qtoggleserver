import type {APIRequestContext, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {
    addSlave, chooseMenuAction, prepareSlave, removeSlaves, SLAVE_NAME, SLAVE_PORT, slaveDevices
} from './setup'

const field = (page: Page, name: string) => page.getByTestId(`attr-${name}`)

async function slaveInfo(request: APIRequestContext): Promise<Record<string, unknown>> {
    return (await slaveDevices(request)).find(d => d.name === SLAVE_NAME) as unknown as Record<string, unknown>
}

async function prefs(request: APIRequestContext): Promise<Record<string, Record<string, unknown>>> {
    return (await request.get('/api/frontend/prefs')).json()
}

async function openForm(page: Page, name = SLAVE_NAME): Promise<void> {
    await page.goto(`/ui/devices/${name}`)
    await expect(page.getByTestId('device-form')).toBeVisible()
}

test.beforeEach(async ({request, slave}) => {
    await prepareSlave(request, slave)
    await removeSlaves(request)
})

test.afterEach(async ({request, slave}) => {
    await removeSlaves(request)
    await request.fetch(`${slave.api}/device`, {method: 'PATCH', data: {display_name: 'E2E Slave'}})
    await request.put('/api/frontend/prefs', {data: {}})
})

test('lists no devices at first and adds one by its URL, retrying with /api', async ({page, request, slave}) => {
    await page.goto('/ui/devices')
    await expect(page.getByTestId('no-devices')).toHaveText('No devices yet.')

    await page.getByTestId('add-device').click()
    await page.getByTestId('add-device-url').fill(slave.url)
    await page.getByTestId('add-device-submit').click()

    await expect(page).toHaveURL(new RegExp(`/ui/devices/${SLAVE_NAME}$`))
    await expect(page.getByTestId('device-title')).toHaveText('E2E Slave')
    await expect(page.getByText('Device E2E Slave has been added.').first()).toBeVisible()
    const added = await slaveInfo(request)
    expect(added).toMatchObject({scheme: 'http', host: '127.0.0.1', port: slave.port, path: '/api'})
})

test('checks the URL while typing and shows what went wrong', async ({page}) => {
    await page.goto('/ui/devices')
    await page.getByTestId('add-device').click()
    await page.getByTestId('add-device-url').fill('not a url')
    await expect(page.getByTestId('add-device-form')).toContainText('Enter a valid URL.')
    await expect(page.getByTestId('add-device-submit')).toBeDisabled()

    await page.getByTestId('add-device-url').fill('http://127.0.0.1:8891')
    await expect(page.getByTestId('add-device-submit')).toBeEnabled()
    await page.getByTestId('add-device-submit').click()
    await expect(page.getByTestId('add-device-error')).toHaveText('Device refuses the connection.')
    await expect(page).toHaveURL(/\/ui\/devices$/)
})

test('shows a device in the table and finds it by searching', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await page.goto('/ui/devices')
    const row = page.locator(`[data-device="${SLAVE_NAME}"]`)
    await expect(row).toBeVisible()
    await expect(row).toContainText('E2E Slave')
    await expect(row.locator('[data-status="online"]')).toBeVisible()
    await expect(row.locator('[data-cell="address"]')).toHaveText('127.0.0.1')
    await expect(row.locator('[data-cell="vendor"]')).toHaveText('qtoggle/qtoggleserver')

    await page.getByTestId('device-search').fill('nothing here')
    await expect(row).toBeHidden()
    await page.getByTestId('device-search').fill('e2e qtoggle')
    await expect(row).toBeVisible()

    await row.click()
    await expect(page).toHaveURL(new RegExp(`/ui/devices/${SLAVE_NAME}$`))
})

test('hides offline and disabled devices, and saves the choice in the old UI prefs', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await request.patch(`/api/devices/${SLAVE_NAME}`, {data: {enabled: false, poll_interval: 0, listen_enabled: true}})
    await page.goto('/ui/devices')
    const row = page.locator(`[data-device="${SLAVE_NAME}"]`)
    await expect(row.locator('[data-status="disabled"]')).toBeVisible()

    await page.getByTestId('show-disabled').click()
    await expect(row).toBeHidden()
    await expect.poll(async () => (await prefs(request)).devices?.show_disabled_devices).toBe(false)

    await page.getByTestId('show-disabled').click()
    await expect(row).toBeVisible()
    await page.getByTestId('show-offline').click()
    await expect(row).toBeHidden()
    await expect(page.getByTestId('show-disabled')).toBeDisabled()
    await expect(page.getByTestId('show-disabled')).not.toBeChecked()
    await expect.poll(async () => (await prefs(request)).devices?.show_offline_devices).toBe(false)

    await page.reload()
    await expect(page.getByTestId('show-offline')).toHaveAttribute('aria-checked', 'false')
    await expect(row).toBeHidden()
})

test('shows the master settings and the device attributes in the form', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    await expect(field(page, 'url').locator('[data-static]')).toHaveText(`${slave.url}/api`)
    await expect(field(page, 'enabled').getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    await expect(field(page, 'listen_enabled').getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    await expect(field(page, 'last_seen').locator('[data-static]')).toContainText(/ago\)$/)
    await expect(field(page, 'name').locator('input')).toHaveValue(SLAVE_NAME)
    await expect(field(page, 'display_name').locator('input')).toHaveValue('E2E Slave')
    await expect(field(page, 'api_version').locator('[data-static]')).toHaveText('1.4')
    await expect(field(page, 'tick_interval')).toBeVisible()
    await expect(field(page, 'admin_password').locator('input')).toHaveAttribute('type', 'password')
    await expect(page.getByTestId('device-apply')).toBeHidden()
})

test('changes the polling interval and listening', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)

    await field(page, 'poll_interval').getByRole('combobox').click()
    await page.getByRole('option', {name: '5 seconds'}).click()
    await field(page, 'listen_enabled').getByRole('switch').click()
    await page.getByTestId('device-apply').click()
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    await expect.poll(async () => slaveInfo(request)).toMatchObject({poll_interval: 5, listen_enabled: false})
    await expect(page.getByTestId('device-apply')).toBeHidden()

    await field(page, 'listen_enabled').getByRole('switch').click()
    await page.getByTestId('device-apply').click()
    await expect(page.getByText('Listening and polling cannot be both enabled.').first()).toBeVisible()
    expect(await slaveInfo(request)).toMatchObject({poll_interval: 5, listen_enabled: false})
})

test('disables a device and enables it again', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    await field(page, 'enabled').getByRole('switch').click()
    await page.getByTestId('device-apply').click()
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    await expect(page.getByTestId('device-title').locator('[data-status="disabled"]')).toBeVisible()
    await expect(field(page, 'name')).toBeHidden()

    await field(page, 'enabled').getByRole('switch').click()
    await page.getByTestId('device-apply').click()
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    await expect(page.getByTestId('device-title').locator('[data-status="online"]')).toBeVisible()
    await expect(field(page, 'name')).toBeVisible()
})

test('changes an attribute of the device itself', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    await field(page, 'display_name').locator('input').fill('Nicer name')
    await page.getByTestId('device-apply').click()
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    await expect(page.getByTestId('device-title')).toHaveText('Nicer name')
    await expect.poll(async () => ((await slaveInfo(request)).attrs as Record<string, unknown>).display_name)
        .toBe('Nicer name')
    const direct = await (await request.get(`${slave.api}/device`)).json()
    expect(direct.display_name).toBe('Nicer name')
})

test('shows what the device refuses in the field', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    // The UI checks the range itself, so the server's refusal of an accepted value is faked.
    await page.route(/\/device(\?|$)/, route => route.request().method() === 'PATCH'
        ? route.fulfill({status: 400, json: {error: 'invalid-field', field: 'tick_interval'}})
        : route.fallback())
    await field(page, 'tick_interval').locator('input').fill('5')
    await field(page, 'tick_interval').locator('input').press('Tab')
    await page.getByTestId('device-apply').click()
    await expect(field(page, 'tick_interval')).toContainText('Invalid value.')
})

test('asks before renaming the device and follows it to its new name', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    await field(page, 'name').locator('input').fill('e2e_renamed')
    await page.getByTestId('device-apply').click()
    await expect(page.getByTestId('confirm-text')).toHaveText(
        'Are you sure you want to rename the device?'
    )
    await page.getByTestId('confirm-yes').click()

    await expect(page).toHaveURL(/\/ui\/devices\/e2e_renamed$/)
    await expect(page.getByTestId('device-form')).toBeVisible()
    await expect(field(page, 'name').locator('input')).toHaveValue('e2e_renamed')
    await expect(page.getByText('Page not found.')).toBeHidden()
    await expect(page.getByTestId('device-progress')).toBeHidden()
    expect((await slaveDevices(request)).map(d => d.name)).toEqual(['e2e_renamed'])
})

for (const subpage of ['', '/history']) {
    test(`keeps the page of a port open when it is renamed on the device${subpage}`, async ({page, request, slave}) => {
        const peripheral = (name: string) => ({data: {
            driver: 'e2e_peripherals.E2EPeripheral', name, params: {port_ids: ['relay']}
        }})
        expect((await request.post(`${slave.api}/peripherals`, peripheral('e2e_lamp'))).ok()).toBe(true)
        try {
            await addSlave(request, slave)
            await page.goto(`/ui/ports/${SLAVE_NAME}/e2e_lamp.relay${subpage}`)
            await expect(page.getByTestId('port-title')).toHaveText(/relay/)

            const response = await request.patch(`${slave.api}/peripherals/e2e_lamp`, peripheral('e2e_lamp2'))
            expect(response.ok()).toBe(true)
            await expect(page).toHaveURL(new RegExp(`/${SLAVE_NAME}/e2e_lamp2\\.relay${subpage}$`))
            await expect(page.getByTestId('port-title')).toHaveText(/e2e_lamp2/)
            await expect(page.getByText('Page not found.')).toBeHidden()
        }
        finally {
            for (const name of ['e2e_lamp', 'e2e_lamp2']) {
                await request.delete(`${slave.api}/peripherals/${name}`)
            }
        }
    })
}

for (const path of ['/devices/NAME', '/ports/NAME?group=NAME.grp', `/ports/NAME/${SLAVE_PORT}`,
    `/ports/NAME/${SLAVE_PORT}/history`]) {
    test(`follows a device that is renamed elsewhere: ${path}`, async ({page, request, slave}) => {
        for (const id of ['grp.a', 'grp.b']) {
            await request.post(`${slave.api}/ports`, {data: {id, type: 'boolean'}})
        }
        try {
            await addSlave(request, slave)
            await page.goto(`/ui${path.replaceAll('NAME', SLAVE_NAME)}`)
            await expect(page.getByText('E2E Slave').first()).toBeVisible()

            await request.patch(`${slave.api}/device`, {data: {name: 'e2e_renamed'}})
            await expect(page).toHaveURL(url => url.href.endsWith(`/ui${path.replaceAll('NAME', 'e2e_renamed')}`))
            await expect.poll(async () => (await slaveDevices(request)).map(d => [d.name, d.online]))
                .toEqual([['e2e_renamed', true]])
            await expect(page).toHaveURL(url => url.href.endsWith(`/ui${path.replaceAll('NAME', 'e2e_renamed')}`))
            await expect(page.getByText('Page not found.')).toBeHidden()
        }
        finally {
            for (const id of ['grp.a', 'grp.b']) {
                await request.delete(`${slave.api}/ports/${id}`)
            }
        }
    })
}

test('tells why a device with a name in use is disabled, and stops waiting for it', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await request.post('/api/ports', {data: {id: 'e2e_taken.x', type: 'boolean'}})
    try {
        await openForm(page)
        // The device itself doesn't know that the main one can't use the name
        await request.patch(`${slave.api}/device`, {data: {name: 'e2e_taken'}})
        const disabled = page.getByTestId('device-disabled')
        await expect(disabled).toContainText('"e2e_taken"')

        await field(page, 'enabled').getByRole('switch').click()
        await page.getByTestId('device-apply').click()
        await expect(page.getByTestId('device-progress')).toBeVisible()
        await expect(page.getByTestId('device-progress')).toBeHidden()
        await expect(disabled).toContainText('"e2e_taken"')
        await expect(field(page, 'enabled').getByRole('switch')).not.toBeChecked()

        await request.delete('/api/ports/e2e_taken.x')
        await field(page, 'enabled').getByRole('switch').click()
        await page.getByTestId('device-apply').click()
        await expect.poll(async () => (await slaveDevices(request)).map(d => [d.name, d.online]))
            .toEqual([['e2e_taken', true]])
    }
    finally {
        await request.delete('/api/ports/e2e_taken.x')
    }
})

test('tells that a new name of the device is already used by other ports', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await request.post('/api/ports', {data: {id: 'e2e_taken.x', type: 'boolean'}})
    try {
        await openForm(page)
        await field(page, 'name').locator('input').fill('e2e_taken')
        await page.getByTestId('device-apply').click()
        await page.getByTestId('confirm-yes').click()
        await expect(page.getByText('"e2e_taken" is already used by a device, a peripheral or other ports.').first())
            .toBeVisible()
        expect((await slaveDevices(request)).map(d => d.name)).toEqual([SLAVE_NAME])
    }
    finally {
        await request.delete('/api/ports/e2e_taken.x')
    }
})

test('does not rename the device when the question is answered with no', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    await field(page, 'name').locator('input').fill('e2e_other')
    await page.getByTestId('device-apply').click()
    await page.getByTestId('confirm-cancel').click()
    await expect(page.getByTestId('confirm-yes')).toBeHidden()
    expect((await slaveDevices(request)).map(d => d.name)).toEqual([SLAVE_NAME])
    await expect(page.getByTestId('device-apply')).toBeEnabled()
})

test('links to the ports of the device, and a port links back to the device', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    await page.getByTestId('device-ports').click()
    await expect(page).toHaveURL(new RegExp(`/ui/ports/${SLAVE_NAME}$`))
    await page.locator(`[data-port="${SLAVE_NAME}.${SLAVE_PORT}"]`).click()
    await expect(page.getByTestId('port-form')).toBeVisible()
    await page.getByTestId('port-device').click()
    await expect(page).toHaveURL(new RegExp(`/ui/devices/${SLAVE_NAME}$`))
    await expect(page.getByTestId('device-form')).toBeVisible()
})

test('keeps write retries on the master for a slave port that has none of its own', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await page.goto(`/ui/ports/${SLAVE_NAME}`)
    await page.locator(`[data-port="${SLAVE_NAME}.${SLAVE_PORT}"]`).click()
    await expect(page.getByTestId('port-form')).toBeVisible()

    // The slave's port is virtual, so it has no retry settings and the master keeps its own.
    const retries = field(page, 'write_retry_count').getByRole('slider')
    await retries.focus()
    await retries.press('ArrowRight')
    await retries.press('ArrowRight')
    await expect(retries).toHaveAttribute('aria-valuenow', '2')
    await page.getByTestId('port-apply').click()
    await expect(page.getByText('Port has been updated.').first()).toBeVisible()
    const onMaster = await (await request.get(`/api/ports/${SLAVE_NAME}.${SLAVE_PORT}`)).json()
    expect(onMaster.write_retry_count).toBe(2)
    const onSlave = await (await request.get(`${slave.api}/ports/${SLAVE_PORT}`)).json()
    expect(onSlave).not.toHaveProperty('write_retry_count')
})

test('removes the device after asking and goes back to the table', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    await chooseMenuAction(page, 'device-remove')
    await page.getByTestId('confirm-yes').click()
    await expect(page).toHaveURL(/\/ui\/devices$/)
    await expect(page.getByTestId('no-devices')).toBeVisible()
    await expect(page.getByText('Page not found.')).toBeHidden()
    expect(await slaveDevices(request)).toEqual([])
})

test('goes back to the table when the device is removed elsewhere', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    await request.delete(`/api/devices/${SLAVE_NAME}`)
    await expect(page).toHaveURL(/\/ui\/devices$/)
})

test('asks before leaving with unapplied changes', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    await field(page, 'display_name').locator('input').fill('draft')
    await page.getByTestId('breadcrumbs').getByRole('link').last().click()
    await expect(page.getByText('There are changes that have not been applied.')).toBeVisible()
    await page.getByRole('button', {name: 'Stay'}).click()
    await expect(page).toHaveURL(new RegExp(`/${SLAVE_NAME}$`))
    await expect(field(page, 'display_name').locator('input')).toHaveValue('draft')

    await page.getByTestId('breadcrumbs').getByRole('link').last().click()
    await page.getByTestId('leave-confirm').click()
    await expect(page).toHaveURL(/\/ui\/devices$/)
})

test('warns about an attribute that changed on the device while edited', async ({page, request, slave}) => {
    await addSlave(request, slave)
    await openForm(page)
    await field(page, 'display_name').locator('input').fill('mine')
    await request.fetch(`${slave.api}/device`, {method: 'PATCH', data: {display_name: 'theirs'}})
    await expect(field(page, 'display_name')).toContainText('Value has been updated in the meantime.')
    await expect(field(page, 'display_name').locator('input')).toHaveValue('mine')
})

test('sends a missing device back to the table', async ({page}) => {
    await page.goto('/ui/devices/no_such_device')
    await expect(page.getByText('Page not found.').first()).toBeVisible()
    await expect(page).toHaveURL(/\/ui\/devices$/)
})
