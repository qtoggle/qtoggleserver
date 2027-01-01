import type {APIRequestContext, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {chooseMenuAction} from './setup'

const DRIVER = 'e2e_event_handlers.E2ENotifier'

interface HandlerInfo {
    id: string
    display_name: string
    driver: string
    enabled: boolean
    params: Record<string, unknown>
}

async function handlers(request: APIRequestContext): Promise<HandlerInfo[]> {
    return (await request.get('/api/event-handlers?secrets=true')).json()
}

async function addHandler(
    request: APIRequestContext, id: string, extra: Record<string, unknown> = {}
): Promise<void> {
    const response = await request.post('/api/event-handlers', {
        data: {id, driver: DRIVER, params: {api_key: 'k'}, ...extra}
    })
    expect(response.ok(), `POST /event-handlers: ${response.status()}`).toBe(true)
}

async function removeAll(request: APIRequestContext): Promise<void> {
    for (const {id} of await handlers(request)) {
        await request.delete(`/api/event-handlers/${id}`)
    }
    await request.delete('/api/ports/e2e_smoke')
    await request.delete('/api/ports/e2e_door')
}

const row = (page: Page, id: string) => page.locator(`[data-handler="${id}"]`)
const attr = (page: Page, name: string) => page.getByTestId(`attr-${name}`)
const toast = (page: Page, text: string) => page.getByText(text).first()

test.beforeEach(async ({request}) => {
    await removeAll(request)
    for (const [id, name] of [['e2e_smoke', 'Kitchen Smoke'], ['e2e_door', 'Garage Door']]) {
        await request.post('/api/ports', {data: {id, type: 'boolean'}})
        await request.patch(`/api/ports/${id}`, {data: {display_name: name}})
    }
})

test.afterEach(async ({request}) => {
    await removeAll(request)
})

test('lists event handlers as cards or as a list, also as they are added', async ({page, request}) => {
    await addHandler(request, 'smoke', {
        display_name: 'Smoke Alarm', params: {api_key: 'k', filter: {type: 'value-change'}}
    })
    await page.goto('/ui/')
    await page.getByRole('link', {name: 'Event Handlers'}).click()
    await expect(page.getByTestId('handler-cards')).toBeVisible()
    await expect(row(page, 'smoke')).toContainText('Smoke Alarm')
    await expect(row(page, 'smoke')).toContainText('E2E Notifier')
    await expect(row(page, 'smoke')).toContainText('Port value change')

    await addHandler(request, 'door', {enabled: false})
    await expect(row(page, 'door').locator('[data-status="disabled"]')).toBeVisible()
    // Without a display name, it goes by its driver
    await expect(toast(page, 'Event handler E2E Notifier has been added.')).toBeVisible()
    await expect(row(page, 'door')).not.toContainText('door')

    await page.getByTestId('view-button').click()
    await expect(row(page, 'door').locator('[data-cell="events"]')).toHaveText('All events')
    await page.reload()
    await expect(page.getByTestId('handler-table')).toBeVisible()
    await page.getByTestId('handler-search').fill('alarm')
    await expect(row(page, 'door')).toBeHidden()
    // The other list keeps its own view
    await page.goto('/ui/peripherals')
    await expect(page.getByTestId('peripheral-table')).toHaveCount(0)
})

test('adds an event handler that reacts to a port', async ({page, request}) => {
    await page.goto('/ui/event-handlers')
    await page.getByTestId('add-handler').click()
    await page.getByTestId('add-handler-display-name').fill('Smoke Alarm')
    await page.getByTestId('add-handler-driver').click()
    await page.getByRole('option', {name: 'E2E Notifier'}).click()

    await attr(page, 'api_key').locator('input').fill('secret')
    await page.getByTestId('attr-filter-switch').click()
    await attr(page, 'type').getByText('One', {exact: true}).click()
    await attr(page, 'type').getByRole('combobox').click()
    await page.getByRole('option', {name: 'Port Value Change'}).click()
    await page.getByTestId('attr-port-switch').click()
    await attr(page, 'id').getByText('One', {exact: true}).click()
    await attr(page, 'id').getByTestId('combo-select').click()
    await page.getByRole('option', {name: 'Kitchen Smoke'}).click()
    await attr(page, 'value').getByRole('combobox').click()
    await page.getByRole('option', {name: 'Yes/No'}).click()
    await attr(page, 'value').getByRole('switch').click()
    await page.getByTestId('add-handler-submit').click()

    await expect(page).toHaveURL(/\/ui\/event-handlers$/)
    await expect(page.locator('[data-handler]')).toContainText('Smoke Alarm')
    expect(await handlers(request)).toMatchObject([{
        display_name: 'Smoke Alarm', enabled: true,
        params: {api_key: 'secret', filter: {type: 'value-change', port: {id: 'e2e_smoke', value: true}}}
    }])
})

test('lists several ports one per row, picked or typed', async ({page, request}) => {
    await addHandler(request, 'h', {params: {api_key: 'k', filter: {port: {id: ['e2e_smoke', 'gone']}}}})
    await page.goto('/ui/event-handlers/h')
    const ids = attr(page, 'id')
    const rows = ids.getByTestId('nested-row')
    await expect(rows).toHaveCount(2)
    await expect(ids.getByRole('button', {name: 'Port ID 1'})).toContainText(/Kitchen Smoke\s*e2e_smoke/)
    await expect(ids.getByRole('textbox', {name: 'Port ID 2'})).toHaveValue('gone')

    await page.getByTestId('attr-id-add').click()
    await rows.nth(2).getByTestId('combo-select').click()
    await page.getByRole('option', {name: 'Garage Door'}).click()
    await page.getByTestId('attr-id-add').click()
    await rows.nth(3).getByTestId('combo-select').click()
    await page.getByRole('option', {name: 'Custom'}).click()
    await rows.nth(3).getByRole('textbox').fill('not.there.yet')

    // Each row that moves up takes its own look along
    await rows.first().getByTestId('nested-row-remove').click()
    await expect(rows.nth(0).getByTestId('combo-custom')).toHaveValue('gone')
    await expect(rows.nth(1).getByTestId('combo-custom')).toHaveCount(0)
    await expect(rows.nth(1).getByTestId('combo-select')).toContainText(/Garage Door\s*e2e_door/)
    await expect(rows.nth(2).getByTestId('combo-custom')).toHaveValue('not.there.yet')
    await page.getByTestId('handler-apply').click()
    await expect(page.getByTestId('handler-apply')).toBeHidden()

    expect((await handlers(request))[0]!.params).toEqual(
        {api_key: 'k', filter: {port: {id: ['gone', 'e2e_door', 'not.there.yet']}}}
    )
})

test('finds a port by separate words and by its full ID', async ({page, request}) => {
    const id = 'office_light_1.relay_1'
    await request.post('/api/ports', {data: {id, type: 'boolean'}})
    try {
        await request.patch(`/api/ports/${id}`, {data: {display_name: 'State'}})
        await addHandler(request, 'h', {params: {api_key: 'k', filter: {port: {id: 'e2e_smoke'}}}})
        await page.goto('/ui/event-handlers/h')
        await attr(page, 'id').getByTestId('combo-select').click()
        const search = page.getByPlaceholder('Search…')
        for (const text of ['office relay', 'light state', id]) {
            await search.fill(text)
            await expect(page.getByRole('option')).toHaveCount(2)
            await expect(page.getByRole('option').first()).toContainText(id)
            // The way to type an ID stays, whatever the search
            await expect(page.getByRole('option').last()).toHaveText('custom...')
        }
        await page.getByRole('option').first().click()
        await expect(attr(page, 'id').getByTestId('combo-select')).toContainText(id)
    }
    finally {
        await request.delete(`/api/ports/${id}`)
    }
})

test('lists several event types one per row, and refuses an empty one', async ({page, request}) => {
    await addHandler(request, 'h', {params: {api_key: 'k', filter: {type: ['port-add', 'port-remove']}}})
    await page.goto('/ui/event-handlers/h')
    const types = attr(page, 'type')
    await page.getByTestId('attr-type-add').click()
    await expect(types.getByRole('combobox', {name: 'Event Types 3'})).toContainText('Choose...')
    await page.getByTestId('handler-apply').click()
    await expect(types.getByTestId('nested-row').nth(2)).toContainText('This field is required.')

    await types.getByRole('combobox', {name: 'Event Types 3'}).click()
    await page.getByRole('option', {name: 'Port Update'}).click()
    await page.getByTestId('handler-apply').click()
    await expect(page.getByTestId('handler-apply')).toBeHidden()
    expect((await handlers(request))[0]!.params).toEqual(
        {api_key: 'k', filter: {type: ['port-add', 'port-remove', 'port-update']}}
    )
})

test('refuses a port without an ID, which would match nothing', async ({page, request}) => {
    await addHandler(request, 'h', {params: {api_key: 'k', filter: {port: {id: 'typed'}}}})
    await page.goto('/ui/event-handlers/h')
    await attr(page, 'id').getByTestId('combo-custom').fill('')
    await page.getByTestId('handler-apply').click()
    await expect(attr(page, 'id')).toContainText('This field is required.')
    expect((await handlers(request))[0]!.params).toEqual({api_key: 'k', filter: {port: {id: 'typed'}}})
})

test('turns an event handler off and on', async ({page, request}) => {
    await addHandler(request, 'h', {display_name: 'Alarm'})
    await page.goto('/ui/event-handlers/h')
    for (const enabled of [false, true]) {
        await page.getByTestId('handler-enabled').click()
        await page.getByTestId('handler-apply').click()
        await expect(toast(page, `Event handler Alarm has been ${enabled ? 'enabled' : 'disabled'}.`)).toBeVisible()
        expect((await handlers(request))[0]).toMatchObject({enabled, params: {api_key: 'k'}})
    }
})

test('edits an event handler as JSON', async ({page, request}) => {
    await addHandler(request, 'h')
    await page.goto('/ui/event-handlers/h')
    await page.getByTestId('handler-view').getByText('JSON').click()
    const text = page.getByTestId('handler-json')
    const json = JSON.parse(await text.inputValue())
    expect(json).toEqual({driver: DRIVER, display_name: '', enabled: true, profile_id: null, params: {api_key: 'set'}})

    await text.fill(JSON.stringify({...json, display_name: 'Alarm', params: {...json.params, skip_startup: 60}}))
    await page.getByTestId('handler-apply').click()
    await expect(page.getByTestId('handler-title')).toHaveText('Alarm')
    expect((await handlers(request))[0]!.params).toEqual({api_key: 'k', skip_startup: 60})
})

test('shows what the server refused, and keeps the event handler', async ({page, request}) => {
    await addHandler(request, 'h')
    await page.goto('/ui/event-handlers/h')
    await page.getByTestId('attr-filter-switch').click()
    await attr(page, 'expression').locator('input').fill('GT(')
    await page.getByTestId('handler-apply').click()
    await expect(page.getByTestId('handler-error')).toBeVisible()
    expect(await handlers(request)).toMatchObject([{id: 'h', enabled: true, params: {api_key: 'k'}}])
})

test('does not undo a rename when it is applied after one', async ({page, request}) => {
    const peripheral = (name: string) => ({data: {
        driver: 'e2e_peripherals.E2EPeripheral', name, params: {port_ids: ['relay']}
    }})
    expect((await request.post('/api/peripherals', peripheral('e2e_lamp'))).ok()).toBe(true)
    try {
        await addHandler(request, 'lamp', {params: {api_key: 'k', filter: {port: {id: 'e2e_lamp.relay'}}}})
        await page.goto('/ui/event-handlers/lamp')
        await page.getByTestId('handler-display-name').fill('Lamp')

        expect((await request.patch('/api/peripherals/e2e_lamp', peripheral('e2e_lamp2'))).ok()).toBe(true)
        await expect(page.getByTestId('handler-form')).toContainText('e2e_lamp2.relay')
        await page.getByTestId('handler-apply').click()
        await expect.poll(async () => (await handlers(request))[0]).toMatchObject({
            display_name: 'Lamp', params: {api_key: 'k', filter: {port: {id: 'e2e_lamp2.relay'}}}
        })
    }
    finally {
        for (const name of ['e2e_lamp', 'e2e_lamp2']) {
            await request.delete(`/api/peripherals/${name}`)
        }
    }
})

test('duplicates an event handler, with its secrets', async ({page, request}) => {
    const filter = {port: {id: 'e2e_smoke'}}
    await addHandler(request, 'h', {display_name: 'Alarm', enabled: false, params: {api_key: 'secret', filter}})
    await page.goto('/ui/event-handlers/h')
    await chooseMenuAction(page, 'handler-duplicate')
    await expect(page).toHaveURL(/\/ui\/event-handlers\/h\/duplicate$/)

    await expect(page.getByTestId('add-handler-display-name')).toHaveValue('Alarm')
    await expect(page.getByTestId('add-handler-enabled')).not.toBeChecked()
    // Leaving without a change doesn't ask, and adds nothing
    await page.getByTestId('add-handler-cancel').click()
    await expect(page).toHaveURL(/\/ui\/event-handlers\/h$/)
    expect(await handlers(request)).toHaveLength(1)

    await chooseMenuAction(page, 'handler-duplicate')
    await attr(page, 'id').getByTestId('combo-select').click()
    await page.getByRole('option', {name: 'Garage Door'}).click()
    await page.getByTestId('add-handler-submit').click()
    await expect(page).toHaveURL(/\/ui\/event-handlers$/)
    const [original, copy] = await handlers(request)
    expect(original).toMatchObject({id: 'h', params: {api_key: 'secret', filter}})
    expect(copy).toMatchObject({
        display_name: 'Alarm', enabled: false,
        params: {api_key: 'secret', filter: {port: {id: 'e2e_door'}}}
    })
})

test('duplicates an event handler as JSON', async ({page, request}) => {
    await addHandler(request, 'h', {params: {api_key: 'secret'}})
    await page.goto('/ui/event-handlers/h/duplicate')
    await page.getByTestId('add-handler-view').getByText('JSON').click()
    const text = page.getByTestId('add-handler-json')
    const json = JSON.parse(await text.inputValue())
    expect(json).toEqual({driver: DRIVER, display_name: '', enabled: true, profile_id: null, params: {api_key: 'set'}})
    await text.fill(JSON.stringify({...json, display_name: 'Copy'}))
    await page.getByTestId('add-handler-submit').click()
    await expect(page).toHaveURL(/\/ui\/event-handlers$/)
    expect((await handlers(request))[1]!.params).toEqual({api_key: 'secret'})
})

test('removes an event handler after asking', async ({page, request}) => {
    await addHandler(request, 'h', {display_name: 'Alarm'})
    await page.goto('/ui/event-handlers/h')
    await chooseMenuAction(page, 'handler-remove')
    await expect(page.getByRole('dialog')).toContainText('Remove event handler Alarm?')
    await page.getByTestId('confirm-yes').click()
    await expect(page).toHaveURL(/\/ui\/event-handlers$/)
    await expect(page.getByTestId('no-handlers')).toBeVisible()
    expect(await handlers(request)).toHaveLength(0)
})

test('goes back to the list for an event handler that does not exist', async ({page}) => {
    await page.goto('/ui/event-handlers/nothing')
    await expect(page).toHaveURL(/\/ui\/event-handlers$/)
})

test('keeps an event handler that can not be created, until its settings are right', async ({page, request}) => {
    await request.put('/api/event-handlers', {data: [
        {id: 'gone', driver: 'gone_addon.Gone', display_name: 'Gone', params: {filter: {type: 'port-add'}}},
        {id: 'bad', driver: DRIVER, display_name: 'Bad', params: {recipients: ['me']}}
    ]})
    await page.goto('/ui/event-handlers')
    await expect(row(page, 'gone')).toContainText('Not Available')
    await expect(row(page, 'gone').locator('[data-cell="events"]')).toHaveCount(0)

    await row(page, 'bad').click()
    await expect(page.getByTestId('handler-unavailable')).toBeVisible()
    await attr(page, 'api_key').locator('input').fill('k')
    await page.getByTestId('handler-apply').click()
    await expect(page.getByTestId('handler-unavailable')).toHaveCount(0)
    const params = Object.fromEntries((await handlers(request)).map(h => [h.id, h.params]))
    expect(params).toEqual({gone: {filter: {type: 'port-add'}}, bad: {recipients: ['me'], api_key: 'k'}})
})

const payload = (page: Page) => page.getByTestId('test-handler-payload')

async function payloadJSON(page: Page): Promise<Record<string, unknown>> {
    return JSON.parse(await payload(page).inputValue())
}

test('tests an event handler with a fake value change', async ({page, request}) => {
    await addHandler(request, 'smoke', {
        display_name: 'Smoke Alarm',
        params: {api_key: 'k', filter: {type: 'value-change', port: {id: ['e2e_smoke', 'e2e_door'], value: true}}}
    })
    await page.goto('/ui/event-handlers/smoke')
    await page.getByTestId('handler-test').click()
    // The filter tells what to start with, and which ports there are
    await expect(page.getByTestId('test-handler-type')).toContainText('Port Value Change')
    await expect(page.getByTestId('test-handler-subject')).toContainText('Kitchen Smoke')
    expect(await payloadJSON(page)).toMatchObject({id: 'e2e_smoke', value: true})
    await page.getByTestId('test-handler-subject').click()
    await expect(page.getByRole('option')).toHaveCount(2)
    await page.getByRole('option', {name: 'Garage Door'}).click()
    expect(await payloadJSON(page)).toMatchObject({id: 'e2e_door', value: true})

    // All of it may be changed
    await payload(page).fill('{"id": "e2e_door", ')
    await expect(page.getByTestId('test-handler-dialog')).toContainText('Enter a JSON object.')
    await expect(page.getByTestId('test-handler-send')).toBeDisabled()
    const params = {id: 'e2e_door', value: false, old_value: null}
    await payload(page).fill(JSON.stringify(params))
    const sent = page.waitForRequest(r => r.url().endsWith('/api/event-handlers/smoke/test'))
    await page.getByTestId('test-handler-send').click()
    expect((await sent).postDataJSON()).toEqual({type: 'value-change', params})
    await expect(toast(page, 'The test message has been sent.')).toBeVisible()
    await expect(page.getByTestId('test-handler-dialog')).toBeHidden()

    // The test uses what is saved, so changes come first
    await page.getByTestId('handler-display-name').fill('Fire Alarm')
    await expect(page.getByTestId('handler-test')).toBeDisabled()
})

test('shows why the test of an event handler fails', async ({page, request}) => {
    await addHandler(request, 'smoke', {params: {api_key: 'wrong', template: '{{port.get_pretty_name()}}!'}})
    await page.goto('/ui/event-handlers/smoke')
    await page.getByTestId('handler-test').click()
    await expect(page.getByTestId('test-handler-send')).toBeDisabled()
    await page.getByTestId('test-handler-subject').click()
    await page.getByRole('option', {name: 'Kitchen Smoke'}).click()
    await page.getByTestId('test-handler-send').click()
    const error = page.getByTestId('test-handler-error')
    await expect(error).toContainText('The test failed: can\'t send "[Test] Kitchen Smoke!"')

    await payload(page).fill('{"id": "gone", "value": true}')
    await page.getByTestId('test-handler-send').click()
    await expect(error).toContainText('Invalid value for "params.id".')
})

test('tests an event handler with a peripheral that goes offline', async ({page, request}) => {
    await request.post('/api/peripherals', {
        data: {
            driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_inverter', display_name: 'Inverter',
            params: {dummy: 'x'}
        }
    })
    try {
        await addHandler(request, 'offline', {
            params: {
                api_key: 'wrong',
                template: '{{peripheral.get_pretty_name()}} went from {{old_attrs.online}} to {{new_attrs.online}}',
                filter: {
                    type: 'peripheral-update',
                    peripheral: {attr_transitions: {online: {from: true, to: false}}}
                }
            }
        })
        await page.goto('/ui/event-handlers/offline')
        await page.getByTestId('handler-test').click()
        await expect(page.getByTestId('test-handler-type')).toContainText('Peripheral Update')
        await page.getByTestId('test-handler-subject').click()
        await page.getByRole('option', {name: 'Inverter'}).click()
        expect(await payloadJSON(page)).toMatchObject({id: 'e2e_inverter', online: false})
        await page.getByTestId('test-handler-send').click()
        await expect(page.getByTestId('test-handler-error')).toContainText('[Test] Inverter went from True to False')

        // The message describes the peripheral as the payload does
        await payload(page).fill(JSON.stringify({id: 'e2e_inverter', display_name: 'Spare', online: null}))
        await page.getByTestId('test-handler-send').click()
        await expect(page.getByTestId('test-handler-error')).toContainText('[Test] Spare went from True to None')

        // Events about this device have nothing to pick
        await page.getByTestId('test-handler-type').click()
        await page.getByRole('option', {name: 'Device Update', exact: true}).click()
        await expect(page.getByTestId('test-handler-subject')).toHaveCount(0)
        expect(await payloadJSON(page)).toHaveProperty('display_name')
    }
    finally {
        await request.delete('/api/peripherals/e2e_inverter')
    }
})

test('reacts to a peripheral with some attributes, picked in the form', async ({page, request}) => {
    await request.post('/api/peripherals', {
        data: {
            driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_inverter', display_name: 'Inverter',
            params: {dummy: 'x'}
        }
    })
    try {
        await addHandler(request, 'h', {params: {api_key: 'k', filter: {type: 'peripheral-update'}}})
        await page.goto('/ui/event-handlers')
        await expect(row(page, 'h')).toContainText('Peripheral update')

        await page.goto('/ui/event-handlers/h')
        await page.getByTestId('attr-peripheral-switch').click()
        await attr(page, 'id').getByText('One', {exact: true}).click()
        await attr(page, 'id').getByTestId('combo-select').click()
        await page.getByRole('option', {name: 'Inverter'}).click()
        await page.getByTestId('attr-has_attrs-add').click()
        await attr(page, 'has_attrs').locator('input').fill('online')
        await page.getByTestId('handler-apply').click()
        await expect(page.getByTestId('handler-apply')).toBeHidden()
        expect((await handlers(request))[0]!.params).toEqual({
            api_key: 'k',
            filter: {type: 'peripheral-update', peripheral: {id: 'e2e_inverter', has_attrs: ['online']}}
        })
    }
    finally {
        await request.delete('/api/peripherals/e2e_inverter')
    }
})
