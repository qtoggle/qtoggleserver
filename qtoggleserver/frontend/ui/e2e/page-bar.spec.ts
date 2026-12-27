import type {Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {makeSampleDashboard} from './setup'

async function openRelay(page: Page): Promise<void> {
    await page.goto('/ui/ports')
    await page.locator('[data-device]').first().click()
    await page.locator('[data-port="relay1"]').click()
    await expect(page).toHaveURL(/\/relay1$/)
}

test.beforeEach(async ({request}) => {
    await makeSampleDashboard(request)
})

test('shows the path and the port\'s status in the top bar, also after scrolling', async ({page}) => {
    await page.setViewportSize({width: 1100, height: 400})
    await openRelay(page)
    const bar = page.getByTestId('top-bar')
    await expect(bar.getByTestId('breadcrumbs').getByRole('link')).toHaveCount(2)
    await expect(bar.getByTestId('port-title')).toHaveText('relay1')
    await expect(bar.getByTestId('port-title').locator('[data-status="online"]')).toBeVisible()
    await expect(page.getByRole('heading', {level: 1})).toHaveText('relay1')

    await page.locator('.app-scroll').evaluate((e) => {
        e.scrollTop = e.scrollHeight
    })
    await expect(bar.getByTestId('port-title')).toBeInViewport()
})

test('names the window after the page', async ({page}) => {
    await openRelay(page)
    await expect(page).toHaveTitle(/ - relay1$/)
    await page.goto(page.url() + '/history')
    await expect(page).toHaveTitle(/ - relay1 History$/)
    await page.goto('/ui/settings')
    await expect(page).toHaveTitle(/ - Settings$/)
})

test('shows the section title on pages without a path', async ({page}) => {
    await page.goto('/ui/settings')
    await expect(page.getByTestId('top-bar').getByTestId('breadcrumbs')).toHaveText('Settings')
})

test('shows requests in flight as a sync icon in the top bar, sized like the other top bar buttons', async ({page}) => {
    await page.route('**/api/ports', async (route) => {
        await new Promise(resolve => setTimeout(resolve, 1500))
        await route.continue()
    })
    await page.goto('/ui/ports')
    const status = page.getByTestId('status')
    await expect(status).toHaveAttribute('data-state', 'syncing')
    const [own, other] = await Promise.all([status.boundingBox(), page.getByTestId('sidebar-collapse').boundingBox()])
    expect(own!.height).toBe(other!.height)
    expect(own!.width).toBe(other!.width)
    await expect(status).toHaveAttribute('data-state', 'ok')
})

test.describe('small screen', () => {
    test.beforeEach(async ({page}) => {
        await page.setViewportSize({width: 390, height: 700})
    })

    test('shows the menu on section pages and Up on deeper ones', async ({page}) => {
        await page.goto('/ui/ports')
        const bar = page.getByTestId('top-bar')
        await expect(bar.getByRole('button', {name: 'Open sidebar'})).toBeVisible()
        await expect(bar.getByTestId('up')).toHaveCount(0)

        await openRelay(page)
        await expect(bar.getByRole('button', {name: 'Open sidebar'})).toBeHidden()
        await expect(bar.getByTestId('up')).toBeVisible()
        await expect(bar.getByTestId('port-title')).toHaveText('relay1')
        await expect(bar.getByTestId('port-title').locator('[data-status="online"]')).toBeVisible()
    })

    test('shows where the page is above its name', async ({page}) => {
        const trail = page.getByTestId('page-trail')
        await page.goto('/ui/ports')
        await expect(page.getByTestId('breadcrumbs')).toHaveText('Ports')
        await expect(trail).toHaveCount(0)
        await openRelay(page)
        await expect(trail).toHaveText(/^Ports › \S/)
        await page.goto('/ui/profiles/peripherals/add/new')
        await expect(trail).toHaveText('Peripherals › Profiles')
    })

    test('names the history page after its port, with the port\'s status', async ({page}) => {
        await openRelay(page)
        await page.goto(page.url() + '/history')
        const title = page.getByTestId('top-bar').getByRole('heading', {level: 1})
        await expect(title).toHaveText('relay1 History')
        await expect(title.locator('[data-status="online"]')).toBeVisible()
    })

    test('goes back to the list it came from with Up', async ({page}) => {
        await openRelay(page)
        const length = await page.evaluate<number>('history.length')
        await page.getByTestId('up').click()
        await expect(page.locator('[data-port="relay1"]')).toBeVisible()
        await expect(page).toHaveURL(/\/ui\/ports\/[^/]+$/)
        // It went back, so it added no history entry.
        expect(await page.evaluate<number>('history.length')).toBe(length)
        await expect(page.getByTestId('up')).toBeVisible()
        await page.getByTestId('up').click()
        await expect(page).toHaveURL(/\/ui\/ports$/)
        await expect(page.getByTestId('up')).toBeHidden()
    })

    test('opens the parent with Up when the page was opened directly', async ({page}) => {
        await openRelay(page)
        const url = page.url()
        await page.goto('/ui/settings')
        await page.goto(url)
        await page.getByTestId('up').click()
        await expect(page).toHaveURL(/\/ui\/ports\/[^/]+$/)
        await page.goBack()
        await expect(page).toHaveURL(url)
    })
})
