import type {APIRequestContext, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {api, chooseMenuAction} from './setup'

const NOTIFIER = 'e2e_event_handlers.E2ENotifier'
const PERIPHERAL = 'e2e_peripherals.E2EPeripheral'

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
