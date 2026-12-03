import {expect, test} from './fixtures'

test('the root goes to the UI', async ({page}) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/ui\/(login\b.*)?$/)
})

