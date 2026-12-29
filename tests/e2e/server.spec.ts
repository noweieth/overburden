import { expect, test } from '@playwright/test'

test.use({ baseURL: 'http://localhost:4338' })

test('starts with the list of your own sessions', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.rows .row')).toHaveCount(7)
  await expect(page.getByRole('status')).toHaveText('7 sessions')
  // Files need not be chosen, because the server has found them.
  await expect(page.getByRole('button', { name: 'Your own logs' })).toHaveCount(0)
  await expect(page.getByText('Made-up sessions')).toHaveCount(0)
})

test('opens a session and the text of a piece', async ({ page }) => {
  const problems: string[] = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  await page.goto('/')
  await page.getByRole('searchbox').fill('fees')
  await page.locator('.rows .row').first().click()
  await expect(page.locator('.agents .row')).toHaveCount(3)
  await page.locator('.sources').getByRole('button', { name: 'Command output' }).first().click()
  await page.locator('.pieces button').first().click()
  await expect(page.getByRole('complementary').locator('pre, img').first()).toBeVisible()
  // The server forbids the page to load anything it does not need.
  expect(problems).toEqual([])
})
