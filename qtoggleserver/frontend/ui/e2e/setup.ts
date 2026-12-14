import {createHmac, createHash} from 'node:crypto'

import type {APIRequestContext, Page} from '@playwright/test'
import {expect} from '@playwright/test'

import type {Slave} from './fixtures'

// The test server has no admin password, so the API needs no signed requests.
export async function api(request: APIRequestContext, method: string, path: string, data?: unknown): Promise<void> {
    const response = await request.fetch(`/api${path}`, {method, data})
    expect(response.ok(), `${method} ${path}: ${response.status()}`).toBe(true)
}

/** Choose an action from the top bar's ⋮ menu. */
export async function chooseMenuAction(page: Page, testid: string): Promise<void> {
    await page.getByTestId('page-menu').click()
    await page.getByTestId(testid).click()
}

/** Check that the ⋮ menu marks the open panel as the default one, or offers to, then close the menu. */
export async function expectDefaultPanel(page: Page, on: boolean): Promise<void> {
    await page.getByTestId('page-menu').click()
    const item = page.getByTestId('set-default')
    await expect(item).toHaveText(on ? 'Default panel' : 'Set as default')
    await (on ? expect(item) : expect(item).not).toHaveAttribute('data-disabled')
    await page.keyboard.press('Escape')
    await expect(item).toHaveCount(0)
}

/** Type the name the confirmation dialog asks for, then confirm. */
export async function confirmTyped(page: Page): Promise<void> {
    const name = await page.getByTestId('confirm-title').locator('em').innerText()
    await page.getByTestId('confirm-typed').fill(name)
    await page.getByTestId('confirm-yes').click()
}

export async function portValue(request: APIRequestContext, id: string): Promise<unknown> {
    return (await request.get(`/api/ports/${id}/value`)).json()
}

export const SAMPLE_PANELS = [{type: 'group', name: 'Home', children: [{
    type: 'panel', name: 'Main', width: 4, height: 4, widgets: [
        {type: 'OnOffButton', id: 'w1', label: 'Relay', left: 0, top: 0, config: {portId: 'relay1'}},
        {type: 'TextIndicator', id: 'w2', label: 'Temp', left: 1, top: 0, config: {portId: 'temp1', unit: '°C'}}
    ]
}]}]

/** Ports and a one-panel dashboard. The worker's server is shared, so the ports are made once and the rest is reset. */
export async function makeSampleDashboard(request: APIRequestContext): Promise<void> {
    const ports: {id: string}[] = await (await request.get('/api/ports')).json()
    if (!ports.some(p => p.id === 'relay1')) {
        await api(request, 'POST', '/ports', {id: 'relay1', type: 'boolean'})
        await api(request, 'POST', '/ports', {id: 'temp1', type: 'number', min: -20, max: 50})
    }
    await api(request, 'PATCH', '/ports/relay1/value', false)
    await api(request, 'PATCH', '/ports/temp1/value', 21)
    await api(request, 'PUT', '/frontend/dashboard/panels', SAMPLE_PANELS)
}

export async function login(page: Page, username = 'admin', password = ''): Promise<void> {
    await page.goto('/ui/')
    await page.getByLabel('Username').fill(username)
    await page.getByLabel('Password').fill(password)
    // Remembered credentials survive the page loads that tests make with `goto`.
    await page.getByLabel('Remember me').check()
    await page.getByRole('button', {name: 'Login'}).click()
    await expect(page.getByRole('heading', {name: 'Login'})).toBeHidden()
}

export const SLAVE_NAME = 'e2e_slave'
export const SLAVE_PORT = 'sv1'

const JSON_HEADERS = {'Content-Type': 'application/json'}

/** Give the second test server a known name and a virtual port, so it can be added as a device. */
export async function prepareSlave(request: APIRequestContext, slave: Slave): Promise<void> {
    const response = await request.fetch(`${slave.api}/device`, {
        method: 'PATCH', headers: JSON_HEADERS, data: {name: SLAVE_NAME, display_name: 'E2E Slave'}
    })
    expect(response.ok()).toBe(true)
    const ports: {id: string}[] = await (await request.get(`${slave.api}/ports`)).json()
    if (!ports.some(p => p.id === SLAVE_PORT)) {
        await request.post(`${slave.api}/ports`, {data: {id: SLAVE_PORT, type: 'boolean'}})
    }
}

/** Add the second test server to the main one as a slave device and wait until it is online. */
export async function addSlave(request: APIRequestContext, slave: Slave): Promise<void> {
    const response = await request.post('/api/devices', {
        data: {scheme: 'http', host: '127.0.0.1', port: slave.port, path: '/api', admin_password: ''}
    })
    expect(response.ok(), `POST /devices: ${response.status()}`).toBe(true)
    await expect.poll(async () => (await slaveDevices(request)).find(d => d.name === SLAVE_NAME)?.online).toBe(true)
}

export interface SlaveInfo {
    name: string
    enabled: boolean
    online: boolean
    poll_interval: number
    listen_enabled: boolean
    attrs: Record<string, unknown>
}

export async function slaveDevices(request: APIRequestContext): Promise<SlaveInfo[]> {
    return (await request.get('/api/devices')).json()
}

export async function removeSlaves(request: APIRequestContext): Promise<void> {
    for (const device of await slaveDevices(request)) {
        await request.delete(`/api/devices/${device.name}`)
    }
    await expect.poll(async () => (await slaveDevices(request)).length).toBe(0)
}

const b64 = (data: string | Buffer): string => Buffer.from(data).toString('base64url')

/** Set the main device's admin password with a signed request, for tests that must leave it empty again. */
export async function setAdminPassword(request: APIRequestContext, current: string, password: string): Promise<void> {
    const key = createHash('sha256').update(current).digest('hex')
    const claims = {usr: 'admin', ori: 'consumer', iss: 'qToggle', iat: Math.round(Date.now() / 1000)}
    const input = `${b64(JSON.stringify({typ: 'JWT', alg: 'HS256'}))}.${b64(JSON.stringify(claims))}`
    const token = `${input}.${createHmac('sha256', key).update(input).digest('base64url')}`
    const response = await request.fetch('/api/device', {
        method: 'PATCH',
        headers: {Authorization: `Bearer ${token}`},
        data: {admin_password: password}
    })
    expect(response.ok(), `PATCH /device: ${response.status()}`).toBe(true)
}
