import {expect, test} from '@playwright/test'

test('the root goes to the UI', async ({page}) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/ui\/(login\b.*)?$/)
})

test('old UI links go to the UI root', async ({page}) => {
    await page.goto('/frontend/foo')
    await expect(page).toHaveURL(/\/ui\/(login\b.*)?$/)

    await page.goto('/frontend')
    await expect(page).toHaveURL(/\/ui\/(login\b.*)?$/)
})
