import type {APIRequestContext, Page, Route} from '@playwright/test'

import {expect, test} from './fixtures'
import {setAdminPassword} from './setup'

// Routes cannot see requests that a service worker handles.
test.use({serviceWorkers: 'block'})

const PROVISIONING = 'https://provisioning.qtoggle.io/**'
const CORS = {'Access-Control-Allow-Origin': '*'}

const field = (page: Page, name: string) => page.getByTestId(`attr-${name}`)
const input = (page: Page, name: string) => field(page, name).locator('input')

async function device(request: APIRequestContext): Promise<Record<string, unknown>> {
    return (await request.get('/api/device')).json()
}

async function openSettings(page: Page): Promise<void> {
    await page.goto('/ui/settings')
    await expect(page.getByTestId('main-device-form')).toBeVisible()
}

let original: {name: string, display_name: string}
let passwordSet = false

test.beforeEach(async ({page, request}) => {
    // The real service must never be called from tests; a test that needs it fakes it.
    await page.route(PROVISIONING, route => route.abort())
    const current = await device(request)
    original = {name: current.name as string, display_name: current.display_name as string}
    passwordSet = false
})

test.afterEach(async ({page, request}) => {
    // Faked long polls may still be running.
    await page.unrouteAll({behavior: 'ignoreErrors'})
    if (passwordSet) {
        await setAdminPassword(request, 'secret', '')
    }
    await request.patch('/api/device', {data: original})
})

test('shows the device settings next to the browser settings, on one page', async ({page}) => {
    await openSettings(page)
    await expect(page.getByTestId('attrdef-form')).toBeVisible()
    await expect(page.getByText('Device settings are not part of the new UI yet.')).toHaveCount(0)
    await expect(page.getByTestId('theme')).toBeVisible()
    await expect(field(page, 'version').locator('[data-static]')).toBeVisible()
    await expect(field(page, 'tick_interval')).toBeVisible()
    await expect(page.getByTestId('device-apply')).toBeHidden()
})

test('shows the date as text only, since the server has no command that sets it', async ({page, request}) => {
    expect((await device(request)).definitions).toHaveProperty('date.modifiable', false)
    await openSettings(page)
    await expect(field(page, 'date').locator('[data-static]')).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    await expect(field(page, 'date').locator('input')).toHaveCount(0)
})

test('changes the time zone, starting from one that the browser does not list', async ({page, request}) => {
    try {
        await openSettings(page)
        const select = field(page, 'timezone').getByRole('button')
        await expect(select).toHaveText('Etc/GMT+3')
        await select.click()
        await page.getByPlaceholder('Search…').fill('Buchar')
        await page.getByRole('option', {name: 'Europe/Bucharest'}).click()
        await page.getByTestId('device-apply').click()
        await expect(page.getByText('Device has been updated.').first()).toBeVisible()
        expect((await device(request)).timezone).toBe('Europe/Bucharest')

        const response = await request.patch('/api/device', {data: {timezone: '../../etc/passwd'}})
        expect(response.status()).toBe(400)
        expect(await response.json()).toEqual({error: 'invalid-field', field: 'timezone'})
        expect((await device(request)).timezone).toBe('Europe/Bucharest')
    }
    finally {
        await request.patch('/api/device', {data: {timezone: 'Etc/GMT+3'}})
    }
})

test('shows the hand over the name of a field only when a click there changes the value', async ({page}) => {
    await openSettings(page)
    for (const name of ['version', 'display_name']) {
        await expect(field(page, name).locator('label')).toHaveCSS('cursor', 'default')
    }

    await page.goto('/ui/event-handlers/add/new')
    const enabled = page.locator('label', {hasText: 'Enabled'})
    await expect(enabled).toHaveCSS('cursor', 'pointer')
    await enabled.click()
    await expect(page.getByTestId('add-handler-enabled')).toHaveAttribute('aria-checked', 'false')
})

test('changes the display name', async ({page, request}) => {
    await openSettings(page)
    await input(page, 'display_name').fill('Hub of tests')
    await page.getByTestId('device-apply').click()
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    await expect(page.getByTestId('device-apply')).toBeHidden()
    expect((await device(request)).display_name).toBe('Hub of tests')
})

test('shows what the server refused next to the field', async ({page, request}) => {
    await openSettings(page)
    // The UI checks the range itself, so the server's refusal of an accepted value is faked.
    await page.route(/\/device(\?|$)/, route => route.request().method() === 'PATCH'
        ? route.fulfill({status: 400, json: {error: 'invalid-field', field: 'tick_interval'}})
        : route.fallback())
    await input(page, 'tick_interval').fill('5')
    await input(page, 'tick_interval').press('Tab')
    await page.getByTestId('device-apply').click()
    await expect(field(page, 'tick_interval')).toContainText('Invalid value.')
    expect((await device(request)).tick_interval).not.toBe(5)
    await expect(page.getByTestId('device-apply')).toBeEnabled()
})

test('checks the range of numbers before sending them', async ({page}) => {
    await openSettings(page)
    const patches: unknown[] = []
    page.on('request', r => r.method() === 'PATCH' && patches.push(r.url()))
    await input(page, 'tick_interval').fill('0')
    await input(page, 'tick_interval').press('Tab')
    await expect(field(page, 'tick_interval')).toContainText('Value must be at least 1.')
    await page.getByTestId('device-apply').click()
    await expect(field(page, 'tick_interval')).toContainText('Value must be at least 1.')
    expect(patches).toEqual([])
})

test('checks values before sending them', async ({page}) => {
    await openSettings(page)
    await input(page, 'name').fill('1 bad name')
    await expect(field(page, 'name')).toContainText('Value has an invalid format.')
    await page.getByTestId('device-apply').click()
    await expect(page.getByTestId('confirm-yes')).toHaveCount(0)
})

test('asks before renaming the device, and goes on working', async ({page, request}) => {
    await openSettings(page)
    await input(page, 'name').fill('renamed_hub')
    await page.getByTestId('device-apply').click()
    await expect(page.getByTestId('confirm-text')).toHaveText(
        'Are you sure you want to rename the device?'
    )
    await page.getByTestId('confirm-yes').click()
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    expect((await device(request)).name).toBe('renamed_hub')
    await expect(input(page, 'name')).toHaveValue('renamed_hub')
    await expect(page.getByTestId('device-apply')).toBeHidden()

    await page.getByTestId('menu').getByRole('link', {name: 'Ports'}).click()
    await expect(page).toHaveURL(/\/ui\/ports/)
    await expect(page.getByText('renamed_hub').first()).toBeVisible()
    await expect(page.getByTestId('reconnect-banner')).toHaveCount(0)
})

test('does not rename when the question is declined', async ({page, request}) => {
    await openSettings(page)
    await input(page, 'name').fill('renamed_hub')
    await page.getByTestId('device-apply').click()
    await page.getByTestId('confirm-cancel').click()
    expect((await device(request)).name).toBe(original.name)
    await expect(input(page, 'name')).toHaveValue('renamed_hub')
})

test('keeps the session when the admin password changes, and after a reload', async ({page, request}) => {
    await openSettings(page)
    await input(page, 'admin_password').fill('secret')
    await page.getByTestId('device-apply').click()
    passwordSet = true
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    expect((await request.get('/api/device')).ok()).toBe(false)

    // Later requests are signed with the new password: a change made now goes through.
    await input(page, 'display_name').fill('After password')
    await page.getByTestId('device-apply').click()
    await expect(page.getByText('Device has been updated.').nth(1)).toBeVisible()
    await page.reload()
    await expect(page.getByTestId('main-device-form')).toBeVisible()
    await expect(page.getByRole('heading', {name: 'Login'})).toHaveCount(0)
    await expect(input(page, 'display_name')).toHaveValue('After password')

    await input(page, 'admin_password').fill('')
    await page.getByTestId('device-apply').click()
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    passwordSet = false
    expect((await request.get('/api/device')).ok()).toBe(true)
})

test('asks before leaving with unapplied changes', async ({page, request}) => {
    await openSettings(page)
    await input(page, 'display_name').fill('draft')
    await page.getByTestId('menu').getByRole('link', {name: 'Ports'}).click()
    await expect(page.getByText('There are changes that have not been applied.')).toBeVisible()
    await page.getByRole('button', {name: 'Stay'}).click()
    await expect(page).toHaveURL(/\/ui\/settings$/)
    await expect(input(page, 'display_name')).toHaveValue('draft')

    await page.getByTestId('menu').getByRole('link', {name: 'Ports'}).click()
    await page.getByTestId('leave-confirm').click()
    await expect(page).toHaveURL(/\/ui\/ports/)
    expect((await device(request)).display_name).toBe(original.display_name)
})

test('leaves without asking when nothing changed', async ({page}) => {
    await openSettings(page)
    await page.getByTestId('menu').getByRole('link', {name: 'Ports'}).click()
    await expect(page).toHaveURL(/\/ui\/ports/)
})

test('warns about a value that changed on the device while edited', async ({page, request}) => {
    await openSettings(page)
    await input(page, 'display_name').fill('mine')
    await request.patch('/api/device', {data: {display_name: 'theirs'}})
    await expect(field(page, 'display_name')).toContainText('Value has been updated in the meantime.')
    await expect(input(page, 'display_name')).toHaveValue('mine')
})

test('keeps the browser settings working', async ({page}) => {
    await openSettings(page)
    await expect(page.getByTestId('app-version')).toBeVisible()
    await page.getByTestId('effects').click()
    await page.getByTestId('effects').click()
    await expect(page.getByTestId('device-apply')).toBeHidden()
})

// The test server has no configuration names, so the device is faked to have one, and its answer to a change too.
async function fakeConfigName(page: Page, patches: unknown[]): Promise<void> {
    const fake = (attrs: Record<string, unknown>) => ({...attrs, config_name: 'old', vendor: 'qtoggle/esp8266'})
    await page.route('**/api/device', async (route: Route) => {
        if (route.request().method() === 'PATCH') {
            patches.push(route.request().postDataJSON())
            return route.fulfill({status: 204})
        }
        const response = await route.fetch()
        await route.fulfill({response, json: fake(await response.json())})
    })
    // The server's own device events would otherwise bring the attributes back.
    await page.route(/\/api\/listen/, async (route: Route) => {
        const response = await route.fetch()
        const events: {type: string, params: Record<string, unknown>}[] = await response.json()
        const faked = events.map(e => e.type === 'device-update' ? {...e, params: fake(e.params)} : e)
        await route.fulfill({response, json: faked})
    })
}

test('offers the configurations of the provisioning service', async ({page}) => {
    const requests: string[] = []
    await page.route(PROVISIONING, (route) => {
        requests.push(route.request().url())
        return route.fulfill({headers: CORS, json: {
            'esp8266/relay': {display_name: 'Relay'},
            'esp8266/dimmer': {display_name: 'Dimmer'},
            'esp8266/secret': {},
            'esp32/other': {display_name: 'Other family'}
        }})
    })
    const patches: unknown[] = []
    await fakeConfigName(page, patches)
    await openSettings(page)

    const select = field(page, 'config_name').getByTestId('combo-select')
    await expect(select).toBeVisible()
    // The current value is not among the choices, so it shows as custom text.
    await expect(field(page, 'config_name').getByTestId('combo-custom')).toHaveValue('old')
    await select.click()
    await expect(page.getByRole('option', {name: 'Relay'})).toBeVisible()
    await expect(page.getByRole('option', {name: 'Dimmer'})).toBeVisible()
    await expect(page.getByRole('option', {name: 'Other family'})).toHaveCount(0)
    await expect(page.getByRole('option', {name: 'secret'})).toHaveCount(0)
    await page.getByRole('option', {name: 'Dimmer'}).click()
    await expect(field(page, 'config_name').getByTestId('combo-custom')).toHaveCount(0)

    await page.getByTestId('device-apply').click()
    await expect(page.getByTestId('confirm-text')).toHaveText(
        'Are you sure you want to change the device configuration?'
    )
    await page.getByTestId('confirm-yes').click()
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    expect(patches).toEqual([{config_name: 'dimmer'}])
    expect(requests).toEqual(['https://provisioning.qtoggle.io/config/available.json'])
})

test('lets the user type a custom configuration name', async ({page}) => {
    await page.route(PROVISIONING, route => route.fulfill({
        headers: CORS, json: {'esp8266/relay': {display_name: 'Relay'}}
    }))
    const patches: unknown[] = []
    await fakeConfigName(page, patches)
    await openSettings(page)

    await field(page, 'config_name').getByTestId('combo-select').click()
    await page.getByRole('option', {name: 'custom...'}).click()
    await field(page, 'config_name').getByTestId('combo-custom').fill('mine')
    await page.getByTestId('device-apply').click()
    await page.getByTestId('confirm-yes').click()
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    expect(patches).toEqual([{config_name: 'mine'}])
})

test('falls back to a text field when the service fails', async ({page}) => {
    await page.route(PROVISIONING, route => route.fulfill({status: 500, headers: CORS, body: 'oops'}))
    const patches: unknown[] = []
    await fakeConfigName(page, patches)
    await openSettings(page)

    await expect(input(page, 'config_name')).toHaveValue('old')
    await expect(field(page, 'config_name').getByTestId('combo-select')).toHaveCount(0)
    await input(page, 'config_name').fill('typed')
    await page.getByTestId('device-apply').click()
    await page.getByTestId('confirm-yes').click()
    await expect(page.getByText('Device has been updated.').first()).toBeVisible()
    expect(patches).toEqual([{config_name: 'typed'}])
})

test('falls back to a text field when the service cannot be reached', async ({page}) => {
    await fakeConfigName(page, [])
    await openSettings(page)
    await expect(input(page, 'config_name')).toHaveValue('old')
})

test('waits for the connection to drop and come back after a Wi-Fi change', async ({page, request}) => {
    let blocked = false
    const patches: unknown[] = []
    const fake = (attrs: Record<string, unknown>) => ({...attrs, wifi_ssid: 'home', wifi_key: '', wifi_bssid: ''})
    await page.route('**/api/device', async (route: Route) => {
        if (route.request().method() === 'PATCH') {
            patches.push(route.request().postDataJSON())
            blocked = true
            // Wakes the pending listen request; the next ones are refused until the device is "back".
            setTimeout(() => request.patch('/api/device', {data: {display_name: 'wake'}}), 100)
            setTimeout(() => {
                blocked = false
            }, 2500)
            return route.fulfill({status: 204})
        }
        const response = await route.fetch()
        await route.fulfill({response, json: fake(await response.json())})
    })
    await page.route(/\/api\/listen/, async (route: Route) => {
        if (blocked) {
            return route.abort()
        }
        const response = await route.fetch()
        const events: {type: string, params: Record<string, unknown>}[] = await response.json()
        await route.fulfill({
            response, json: events.map(e => e.type === 'device-update' ? {...e, params: fake(e.params)} : e)
        })
    })
    await openSettings(page)

    await input(page, 'wifi_ssid').fill('office')
    await page.getByTestId('device-apply').click()
    await expect(page.getByTestId('confirm-text')).toBeVisible()
    await page.getByTestId('confirm-yes').click()
    await expect(page.getByTestId('device-progress')).toHaveText(/Waiting for the device to reconnect/)
    await expect(page.getByText('Device has been updated.').first()).toBeVisible({timeout: 15000})
    await expect(page.getByTestId('device-progress')).toHaveCount(0)
    await expect(page.getByTestId('device-error')).toHaveCount(0)
    // The Wi-Fi settings go together.
    expect(patches).toEqual([{wifi_ssid: 'office', wifi_key: '', wifi_bssid: ''}])
})

test.describe('Wi-Fi settings', () => {
    const AP = 'AA:BB:CC:DD:EE:FF'
    const CONNECTED = {
        wifi_ssid: 'home', wifi_key: 'set', wifi_bssid: '', wifi_bssid_current: AP, wifi_signal_strength: 2
    }
    const switches = (page: Page, which: 'mode' | 'ap-mode') => page.getByTestId(`wifi-${which}`)
    const shown = (page: Page, name: string) => field(page, name).locator('[data-static]')

    // Only reads and events are faked: these tests never apply, so no Wi-Fi change reaches the server.
    async function openWith(page: Page, wifi: Record<string, unknown>): Promise<void> {
        await page.route('**/api/device', async (route: Route) => {
            const response = await route.fetch()
            await route.fulfill({response, json: {...await response.json(), ...wifi}})
        })
        await page.route(/\/api\/listen/, async (route: Route) => {
            const response = await route.fetch()
            const events: {type: string, params: Record<string, unknown>}[] = await response.json()
            await route.fulfill({
                response, json: events.map(e => e.type === 'device-update' ? {...e, params: {...e.params, ...wifi}} : e)
            })
        })
        await openSettings(page)
    }

    test('shows the connection while connected', async ({page}) => {
        await openWith(page, CONNECTED)
        await expect(switches(page, 'mode').getByRole('tab', {name: 'On'})).toHaveAttribute('aria-selected', 'true')
        await expect(input(page, 'wifi_ssid')).toHaveValue('home')
        await expect(shown(page, 'wifi_status')).toHaveText('Connected')
        await expect(field(page, 'wifi_signal_strength').getByTestId('meter-text')).toHaveText('good')
        await expect(shown(page, 'wifi_bssid_current')).toHaveText(AP)
    })

    test('hides the signal and the access point when not connected', async ({page}) => {
        await openWith(page, {...CONNECTED, wifi_bssid_current: '', wifi_signal_strength: -1})
        await expect(shown(page, 'wifi_status')).toHaveText('Not connected')
        await expect(field(page, 'wifi_signal_strength')).toHaveCount(0)
        await expect(field(page, 'wifi_bssid_current')).toHaveCount(0)
    })

    test('shows no status for a device that does not report the connection', async ({page}) => {
        await openWith(page, {wifi_ssid: 'home', wifi_key: 'set', wifi_bssid: ''})
        await expect(input(page, 'wifi_ssid')).toHaveValue('home')
        await expect(field(page, 'wifi_status')).toHaveCount(0)
    })

    test('starts a specific access point from the one in use', async ({page}) => {
        await openWith(page, CONNECTED)
        await expect(field(page, 'wifi_bssid')).toHaveCount(0)
        await switches(page, 'ap-mode').getByRole('tab', {name: 'Specific'}).click()
        await expect(input(page, 'wifi_bssid')).toHaveValue(AP)
    })

    test('sends the key only when a new one is typed', async ({page}) => {
        await openWith(page, CONNECTED)
        const patches: unknown[] = []
        // Refused, so that no Wi-Fi change reaches the server.
        await page.route('**/api/device', async (route: Route) => {
            if (route.request().method() !== 'PATCH') {
                return route.fallback()
            }
            patches.push(route.request().postDataJSON())
            await route.fulfill({status: 500, json: {error: 'unexpected-error'}})
        })
        const apply = async (count: number) => {
            await page.getByTestId('device-apply').click()
            await page.getByTestId('confirm-yes').click()
            await expect.poll(() => patches.length).toBe(count)
        }
        const key = input(page, 'wifi_key')
        await expect(key).toHaveValue('*****')

        await switches(page, 'ap-mode').getByRole('tab', {name: 'Specific'}).click()
        await apply(1)
        expect(patches[0]).toEqual({wifi_ssid: 'home', wifi_bssid: AP})

        // Typing replaces the mask.
        await key.focus()
        await page.keyboard.type('new-key')
        await expect(key).toHaveValue('new-key')
        await apply(2)
        expect(patches[1]).toEqual({wifi_ssid: 'home', wifi_key: 'new-key', wifi_bssid: AP})
    })

    test('hides the settings when turned off', async ({page}) => {
        await openWith(page, CONNECTED)
        await switches(page, 'mode').getByRole('tab', {name: 'Off'}).click()
        await expect(field(page, 'wifi_ssid')).toHaveCount(0)
        await expect(field(page, 'wifi_status')).toHaveCount(0)
        await expect(page.getByTestId('device-apply')).toBeVisible()
    })
})

test.describe('network settings', () => {
    const AUTOMATIC = {ip_address: '', ip_netmask: 0, ip_gateway: '', ip_dns: ''}
    const mode = (page: Page, which: 'ip' | 'dns') => page.getByTestId(`network-${which}-mode`)
    const shown = (page: Page, name: string) => field(page, name).locator('[data-static]')

    test.afterEach(async ({request}) => {
        await request.patch('/api/device', {data: AUTOMATIC})
    })

    test('shows the settings in use while they are automatic', async ({page}) => {
        await openSettings(page)
        await expect(mode(page, 'ip').getByRole('tab', {name: 'Automatic'})).toHaveAttribute('aria-selected', 'true')
        await expect(shown(page, 'ip_address')).toHaveText('10.0.0.37')
        await expect(shown(page, 'ip_netmask')).toHaveText('255.255.255.0 (/24)')
        await expect(shown(page, 'ip_gateway')).toHaveText('10.0.0.1')
        await expect(shown(page, 'ip_dns')).toHaveText('10.0.0.2')
        await expect(page.getByTestId('device-apply')).toBeHidden()
    })

    test('starts manual settings from the ones in use, and sends them all', async ({page, request}) => {
        const patches: Record<string, unknown>[] = []
        await page.route('**/api/device', async (route: Route) => {
            if (route.request().method() !== 'PATCH') {
                return route.fallback()
            }
            patches.push(route.request().postDataJSON())
            await route.fulfill({status: 204})
        })
        await openSettings(page)

        await mode(page, 'ip').getByRole('tab', {name: 'Manual'}).click()
        await expect(input(page, 'ip_address')).toHaveValue('10.0.0.37')
        await expect(field(page, 'ip_netmask')).toContainText('255.255.255.0 (/24)')
        await expect(input(page, 'ip_dns')).toHaveValue('10.0.0.2')
        // Without DHCP, nothing else gives a DNS server.
        await expect(mode(page, 'dns').getByRole('tab', {name: 'Manual'})).toHaveAttribute('aria-selected', 'true')
        await expect(mode(page, 'dns').getByRole('tab', {name: 'Automatic'})).toBeDisabled()

        await input(page, 'ip_address').fill('10.0.0.50')
        await page.getByTestId('device-apply').click()
        await expect(page.getByTestId('confirm-text')).toContainText('reconnect')
        await page.getByTestId('confirm-yes').click()
        await expect.poll(() => patches).toEqual([
            {ip_address: '10.0.0.50', ip_netmask: 24, ip_gateway: '10.0.0.1', ip_dns: '10.0.0.2'}
        ])

        // The server takes them as they are, and the form reads them back as manual.
        await page.unrouteAll({behavior: 'ignoreErrors'})
        expect((await request.patch('/api/device', {data: patches[0]})).ok()).toBe(true)
        await openSettings(page)
        await expect(mode(page, 'ip').getByRole('tab', {name: 'Manual'})).toHaveAttribute('aria-selected', 'true')
        await expect(input(page, 'ip_address')).toHaveValue('10.0.0.50')
    })

    test('goes back to automatic settings without a change', async ({page}) => {
        await openSettings(page)
        await mode(page, 'ip').getByRole('tab', {name: 'Manual'}).click()
        await expect(page.getByTestId('device-apply')).toBeVisible()
        await mode(page, 'ip').getByRole('tab', {name: 'Automatic'}).click()
        await expect(page.getByTestId('device-apply')).toBeHidden()
    })

    test('checks manual settings before sending them', async ({page}) => {
        await openSettings(page)
        await mode(page, 'ip').getByRole('tab', {name: 'Manual'}).click()
        await input(page, 'ip_gateway').fill('192.168.5.1')
        await page.getByTestId('device-apply').click()
        await expect(field(page, 'ip_gateway')).toContainText('same network')
        await expect(page.getByTestId('confirm-yes')).toHaveCount(0)
    })
})
