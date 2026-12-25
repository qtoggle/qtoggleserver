import type {APIRequestContext, Locator, Page} from '@playwright/test'

import {expect, test} from './fixtures'
import {api, chooseMenuAction, portValue} from './setup'

const NUM = 'form_num'
const BOOL = 'form_bool'

async function deviceName(request: APIRequestContext): Promise<string> {
    return (await (await request.get('/api/device')).json()).name
}

async function port(request: APIRequestContext, id: string): Promise<Record<string, unknown>> {
    return (await request.get(`/api/ports/${id}`)).json()
}

async function openPort(page: Page, request: APIRequestContext, id: string): Promise<void> {
    await page.goto(`/ui/ports/${await deviceName(request)}/${id}`)
    await expect(page.getByTestId('port-form')).toBeVisible()
}

const field = (page: Page, name: string) => page.getByTestId(`attr-${name}`)

test.beforeEach(async ({request}) => {
    await api(request, 'POST', '/ports', {id: NUM, type: 'number', min: 0, max: 1000, integer: true})
    await api(request, 'POST', '/ports', {id: BOOL, type: 'boolean'})
})

test.afterEach(async ({request}) => {
    await request.delete(`/api/ports/${NUM}`)
    await request.delete(`/api/ports/${BOOL}`)
})

test('opens a port from the list and shows its form', async ({page, request}) => {
    await page.goto(`/ui/ports/${await deviceName(request)}`)
    await page.locator(`[data-port="${NUM}"]`).click()
    await expect(page).toHaveURL(new RegExp(`/ui/ports/[^/]+/${NUM}$`))
    await expect(page.getByTestId('port-title')).toHaveText(NUM)
    await expect(page.getByTestId('breadcrumbs').getByRole('link')).toHaveCount(2)
    await expect(field(page, 'id').locator('[data-static]')).toHaveText(NUM)
    await expect(field(page, 'virtual').locator('[data-static]')).toHaveText('Yes')
    await expect(field(page, 'type').locator('[data-static]')).toHaveText('Number')
    await expect(page.getByTestId('port-apply')).toBeHidden()
})

test('saves a changed display name', async ({page, request}) => {
    await openPort(page, request, NUM)
    await field(page, 'display_name').locator('input').fill('Nice name')
    await page.getByTestId('port-apply').click()
    await expect(page.getByText('Port has been updated.').first()).toBeVisible()
    expect((await port(request, NUM)).display_name).toBe('Nice name')
    await expect(page.getByTestId('port-title')).toHaveText('Nice name')
    await expect(page.getByTestId('port-apply')).toBeHidden()
})

test('shows a friendly error for an invalid expression', async ({page, request}) => {
    await openPort(page, request, NUM)
    await field(page, 'expression').locator('textarea').fill('NO_SUCH_FUNC(1)')
    await page.getByTestId('port-apply').click()
    await expect(field(page, 'expression')).toContainText('Unknown function "NO_SUCH_FUNC".')
    expect((await port(request, NUM)).expression).toBe('')

    await field(page, 'expression').locator('textarea').fill('ADD(1, 2)')
    await expect(field(page, 'expression')).not.toContainText('Unknown function')
    await page.getByTestId('port-apply').click()
    await expect(page.getByText('Port has been updated.').first()).toBeVisible()
    expect((await port(request, NUM)).expression).toBe('ADD(1, 2)')
})

test('changes the value of a number port', async ({page, request}) => {
    await openPort(page, request, NUM)
    await field(page, 'value').locator('input').fill('42')
    await field(page, 'value').locator('input').press('Tab')
    await page.getByTestId('port-apply').click()
    await expect(page.getByText('Port has been updated.').first()).toBeVisible()
    await expect.poll(() => portValue(request, NUM)).toBe(42)
})

test('changes the value of a boolean port with the On and Off buttons', async ({page, request}) => {
    await api(request, 'PATCH', `/ports/${BOOL}/value`, false)
    await openPort(page, request, BOOL)
    const valueTab = (name: string): Locator => page.getByTestId('attr-value-buttons').getByRole('tab', {name})
    await expect(valueTab('Off')).toHaveAttribute('aria-selected', 'true')
    await valueTab('On').click()
    await page.getByTestId('port-apply').click()
    await expect(page.getByText('Port has been updated.').first()).toBeVisible()
    await expect.poll(() => portValue(request, BOOL)).toBe(true)
    await expect(valueTab('On')).toHaveAttribute('aria-selected', 'true')
})

test('refuses a value that is not an integer', async ({page, request}) => {
    await openPort(page, request, NUM)
    await field(page, 'value').locator('input').fill('4.5')
    await field(page, 'value').locator('input').press('Tab')
    await expect(field(page, 'value')).toContainText('Value must be a valid integer number.')
    await page.getByTestId('port-apply').click()
    expect(await portValue(request, NUM)).toBeNull()
})

test('shows only the id and enabled for a disabled port', async ({page, request}) => {
    await api(request, 'PATCH', `/ports/${NUM}`, {enabled: false})
    await openPort(page, request, NUM)
    await expect(page.locator('[data-testid="attrdef-form"] [data-testid^="attr-"]')).toHaveCount(2)
    await expect(field(page, 'id')).toBeVisible()
    await expect(field(page, 'enabled')).toBeVisible()
    await expect(field(page, 'value')).toBeHidden()
})

test('removes a virtual port and goes back to the list', async ({page, request}) => {
    await openPort(page, request, NUM)
    await chooseMenuAction(page, 'port-remove')
    await page.getByTestId('confirm-yes').click()
    await expect(page).toHaveURL(new RegExp(`/ui/ports/${await deviceName(request)}$`))
    await expect(page.locator('[data-port]').first()).toBeVisible()
    await expect(page.locator(`[data-port="${NUM}"]`)).toBeHidden()
    await expect(page.getByText('Page not found.')).toBeHidden()
    expect((await request.get(`/api/ports/${NUM}`)).status()).toBe(404)
})

test('warns about a field that changed on the server while edited, and follows the others', async ({page, request}) => {
    await openPort(page, request, NUM)
    await field(page, 'display_name').locator('input').fill('mine')
    await api(request, 'PATCH', `/ports/${NUM}`, {display_name: 'theirs', unit: 'V'})
    await expect(field(page, 'display_name')).toContainText('Value has been updated in the meantime.')
    await expect(field(page, 'display_name').locator('input')).toHaveValue('mine')
    await expect(field(page, 'unit').locator('input')).toHaveValue('V')
    await expect(field(page, 'unit')).not.toContainText('in the meantime')
})

test('follows a value that changes on the server while it is not edited', async ({page, request}) => {
    await openPort(page, request, NUM)
    await api(request, 'PATCH', `/ports/${NUM}/value`, 7)
    await expect(field(page, 'value').locator('input')).toHaveValue('7')
    await expect(field(page, 'value')).not.toContainText('in the meantime')
})

test('asks before leaving with unapplied changes', async ({page, request}) => {
    await openPort(page, request, NUM)
    await field(page, 'display_name').locator('input').fill('draft')
    await page.getByTestId('breadcrumbs').getByRole('link').last().click()
    await expect(page.getByText('There are changes that have not been applied.')).toBeVisible()
    await page.getByRole('button', {name: 'Stay'}).click()
    await expect(page).toHaveURL(new RegExp(`/${NUM}$`))
    await expect(field(page, 'display_name').locator('input')).toHaveValue('draft')

    await page.getByTestId('breadcrumbs').getByRole('link').last().click()
    await page.getByTestId('leave-confirm').click()
    await expect(page).toHaveURL(new RegExp(`/ui/ports/${await deviceName(request)}$`))
    expect((await port(request, NUM)).display_name).toBe('')
})

test('leaves without asking when nothing changed', async ({page, request}) => {
    await openPort(page, request, NUM)
    await page.getByTestId('breadcrumbs').getByRole('link').last().click()
    await expect(page).toHaveURL(new RegExp(`/ui/ports/${await deviceName(request)}$`))
})

test('sends a missing port back to the list', async ({page, request}) => {
    await page.goto(`/ui/ports/${await deviceName(request)}/no_such_port`)
    await expect(page.getByText('Page not found.').first()).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/ui/ports/${await deviceName(request)}$`))
})

test('sends a user back when the port is removed elsewhere', async ({page, request}) => {
    await openPort(page, request, NUM)
    await request.delete(`/api/ports/${NUM}`)
    await expect(page.getByText('Page not found.').first()).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/ui/ports/${await deviceName(request)}$`))
})

test('does not toast the user\'s own change of a port, but another client\'s', async ({page, request}) => {
    await openPort(page, request, NUM)
    await field(page, 'enabled').getByRole('switch').click()
    await page.getByTestId('port-apply').click()
    await expect(page.getByText('Port has been updated.').first()).toBeVisible()
    // A disabled port shows less; this means the server's event has arrived.
    await expect(field(page, 'value')).toBeHidden()
    await expect(page.getByText(`Port ${NUM} has been disabled.`)).toHaveCount(0)

    await api(request, 'PATCH', `/ports/${NUM}`, {enabled: true})
    await expect(page.getByText(`Port ${NUM} has been enabled.`).first()).toBeVisible()
})

test('applies with Enter in a text field, but not in a text area', async ({page, request}) => {
    await openPort(page, request, NUM)
    const expression = field(page, 'expression').locator('textarea')
    await expression.fill('ADD(1, 2)')
    await expression.press('Enter')
    await expect(expression).toHaveValue('ADD(1, 2)\n')
    await expect(page.getByTestId('port-apply')).toBeEnabled()
    expect((await port(request, NUM)).expression).toBe('')

    await expression.fill('')
    await field(page, 'display_name').locator('input').fill('With Enter')
    await field(page, 'display_name').locator('input').press('Enter')
    await expect(page.getByText('Port has been updated.').first()).toBeVisible()
    expect((await port(request, NUM)).display_name).toBe('With Enter')
})

test('has the app name and the port in the window title', async ({page, request}) => {
    await openPort(page, request, NUM)
    await expect(page).toHaveTitle(new RegExp(`^.+ - ${NUM}$`))
    await field(page, 'display_name').locator('input').fill('Nice name')
    await page.getByTestId('port-apply').click()
    await expect(page).toHaveTitle(/^.+ - Nice name$/)
})

test('does not offer the history without server history', async ({page, request}) => {
    await openPort(page, request, NUM)
    await expect(page.getByTestId('port-history')).toBeHidden()
})

test('shows the action bar only while there are unapplied changes', async ({page, request}) => {
    await openPort(page, request, NUM)
    const bar = page.getByTestId('action-bar')
    const name = field(page, 'display_name').locator('input')
    await expect(bar).toBeHidden()

    await name.fill('Draft name')
    await expect(bar).toBeVisible()
    await expect(bar).toContainText('Unapplied Changes')

    await page.getByTestId('port-apply').click()
    await expect(page.getByText('Port has been updated.').first()).toBeVisible()
    await expect(bar).toBeHidden()

    await name.fill('Other name')
    await expect(bar).toBeVisible()
    await page.getByTestId('port-discard').click()
    await expect(bar).toBeHidden()
    await expect(name).toHaveValue('Draft name')
    expect((await port(request, NUM)).display_name).toBe('Draft name')
})

test('groups the fields in titled sections', async ({page, request}) => {
    await openPort(page, request, NUM)
    const titles = page.getByTestId('form-section-title')
    await expect(titles).toHaveText([
        'Device', 'Value', 'General', 'Limits', 'Expressions'
    ])
    const general = page.locator('[data-group="general"] [data-testid^="attr-"]')
    const names = await general.evaluateAll(els => els.map(el => el.dataset.testid!.slice('attr-'.length)))
    expect(names.slice(0, 3)).toEqual(['id', 'display_name', 'enabled'])
    await expect(page.locator('[data-group="expressions"]')).toContainText('Expression')
    await expect(page.locator('[data-group="expressions"] [data-testid="attr-expression"]')).toBeVisible()
    await page.getByTestId('page-menu').click()
    await expect(page.getByTestId('port-remove')).toBeVisible()
})

test('places a group that the port brings by its order, with its name capitalized', async ({page, request}) => {
    const data = {driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_pins', params: {input_ids: ['button']}}
    await api(request, 'POST', '/peripherals', data)
    try {
        // A disabled port shows only its General fields
        await api(request, 'PATCH', '/ports/e2e_pins.button', {enabled: true})
        await openPort(page, request, 'e2e_pins.button')
        const titles = page.getByTestId('form-section-title')
        await expect.poll(async () => {
            const texts = await titles.allTextContents()
            return texts.slice(texts.indexOf('General'), texts.indexOf('General') + 3)
        }).toEqual(['General', 'Input Pins', 'Limits'])
        await expect(page.locator('[data-group="input pins"] [data-testid="attr-pull_up"]')).toBeVisible()
    }
    finally {
        await request.delete('/api/peripherals/e2e_pins')
    }
})

test('shows the entries of a read-only list in a dialog', async ({page, request}) => {
    const data = {driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_pins', params: {input_ids: ['button']}}
    await api(request, 'POST', '/peripherals', data)
    try {
        await api(request, 'PATCH', '/ports/e2e_pins.button', {enabled: true})
        await openPort(page, request, 'e2e_pins.button')
        const gestures = field(page, 'gestures')
        await expect(gestures.getByRole('button')).toHaveText(['2'])
        await gestures.getByTestId('nested-open').click()
        await expect(page.getByTestId('entry-dialog').locator('[data-static]')).toHaveText('2')
        await expect(page.getByTestId('entry-dialog').locator('input, button')).toHaveCount(0)
    }
    finally {
        await request.delete('/api/peripherals/e2e_pins')
    }
})

test('edits an attribute that holds an object, with widgets at every level', async ({page, request}) => {
    const data = {driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_pins', params: {input_ids: ['button']}}
    await api(request, 'POST', '/peripherals', data)
    try {
        await api(request, 'PATCH', '/ports/e2e_pins.button', {enabled: true})
        await openPort(page, request, 'e2e_pins.button')
        const root = field(page, 'request')
        const inner = (name: string) => root.getByTestId(`attr-${name}`)
        const choose = async (name: string, option: string) => {
            await inner(name).getByRole('combobox').click()
            await page.getByRole('option', {name: option, exact: true}).click()
        }
        await expect(inner('url').locator('input')).toHaveValue('http://a')
        await expect(inner('method')).toContainText('Not Set')
        // Fields keep the order of their definitions.
        const names = await root.locator('[data-testid^="attr-"]').evaluateAll(els => els.map(el => el.dataset.testid))
        expect(names.slice(0, 3)).toEqual(['attr-url', 'attr-method', 'attr-timeout'])
        await expect(page.getByTestId('port-apply')).toBeHidden()

        await choose('method', 'POST')
        await choose('verify', 'No')
        await inner('timeout').locator('input').fill('5')
        await inner('timeout').locator('input').blur()

        await inner('headers').getByTestId('attr-headers-add').click()
        const header = inner('headers').getByTestId('nested-row').nth(1)
        await expect(header).toContainText('This field is required.')
        await header.getByTestId('nested-key').locator('input').fill('Accept')
        await expect(header).toContainText('This name is already used.')
        await header.getByTestId('nested-key').locator('input').fill('X-Token')
        await header.getByTestId('nested-value').locator('input').fill('abc')
        await expect(header.getByTestId('nested-error')).toBeHidden()

        for (const [i, code] of ['200', '200'].entries()) {
            await inner('codes').getByTestId('attr-codes-add').click()
            await inner('codes').getByTestId('nested-row').nth(i).locator('input').fill(code)
            await inner('codes').getByTestId('nested-row').nth(i).locator('input').blur()
        }
        await expect(inner('codes').getByTestId('nested-row').nth(1)).toContainText('Same as item 1.')
        await inner('codes').getByTestId('nested-row-remove').nth(1).click()

        await inner('events').getByRole('button').click()
        await page.getByRole('option', {name: 'B', exact: true}).click()
        await page.keyboard.press('Escape')

        // An invalid value deep inside keeps the form from being sent.
        await inner('auth-switch').click()
        await expect(inner('username')).toContainText('This field is required.')
        await page.getByTestId('port-apply').click()
        await inner('username').locator('input').fill('me')
        await page.getByTestId('port-apply').click()
        await expect(page.getByText('Port has been updated.').first()).toBeVisible()
        expect((await port(request, 'e2e_pins.button')).request).toEqual({
            url: 'http://a', method: 'POST', verify: false, timeout: 5,
            headers: {'Accept': 'text/plain', 'X-Token': 'abc'}, codes: [200], events: ['b'],
            auth: {username: 'me', basic: false}
        })
        await expect(page.getByTestId('port-apply')).toBeHidden()

        // Optional values that are cleared or removed are left out.
        await inner('auth-switch').click()
        await expect(inner('username')).toHaveCount(0)
        // Turning it on again brings back what it had
        await inner('auth-switch').click()
        await expect(inner('username').locator('input')).toHaveValue('me')
        await expect(page.getByTestId('port-apply')).toBeHidden()
        await inner('auth-switch').click()
        await choose('method', 'Not Set')
        await inner('codes').getByTestId('nested-row-remove').click()
        await page.getByTestId('port-apply').click()
        await expect.poll(async () => (await port(request, 'e2e_pins.button')).request).toEqual({
            url: 'http://a', verify: false, timeout: 5, headers: {'Accept': 'text/plain', 'X-Token': 'abc'},
            events: ['b']
        })
    }
    finally {
        await request.delete('/api/peripherals/e2e_pins')
    }
})

test('tells null, a default and a value apart', async ({page, request}) => {
    const data = {driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_pins', params: {input_ids: ['button']}}
    await api(request, 'POST', '/peripherals', data)
    try {
        await api(request, 'PATCH', '/ports/e2e_pins.button', {enabled: true})
        await openPort(page, request, 'e2e_pins.button')
        const root = field(page, 'limits')
        const inner = (name: string) => root.getByTestId(`attr-${name}`)
        const limits = async () => (await port(request, 'e2e_pins.button')).limits
        const choose = async (name: string, option: string) => {
            await inner(name).getByRole('combobox').click()
            await page.getByRole('option', {name: option, exact: true}).click()
        }
        const apply = async () => {
            await page.getByTestId('port-apply').click()
            await expect(page.getByTestId('port-apply')).toBeHidden()
        }
        const [proxy, timeout] = [inner('proxy').locator('input'), inner('timeout').locator('input')]

        await expect(proxy).toHaveAttribute('placeholder', 'None')
        await expect(timeout).toHaveAttribute('placeholder', 'Default (10)')
        await expect(inner('method')).toContainText('Default (Get)')
        await expect(inner('verify')).toContainText('Default (Yes)')
        await expect(inner('codes').getByTestId('nested-hint')).toHaveText('Default (200, 204)')
        // An optional value whose default is null needs no choice for it.
        await expect(inner('delay').getByTestId('none-button')).toHaveCount(0)

        // Null, where it is not the default
        await inner('timeout').getByTestId('none-button').click()
        await expect(timeout).toHaveAttribute('placeholder', 'None')
        await inner('codes').getByTestId('none-button').click()
        await choose('method', 'None')
        await apply()
        expect(await limits()).toEqual({proxy: null, timeout: null, method: null, codes: null, auth: null})

        // Values
        await proxy.fill('host')
        await timeout.fill('5')
        await timeout.blur()
        await choose('method', 'POST')
        await inner('auth').getByTestId('attr-auth-switch').click()
        await inner('username').locator('input').fill('me')
        await apply()
        expect(await limits()).toEqual({
            proxy: 'host', timeout: 5, method: 'POST', codes: null, auth: {username: 'me'}
        })

        // Back to the defaults, and to null where the key must be there
        await proxy.fill('')
        await timeout.fill('')
        await timeout.blur()
        await expect(timeout).toHaveAttribute('placeholder', 'Default (10)')
        await choose('method', 'Default (Get)')
        await inner('codes').getByTestId('none-button').click()
        await inner('auth').getByTestId('attr-auth-switch').click()
        await apply()
        expect(await limits()).toEqual({proxy: null, auth: null})
    }
    finally {
        await request.delete('/api/peripherals/e2e_pins')
    }
})

test('edits values that may be of more than one type', async ({page, request}) => {
    const data = {driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_pins', params: {input_ids: ['button']}}
    await api(request, 'POST', '/peripherals', data)
    try {
        await api(request, 'PATCH', '/ports/e2e_pins.button', {enabled: true})
        await openPort(page, request, 'e2e_pins.button')
        const root = field(page, 'mixed')
        const inner = (name: string) => root.getByTestId(`attr-${name}`)
        const mixed = async () => (await port(request, 'e2e_pins.button')).mixed
        const pick = (where: Locator, name: string) => where.getByRole('tab', {name, exact: true}).click()
        const chooseType = async (row: Locator, name: string) => {
            await row.getByRole('combobox').click()
            await page.getByRole('option', {name, exact: true}).click()
        }
        const apply = async () => {
            await page.getByTestId('port-apply').click()
            await expect(page.getByTestId('port-apply')).toBeHidden()
        }

        // The type of the value is picked; another one starts empty and has rules of its own.
        const address = inner('address')
        await expect(address.getByRole('tab', {name: 'Number'})).toHaveAttribute('aria-selected', 'true')
        await expect(address.locator('input')).toHaveValue('16')
        await pick(address, 'Text')
        await expect(address.locator('input')).toHaveValue('')
        await address.locator('input').fill('0x')
        await expect(address).toContainText('Value has an invalid format.')
        await address.locator('input').fill('0x1F')
        await expect(address.getByTestId('nested-error')).toBeHidden()

        // The default is one of the choices.
        const skip = inner('skip')
        await expect(skip.getByRole('tab', {name: 'Default (Yes)'})).toHaveAttribute('aria-selected', 'true')
        await pick(skip, 'Seconds')
        await skip.locator('input').fill('30')
        await skip.locator('input').blur()

        // In a list, each row has its type.
        const codes = inner('codes')
        await codes.getByTestId('attr-codes-add').click()
        await codes.getByTestId('attr-codes-add').click()
        const [first, second] = [codes.getByTestId('nested-row').nth(0), codes.getByTestId('nested-row').nth(1)]
        await chooseType(first, 'Text')
        await first.locator('input').fill('5')
        await chooseType(second, 'Number')
        await second.locator('input').fill('5')
        await second.locator('input').blur()

        // A value that may be a list opens in a dialog.
        await inner('filter').getByTestId('attr-filter-add').click()
        const dialog = page.getByTestId('entry-dialog')
        await page.getByTestId('entry-key').locator('input').fill('id')
        await dialog.getByTestId('union-picker').click()
        await page.getByRole('option', {name: 'List', exact: true}).click()
        await dialog.getByRole('button', {name: /^Add/}).click()
        await chooseType(dialog.getByTestId('nested-row'), 'Text')
        await dialog.getByTestId('nested-row').locator('input').fill('lamp')
        // While the dropdown is closing, Escape still goes to it.
        await expect(page.getByRole('listbox')).toHaveCount(0)
        await page.keyboard.press('Escape')
        await expect(dialog).toBeHidden()

        await apply()
        expect(await mixed()).toEqual({
            address: '0x1F', skip: 30, codes: ['5', 5], filter: {enabled: true, id: ['lamp']}
        })

        await pick(skip, 'Default (Yes)')
        await pick(address, 'Number')
        await address.locator('input').fill('7')
        await address.locator('input').blur()
        await apply()
        expect(await mixed()).toEqual({address: 7, codes: ['5', 5], filter: {enabled: true, id: ['lamp']}})
    }
    finally {
        await request.delete('/api/peripherals/e2e_pins')
    }
})

test('edits the entries of an attribute in a dialog, at any depth', async ({page, request}) => {
    const data = {driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_pins', params: {input_ids: ['button']}}
    await api(request, 'POST', '/peripherals', data)
    try {
        await api(request, 'PATCH', '/ports/e2e_pins.button', {enabled: true})
        await openPort(page, request, 'e2e_pins.button')
        const root = field(page, 'endpoints')
        const dialog = page.getByTestId('entry-dialog')
        const path = page.getByTestId('entry-path')
        const inner = (name: string) => dialog.getByTestId(`attr-${name}`)
        const closePanel = async () => {
            await page.getByRole('dialog').getByRole('button', {name: 'Close'}).click()
            await expect(dialog).toBeHidden()
        }
        await expect(root.getByTestId('nested-open')).toHaveText(['power', 'level'])

        // A new entry opens at once, and shows what it needs.
        await root.getByTestId('attr-endpoints-add').click()
        await expect(path).toHaveText(/Endpoints\s*Item 3/)
        const key = page.getByTestId('entry-key')
        await expect(key).toContainText('This field is required.')
        await key.locator('input').fill('power')
        await expect(key).toContainText('This name is already used.')
        await key.locator('input').fill('state')
        await expect(path).toHaveText(/Endpoints\s*state/)

        // The row that leads to an error tells about it, and the form is not sent.
        await closePanel()
        const row = root.getByTestId('nested-row').nth(2)
        await expect(row).toContainText('Some fields inside are not valid.')
        await page.getByTestId('port-apply').click()
        expect(Object.keys((await port(request, 'e2e_pins.button')).endpoints as object)).toEqual(['power', 'level'])

        await row.getByTestId('nested-open').click()
        await inner('type').getByRole('combobox').click()
        await page.getByRole('option', {name: 'Number', exact: true}).click()
        await dialog.getByTestId('attr-read-switch').click()
        await inner('url').locator('input').fill('http://c')
        await dialog.getByTestId('attr-headers-add').click()
        await inner('headers').getByTestId('nested-key').locator('input').fill('Accept')
        await inner('headers').getByTestId('nested-value').locator('input').fill('text/plain')

        // An entry inside the entry takes over the dialog, and the path leads back.
        await dialog.getByTestId('attr-steps-add').click()
        await expect(path).toHaveText(/Endpoints\s*state\s*Read\s*Steps\s*Item 1/)
        await inner('path').locator('input').fill('/a')
        await expect(path).toHaveText(/Steps\s*\/a/)
        await dialog.getByTestId('attr-codes-add').click()
        await inner('codes').locator('input').fill('200')
        await inner('codes').locator('input').blur()
        await path.getByRole('button', {name: 'state'}).click()
        await expect(inner('steps').getByTestId('nested-open')).toHaveText(['/a'])
        await expect(inner('url').locator('input')).toHaveValue('http://c')
        await closePanel()
        await expect(row.getByTestId('nested-error')).toBeHidden()

        // Renaming keeps the rest of the entry.
        await root.getByTestId('nested-open').nth(1).click()
        await key.locator('input').fill('brightness')
        await page.keyboard.press('Escape')
        await expect(dialog).toBeHidden()
        await root.getByTestId('nested-row-remove').first().click()
        await expect(root.getByTestId('nested-open')).toHaveText(['brightness', 'state'])

        await page.getByTestId('port-apply').click()
        await expect(page.getByText('Port has been updated.').first()).toBeVisible()
        expect((await port(request, 'e2e_pins.button')).endpoints).toEqual({
            brightness: {type: 'number', read: {url: 'http://b'}},
            state: {type: 'number', read: {
                url: 'http://c', headers: {Accept: 'text/plain'}, steps: [{path: '/a', codes: [200]}]
            }}
        })
        await expect(page.getByTestId('port-apply')).toBeHidden()

        // The dialog closes when its entry goes away on the server, and stays closed when the entry comes back.
        const {endpoints} = await port(request, 'e2e_pins.button')
        await root.getByTestId('nested-open').nth(1).click()
        await expect(dialog).toBeVisible()
        await api(request, 'PATCH', '/ports/e2e_pins.button', {endpoints: {brightness: {type: 'number'}}})
        await expect(dialog).toBeHidden()
        await api(request, 'PATCH', '/ports/e2e_pins.button', {endpoints})
        await expect(root.getByTestId('nested-open')).toHaveCount(2)
        await expect(dialog).toBeHidden()

        // Discard also undoes what was edited in the dialog.
        await root.getByTestId('nested-open').first().click()
        await key.locator('input').fill('other')
        await closePanel()
        await page.getByTestId('port-discard').click()
        await expect(root.getByTestId('nested-open')).toHaveText(['brightness', 'state'])
    }
    finally {
        await request.delete('/api/peripherals/e2e_pins')
    }
})

test('closes the dialog of an entry with Back, and stays on the page', async ({page, request}) => {
    const data = {driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_pins', params: {input_ids: ['button']}}
    await api(request, 'POST', '/peripherals', data)
    try {
        await api(request, 'PATCH', '/ports/e2e_pins.button', {enabled: true})
        await page.goto(`/ui/ports/${await deviceName(request)}?group=e2e_pins`)
        // The middle of the row holds a link to the peripheral.
        await page.locator('[data-port="e2e_pins.button"]').click({position: {x: 10, y: 10}})
        await expect(page.getByTestId('port-form')).toBeVisible()
        const url = page.url()
        const root = field(page, 'endpoints')
        const dialog = page.getByTestId('entry-dialog')

        await root.getByTestId('nested-open').first().click()
        await page.getByTestId('entry-key').locator('input').fill('renamed')
        await page.goBack()
        await expect(dialog).toBeHidden()
        expect(page.url()).toBe(url)
        await expect(root.getByTestId('nested-open').first()).toHaveText('renamed')

        // Closing it in another way leaves nothing behind, so Back leaves the page again, once the edit is undone.
        await root.getByTestId('nested-open').first().click()
        await expect(dialog).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(dialog).toBeHidden()
        await page.getByTestId('port-discard').click()
        await page.goBack()
        await expect(page.getByTestId('port-form')).toBeHidden()
        await expect(page).toHaveURL(/\?group=e2e_pins$/)
    }
    finally {
        await request.delete('/api/peripherals/e2e_pins')
    }
})

test('links a peripheral\'s port to its peripheral, following changes made elsewhere', async ({page, request}) => {
    const data = {driver: 'e2e_peripherals.E2EPeripheral', name: 'e2e_lamp', display_name: 'Lamp',
        params: {port_ids: ['relay']}}
    await api(request, 'POST', '/peripherals', data)
    try {
        await openPort(page, request, 'e2e_lamp.relay')
        const link = page.getByTestId('port-peripheral')
        await expect(link).toHaveText('Lamp')

        await api(request, 'PATCH', '/peripherals/e2e_lamp', {driver: data.driver, display_name: 'Lamp 2'})
        await expect(link).toHaveText('Lamp 2')

        await link.click()
        await expect(page).toHaveURL(/\/ui\/peripherals\/e2e_lamp$/)
        await expect(page.getByTestId('peripheral-title')).toHaveText('Lamp 2')
    }
    finally {
        await request.delete('/api/peripherals/e2e_lamp')
    }
})
