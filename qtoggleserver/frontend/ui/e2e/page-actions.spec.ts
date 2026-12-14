import {expect, test} from './fixtures'
import {api} from './setup'

test('shows the main action as a labeled button in the top bar', async ({page}) => {
    await page.goto('/ui/peripherals')
    const add = page.getByTestId('top-bar').getByTestId('add-peripheral')
    await expect(add).toHaveText('Add Peripheral')
    await add.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    // Centered without a translate, which would put odd sizes on half pixels and blur them.
    await expect(page.getByRole('dialog')).toHaveCSS('translate', '0px')
})

test('puts the other actions in the menu, with the risky ones last', async ({page}) => {
    await page.goto('/ui/settings')
    await expect(page.getByTestId('top-bar').getByTestId('device-ports')).toHaveText('Ports')
    await page.getByTestId('page-menu').click()
    await expect(page.getByRole('menuitem')).toHaveText(['Reboot', 'Backup', 'Restore', 'Factory Reset'])
    // Each icon is centered on its label's line.
    const centered = await page.getByRole('menuitem').evaluateAll(items => items.map((item) => {
        const middle = (e: typeof item): number => e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2
        return Math.abs(middle(item.querySelector('svg')!) - middle(item.querySelector('.truncate')!)) < 0.5
    }))
    expect(centered).toEqual([true, true, true, true])
})

test('keeps the search row and the column headers in view while the list scrolls', async ({page, request}) => {
    for (let i = 0; i < 10; i++) {
        await api(request, 'POST', '/ports', {id: `port${i}`, type: 'boolean'})
    }
    await page.setViewportSize({width: 800, height: 300})
    await page.goto('/ui/ports')
    await page.locator('[data-device]').first().click()
    const scroller = page.locator('.app-scroll')
    await expect.poll(() => scroller.evaluate(e => e.scrollHeight - e.clientHeight)).toBeGreaterThan(200)
    await scroller.evaluate((e) => {
        e.scrollTop = e.scrollHeight
    })
    await expect.poll(() => scroller.evaluate(e => e.scrollTop)).toBeGreaterThan(200)
    await expect(page.getByTestId('port-search')).toBeInViewport({ratio: 1})
    // Nothing covers the headers, and the shadow moved from the top bar to below them.
    const name = page.getByTestId('sort-label')
    expect(await name.evaluate((e) => {
        const box = e.getBoundingClientRect()
        return e.contains(e.ownerDocument.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
    })).toBe(true)
    await expect(page.getByTestId('top-bar')).toHaveCSS('box-shadow', 'none')
})

test('shows only an icon for the main action on a small screen', async ({page}) => {
    await page.setViewportSize({width: 390, height: 700})
    await page.goto('/ui/settings')
    const ports = page.getByTestId('top-bar').getByTestId('device-ports')
    await expect(ports).toHaveAccessibleName('Ports')
    await expect(ports).toHaveText('')
    await page.getByTestId('page-menu').click()
    await expect(page.getByRole('menuitem').first()).toHaveText('Reboot')
})
