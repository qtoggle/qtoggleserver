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

async function open(page: Page, request: APIRequestContext, fit?: object): Promise<void> {
    await makeSampleDashboard(request)
    await api(request, 'PUT', '/frontend/dashboard/panels', [...SAMPLE_PANELS, {...WIDE, fit}])
    await page.goto('/ui/dashboard/wide')
    await expect(page.getByTestId('panel-grid')).toBeVisible()
}

test('fits the whole panel on landscape screens by default', async ({page, request}) => {
    await page.setViewportSize({width: 1200, height: 700})
    await open(page, request)
    await expect(page.getByTestId('panel-room')).toHaveAttribute('data-fit', 'both')
    const room = await box(page, 'panel-room')
    const grid = await box(page, 'panel-grid')
    expect(grid.width).toBeLessThanOrEqual(room.width)
    expect(grid.height).toBeLessThanOrEqual(room.height)
    // The panel is wider than the room's shape, so it fills the width.
    expect(grid.width).toBeGreaterThan(room.width - 16)

    // A shorter window shrinks the panel, instead of the page scrolling.
    await page.setViewportSize({width: 1200, height: 220})
    await expect.poll(async () => (await box(page, 'panel-grid')).height).toBeLessThan(grid.height)
    const scroll = page.locator('.app-scroll')
    expect(await scroll.evaluate(e => e.scrollHeight <= e.clientHeight)).toBe(true)
    expect((await box(page, 'panel-grid')).height).toBeLessThanOrEqual((await box(page, 'panel-room')).height)
})

test('rearranges the panel on portrait screens, and shows the saved layout while editing', async ({page, request}) => {
    await page.setViewportSize({width: 390, height: 800})
    await open(page, request)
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

test('saves the fit choices, and keeps them when a widget changes', async ({page, request}) => {
    await page.setViewportSize({width: 1200, height: 700})
    await open(page, request)
    await page.getByTestId('edit-toggle').click()
    await page.getByTestId('panel-settings-open').click()
    await page.getByTestId('panel-fit-landscape').click()
    await page.getByRole('option', {name: 'Fit the width', exact: true}).click()
    await page.getByTestId('panel-settings-save').click()
    await expect.poll(async () => (await panel(request))?.fit).toEqual({landscape: 'width', portrait: 'reflow'})
    await expect(page.getByTestId('panel-room')).toHaveAttribute('data-fit', 'width')

    await page.locator('[data-widget="w0"] [data-testid="widget-edit"]').click()
    const config = page.getByTestId('widget-config')
    await config.getByTestId('widget-label').fill('Changed')
    await config.getByTestId('widget-config-done').click()
    await expect.poll(async () => (await panel(request))?.widgets?.[0]?.label).toBe('Changed')
    expect((await panel(request))?.fit).toEqual({landscape: 'width', portrait: 'reflow'})

    // Back to the defaults: the field goes away.
    await page.getByTestId('panel-settings-open').click()
    await page.getByTestId('panel-fit-landscape').click()
    await page.getByRole('option', {name: 'Fit the whole panel'}).click()
    await page.getByTestId('panel-settings-save').click()
    await expect.poll(async () => (await panel(request))?.fit).toBeUndefined()
})
