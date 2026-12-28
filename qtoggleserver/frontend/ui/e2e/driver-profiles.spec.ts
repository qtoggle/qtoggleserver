import type {APIRequestContext, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {api, chooseMenuAction} from './setup'

const NOTIFIER = 'e2e_event_handlers.E2ENotifier'
const PERIPHERAL = 'e2e_peripherals.E2EPeripheral'
const METER = 'e2e_peripherals.E2EMeter'

interface Info {
    id: string
    driver: string
    display_name: string
    params: Record<string, unknown>
}

async function list(request: APIRequestContext, path: string): Promise<Info[]> {
    return (await request.get(`/api/${path}?secrets=true`)).json()
}

async function removeAll(request: APIRequestContext): Promise<void> {
    for (const path of ['event-handlers', 'peripherals', 'event-handler-profiles', 'peripheral-profiles']) {
        for (const {id} of await list(request, path)) {
            await request.delete(`/api/${path}/${id}`)
        }
    }
}

async function addPush(request: APIRequestContext, extra: Record<string, unknown> = {}): Promise<void> {
    await api(request, 'POST', '/event-handler-profiles', {
        id: 'push', driver: NOTIFIER, display_name: 'Push Account', params: {api_key: 'k1'}, ...extra
    })
}

const row = (page: Page, id: string) => page.locator(`[data-event-handler-profile="${id}"]`)
const param = (page: Page, name: string) => page.getByTestId(`attr-${name}`).locator('input, textarea').first()
const toast = (page: Page, text: string) => page.getByText(text).first()

test.beforeEach(({request}) => removeAll(request))
test.afterEach(({request}) => removeAll(request))

test('opens from the list of what uses the profiles, and shows how many do', async ({page, request}) => {
    await addPush(request)
    await page.goto('/ui/event-handlers')
    await chooseMenuAction(page, 'handler-profiles')
    await expect(page).toHaveURL(/\/profiles\/event-handlers$/)
    await expect(row(page, 'push')).toContainText('Push Account')
    await expect(row(page, 'push')).toContainText('E2E Notifier')
    await expect(row(page, 'push').locator('[data-cell="instances"]')).toHaveText('Not used')

    await api(request, 'POST', '/event-handlers', {id: 'alarm', driver: NOTIFIER, profile_id: 'push', params: {}})
    await expect(row(page, 'push').locator('[data-cell="instances"]')).toHaveText('1 event handler')
    await page.getByTestId('view-button').click()
    await expect(page.getByTestId('event-handler-profile-table')).toContainText('1 event handler')
    await page.getByTestId('view-button').click()

    // Peripherals have their own
    await page.goto('/ui/peripherals')
    await chooseMenuAction(page, 'peripheral-profiles')
    await expect(page.getByTestId('no-peripheral-profiles')).toBeVisible()
})

test('adds a profile without a param that the driver needs, then a copy of it', async ({page, request}) => {
    await page.goto('/ui/profiles/event-handlers')
    await page.getByTestId('add-event-handler-profile').click()
    await page.getByTestId('add-profile-submit').click()
    await expect(page.getByTestId('add-profile-form')).toBeVisible()

    await page.getByTestId('add-profile-display-name').fill('Family')
    await page.getByTestId('add-profile-driver').click()
    await page.getByRole('option', {name: 'E2E Notifier'}).click()
    await page.getByTestId('add-profile-submit').click()
    await expect(page).toHaveURL(/\/profiles\/event-handlers$/)
    await expect(toast(page, 'Profile Family has been added.')).toBeVisible()
    expect((await list(request, 'event-handler-profiles'))[0]).toMatchObject({driver: NOTIFIER, params: {}})

    await page.locator('[data-event-handler-profile]').click()
    await param(page, 'api_key').fill('k2')
    await page.getByTestId('profile-apply').click()
    await expect(page.getByTestId('profile-apply')).toBeHidden()
    await chooseMenuAction(page, 'profile-duplicate')
    await page.getByTestId('add-profile-display-name').fill('Friends')
    await page.getByTestId('add-profile-submit').click()
    await expect(page).toHaveURL(/\/profiles\/event-handlers$/)
    await expect(page.locator('[data-event-handler-profile]')).toContainText(['Family', 'Friends'])
    // The secret comes along
    expect((await list(request, 'event-handler-profiles')).map(p => p.params)).toEqual([
        {api_key: 'k2'}, {api_key: 'k2'}
    ])
})

test('changes a profile that is in use, but not in a way that breaks what uses it', async ({page, request}) => {
    await addPush(request)
    await api(request, 'POST', '/event-handlers', {
        id: 'alarm', driver: NOTIFIER, display_name: 'Alarm', profile_id: 'push', params: {}
    })
    await page.goto('/ui/profiles/event-handlers/push')
    await expect(page.getByTestId('profile-driver')).toBeDisabled()

    await param(page, 'api_key').fill('')
    await page.getByTestId('profile-apply').click()
    await expect(page.getByTestId('profile-error')).toHaveText(
        'Some of what uses this profile needs another value for "params.api_key".'
    )
    await param(page, 'api_key').fill('k3')
    await page.getByTestId('profile-apply').click()
    await expect(page.getByTestId('profile-apply')).toBeHidden()
    expect((await list(request, 'event-handler-profiles'))[0]!.params).toEqual({api_key: 'k3'})

    await page.getByTestId('page-menu').click()
    await expect(page.getByTestId('profile-remove')).toHaveAttribute('data-disabled')
    await page.keyboard.press('Escape')
    await page.locator('[data-instance="alarm"]').click()
    await expect(page).toHaveURL(/\/event-handlers\/alarm$/)
})

test('removes a profile that nothing uses', async ({page, request}) => {
    await api(request, 'POST', '/peripheral-profiles', {
        id: 'e2e', driver: PERIPHERAL, display_name: 'Old Server', params: {dummy: 'x'}
    })
    await page.goto('/ui/profiles/peripherals/e2e')
    await expect(page.getByTestId('profile-not-used')).toBeVisible()
    await chooseMenuAction(page, 'profile-remove')
    await page.getByTestId('confirm-yes').click()
    await expect(page).toHaveURL(/\/profiles\/peripherals$/)
    await expect(toast(page, 'Profile Old Server has been removed.')).toBeVisible()
    expect(await list(request, 'peripheral-profiles')).toEqual([])
})

test('picks a profile for a new event handler, which then needs no own values', async ({page, request}) => {
    await addPush(request, {params: {api_key: 'k1', recipients: ['ana', 'dan']}})
    await page.goto('/ui/event-handlers/add/new')
    await expect(page.getByTestId('add-handler-profile')).toHaveCount(0)
    await page.getByTestId('add-handler-driver').click()
    await page.getByRole('option', {name: 'E2E Notifier'}).click()
    await page.getByTestId('add-handler-profile').click()
    await page.getByRole('option', {name: 'Push Account'}).click()

    await expect(page.getByTestId('param-api_key')).toContainText('From the profile')
    await expect(page.getByTestId('param-api_key')).not.toContainText('k1')
    await expect(page.getByTestId('param-recipients')).toContainText('ana')
    await page.getByTestId('add-handler-submit').click()
    await expect(page).toHaveURL(/\/event-handlers$/)
    expect((await list(request, 'event-handlers'))[0]).toMatchObject({profile_id: 'push', params: {}})
})

test('overrides a param of the profile, and goes back to that of the profile', async ({page, request}) => {
    await addPush(request, {params: {api_key: 'k1', recipients: ['ana']}})
    await api(request, 'POST', '/event-handlers', {id: 'alarm', driver: NOTIFIER, profile_id: 'push', params: {}})
    await page.goto('/ui/event-handlers/alarm')
    const key = page.getByTestId('param-api_key')
    const recipients = page.getByTestId('param-recipients')
    const apply = page.getByTestId('handler-apply')

    // A secret can't be copied, and an empty one is an error
    await key.getByTestId('param-override').click()
    await apply.click()
    await expect(key).toContainText('This field is required.')
    await param(page, 'api_key').fill('mine')
    await recipients.getByTestId('param-override').click()
    await expect(recipients.locator('input')).toHaveValue('ana')
    await recipients.locator('input').fill('eva')
    await apply.click()
    await expect(apply).toBeHidden()
    expect((await list(request, 'event-handlers'))[0]!.params).toEqual({api_key: 'mine', recipients: ['eva']})

    await key.getByTestId('param-reset').click()
    await expect(key).toContainText('From the profile')
    await apply.click()
    await expect(apply).toBeHidden()
    expect((await list(request, 'event-handlers'))[0]!.params).toEqual({recipients: ['eva']})
})

test('changes and removes the profile of a peripheral, with links to the profiles', async ({page, request}) => {
    for (const [id, dummy] of [['one', 'x'], ['two', 'y']]) {
        await api(request, 'POST', '/peripheral-profiles', {
            id, driver: PERIPHERAL, display_name: `Server ${id}`, params: {dummy}
        })
    }
    await api(request, 'POST', '/peripherals', {name: 'e2e_p', driver: PERIPHERAL, params: {dummy: 'x'}})
    await page.goto('/ui/peripherals/e2e_p')
    const dummy = page.getByTestId('param-dummy')
    const pick = async (name: string) => {
        await page.getByTestId('peripheral-profile').click()
        await page.getByRole('option', {name}).click()
    }

    // The same value as in the profile goes away, and comes back without it
    await pick('Server one')
    await expect(dummy).toContainText('From the profile')
    await pick('Server two')
    await expect(dummy).toContainText('Differs from the profile, which has "y"')
    await pick('None')
    await expect(param(page, 'dummy')).toHaveValue('x')
    await expect(page.getByTestId('peripheral-apply')).toBeHidden()

    await pick('Server one')
    await page.getByTestId('peripheral-apply').click()
    await expect(page.getByTestId('peripheral-apply')).toBeHidden()
    expect((await list(request, 'peripherals'))[0]).toMatchObject({profile_id: 'one', params: {}})
    await page.getByTestId('peripheral-open-profile').click()
    await expect(page).toHaveURL(/\/profiles\/peripherals\/one$/)
    await page.goBack()
    await page.getByTestId('peripheral-all-profiles').click()
    await expect(page).toHaveURL(/\/profiles\/peripherals$/)
})

test('tells where own values differ from those of the profile', async ({page, request}) => {
    const ports = {power: {reg: 'r1'}, level: {reg: 'r2', factor: 2}}
    await api(request, 'POST', '/peripheral-profiles', {
        id: 'meter', driver: METER, display_name: 'Meter', params: {host: 'a', ports}
    })
    await api(request, 'POST', '/peripherals', {
        name: 'e2e_p', driver: METER, profile_id: 'meter',
        params: {host: 'a', ports: {...ports, level: {reg: 'r1', factor: 2}}}
    })
    await page.goto('/ui/peripherals/e2e_p')
    const source = (name: string) => page.getByTestId(`param-${name}`).getByTestId('param-source')
    await expect(source('host')).toHaveText('Same as in the profile')
    await expect(source('ports')).toHaveText('Differs from the profile in level › Register')
    await page.getByTestId('param-ports').getByTestId('param-reset').click()
    await expect(source('ports')).toHaveText('From the profile')
})

test('keeps the values of the profile when leaving it, secrets included', async ({page, request}) => {
    await api(request, 'POST', '/peripheral-profiles', {
        id: 'one', driver: PERIPHERAL, display_name: 'Server one', params: {dummy: 'x', password: 'p1'}
    })
    await api(request, 'POST', '/peripherals', {name: 'e2e_p', driver: PERIPHERAL, profile_id: 'one', params: {}})
    await page.goto('/ui/peripherals/e2e_p')
    await page.getByTestId('peripheral-profile').click()
    await page.getByRole('option', {name: 'None'}).click()
    await expect(param(page, 'dummy')).toHaveValue('x')
    await page.getByTestId('peripheral-apply').click()
    await expect(page.getByTestId('peripheral-apply')).toBeHidden()

    expect((await list(request, 'peripherals'))[0]).toMatchObject({
        profile_id: null, params: {dummy: 'x', password: 'p1'}
    })
})

test('a copy keeps the profile, and the JSON view refuses an unknown one', async ({page, request}) => {
    await addPush(request)
    await api(request, 'POST', '/event-handlers', {id: 'alarm', driver: NOTIFIER, profile_id: 'push', params: {}})
    await page.goto('/ui/event-handlers/alarm/duplicate')
    await expect(page.getByTestId('add-handler-profile')).toContainText('Push Account')
    await page.getByTestId('add-handler-view').getByText('JSON').click()
    const text = page.getByTestId('add-handler-json')
    const json = await text.inputValue()
    await text.fill(json.replace('push', 'gone'))
    await expect(page.getByTestId('add-handler-problems')).toContainText('profile_id: There is no such profile')
    await text.fill(json)
    await page.getByTestId('add-handler-submit').click()
    await expect(page).toHaveURL(/\/event-handlers$/)
    expect((await list(request, 'event-handlers')).map(h => (h as Info & {profile_id: string}).profile_id))
        .toEqual(['push', 'push'])
})

test('creates a profile from an event handler, and uses it for others like it', async ({page, request}) => {
    const add = (id: string, params: Record<string, unknown>) => (
        api(request, 'POST', '/event-handlers', {id, driver: NOTIFIER, display_name: `Handler ${id}`, params})
    )
    await add('a', {api_key: 'k1', recipients: ['ana']})
    await add('b', {api_key: 'k1', recipients: ['dan']})
    await add('c', {api_key: 'k1'})
    await add('d', {api_key: 'other'})
    await page.goto('/ui/event-handlers/a')
    await chooseMenuAction(page, 'handler-create-profile')
    const dialog = page.getByTestId('create-profile-dialog')
    await expect(dialog.locator('[data-choice="api_key"]')).not.toContainText('k1')
    await expect(page.getByTestId('create-profile-submit')).toBeDisabled()
    await page.getByTestId('create-profile-name').fill('Family')
    await dialog.locator('[data-choice="recipients"]').getByRole('switch').click()
    await page.getByTestId('create-profile-submit').click()

    // Only the one with another secret is not offered
    await expect(dialog.locator('[data-choice]')).toHaveText(['Handler b', 'Handler c'])
    await dialog.locator('[data-choice="c"]').getByRole('switch').click()
    await page.getByTestId('create-profile-submit').click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId('handler-profile')).toContainText('Family')
    await expect(page.getByTestId('param-api_key')).toContainText('From the profile')
    await expect(page.getByTestId('handler-apply')).toBeHidden()

    const [profile] = await list(request, 'event-handler-profiles')
    expect(profile).toMatchObject({display_name: 'Family', params: {api_key: 'k1'}})
    const handlers = await list(request, 'event-handlers') as (Info & {profile_id: string | null})[]
    expect(Object.fromEntries(handlers.map(h => [h.id, [h.profile_id, h.params]]))).toEqual({
        a: [profile!.id, {recipients: ['ana']}], b: [profile!.id, {recipients: ['dan']}],
        c: [null, {api_key: 'k1'}], d: [null, {api_key: 'other'}]
    })

    // It has a profile now
    await page.getByTestId('page-menu').click()
    await expect(page.getByTestId('handler-remove')).toBeVisible()
    await expect(page.getByTestId('handler-create-profile')).toHaveCount(0)
})

test('creates a profile from a peripheral, but not while it is being changed', async ({page, request}) => {
    await api(request, 'POST', '/peripherals', {name: 'e2e_p', driver: PERIPHERAL, params: {dummy: 'x'}})
    await page.goto('/ui/peripherals/e2e_p')
    await param(page, 'dummy').fill('y')
    await page.getByTestId('page-menu').click()
    await expect(page.getByTestId('peripheral-create-profile')).toHaveAttribute('data-disabled')
    await page.keyboard.press('Escape')
    await page.getByTestId('peripheral-discard').click()

    await chooseMenuAction(page, 'peripheral-create-profile')
    await expect(page.locator('[data-choice="dummy"]')).toContainText('x')
    await page.getByTestId('create-profile-name').fill('Server')
    await page.getByTestId('create-profile-name').press('Enter')
    await expect(page.getByTestId('create-profile-dialog')).toBeHidden()
    await expect(page.getByTestId('param-dummy')).toContainText('From the profile')
    expect((await list(request, 'peripherals'))[0]!.params).toEqual({})
})
