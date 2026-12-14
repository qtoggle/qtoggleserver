import type {Page} from '@playwright/test'

import type {Slave} from './fixtures'
import {expect, test} from './fixtures'
import {prepareSlave, removeSlaves, SLAVE_NAME} from './setup'

// The test server has no Wi-Fi access point, so it cannot discover. The page's config is patched to turn discovery
// on and the discovery API is faked. Adopting a device adds the second test server for real.
test.use({serviceWorkers: 'block'})

interface Fake {
    scans: string[]
    patches: {name: string, body: Record<string, unknown>}[]
    posts: Record<string, unknown>[]
    deletes: number
    /** Answers of the next scans; a function waits to be called. */
    next: (() => {status: number, json: unknown})[]
    gate: Promise<void> | null
    /** Fails `POST /devices` with this error code, instead of adding the device. */
    postError: string | null
}

const OTHER = {
    mac_address: 'aa:bb:cc:00:00:02', ip_address: '10.0.0.8', hostname: 'other.local', timestamp: 1, scheme: 'http',
    port: 80, path: '/api', admin_password: 'x',
    attrs: {name: 'other', display_name: 'Attic Light', normal_password: ''}
}
const slaveDevice = (slave: Slave) => ({
    mac_address: 'aa:bb:cc:00:00:01', ip_address: '127.0.0.1', hostname: '127.0.0.1', timestamp: 1, scheme: 'http',
    port: slave.port, path: '/api', admin_password: '', attrs: {name: SLAVE_NAME, display_name: 'Zebra Plug'}
})

const ok = (...devices: unknown[]) => () => ({status: 200, json: devices})

async function fake(page: Page, slave: Slave, discoverEnabled = true): Promise<Fake> {
    const state: Fake = {scans: [], patches: [], posts: [], deletes: 0, next: [], gate: null, postError: null}
    await page.route(/\/ui\/.*/, async (route) => {
        if (route.request().resourceType() !== 'document') {
            return route.fallback()
        }
        const response = await route.fetch()
        const body = (await response.text()).replace(/"discover_enabled"\s*:\s*false/,
            `"discover_enabled": ${discoverEnabled}`)
        return route.fulfill({response, body})
    })
    await page.route(/\/api\/discovered(\?.*)?$/, async (route) => {
        if (route.request().method() === 'DELETE') {
            state.deletes++
            return route.fulfill({json: null, status: 200})
        }
        state.scans.push(new URL(route.request().url()).search)
        await state.gate
        const answer = state.next.shift() ?? ok()
        const {status, json} = answer()
        return route.fulfill({status, json})
    })
    await page.route(/\/api\/discovered\/[^/]+$/, async (route) => {
        const name = route.request().url().split('/').pop()!
        state.patches.push({name, body: route.request().postDataJSON().attrs})
        const device = name === 'other' ? OTHER : slaveDevice(slave)
        return route.fulfill({json: device})
    })
    await page.route(/\/api\/devices$/, async (route) => {
        if (route.request().method() === 'POST') {
            state.posts.push(route.request().postDataJSON())
            if (state.postError) {
                return route.fulfill({status: 400, json: {error: state.postError}})
            }
        }
        return route.fallback()
    })
    return state
}

test.beforeEach(async ({request, slave}) => {
    await prepareSlave(request, slave)
    await removeSlaves(request)
})

test.afterEach(async ({request}) => {
    await removeSlaves(request)
    await request.put('/api/frontend/prefs', {data: {}})
})

test('shows the Discover button only when discovery is enabled', async ({page, slave}) => {
    await fake(page, slave, false)
    await page.goto('/ui/devices')
    await page.getByTestId('add-device').click()
    await expect(page.getByTestId('add-device-form')).toBeVisible()
    await expect(page.getByTestId('add-device-discover')).toBeHidden()

    await page.goto('/ui/devices/add/discover')
    await expect(page.getByText('Page not found.').first()).toBeVisible()
    await expect(page.getByTestId('discover-table')).toBeHidden()
})

test('opens the discovered devices page from the add form and scans with a timeout', async ({page, slave}) => {
    const state = await fake(page, slave)
    let release!: () => void
    state.gate = new Promise<void>((resolve) => {
        release = resolve
    })
    state.next = [ok(slaveDevice(slave), OTHER)]
    await page.goto('/ui/devices')
    await page.getByTestId('add-device').click()
    await page.getByTestId('add-device-discover').click()

    await expect(page).toHaveURL(/\/ui\/devices\/add\/discover$/)
    await expect(page.getByTestId('discover-progress')).toContainText('Discovering devices...')
    await expect(page.getByTestId('discover-refresh')).toBeDisabled()
    release()

    await expect(page.getByTestId('discover-table')).toBeVisible()
    expect(state.scans).toEqual(['?timeout=15'])
    // Sorted by display name.
    await expect(page.locator('[data-device]')).toHaveText([/Attic Light\s*other/, /Zebra Plug\s*e2e_slave/])
    await page.getByTestId('discover-search').fill('zebra')
    await expect(page.locator('[data-device]')).toHaveCount(1)
    await page.getByTestId('discover-search').fill('nothing here')
    await expect(page.getByText('No devices match.')).toBeVisible()
})

test('says when nothing is found, and refreshes', async ({page, slave}) => {
    const state = await fake(page, slave)
    state.next = [ok(), ok(OTHER)]
    await page.goto('/ui/devices/add/discover')
    await expect(page.getByTestId('discover-none')).toContainText('No new devices were found.')

    await page.getByTestId('discover-refresh').click()
    await expect(page.locator('[data-device]')).toHaveCount(1)
    expect(state.deletes).toBe(1)
    expect(state.scans).toHaveLength(2)
})

test('shows a failed scan and tries again', async ({page, slave}) => {
    const state = await fake(page, slave)
    state.next = [() => ({status: 500, json: {error: 'internal', message: 'No Wi-Fi interface'}}), ok(OTHER)]
    await page.goto('/ui/devices/add/discover')
    await expect(page.getByTestId('discover-error')).toContainText('Discovering devices failed.')
    await expect(page.getByTestId('discover-error')).toContainText('No Wi-Fi interface')

    await page.getByTestId('discover-error').getByRole('button', {name: 'Try Again'}).click()
    await expect(page.locator('[data-device]')).toHaveCount(1)
})

test('forgets the scan when leaving the page', async ({page, slave}) => {
    const state = await fake(page, slave)
    state.next = [ok(OTHER)]
    await page.goto('/ui/devices/add/discover')
    await expect(page.locator('[data-device]')).toHaveCount(1)
    await page.getByTestId('breadcrumbs').getByRole('link', {name: 'Devices'}).click()
    await expect.poll(() => state.deletes).toBe(1)
})

test('checks the adopt form', async ({page, slave}) => {
    const state = await fake(page, slave)
    state.next = [ok(OTHER)]
    await page.goto('/ui/devices/add/discover')
    await page.getByTestId('discover-adopt').click()
    const form = page.getByTestId('adopt-form')

    // The test server has no admin password, so adopting needs a custom one.
    await expect(page.getByTestId('adopt-no-admin-password')).toContainText('administrator password')
    await expect(page.getByTestId('adopt-submit')).toBeDisabled()

    await page.getByTestId('adopt-use-custom-password').click()
    await expect(page.getByTestId('adopt-no-admin-password')).toBeHidden()
    await page.getByTestId('adopt-submit').click()
    await expect(form).toContainText('Enter the name of the Wi-Fi network.')
    await expect(form).toContainText('Enter a password.')
    expect(state.patches).toEqual([])
})

test('adopts a device with a custom password and opens it', async ({page, request, slave}) => {
    const state = await fake(page, slave)
    state.next = [ok(slaveDevice(slave))]
    // Secrets saved by the old UI are not used, and go away.
    await request.put('/api/frontend/prefs', {data: {devices: {target_wifi_key: 'old', custom_password: 'old'}}})
    await page.goto('/ui/devices/add/discover')
    await page.getByTestId('discover-adopt').click()
    await expect(page.getByTestId('adopt-key')).not.toHaveValue('old')
    await page.getByTestId('adopt-use-custom-password').click()
    await expect(page.getByTestId('adopt-custom-password')).toHaveValue('')
    await page.getByTestId('adopt-use-custom-password').click()
    await page.getByTestId('adopt-ssid').fill('home-net')
    await page.getByTestId('adopt-key').fill('wifi-secret')
    await page.getByTestId('adopt-use-custom-password').click()
    await page.getByTestId('adopt-custom-password').fill('pw1234')
    await page.getByTestId('adopt-submit').click()

    await expect(page).toHaveURL(new RegExp(`/ui/devices/${SLAVE_NAME}$`))
    await expect(page.getByTestId('device-title')).toHaveText('E2E Slave')
    expect(state.patches).toEqual([
        {name: SLAVE_NAME, body: {wifi_ssid: 'home-net', wifi_key: 'wifi-secret', admin_password: 'pw1234'}}
    ])
    // Hostnames are used unless asked otherwise.
    expect(state.posts).toEqual([
        {scheme: 'http', host: '127.0.0.1', port: slave.port, path: '/api', admin_password: ''}
    ])
    // The choices are kept, but not the secrets.
    await expect.poll(async () => (await (await request.get('/api/frontend/prefs')).json()).devices).toMatchObject({
        target_wifi_ssid: 'home-net', use_custom_password: true, use_ip_addresses: false
    })
    const saved = (await (await request.get('/api/frontend/prefs')).json()).devices
    expect(saved).not.toHaveProperty('target_wifi_key')
    expect(saved).not.toHaveProperty('custom_password')
})

test('sets a custom password on the other levels and can use IP addresses', async ({page, slave}) => {
    const state = await fake(page, slave)
    state.next = [ok(OTHER)]
    state.postError = 'invalid-device'
    await page.goto('/ui/devices/add/discover')
    await page.getByTestId('discover-adopt').click()
    await page.getByTestId('adopt-ssid').fill('home-net')
    await page.getByTestId('adopt-use-ip').click()
    await page.getByTestId('adopt-use-custom-password').click()
    await page.getByTestId('adopt-custom-password').fill('pw')
    await page.getByTestId('adopt-submit').click()

    await expect.poll(() => state.patches.length).toBe(1)
    expect(state.patches[0]!.body).toEqual({
        wifi_ssid: 'home-net', wifi_key: '', admin_password: 'pw', normal_password: 'pw'
    })
    await expect.poll(() => state.posts[0]).toMatchObject({host: '10.0.0.8'})
    // A failure is shown, and the device stays in the list.
    await expect(page.getByText('Adopting the device failed.').first()).toBeVisible()
    await expect(page.locator('[data-device]')).toHaveCount(1)
    await expect(page.getByTestId('discover-adopt')).toBeEnabled()
})

test('spans the search row backdrop across the panel when the page is centered', async ({page, slave}) => {
    const state = await fake(page, slave)
    state.next.push(ok(OTHER))
    await page.setViewportSize({width: 1700, height: 400})
    await page.goto('/ui/devices/add/discover')
    await expect(page.getByTestId('discover-table')).toBeVisible()
    const edges = await page.getByTestId('list-toolbar').evaluate((bar) => {
        const body = bar.closest('.app-scroll')!.getBoundingClientRect()
        const backdrop = bar.ownerDocument.defaultView!.getComputedStyle(bar, '::before')
        const left = bar.getBoundingClientRect().left + parseFloat(backdrop.left)
        return [left - body.left, left + parseFloat(backdrop.width) - body.right]
    })
    expect(edges.map(Math.round)).toEqual([0, 0])
})
