import type {APIRequestContext, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {api, chooseMenuAction} from './setup'

const PORT = 'confirm_port'

test.beforeEach(async ({request}) => {
    await api(request, 'POST', '/ports', {id: PORT, type: 'number'})
    await api(request, 'PATCH', `/ports/${PORT}`, {display_name: 'Garden temperature'})
})

test.afterEach(async ({request}) => {
    await request.delete(`/api/ports/${PORT}`)
})

async function openRemoveDialog(page: Page, request: APIRequestContext): Promise<void> {
    const device = (await (await request.get('/api/device')).json()).name
    await page.goto(`/ui/ports/${device}/${PORT}`)
    await chooseMenuAction(page, 'port-remove')
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
}

test('shows what is removed, and Cancel has the focus so Enter does not remove', async ({page, request}) => {
    await openRemoveDialog(page, request)
    await expect(page.getByTestId('confirm-title')).toHaveText('Remove port Garden temperature?')
    await expect(page.getByTestId('confirm-title').locator('em')).toHaveText('Garden temperature')
    await expect(page.getByTestId('confirm-text')).toHaveText('This virtual port and its value will be deleted.')
    await expect(page.getByTestId('confirm-yes')).toHaveText('Remove port')
    await expect(page.getByTestId('confirm-typed')).toHaveCount(0)
    await expect(page.getByTestId('confirm-cancel')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('confirm-dialog')).toBeHidden()
    expect((await request.get(`/api/ports/${PORT}`)).status()).toBe(200)
})

test('closes with Escape and with the Back button, and removes nothing', async ({page, request}) => {
    await openRemoveDialog(page, request)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('confirm-dialog')).toBeHidden()
    const url = page.url()

    await chooseMenuAction(page, 'port-remove')
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('confirm-dialog')).toBeHidden()
    expect(page.url()).toBe(url)
    expect((await request.get(`/api/ports/${PORT}`)).status()).toBe(200)
})

test('runs the action from the red button', async ({page, request}) => {
    await openRemoveDialog(page, request)
    await page.getByTestId('confirm-yes').click()
    await expect(page).toHaveURL(/\/ui\/ports\/[^/]+$/)
    await expect.poll(async () => (await request.get(`/api/ports/${PORT}`)).status()).toBe(404)
})

test('asks for the exact name before a factory reset, then sends it', async ({page}) => {
    const bodies: unknown[] = []
    await page.route('**/api/reset', (route) => {
        bodies.push(route.request().postDataJSON())
        return route.fulfill({status: 204})
    })
    await page.goto('/ui/settings')
    await chooseMenuAction(page, 'tool-factory-reset')
    const name = await page.getByTestId('confirm-title').locator('em').innerText()
    await expect(page.getByTestId('confirm-yes')).toHaveText('Reset device')
    await expect(page.getByTestId('confirm-yes')).toBeDisabled()
    // Case matters.
    await page.getByTestId('confirm-typed').fill(name.toUpperCase() === name ? name.toLowerCase() : name.toUpperCase())
    await expect(page.getByTestId('confirm-yes')).toBeDisabled()
    await page.getByTestId('confirm-typed').fill(name.slice(0, -1))
    await expect(page.getByTestId('confirm-yes')).toBeDisabled()
    await page.getByTestId('confirm-typed').fill(name)
    await expect(page.getByTestId('confirm-yes')).toBeEnabled()
    // Enter in the field confirms too.
    await page.getByTestId('confirm-typed').press('Enter')
    await expect.poll(() => bodies).toEqual([{factory: true}])
})
