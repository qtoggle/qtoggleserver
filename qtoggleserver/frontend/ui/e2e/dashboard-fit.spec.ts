import type {APIRequestContext, Page} from '@playwright/test'

import type {DashboardNode, DashboardPanel} from '../src/api/types'

import {expect, test} from './fixtures'
import {api, makeSampleDashboard, SAMPLE_PANELS} from './setup'

// Eight widgets in a row, two cells wide each, across a panel 16 cells wide.
const WIDE = {type: 'panel', name: 'Wide', width: 16, height: 2, widgets: Array.from({length: 8}, (_, i) => ({
    type: 'TextIndicator', id: `w${i}`, label: `W${i}`, left: 2 * i, top: 0, width: 2, height: 1,
    config: {portId: 'temp1'}
}))}

async function panel(request: APIRequestContext): Promise<DashboardPanel | undefined> {
    const roots: DashboardNode[] = await (await request.get('/api/frontend/dashboard/panels')).json()
    return roots.find(n => n.name === 'Wide') as DashboardPanel | undefined
}

async function box(page: Page, testId: string): Promise<{x: number, y: number, width: number, height: number}> {
    return (await page.getByTestId(testId).boundingBox())!
}

async function open(page: Page, request: APIRequestContext, fit?: object, padding?: object): Promise<void> {
    await makeSampleDashboard(request)
    await api(request, 'PUT', '/frontend/dashboard/panels', [...SAMPLE_PANELS, {...WIDE, fit, padding}])
    await page.goto('/ui/dashboard/wide')
    await expect(page.getByTestId('panel-grid')).toBeVisible()
}

test('fits the width on both screen shapes by default', async ({page, request}) => {
    await page.setViewportSize({width: 1200, height: 700})
    await open(page, request)
    await expect(page.getByTestId('panel-room')).toHaveAttribute('data-fit', 'width')
    await page.setViewportSize({width: 390, height: 800})
    await expect(page.getByTestId('panel-room')).toHaveAttribute('data-fit', 'width')
})

test('fits the whole panel', async ({page, request}) => {
    await page.setViewportSize({width: 1200, height: 700})
    await open(page, request, {landscape: 'both'})
    await expect(page.getByTestId('panel-room')).toHaveAttribute('data-fit', 'both')
    const room = await box(page, 'panel-room')
    const grid = await box(page, 'panel-grid')
    expect(grid.width).toBeLessThanOrEqual(room.width)
    expect(grid.height).toBeLessThanOrEqual(room.height)
    // The panel is wider than the room's shape, so it fills the width.
    expect(grid.width).toBeGreaterThan(room.width - 16)

    // A shorter window shrinks the panel, instead of the page scrolling.
    await page.setViewportSize({width: 1200, height: 180})
    await expect.poll(async () => (await box(page, 'panel-grid')).height).toBeLessThan(grid.height)
    const scroll = page.locator('.app-scroll')
    expect(await scroll.evaluate(e => e.scrollHeight <= e.clientHeight)).toBe(true)
    expect((await box(page, 'panel-grid')).height).toBeLessThanOrEqual((await box(page, 'panel-room')).height)
})

test('rearranges the panel on portrait screens, and shows the saved layout while editing', async ({page, request}) => {
    await page.setViewportSize({width: 390, height: 800})
    await open(page, request, {portrait: 'reflow'})
    await expect(page.getByTestId('panel-room')).toHaveAttribute('data-fit', 'reflow')
    const room = await box(page, 'panel-room')
    const cell = Number(await page.getByTestId('panel-grid').getAttribute('data-cell-size'))
    expect(cell).toBeGreaterThanOrEqual(64)
    // The last widget moved down below the first ones, inside the room.
    const first = (await page.locator('[data-widget="w0"]').boundingBox())!
    const last = (await page.locator('[data-widget="w7"]').boundingBox())!
    expect(last.y).toBeGreaterThan(first.y + first.height - 1)
    expect(last.x + last.width).toBeLessThanOrEqual(room.x + room.width + 1)

    await page.getByTestId('edit-toggle').click()
    await expect(page.getByTestId('panel-room')).toHaveAttribute('data-fit', 'width')
    // Widgets slide back to their saved cells, all in one row.
    const top = async (id: string): Promise<number> => (await page.locator(`[data-widget="${id}"]`).boundingBox())!.y
    await expect.poll(async () => Math.abs(await top('w7') - await top('w0'))).toBeLessThan(1)
})

test('fits the height and scrolls sideways', async ({page, request}) => {
    await page.setViewportSize({width: 1200, height: 700})
    await open(page, request, {landscape: 'height'})
    const room = page.getByTestId('panel-room')
    await expect(room).toHaveAttribute('data-fit', 'height')
    expect(await room.evaluate(e => e.scrollWidth > e.clientWidth)).toBe(true)
    expect((await box(page, 'panel-grid')).height).toBeGreaterThan((await box(page, 'panel-room')).height - 16)
})

test('pads the side the panel fits', async ({page, request}) => {
    await page.setViewportSize({width: 1200, height: 700})
    for (const fit of ['width', 'both']) {
        await open(page, request, {landscape: fit}, {landscape: 10})
        await expect(page.getByTestId('panel-room')).toHaveAttribute('data-fit', fit)
        // The panel is wider than the room's shape, so the padding goes left and right.
        const room = await box(page, 'panel-room')
        const grid = await box(page, 'panel-grid')
        expect(Math.abs(grid.width - 0.8 * room.width)).toBeLessThan(16)
        expect(Math.abs(grid.x - room.x - (room.x + room.width - grid.x - grid.width))).toBeLessThan(2)
    }

    // Fitting the height, the padding goes above and below.
    await open(page, request, {landscape: 'height'}, {landscape: 10})
    const room = await box(page, 'panel-room')
    const grid = await box(page, 'panel-grid')
    expect(Math.abs(grid.height - 0.8 * room.height)).toBeLessThan(3)
    expect(Math.abs(grid.y - room.y - (room.y + room.height - grid.y - grid.height))).toBeLessThan(2)
})

test('uses the padding of the screen shape', async ({page, request}) => {
    await page.setViewportSize({width: 390, height: 800})
    await open(page, request, undefined, {landscape: 10})
    let room = await box(page, 'panel-room')
    expect(Math.abs((await box(page, 'panel-grid')).width - room.width)).toBeLessThan(16)

    await open(page, request, undefined, {landscape: 10, portrait: 20})
    room = await box(page, 'panel-room')
    expect(Math.abs((await box(page, 'panel-grid')).width - 0.6 * room.width)).toBeLessThan(16)

    await page.setViewportSize({width: 1200, height: 700})
    await expect.poll(async () => {
        const [r, g] = [await box(page, 'panel-room'), await box(page, 'panel-grid')]
        return Math.abs(g.width - 0.8 * r.width)
    }).toBeLessThan(16)
})

test('keeps the closed side panel out of the way until it is gone', async ({page, request}) => {
    await page.setViewportSize({width: 1200, height: 700})
    await open(page, request)
    await page.getByTestId('edit-toggle').click()
    await page.locator('[data-widget="w0"] [data-testid="widget-edit"]').click()
    await expect(page.getByTestId('widget-config')).toBeVisible()
    // Back in its open place, it would take a click that is meant for a button of the page.
    const left = page.getByRole('dialog').evaluate(panel => new Promise<number>((resolve) => {
        panel.addEventListener('animationend', () => {
            if (panel.dataset.state === 'closed') {
                resolve(panel.getBoundingClientRect().left)
            }
        }, {capture: true})
    }))
    await page.getByTestId('widget-config-done').click()
    expect(await left).toBeGreaterThanOrEqual(1200)
})

test('saves the fit choices and the padding, and keeps them when a widget changes', async ({page, request}) => {
    await page.setViewportSize({width: 1200, height: 700})
    await open(page, request)
    await page.getByTestId('edit-toggle').click()
    await page.getByTestId('panel-settings-open').click()
    // Each screen shape has its own group of fields.
    const landscape = page.getByRole('group', {name: 'Landscape Screens'})
    await expect(landscape.getByText('Fit', {exact: true})).toBeVisible()
    const portrait = page.getByRole('group', {name: 'Portrait Screens'})
    await expect(portrait.getByTestId('panel-padding-portrait')).toBeVisible()
    await landscape.getByTestId('panel-fit-landscape').click()
    await page.getByRole('option', {name: 'Fit the Whole Panel'}).click()
    // Stepping toward 10 lands on it at 9; the next step moves off it.
    const padding = page.getByTestId('panel-padding-landscape').getByRole('slider')
    await padding.focus()
    for (let i = 0; i < 9; i++) {
        await padding.press('ArrowRight')
    }
    await expect(padding).toHaveAttribute('aria-valuenow', '10')
    await padding.press('ArrowRight')
    await expect(padding).toHaveAttribute('aria-valuenow', '11')
    await padding.press('ArrowLeft')
    await expect(padding).toHaveAttribute('aria-valuenow', '10')
    const portraitPadding = page.getByTestId('panel-padding-portrait').getByRole('slider')
    await portraitPadding.focus()
    for (let i = 0; i < 5; i++) {
        await portraitPadding.press('ArrowRight')
    }
    await expect(portraitPadding).toHaveAttribute('aria-valuenow', '5')
    await page.getByTestId('panel-settings-save').click()
    await expect.poll(async () => (await panel(request))?.fit).toEqual({landscape: 'both', portrait: 'width'})
    expect((await panel(request))?.padding).toEqual({landscape: 10, portrait: 5})
    await expect(page.getByTestId('panel-room')).toHaveAttribute('data-fit', 'both')

    await page.locator('[data-widget="w0"] [data-testid="widget-edit"]').click()
    const config = page.getByTestId('widget-config')
    await config.getByTestId('widget-label').fill('Changed')
    await config.getByTestId('widget-config-done').click()
    await expect.poll(async () => (await panel(request))?.widgets?.[0]?.label).toBe('Changed')
    expect((await panel(request))?.fit).toEqual({landscape: 'both', portrait: 'width'})
    expect((await panel(request))?.padding).toEqual({landscape: 10, portrait: 5})

    // Back to the defaults: the fields go away.
    await page.getByTestId('panel-settings-open').click()
    await page.getByTestId('panel-fit-landscape').click()
    await page.getByRole('option', {name: 'Fit the Width', exact: true}).click()
    await page.getByTestId('panel-padding-landscape').getByRole('slider').press('Home')
    await page.getByTestId('panel-padding-portrait').getByRole('slider').press('Home')
    await page.getByTestId('panel-settings-save').click()
    await expect.poll(async () => (await panel(request))?.fit).toBeUndefined()
    expect((await panel(request))?.padding).toBeUndefined()
})
