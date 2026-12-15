import {expect, test} from './fixtures'

test('the menu shows the user and logs out', async ({page}) => {
    await page.goto('/ui/ports')
    await expect(page.getByTestId('account-name')).toHaveText('admin')
    await page.getByTestId('account-menu').click()
    await expect(page.getByRole('menuitemcheckbox', {name: 'System'})).toBeVisible()
    await page.getByTestId('logout').click()
    await expect(page).toHaveURL(/\/ui\/login/)
})

test('the menu switches the theme', async ({page}) => {
    await page.goto('/ui/ports')
    await page.getByTestId('account-menu').click()
    await page.getByRole('menuitemcheckbox', {name: 'Dark'}).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await page.getByTestId('account-menu').click()
    await page.getByRole('menuitemcheckbox', {name: 'Light'}).click()
    await expect(page.locator('html')).not.toHaveClass(/dark/)
})

test('the sidebar folds to its icons and stays folded after a reload', async ({page}) => {
    await page.goto('/ui/ports')
    const menu = page.getByTestId('menu')
    await expect(page.getByTestId('account-name')).toBeVisible()

    await page.getByTestId('sidebar-collapse').click()
    await expect(page.getByTestId('account-name')).toBeHidden()
    await menu.getByRole('link').nth(1).hover()
    await expect(page.getByRole('tooltip')).toHaveText('Ports')

    await page.reload()
    await expect(page.getByTestId('sidebar-collapse')).toBeVisible()
    await expect(page.getByTestId('account-name')).toBeHidden()
    await page.getByTestId('sidebar-collapse').click()
    await expect(page.getByTestId('account-name')).toHaveText('admin')
})

test('the folded sidebar fits its icons with a larger browser font', async ({page}) => {
    await page.goto('/ui/ports')
    await page.getByTestId('sidebar-collapse').click()
    await expect(page.getByTestId('account-name')).toBeHidden()
    // Android's font size setting scales the root font like this.
    await page.addStyleTag({content: 'html {font-size: 20.8px} * {transition: none !important}'})

    const sidebar = (await page.locator('#qtoggleserver-ui-sidebar-main').boundingBox())!
    for (const id of ['menu', 'account-menu']) {
        const box = (await page.getByTestId(id).locator('.iconify').first().boundingBox())!
        // The border takes 1px on the right.
        const center = sidebar.x + (sidebar.width - 1) / 2
        expect(Math.abs(box.x + box.width / 2 - center)).toBeLessThan(1)
    }
})
