import {readFileSync} from 'node:fs'

import type {APIRequestContext} from '@playwright/test'

import type {DashboardGroup, DashboardNode, DashboardPanel, DashboardWidget} from '../src/api/types'

import {expect, test} from './fixtures'
import {api, makeSampleDashboard} from './setup'

const FIXTURE_URL = new URL('./fixtures/old-dashboard.json', import.meta.url)
const FIXTURE: DashboardNode[] = JSON.parse(readFileSync(FIXTURE_URL, 'utf8'))
const GROUP = FIXTURE[0] as DashboardGroup
const PANELS = GROUP.children as DashboardPanel[]
const PANEL_PATHS = ['living-room/sensors', 'living-room/controls']

async function roots(request: APIRequestContext): Promise<DashboardNode[]> {
    return (await request.get('/api/frontend/dashboard/panels')).json()
}

function widgetsOf(nodes: DashboardNode[]): DashboardWidget[] {
    return nodes.flatMap(n => n.type === 'panel' ? n.widgets ?? [] : widgetsOf(n.children ?? []))
}

function withoutChildren(node: DashboardNode): Record<string, unknown> {
    const rest: Record<string, unknown> = {...node}
    delete rest.children
    delete rest.widgets
    return rest
}

const ORIGINAL_WIDGETS = widgetsOf(FIXTURE)

// One test per panel, so the two can run on different workers.
for (const [index, path] of PANEL_PATHS.entries()) {
    test(`keeps every old key when the widgets of ${path} are opened and saved`, async ({page, request}) => {
        const edited = new Set(PANELS[index]!.widgets!.map(w => w.id))
        const expectedLabel = (w: DashboardWidget): string | undefined => edited.has(w.id) ? `${w.label} 2` : w.label

        await makeSampleDashboard(request)
        await api(request, 'PUT', '/frontend/dashboard/panels', FIXTURE)

        await page.goto(`/ui/dashboard/${path}`)
        await page.getByTestId('edit-toggle').click()
        for (const widget of PANELS[index]!.widgets!) {
            await page.locator(`[data-widget="${widget.id}"] [data-testid="widget-edit"]`).click()
            const config = page.getByTestId('widget-config')
            await expect(config).toBeVisible()
            await config.getByTestId('widget-label').fill(`${widget.label} 2`)
            await config.getByTestId('widget-config-done').click()
            await expect(config).toBeHidden()
        }

        const labels = (nodes: DashboardNode[]): (string | undefined)[] => widgetsOf(nodes).map(w => w.label)
        await expect.poll(async () => labels(await roots(request))).toEqual(ORIGINAL_WIDGETS.map(expectedLabel))

        const saved = await roots(request)
        expect(saved).toHaveLength(FIXTURE.length)
        const savedGroup = saved[0] as DashboardGroup
        expect(withoutChildren(savedGroup)).toEqual(withoutChildren(GROUP))
        expect(savedGroup.children).toHaveLength(PANELS.length)

        const savedWidgets = widgetsOf(saved)
        expect(savedWidgets.map(w => w.id)).toEqual(ORIGINAL_WIDGETS.map(w => w.id))
        for (const [i, panel] of PANELS.entries()) {
            const savedPanel = savedGroup.children![i] as DashboardPanel
            expect(withoutChildren(savedPanel)).toEqual(withoutChildren(panel))
        }

        for (const original of ORIGINAL_WIDGETS) {
            const actual = savedWidgets.find(w => w.id === original.id)!
            const where = `${original.type} ${original.id}`
            expect(Object.keys(actual).sort(), where).toEqual(Object.keys(original).sort())
            for (const [key, value] of Object.entries(original)) {
                if (key !== 'label' && key !== 'config') {
                    expect(actual[key], `${where}.${key}`).toEqual(value)
                }
            }
            expect(actual.label).toBe(expectedLabel(original))

            const originalConfig = original.config ?? {}
            const actualConfig = actual.config ?? {}
            for (const [key, value] of Object.entries(originalConfig)) {
                expect(actualConfig[key], `${where}.config.${key}`).toEqual(value)
            }
            expect(Object.keys(actualConfig).filter(k => !(k in originalConfig)), `${where} new keys`).toEqual([])
        }
    })
}
