import type {APIRequestContext, Page} from '@playwright/test'
import {expect, test} from '@playwright/test'

import type {DashboardNode, DashboardPanel} from '../src/api/types'

import {api, login, makeSampleDashboard, SAMPLE_PANELS} from './setup'

const SCRATCH = {type: 'panel', name: 'Scratch', width: 4, height: 3, keep: 'me', widgets: [
    {type: 'TextIndicator', id: 's1', label: 'One', left: 0, top: 0, config: {portId: 'temp1'}},
    {type: 'TextIndicator', id: 's2', label: 'Two', left: 2, top: 0, config: {portId: 'temp1'}}
]}

async function panel(request: APIRequestContext, name: string): Promise<DashboardPanel | undefined> {
    const roots: DashboardNode[] = await (await request.get('/api/frontend/dashboard/panels')).json()
    return roots.find(n => n.name === name) as DashboardPanel | undefined
}

/** Drag from the middle of an element by whole cells. */
async function dragBy(page: Page, selector: string, cells: number, rows: number): Promise<void> {
    const size = Number(await page.getByTestId('panel-grid').getAttribute('data-cell-size'))
    const box = (await page.locator(selector).boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + cells * size, y + rows * size, {steps: 5})
    await page.mouse.up()
}

test.beforeEach(async ({page, request}) => {
    await makeSampleDashboard(request)
    await api(request, 'PUT', '/frontend/dashboard/panels', [...SAMPLE_PANELS, SCRATCH])
    await login(page)
    await page.goto('/ui/dashboard/scratch')
    await page.getByTestId('edit-toggle').click()
})

test('moves and resizes a widget by whole cells', async ({page, request}) => {
    await dragBy(page, '[data-widget="s1"] [data-testid="widget-edit"]', 1, 1)
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[0]).toMatchObject({left: 1, top: 1})
    await dragBy(page, '[data-widget="s1"] [data-testid="widget-resize"]', 1, 1)
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[0])
        .toMatchObject({left: 1, top: 1, width: 2, height: 2})
    expect((await panel(request, 'Scratch'))?.keep).toBe('me')
})

test('refuses to drop a widget onto another', async ({page, request}) => {
    await dragBy(page, '[data-widget="s1"] [data-testid="widget-edit"]', 2, 0)
    await page.waitForTimeout(500)
    expect((await panel(request, 'Scratch'))?.widgets?.[0]).toMatchObject({left: 0, top: 0})
})

test('removes a widget after asking', async ({page, request}) => {
    await page.locator('[data-widget="s2"]').getByTestId('widget-remove').click()
    await page.getByTestId('widget-remove-confirm').click()
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.map(w => w.id)).toEqual(['s1'])
})

test('renames and resizes the panel, and keeps its widgets inside', async ({page, request}) => {
    // Number fields commit a typed value when they lose focus, as on a user's next click.
    const fill = async (label: string, value: string): Promise<void> => {
        await page.getByLabel(label).fill(value)
        await page.getByLabel(label).press('Tab')
    }
    await page.getByTestId('panel-settings-open').click()
    await fill('Width', '2')
    await expect(page.getByTestId('panel-settings-error')).toBeVisible()
    await fill('Width', '6')
    await fill('Name', 'Scratch 2')
    await expect(page.getByTestId('panel-settings-error')).toBeHidden()
    await page.getByTestId('panel-settings-save').click()
    await expect(page).toHaveURL(/\/ui\/dashboard\/scratch-2$/)
    await expect.poll(async () => (await panel(request, 'Scratch 2'))?.width).toBe(6)
})
