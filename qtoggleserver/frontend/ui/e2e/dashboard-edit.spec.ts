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
    await api(request, 'PUT', '/frontend/dashboard/panels', [...SAMPLE_PANELS, SCRATCH, {type: 'panel', name: 'Empty'}])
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

test('adds a widget from the picker and configures it', async ({page, request}) => {
    await page.getByTestId('add-widget').click()
    await page.getByTestId('pick-OnOffButton').click()
    const config = page.getByTestId('widget-config')
    await expect(config).toBeVisible()
    // The first free spot, between the two widgets.
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[2])
        .toMatchObject({type: 'OnOffButton', left: 1, top: 0, width: 1, height: 1})

    await config.getByTestId('port-field').click()
    await page.getByPlaceholder('Search…').fill('rel')
    await page.getByRole('option', {name: /^relay1/}).click()
    // The label follows the picked port.
    await expect(config.getByTestId('widget-label')).toHaveValue('relay1')
    await config.getByTestId('inverted').click()
    await config.getByTestId('widget-config-done').click()
    await expect(config).toBeHidden()
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[2]).toMatchObject({
        label: 'relay1', config: {portId: 'relay1', inverted: true}
    })
})

test('opens a widget config by clicking, and duplicates the widget', async ({page, request}) => {
    await page.locator('[data-widget="s2"] [data-testid="widget-edit"]').click()
    const config = page.getByTestId('widget-config')
    await config.getByTestId('widget-label').fill('Changed')
    await expect(page.locator('[data-widget="s2"]')).toContainText('Changed')
    await config.getByTestId('widget-duplicate').click()
    await expect(config.getByTestId('widget-label')).toHaveValue('Changed')
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.map(w => w.label))
        .toEqual(['One', 'Changed', 'Changed'])
    const copy = (await panel(request, 'Scratch'))!.widgets![2]!
    expect(copy.id).toMatch(/^[0-9a-f]{8}$/)
    expect(copy).toMatchObject({left: 1, top: 0, config: {portId: 'temp1'}})
})

test('opens empty panels in edit mode', async ({page}) => {
    await page.goto('/ui/dashboard/empty')
    await expect(page.getByTestId('add-widget')).toBeVisible()
})

test('moves a radio widget that grows over the panel edge', async ({page, request}) => {
    await page.getByTestId('add-widget').click()
    await page.getByTestId('pick-RadioButtons').click()
    const config = page.getByTestId('widget-config')
    // Two buttons, 2×1: too wide for the gap between the widgets, so it goes on the next row.
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[2]).toMatchObject({left: 0, top: 1})
    await config.getByTestId('list-add').click()
    await config.getByLabel('Vertical').check()
    // Three buttons, 1×3, don't fit from row 1 of 3; the first free spot is the gap at the top.
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[2]).toMatchObject({
        left: 1, top: 0, config: {vertical: true, values: [0, 0, 1]}
    })
})
