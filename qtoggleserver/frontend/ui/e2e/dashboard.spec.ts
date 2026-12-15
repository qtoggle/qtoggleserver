import type {APIRequestContext} from '@playwright/test'

import {expect, LOGGED_OUT, test} from './fixtures'
import {api, chooseMenuAction, expectDefaultPanel, login, makeSampleDashboard, portValue, SAMPLE_PANELS} from './setup'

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
            // They can only pick their default panel; a group has no actions for them.
            await expectDefaultPanel(page, false)
            await expect(page.getByTestId('edit-toggle')).toHaveCount(0)
            await page.goto('/ui/dashboard/home')
            await expect(page.getByTestId('page-menu')).toHaveCount(0)
            await expect(page.getByTestId('add-node')).toHaveCount(0)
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

    test('has no star on groups, and the top bar menu sets the default too', async ({page, request}) => {
        await page.goto('/ui/dashboard')
        await expect(page.locator('[data-node="Home"]').getByTestId('default-star')).toHaveCount(0)
        await page.goto('/ui/dashboard/home/other')
        await expectDefaultPanel(page, false)
        await chooseMenuAction(page, 'set-default')
        await expectDefaultPanel(page, true)
        await expect.poll(async () => (await prefs(request)).dashboard).toEqual({default_panel: ['home', 'other']})
    })
})

test('shows what each card holds, and the star on a card does not open it', async ({page, request}) => {
    const widget = (id: string) => ({type: 'TextIndicator', id, left: 0, top: 0, config: {portId: 'temp1'}})
    const panel = (name: string, widgets: object[]) => ({type: 'panel', name, width: 4, height: 4, widgets})
    await api(request, 'PUT', '/frontend/dashboard/panels', [
        {type: 'group', name: 'Rooms', children: [
            panel('A', []), panel('B', []), {type: 'group', name: 'Deep', children: [panel('C', [])]}
        ]},
        {type: 'group', name: 'Empty', children: []},
        panel('Solo', [widget('x1'), {...widget('x2'), left: 1}]),
        panel('Single', [widget('y1')])
    ])
    try {
        await page.goto('/ui/dashboard')
        const meta = (name: string) => page.locator(`[data-node="${name}"]`).getByTestId('node-meta')
        await expect(meta('Rooms')).toHaveText('2 panels · 1 group')
        await expect(meta('Empty')).toHaveText('Empty group')
        await expect(meta('Solo')).toHaveText('2 widgets')
        await expect(meta('Single')).toHaveText('1 widget')

        await page.locator('[data-node="Solo"]').getByTestId('default-star').click()
        await expect(page.locator('[data-node="Solo"]').getByTestId('default-star')).toHaveAttribute(
            'data-default', 'true')
        await expect(page).toHaveURL(/\/ui\/dashboard$/)

        await page.locator('[data-node="Single"] a').focus()
        await page.keyboard.press('Enter')
        await expect(page).toHaveURL(/\/ui\/dashboard\/single$/)
    }
    finally {
        await api(request, 'PUT', '/frontend/dashboard/panels', SAMPLE_PANELS)
    }
})

test('shows a widget whose port cannot be used faded to gray', async ({page, request}) => {
    await page.goto('/ui/dashboard/home/main')
    const frame = (id: string) => page.locator(`[data-widget="${id}"]`).getByTestId('widget-status')
    await expect(frame('w2')).toHaveAttribute('data-status', 'normal')
    await expect(frame('w2')).not.toHaveClass(/grayscale/)

    await api(request, 'PATCH', '/ports/temp1', {enabled: false})
    try {
        await expect(frame('w2')).toHaveAttribute('data-status', 'invalid')
        await expect(frame('w2')).toHaveClass(/grayscale/)
        await expect(frame('w2').getByTestId('widget-status-text')).toContainText('Not available now')
        await expect(frame('w1')).toHaveAttribute('data-status', 'normal')
        await frame('w2').hover()
        await expect(page.getByRole('tooltip').first()).toContainText('Not available now')
        // It fades in, and out once the pointer leaves.
        const tip = page.locator('[data-slot="content"]').filter({hasText: 'Not available now'})
        await expect(tip).toHaveCSS('animation-name', 'fade-in')
        await page.mouse.move(0, 0)
        await expect(tip).toHaveAttribute('data-state', 'closed')
        await expect(tip).toHaveCSS('animation-name', 'fade-out')
        await expect(tip).toHaveCount(0)
    }
    finally {
        await api(request, 'PATCH', '/ports/temp1', {enabled: true})
    }
    await expect(frame('w2')).toHaveAttribute('data-status', 'normal')
})

test('fades in a spinner while a change is sent, with no tooltip', async ({page, request}) => {
    await api(request, 'PATCH', '/ports/relay1/value', false)
    // Hold the write back, so the widget stays busy.
    let release: () => void = () => {}
    await page.route(/\/api\/ports\/relay1\/value/, async (route) => {
        if (route.request().method() === 'PATCH') {
            await new Promise<void>(resolve => (release = resolve))
        }
        await route.continue()
    })
    await page.goto('/ui/dashboard/home/main')
    const widget = page.locator('[data-widget="w1"]')
    await widget.getByTestId('onoff-track').click()
    await expect(widget.getByTestId('widget-status')).toHaveAttribute('data-status', 'progress')
    // It starts transparent, then fades in.
    const spinner = widget.getByTestId('widget-spinner')
    await expect(spinner).toHaveCSS('opacity', '0')
    await expect(spinner).toHaveCSS('opacity', '1')
    await widget.hover()
    await page.waitForTimeout(500)
    await expect(page.getByRole('tooltip')).toHaveCount(0)

    release()
    await expect(widget.getByTestId('widget-status')).toHaveAttribute('data-status', 'normal')
    await expect(spinner).toHaveCount(0)
})

test('keeps the search row above the cards as they scroll under it', async ({page, request}) => {
    const panels = Array.from({length: 20}, (_, i) => ({type: 'panel', name: `Panel ${i}`, widgets: []}))
    await api(request, 'PUT', '/frontend/dashboard/panels', panels)
    await page.setViewportSize({width: 800, height: 400})
    await page.goto('/ui/dashboard')
    const toolbar = page.getByTestId('list-toolbar')
    const star = page.locator('[data-node="Panel 0"]').getByTestId('default-star')
    // Scroll the first card's star to the middle of the search row.
    const offset = (await star.boundingBox())!.y - (await toolbar.boundingBox())!.y - 20
    await page.locator('.app-scroll').evaluate((e, by) => e.scrollBy(0, by), offset)
    await expect(toolbar).toBeInViewport({ratio: 1})
    const box = (await star.boundingBox())!
    expect(await toolbar.evaluate((e, {x, y}) => e.contains(e.ownerDocument.elementFromPoint(x, y)),
        {x: box.x + box.width / 2, y: box.y + box.height / 2})).toBe(true)
})

test('vibrates when a slider snaps to a new tick, not on every move', async ({page, request}) => {
    await api(request, 'PUT', '/frontend/dashboard/panels', [{type: 'group', name: 'Home', children: [{
        type: 'panel', name: 'Main', width: 4, height: 4, widgets: [{
            type: 'Slider', id: 's1', label: 'Temp', left: 0, top: 0, width: 4, height: 1,
            config: {portId: 'temp1', min: -20, max: 50, snap: 'strict', ticksCount: 8}
        }]
    }]}])
    await page.addInitScript(() => {
        const counter = globalThis as unknown as {vibrations: number, navigator: {vibrate: () => boolean}}
        counter.vibrations = 0
        counter.navigator.vibrate = () => {
            counter.vibrations++
            return true
        }
    })
    await page.goto('/ui/dashboard/home/main')
    const track = page.locator('[data-widget="s1"]').getByTestId('analog-track')
    const box = (await track.boundingBox())!
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width * 0.6, y)
    await page.mouse.down()
    // About two ticks to the left, in many small moves.
    await page.mouse.move(box.x + box.width * 0.3, y, {steps: 40})
    await page.mouse.up()

    const vibrations = await page.evaluate(() => (globalThis as unknown as {vibrations: number}).vibrations)
    expect(vibrations).toBeGreaterThan(0)
    expect(vibrations).toBeLessThan(5)
})

test('gives a text indicator room for letters below the line, like g, inside the widget', async ({page, request}) => {
    // A big size in a short widget, so the height limits the font.
    await api(request, 'PUT', '/frontend/dashboard/panels', [{type: 'group', name: 'Home', children: [{
        type: 'panel', name: 'Main', width: 4, height: 4, widgets: [{
            type: 'TextIndicator', id: 't1', label: 'Temp', left: 0, top: 0, width: 2, height: 1,
            config: {portId: 'temp1', size: 10}
        }]
    }]}])
    await page.goto('/ui/dashboard/home/main')
    const text = page.locator('[data-widget="t1"]').getByTestId('text')
    const box = await text.evaluate((e) => {
        const style = e.ownerDocument.defaultView!.getComputedStyle(e)
        return {
            ratio: parseFloat(style.lineHeight) / parseFloat(style.fontSize),
            height: e.getBoundingClientRect().height,
            room: e.parentElement!.getBoundingClientRect().height
        }
    })
    // Roboto reaches 1.17em from its ascenders to its descenders; a shorter line clips them under `truncate`.
    expect(box.ratio).toBeGreaterThanOrEqual(1.17)
    expect(box.height).toBeLessThanOrEqual(box.room + 0.5)
})
