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
