import {expect, test} from '@playwright/test'

import {api, login, makeSampleDashboard, portValue} from './setup'

test.beforeEach(async ({request}) => {
    await makeSampleDashboard(request)
})

test('navigates from a group to its panel', async ({page}) => {
    await login(page)
    await page.goto('/ui/dashboard')
    await page.getByText('Home').click()
    await page.getByText('Main').click()
    await expect(page).toHaveURL(/\/ui\/dashboard\/home\/main$/)
    await expect(page.locator('[data-widget="w2"]').getByTestId('widget-label')).toHaveText('Temp')
})

test('turns a port on from an on/off button', async ({page, request}) => {
    await api(request, 'PATCH', '/ports/relay1/value', false)
    await login(page)
    await page.goto('/ui/dashboard/home/main')
    const track = page.locator('[data-widget="w1"]').getByTestId('onoff-track')
    await expect(track).toHaveAttribute('data-on', 'false')
    await track.click()
    await expect(track).toHaveAttribute('data-on', 'true')
    await expect.poll(() => portValue(request, 'relay1')).toBe(true)
})

test('shows values changed on the server', async ({page, request}) => {
    await api(request, 'PATCH', '/ports/temp1/value', 21)
    await login(page)
    await page.goto('/ui/dashboard/home/main')
    const text = page.locator('[data-widget="w2"]').getByTestId('text')
    await expect(text).toContainText('21')
    await api(request, 'PATCH', '/ports/temp1/value', 33)
    await expect(text).toContainText('33')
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

test('shows that data is loading until the server has answered', async ({page}) => {
    await page.route('**/api/ports', async (route) => {
        await new Promise(resolve => setTimeout(resolve, 1500))
        await route.continue()
    })
    await login(page)
    await expect(page.getByTestId('loading')).toBeVisible()
    await expect(page.getByTestId('loading')).toBeHidden()
    await expect(page.getByTestId('breadcrumbs')).toBeVisible()
})
