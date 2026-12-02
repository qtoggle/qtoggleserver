import type {APIRequestContext, Page} from '@playwright/test'
import {expect} from '@playwright/test'

// The test server has no admin password, so the API needs no signed requests.
export async function api(request: APIRequestContext, method: string, path: string, data?: unknown): Promise<void> {
    const response = await request.fetch(`/api${path}`, {method, data})
    expect(response.ok(), `${method} ${path}: ${response.status()}`).toBe(true)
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

/** Ports and a one-panel dashboard, made once per server. */
export async function makeSampleDashboard(request: APIRequestContext): Promise<void> {
    const ports: {id: string}[] = await (await request.get('/api/ports')).json()
    if (ports.some(p => p.id === 'relay1')) {
        return
    }
    await api(request, 'POST', '/ports', {id: 'relay1', type: 'boolean'})
    await api(request, 'POST', '/ports', {id: 'temp1', type: 'number', min: -20, max: 50})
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
