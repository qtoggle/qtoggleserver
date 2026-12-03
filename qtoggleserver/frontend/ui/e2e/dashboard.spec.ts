import type {APIRequestContext} from '@playwright/test'

import {expect, LOGGED_OUT, test} from './fixtures'
import {api, login, makeSampleDashboard, portValue, SAMPLE_PANELS} from './setup'

test.beforeEach(async ({request}) => {
    await makeSampleDashboard(request)
})

test('navigates from a group to its panel', async ({page}) => {
    await page.goto('/ui/dashboard')
    await page.getByText('Home').click()
    await page.getByText('Main').click()
    await expect(page).toHaveURL(/\/ui\/dashboard\/home\/main$/)
    await expect(page.locator('[data-widget="w2"]').getByTestId('widget-label')).toHaveText('Temp')
})

test('turns a port on from an on/off button', async ({page, request}) => {
    await api(request, 'PATCH', '/ports/relay1/value', false)
    await page.goto('/ui/dashboard/home/main')
    const track = page.locator('[data-widget="w1"]').getByTestId('onoff-track')
    await expect(track).toHaveAttribute('data-on', 'false')
    await track.click()
    await expect(track).toHaveAttribute('data-on', 'true')
    await expect.poll(() => portValue(request, 'relay1')).toBe(true)
})

test('shows values changed on the server', async ({page, request}) => {
    await api(request, 'PATCH', '/ports/temp1/value', 21)
    await page.goto('/ui/dashboard/home/main')
    const text = page.locator('[data-widget="w2"]').getByTestId('text')
    await expect(text).toContainText('21')
    await api(request, 'PATCH', '/ports/temp1/value', 33)
    await expect(text).toContainText('33')
})

test.describe('logging in', () => {
    // These tests use the login page for real; the others start with a logged-in browser.
    test.use({storageState: LOGGED_OUT})

    test('logs the admin in with an empty password and remembers it', async ({page}) => {
        await login(page)
        await page.goto('/ui/dashboard/home/main')
        await expect(page.locator('[data-widget="w1"]').getByTestId('onoff-track')).toBeVisible()
        await expect(page.locator('[data-widget="w1"]').getByTestId('widget-glass')).toHaveCount(0)
    })

    test('keeps view-only users from changing values', async ({page, request}) => {
        await api(request, 'PATCH', '/device', {viewonly_password: 'view'})
        try {
            await login(page, 'viewonly', 'view')
            await page.goto('/ui/dashboard/home/main')
            const widget = page.locator('[data-widget="w1"]')
            await expect(widget.getByTestId('onoff-track')).toBeVisible()
            // A glass pane covers widgets the user can't use.
            await expect(widget.getByTestId('widget-glass')).toBeAttached()
        }
        finally {
            await api(request, 'PATCH', '/device', {viewonly_password: ''})
        }
    })
})

test('shows that data is loading until the server has answered', async ({page}) => {
    await page.route('**/api/ports', async (route) => {
        await new Promise(resolve => setTimeout(resolve, 1500))
        await route.continue()
    })
    await page.goto('/ui/dashboard')
    await expect(page.getByTestId('loading')).toBeVisible()
    await expect(page.getByTestId('loading')).toBeHidden()
    await expect(page.getByTestId('breadcrumbs')).toBeVisible()
})

test.describe('default panel', () => {
    const PANELS = [{type: 'group', name: 'Home', children: [
        {type: 'panel', name: 'Main', widgets: []}, {type: 'panel', name: 'Other', widgets: []}
    ]}]
    const prefs = async (request: APIRequestContext): Promise<Record<string, unknown>> =>
        (await request.get('/api/frontend/prefs')).json()
    let original: Record<string, unknown>

    test.beforeEach(async ({request}) => {
        original = await prefs(request)
        await api(request, 'PUT', '/frontend/dashboard/panels', PANELS)
        await api(request, 'PUT', '/frontend/prefs', {...original, dashboard: {default_panel: ['home', 'main']}})
    })

    test.afterEach(async ({request}) => {
        await api(request, 'PUT', '/frontend/prefs', original)
        await api(request, 'PUT', '/frontend/dashboard/panels', SAMPLE_PANELS)
    })

    test('shows a star on each panel row and sets the default from it without opening the panel', async ({
        page, request
    }) => {
        await page.goto('/ui/dashboard/home')
        const star = (name: string) => page.locator(`[data-node="${name}"]`).getByTestId('default-star')
        await expect(star('Main')).toHaveAttribute('data-default', 'true')
        await expect(star('Other')).toHaveAttribute('data-default', 'false')
        await star('Other').hover()
        await expect(page.getByRole('tooltip')).toHaveText('Make this the panel that opens first')
        await star('Other').click()
        await expect(star('Other')).toHaveAttribute('data-default', 'true')
        await expect(star('Main')).toHaveAttribute('data-default', 'false')
        await expect(page).toHaveURL(/\/ui\/dashboard\/home$/)
        await expect.poll(async () => (await prefs(request)).dashboard).toEqual({default_panel: ['home', 'other']})
    })

    test('has no star on groups, and the top bar star sets the default too', async ({page, request}) => {
        await page.goto('/ui/dashboard')
        await expect(page.locator('[data-node="Home"]').getByTestId('default-star')).toHaveCount(0)
        await page.goto('/ui/dashboard/home/other')
        const star = page.getByTestId('set-default')
        await expect(star).toHaveAttribute('data-default', 'false')
        await star.click()
        await expect(star).toHaveAttribute('data-default', 'true')
        await expect.poll(async () => (await prefs(request)).dashboard).toEqual({default_panel: ['home', 'other']})
    })
})
