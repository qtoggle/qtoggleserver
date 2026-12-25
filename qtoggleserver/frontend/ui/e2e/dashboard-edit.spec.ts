import type {APIRequestContext, Page} from '@playwright/test'

import type {DashboardNode, DashboardPanel} from '../src/api/types'

import {expect, test} from './fixtures'
import {api, chooseMenuAction, expectDefaultPanel, makeSampleDashboard, SAMPLE_PANELS} from './setup'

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
    await page.goto('/ui/dashboard/scratch')
    await page.getByTestId('edit-toggle').click()
})

test('shows the resize grip without hovering', async ({page}) => {
    await expect(page.locator('[data-widget="s1"] [data-testid="widget-resize"] span')).toHaveCSS('opacity', '1')
})

test('moves and resizes a widget by whole cells', async ({page, request}) => {
    await dragBy(page, '[data-widget="s1"] [data-testid="widget-edit"]', 1, 1)
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[0]).toMatchObject({left: 1, top: 1})
    await dragBy(page, '[data-widget="s1"] [data-testid="widget-resize"]', 1, 1)
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[0])
        .toMatchObject({left: 1, top: 1, width: 2, height: 2})
    expect((await panel(request, 'Scratch'))?.keep).toBe('me')
})

test('follows the pointer while dragging and shows where it lands', async ({page}) => {
    const size = Number(await page.getByTestId('panel-grid').getAttribute('data-cell-size'))
    const box = (await page.locator('[data-widget="s1"]').boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + size * 0.4, y + size * 0.3, {steps: 4})
    await expect(page.getByTestId('drop-outline')).toHaveAttribute('data-ok', 'true')
    const moved = (await page.locator('[data-widget="s1"]').boundingBox())!
    expect(moved.x).toBeGreaterThan(box.x + size * 0.3)
    await page.mouse.move(x + size * 2, y, {steps: 4})
    await expect(page.getByTestId('drop-outline')).toHaveAttribute('data-ok', 'false')
    await page.mouse.up()
    await expect(page.getByTestId('drop-outline')).toHaveCount(0)
})

test('shows the size while resizing', async ({page}) => {
    const size = Number(await page.getByTestId('panel-grid').getAttribute('data-cell-size'))
    const box = (await page.locator('[data-widget="s1"] [data-testid="widget-resize"]').boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + size, box.y + box.height / 2 + size, {steps: 4})
    await expect(page.getByTestId('resize-badge')).toHaveText('2 × 2')
    await page.mouse.up()
    await expect(page.getByTestId('resize-badge')).toHaveCount(0)
})

test('refuses to drop a widget onto another', async ({page, request}) => {
    const box = (await page.locator('[data-widget="s1"]').boundingBox())!
    await dragBy(page, '[data-widget="s1"] [data-testid="widget-edit"]', 2, 0)
    const widget = page.locator('[data-widget="s1"]')
    // It slides back to where it started.
    await expect.poll(async () => (await widget.boundingBox())?.x).toBeCloseTo(box.x, 0)
    expect((await panel(request, 'Scratch'))?.widgets?.[0]).toMatchObject({left: 0, top: 0})
})

async function removeFromConfig(page: Page, id: string): Promise<void> {
    await page.locator(`[data-widget="${id}"] [data-testid="widget-edit"]`).click()
    await page.getByTestId('widget-config-remove').click()
    await page.getByTestId('confirm-yes').click()
}

test('asks before removing a widget, and keeps it when cancelled', async ({page, request}) => {
    const before = (await panel(request, 'Scratch'))!
    await page.locator('[data-widget="s2"] [data-testid="widget-edit"]').click()
    await page.getByTestId('widget-config-remove').click()
    await expect(page.getByTestId('confirm-title')).toHaveText('Remove widget Two?')
    await expect(page.getByTestId('confirm-yes')).toHaveText('Remove Widget')
    await page.getByTestId('confirm-cancel').click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    await expect(page.locator('[data-widget="s2"]')).toBeVisible()
    expect(await panel(request, 'Scratch')).toEqual(before)
})

test('removes a widget from its config and brings it back with Undo', async ({page, request}) => {
    const before = (await panel(request, 'Scratch'))!
    await removeFromConfig(page, 's2')
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.map(w => w.id)).toEqual(['s1'])
    await expect(page.getByText('Widget removed').first()).toBeVisible()
    await page.getByTestId('undo-remove').click()
    await expect.poll(async () => await panel(request, 'Scratch')).toEqual(before)
    await expect(page.locator('[data-widget="s2"]')).toBeVisible()
})

test('removes a widget from its config and undoes it with its unsaved changes', async ({page, request}) => {
    await page.locator('[data-widget="s2"] [data-testid="widget-edit"]').click()
    await page.getByTestId('widget-config').getByTestId('widget-label').fill('Renamed')
    await page.getByTestId('widget-config-remove').click()
    await expect(page.getByTestId('confirm-title')).toHaveText('Remove widget Renamed?')
    await page.getByTestId('confirm-yes').click()
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.map(w => w.id)).toEqual(['s1'])
    await page.getByTestId('undo-remove').click()
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets)
        .toMatchObject([{id: 's1'}, {id: 's2', label: 'Renamed', left: 2, top: 0}])
})

test('puts a removed widget back into a dashboard that changed meanwhile', async ({page, request}) => {
    await removeFromConfig(page, 's2')
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.length).toBe(1)
    // Another client moves the first widget over the removed one's spot and adds a panel.
    const current: DashboardNode[] = await (await request.get('/api/frontend/dashboard/panels')).json()
    const scratch = current.find(n => n.name === 'Scratch') as DashboardPanel
    const next = current.map(n => n === scratch
        ? {...scratch, widgets: [{...scratch.widgets![0]!, left: 2}]}
        : n)
    await api(request, 'PUT', '/frontend/dashboard/panels', [...next, {type: 'panel', name: 'Added', widgets: []}])
    await expect(page.locator('[data-widget="s1"]')).toBeVisible()
    await page.getByTestId('undo-remove').click()
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.map(w => [w.id, w.left]))
        .toEqual([['s1', 2], ['s2', 0]])
    expect(await panel(request, 'Added')).toBeTruthy()
})

test('says so when Undo cannot put a widget back', async ({page, request}) => {
    await removeFromConfig(page, 's2')
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.length).toBe(1)
    await api(request, 'PUT', '/frontend/dashboard/panels', SAMPLE_PANELS)
    await page.getByTestId('undo-remove').click()
    await expect(page.getByText('The panel is gone, so the widget cannot be put back.').first()).toBeVisible()
})

test('renames and resizes the panel, and keeps its widgets inside', async ({page, request}) => {
    // Number fields commit a typed value when they lose focus, as on a user's next click.
    const fill = async (label: string, value: string): Promise<void> => {
        await page.getByLabel(label).fill(value)
        await page.getByLabel(label).press('Tab')
        // Reka resets the field's text in the next frame. Typing again before that would be undone.
        await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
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
    // A new on/off button is 4×2: too wide for the gap between the widgets, so it goes below them.
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[2])
        .toMatchObject({type: 'OnOffButton', left: 0, top: 1, width: 4, height: 2})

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

test('shows the port groups by their names in the port picker, and follows renames', async ({page, request}) => {
    await api(request, 'POST', '/ports', {id: 'alarm.area1.armed', type: 'boolean'})
    await api(request, 'POST', '/ports', {id: 'alarm.area1.zone1', type: 'boolean'})
    try {
        await page.getByTestId('add-widget').click()
        await page.getByTestId('pick-OnOffButton').click()
        await page.getByTestId('widget-config').getByTestId('port-field').click()
        const option = page.getByRole('option', {name: /^armed/})
        await expect(option).toContainText('Alarm Area1')

        // A rename made elsewhere shows at once, and the search finds the ports by the new name.
        await api(request, 'PUT', '/frontend/settings', {port_groups: {'alarm.area1': {display_name: 'Ground Floor'}}})
        await expect(option).toContainText('Ground Floor')
        await page.getByPlaceholder('Search…').fill('ground floor armed')
        await expect(page.getByRole('option')).toHaveCount(1)
        await expect(option).toBeVisible()
        await page.getByPlaceholder('Search…').fill('alarm.area1.zone1')
        await expect(page.getByRole('option')).toHaveCount(1)
        await expect(page.getByRole('option')).toContainText('alarm.area1.zone1')
        await page.getByRole('option').click()
        await expect(page.getByTestId('widget-config').getByTestId('port-field')).toContainText('alarm.area1.zone1')
    }
    finally {
        await api(request, 'PUT', '/frontend/settings', {})
        await request.delete('/api/ports/alarm.area1.armed')
        await request.delete('/api/ports/alarm.area1.zone1')
    }
})

test('opens a widget config by clicking, and duplicates the widget, closing the config', async ({page, request}) => {
    await page.locator('[data-widget="s2"] [data-testid="widget-edit"]').click()
    const config = page.getByTestId('widget-config')
    await config.getByTestId('widget-label').fill('Changed')
    await expect(page.locator('[data-widget="s2"]')).toContainText('Changed')
    await config.getByTestId('widget-duplicate').click()
    await expect(config).toBeHidden()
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
    // New radio buttons take 2×2 cells each.
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[2]).toMatchObject({
        left: 0, top: 1, config: {buttonSize: 2}
    })
    await config.getByLabel('Button Size (Cells)').fill('1')
    await config.getByLabel('Button Size (Cells)').press('Tab')
    // Two buttons, 2×1: too wide for the gap between the widgets, so it stays on the next row.
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[2]).toMatchObject({
        left: 0, top: 1, config: {buttonSize: 1}
    })
    await config.getByTestId('list-add').click()
    await config.getByLabel('Vertical').check()
    // Three buttons, 1×3, don't fit from row 1 of 3; the first free spot is the gap at the top.
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[2]).toMatchObject({
        left: 1, top: 0, config: {vertical: true, values: [0, 0, 1]}
    })
})

async function roots(request: APIRequestContext): Promise<DashboardNode[]> {
    return (await request.get('/api/frontend/dashboard/panels')).json()
}

async function addNode(page: Page, type: 'Panel' | 'Group', name: string): Promise<void> {
    await page.getByTestId('add-node').click()
    await page.getByTestId('node-type').getByRole('tab', {name: type}).click()
    await page.getByTestId('node-name').fill(name)
    await page.getByTestId('node-save').click()
}

test('adds, renames and removes a group with a panel in it', async ({page, request}) => {
    await page.goto('/ui/dashboard')
    await addNode(page, 'Group', 'Floor')
    await expect(page).toHaveURL(/\/ui\/dashboard\/floor$/)
    await addNode(page, 'Panel', 'Room')
    await expect(page).toHaveURL(/\/ui\/dashboard\/floor\/room$/)
    // A new panel is empty, so it opens in edit mode.
    await expect(page.getByTestId('add-widget')).toBeVisible()
    await expect.poll(async () => (await roots(request)).find(n => n.name === 'Floor'))
        .toMatchObject({type: 'group', children: [{type: 'panel', name: 'Room', width: 15, height: 15, widgets: []}]})

    await page.goto('/ui/dashboard/floor')
    await chooseMenuAction(page, 'rename-group')
    await page.getByTestId('node-name').fill('Upstairs')
    await page.getByTestId('node-save').click()
    await expect(page).toHaveURL(/\/ui\/dashboard\/upstairs$/)
    await expect(page.getByText('Page not found.')).toHaveCount(0)

    // A group with a panel asks first, and the name must be typed.
    await chooseMenuAction(page, 'remove-node')
    await expect(page.getByTestId('confirm-text')).toHaveText('Its panel is removed too.')
    await expect(page.getByTestId('confirm-yes')).toBeDisabled()
    await page.getByTestId('confirm-typed').fill('upstairs')
    await expect(page.getByTestId('confirm-yes')).toBeDisabled()
    await page.getByTestId('confirm-typed').fill('Upstairs')
    await page.getByTestId('confirm-yes').click()
    await expect(page).toHaveURL(/\/ui\/dashboard$/)
    await expect.poll(async () => (await roots(request)).map(n => n.name)).toEqual(['Home', 'Scratch', 'Empty'])
    await expect(page.getByText('Group removed')).toHaveCount(0)
})

test('asks before removing a group without panels, and Undo brings it back and opens it', async ({page, request}) => {
    await page.goto('/ui/dashboard')
    await addNode(page, 'Group', 'Bare')
    await expect(page).toHaveURL(/\/ui\/dashboard\/bare$/)
    await expect.poll(async () => (await roots(request)).map(n => n.name)).toContain('Bare')
    await chooseMenuAction(page, 'remove-node')
    await expect(page.getByTestId('confirm-title')).toHaveText('Remove group Bare?')
    await expect(page.getByTestId('confirm-typed')).toHaveCount(0)
    await page.getByTestId('confirm-yes').click()
    await expect(page.getByText('Group removed').first()).toBeVisible()
    await expect(page).toHaveURL(/\/ui\/dashboard$/)
    await expect.poll(async () => (await roots(request)).map(n => n.name)).not.toContain('Bare')
    await page.getByTestId('undo-remove').click()
    await expect(page).toHaveURL(/\/ui\/dashboard\/bare$/)
    await expect.poll(async () => (await roots(request)).map(n => n.name)).toContain('Bare')
})

test('refuses a name that is taken', async ({page}) => {
    await page.goto('/ui/dashboard')
    await page.getByTestId('add-node').click()
    await page.getByTestId('node-name').fill('scratch')
    await expect(page.getByTestId('node-error')).toBeVisible()
    await expect(page.getByTestId('node-save')).toBeDisabled()
})

test('asks before removing a panel, then Undo puts it back in its place and opens it', async ({page, request}) => {
    const before = await roots(request)
    await chooseMenuAction(page, 'remove-node')
    await expect(page.getByTestId('confirm-title')).toHaveText('Remove panel Scratch?')
    await page.getByTestId('confirm-yes').click()
    await expect(page.getByText('Panel removed').first()).toBeVisible()
    await expect(page).toHaveURL(/\/ui\/dashboard$/)
    await expect.poll(async () => (await roots(request)).map(n => n.name)).toEqual(['Home', 'Empty'])
    await page.getByTestId('undo-remove').click()
    await expect(page).toHaveURL(/\/ui\/dashboard\/scratch$/)
    await expect.poll(async () => await roots(request)).toEqual(before)
})

test('keeps the panel when the removal is cancelled', async ({page, request}) => {
    const before = await roots(request)
    await chooseMenuAction(page, 'remove-node')
    await page.getByTestId('confirm-cancel').click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    await expect(page.getByText('Panel removed')).toHaveCount(0)
    await expect(page).toHaveURL(/\/ui\/dashboard\/scratch$/)
    expect(await roots(request)).toEqual(before)
})

test('does not open a panel again with Undo when the user went elsewhere', async ({page, request}) => {
    await chooseMenuAction(page, 'remove-node')
    await page.getByTestId('confirm-yes').click()
    await expect(page).toHaveURL(/\/ui\/dashboard$/)
    await page.getByText('Empty').click()
    await expect(page).toHaveURL(/\/ui\/dashboard\/empty$/)
    await page.getByTestId('undo-remove').click()
    await expect.poll(async () => (await roots(request)).map(n => n.name)).toContain('Scratch')
    await expect(page).toHaveURL(/\/ui\/dashboard\/empty$/)
})

test('puts a removed panel back into a dashboard that changed meanwhile', async ({page, request}) => {
    await chooseMenuAction(page, 'remove-node')
    await page.getByTestId('confirm-yes').click()
    await expect.poll(async () => (await roots(request)).map(n => n.name)).toEqual(['Home', 'Empty'])
    await api(request, 'PUT', '/frontend/dashboard/panels', [...await roots(request), {type: 'panel', name: 'Other'}])
    await page.getByTestId('undo-remove').click()
    await expect.poll(async () => (await roots(request)).map(n => n.name))
        .toEqual(['Home', 'Scratch', 'Empty', 'Other'])
})

test('sets the default panel from the panel settings', async ({page}) => {
    await page.getByTestId('panel-settings-open').click()
    await expect(page.getByRole('switch', {name: 'Default Panel'})).not.toBeChecked()
    await page.getByRole('switch', {name: 'Default Panel'}).click()
    await page.getByLabel('Name').fill('Scratch 2')
    await page.getByTestId('panel-settings-save').click()
    await expect(page).toHaveURL(/\/ui\/dashboard\/scratch-2$/)
    await expectDefaultPanel(page, true)
    await page.reload()
    await page.getByTestId('edit-toggle').click()
    await page.getByTestId('panel-settings-open').click()
    await expect(page.getByRole('switch', {name: 'Default Panel'})).toBeChecked()
})

test('turns the default panel off from the panel settings', async ({page, request}) => {
    await api(request, 'PUT', '/frontend/prefs', {dashboard: {default_panel: ['scratch']}})
    await page.reload()
    await page.getByTestId('edit-toggle').click()
    await page.getByTestId('panel-settings-open').click()
    await expect(page.getByRole('switch', {name: 'Default Panel'})).toBeChecked()
    await page.getByRole('switch', {name: 'Default Panel'}).click()
    await page.getByTestId('panel-settings-save').click()
    await expectDefaultPanel(page, false)
    await expect.poll(async () => (await (await request.get('/api/frontend/prefs')).json()).dashboard?.default_panel)
        .toBeUndefined()
    await page.goto('/ui/dashboard')
    await expect(page).toHaveURL(/\/ui\/dashboard$/)
    await expect(page.getByTestId('panel-grid')).toHaveCount(0)
})

async function openMoveDialog(page: Page): Promise<void> {
    await page.locator('[data-widget="s2"] [data-testid="widget-edit"]').click()
    await page.getByTestId('widget-move').click()
    await expect(page.getByTestId('move-dialog')).toBeVisible()
}

test('moves a widget to another panel and keeps its id', async ({page, request}) => {
    await openMoveDialog(page)
    await expect(page.getByTestId('move-title')).toHaveText('Move Widget Two')
    await expect(page.getByTestId('move-cancel')).toBeFocused()
    await expect(page.getByTestId('move-confirm')).toBeDisabled()
    await page.getByTestId('move-target').click()
    await page.getByRole('option', {name: 'Empty'}).click()
    await page.getByTestId('move-confirm').click()
    await expect(page.getByTestId('widget-config')).toBeHidden()
    await expect.poll(async () => (await panel(request, 'Empty'))?.widgets)
        .toMatchObject([{id: 's2', label: 'Two', left: 0, top: 0}])
    expect((await panel(request, 'Scratch'))?.widgets?.map(w => w.id)).toEqual(['s1'])
})

test('closes the move dialog with Escape and Cancel and moves nothing', async ({page, request}) => {
    await openMoveDialog(page)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('move-dialog')).toBeHidden()
    await expect(page.getByTestId('widget-config')).toBeVisible()
    await page.getByTestId('widget-move').click()
    await page.getByTestId('move-cancel').click()
    await expect(page.getByTestId('move-dialog')).toBeHidden()
    expect((await panel(request, 'Scratch'))?.widgets?.map(w => w.id)).toEqual(['s1', 's2'])
})

test('stays on the panel when a rename fails to save', async ({page}) => {
    await page.route('**/api/frontend/dashboard/panels', route => route.request().method() === 'PUT'
        ? route.fulfill({status: 500, contentType: 'application/json', body: '{"error": "boom"}'})
        : route.continue())
    await page.getByTestId('panel-settings-open').click()
    await page.getByLabel('Name').fill('Other')
    await page.getByTestId('panel-settings-save').click()
    // First: the toast's text is also copied for screen readers for a moment.
    await expect(page.getByText('The dashboard could not be saved.').first()).toBeVisible()
    await expect(page).toHaveURL(/\/ui\/dashboard\/scratch$/)
    await expect(page.getByText('Page not found.')).toHaveCount(0)
})

test('saves a config change and asks first when the tab closes right after it', async ({page, request}) => {
    // A paused clock keeps the 0.5 s save from going out on its own on a slow machine, so the close must send it.
    await page.clock.install()
    await page.reload()
    await page.getByTestId('edit-toggle').click()
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000)
    await page.locator('[data-widget="s1"] [data-testid="widget-edit"]').click()
    await page.getByTestId('widget-config').getByTestId('widget-label').fill('Closing')
    let asked = false
    page.on('dialog', async (dialog) => {
        asked = dialog.type() === 'beforeunload'
        await dialog.accept()
    })
    await page.close({runBeforeUnload: true})
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[0]?.label).toBe('Closing')
    expect(asked).toBe(true)
})

test('leaves edit mode and drops an unsent change when another client edits', async ({page, request}) => {
    await page.locator('[data-widget="s1"] [data-testid="widget-edit"]').click()
    const config = page.getByTestId('widget-config')
    await config.getByTestId('widget-label').fill('Draft')

    // The API request has no session of the page, so it is another client.
    const theirs = {...SCRATCH, widgets: SCRATCH.widgets.map(w => w.id === 's2' ? {...w, label: 'Theirs'} : w)}
    await api(request, 'PUT', '/frontend/dashboard/panels', [...SAMPLE_PANELS, theirs, {type: 'panel', name: 'Empty'}])
    await expect(page.getByText('The dashboard has been changed.').first()).toBeVisible()
    await expect(config).toBeHidden()
    await expect(page.getByTestId('edit-toggle')).toHaveText('Edit')
    await expect(page.locator('[data-widget="s2"]')).toContainText('Theirs')

    // Longer than the delay before a config change is saved.
    await page.waitForTimeout(1000)
    expect((await panel(request, 'Scratch'))?.widgets?.map(w => w.label)).toEqual(['One', 'Theirs'])
    await expect(page.locator('[data-widget="s1"]')).toContainText('One')
})

test('offers the pie chart without history, and the history charts not', async ({page}) => {
    await page.getByTestId('add-widget').click()
    await expect(page.getByTestId('pick-OnOffButton')).toBeVisible()
    await expect(page.getByTestId('pick-PieChart')).toBeVisible()
    await expect(page.getByTestId('pick-LineChart')).toBeHidden()
    await expect(page.getByTestId('pick-BarChart')).toBeHidden()
})

test('closes the widget picker with Back, or Escape, without leaving the page', async ({page}) => {
    await page.getByTestId('add-widget').click()
    await expect(page.getByTestId('pick-OnOffButton')).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('pick-OnOffButton')).toBeHidden()
    await expect(page).toHaveURL(/\/ui\/dashboard\/scratch$/)
    await expect(page.getByTestId('edit-toggle')).toHaveText('Done')

    await page.getByTestId('add-widget').click()
    await expect(page.getByTestId('pick-OnOffButton')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('pick-OnOffButton')).toBeHidden()
    // Its history entry is gone, so Back now leaves the panel.
    await page.goBack()
    await expect(page).not.toHaveURL(/scratch/)
})

test('closes the widget config with Back and keeps its change', async ({page, request}) => {
    await page.locator('[data-widget="s1"] [data-testid="widget-edit"]').click()
    const config = page.getByTestId('widget-config')
    await config.getByTestId('widget-label').fill('Kept')
    await page.goBack()
    await expect(config).toBeHidden()
    await expect(page).toHaveURL(/\/ui\/dashboard\/scratch$/)
    await expect.poll(async () => (await panel(request, 'Scratch'))?.widgets?.[0]?.label).toBe('Kept')
})

test('closes the widget config with Escape', async ({page}) => {
    await page.locator('[data-widget="s1"] [data-testid="widget-edit"]').click()
    await expect(page.getByTestId('widget-config')).toBeVisible()
    await page.getByTestId('widget-config').getByTestId('widget-label').press('Escape')
    await expect(page.getByTestId('widget-config')).toBeHidden()
})

test('closes the panel settings with Escape, and with Back', async ({page}) => {
    await page.getByTestId('panel-settings-open').click()
    await expect(page.getByTestId('panel-settings')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('panel-settings')).toBeHidden()

    await page.getByTestId('panel-settings-open').click()
    await expect(page.getByTestId('panel-settings')).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('panel-settings')).toBeHidden()
    await expect(page).toHaveURL(/\/ui\/dashboard\/scratch$/)
})

test('links the picked port in the widget config to its page', async ({page}) => {
    await page.locator('[data-widget="s2"] [data-testid="widget-edit"]').click()
    const link = page.getByTestId('widget-config').getByTestId('port-link')
    await expect(link).toHaveAttribute('href', /\/ui\/ports\/[^/]+\/temp1$/)
    await link.click()
    await expect(page).toHaveURL(/\/ui\/ports\/[^/]+\/temp1$/)
    await expect(page.getByTestId('port-title')).toHaveText('temp1')
})

test('has the panel in the window title', async ({page}) => {
    await expect(page).toHaveTitle(/^.+ - Scratch$/)
})

test('keeps Done in the top bar on phones, and the other editing actions in the menu', async ({page}) => {
    await page.setViewportSize({width: 390, height: 800})
    await expect(page.getByTestId('edit-toggle')).toBeVisible()
    await chooseMenuAction(page, 'add-widget')
    await expect(page.getByTestId('pick-OnOffButton')).toBeVisible()
})
