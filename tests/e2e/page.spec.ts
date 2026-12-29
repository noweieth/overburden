import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { costOf, groupPieces } from '../../src/ledger/analyze.ts'
import type { Log } from '../../src/log/read.ts'
import { count, dollars } from '../../src/ui/format.ts'
import { PATHS, readDemo, unpackDemo } from './demo.ts'

let log: Log
test.beforeAll(async () => {
  const folder = mkdtempSync(join(tmpdir(), 'overburden-e2e-'))
  unpackDemo(folder)
  log = await readDemo(folder, PATHS[0])
})

const chartOf = (page: Page) => page.getByRole('slider', { name: 'Call' })
const open = async (page: Page, path = '') => {
  await page.goto(`/${path && `#/${path}`}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('paid for sending')
}
/** A place in the chart, given in shares of its width and height. */
const placeOf = async (page: Page, x: number, y: number): Promise<[number, number]> => {
  await chartOf(page).scrollIntoViewIfNeeded()
  const box = (await chartOf(page).boundingBox())!
  return [box.x + box.width * x, box.y + box.height * y]
}
const point = async (page: Page, x: number, y: number) => page.mouse.move(...(await placeOf(page, x, y)))

test('starts with a session, and says what it cost to send things again', async ({ page }) => {
  await open(page)
  const { add, keep } = costOf(log.core)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    `${dollars(keep)} of ${dollars(add + keep)} paid for sending the same content again.`,
  )
  await expect(page.getByText(`${count(log.core.calls.length)} calls`)).toBeVisible()
  await expect(page.locator('.title strong')).toHaveText(log.about.title)
})

test('the table names what was costly, and leads to its text', async ({ page }) => {
  await open(page)
  const groups = groupPieces(log.core)
  const totals = page.locator('.sources tbody td:last-child')
  await expect(totals).toHaveText(groups.slice(0, 12).map(({ add, keep }) => dollars(add + keep)))

  // Thoughts can be the costliest, but they have no text.
  const costliest = groups.findIndex(({ kind }) => kind === 'command' || kind === 'file')
  const source = page.locator('.sources tbody tr').nth(costliest).getByRole('button')
  await source.click()
  await expect(source).toHaveAttribute('aria-expanded', 'true')
  const piece = log.core.pieces[groups[costliest].pieces[0]]
  await page.locator('.pieces button').first().click()
  const detail = page.getByRole('complementary', { name: 'Piece' })
  await expect(detail.getByRole('heading')).toHaveText(piece.label)
  await expect(detail).toContainText(`${count(piece.tokens)} tokens, added by call ${count(piece.from + 1)}`)
  await expect(detail.locator('pre, img').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(detail).toHaveCount(0)
})

test('a layer says what it is, and a click opens it', async ({ page }) => {
  await open(page)
  await point(page, 0.5, 0.82)
  await expect(page.locator('.tip')).toContainText(/tokens, sent [\d,]+ times?/)
  const name = await page.locator('.tip strong').innerText()
  await page.mouse.down()
  await page.mouse.up()
  await expect(page.getByRole('complementary').getByRole('heading')).toHaveText(name)
  await page.getByRole('button', { name: 'Close' }).click()
  // Above the surface it is about the call as a whole.
  await point(page, 0.12, 0.12)
  await expect(page.locator('.tip')).toContainText(/^Call \d+/)
})

test('everything in the chart can be reached with the keyboard', async ({ page }) => {
  await open(page)
  const chart = chartOf(page)
  await chart.focus()
  await page.keyboard.press('Home')
  await expect(chart).toHaveAttribute('aria-valuenow', '1')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('PageUp')
  await expect(chart).toHaveAttribute('aria-valuenow', '22')
  await expect(chart).toHaveAttribute('aria-valuetext', /^Call 22, \d\d:\d\d, [\d.]+K tokens$/)
  await expect(page.locator('.sample h2')).toContainText('Call 22')
  await page.keyboard.press('ArrowUp')
  const [{ label }] = log.core.pieces
  await expect(page.locator('.tip strong')).toHaveText(label)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('complementary').getByRole('heading')).toHaveText(label)
})

test('dragging shows some calls from close up', async ({ page }) => {
  await open(page)
  await page.evaluate(() => document.fonts.ready)
  const picture = () =>
    page.locator('canvas.beds').evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL())
  const before = await picture()
  await point(page, 0.3, 0.5)
  await page.mouse.down()
  await point(page, 0.5, 0.5)
  await page.mouse.up()
  const all = page.getByRole('button', { name: `Show all ${count(log.core.calls.length)} calls` })
  await expect(all).toBeVisible()
  expect(await picture()).not.toBe(before)
  await all.click()
  await expect(all).toHaveCount(0)
  await expect.poll(async () => (await picture()) === before).toBe(true)
})

test('a kind can be picked out, and let go again', async ({ page }) => {
  await open(page)
  const kind = page.locator('.sample').getByRole('button', { name: 'Command output' })
  await kind.click()
  await expect(kind).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.sample tr.dim')).not.toHaveCount(0)
  await kind.click()
  await expect(page.locator('.sample tr.dim')).toHaveCount(0)
})

test('lists sessions, finds them by words and sorts them by cost', async ({ page }) => {
  await open(page, 'sessions')
  const rows = page.locator('.rows .row')
  await expect(rows).toHaveCount(7)
  await expect(page.getByRole('status')).toHaveText('7 sessions')
  await page.getByRole('button', { name: 'Costliest' }).click()
  const costs = (await rows.locator('.cost strong').allInnerTexts()).map((text) => Number(text.slice(1)))
  expect(costs).toEqual([...costs].sort((a, b) => b - a))
  await page.getByRole('searchbox').fill('codex')
  await expect(rows).toHaveCount(2)
  await rows.first().click()
  await expect(page.locator('.meta')).toContainText('Codex · GPT')
})

test('an agent leads back to its session', async ({ page }) => {
  await open(page)
  const agents = page.locator('.agents .row')
  await expect(agents).toHaveCount(3)
  const title = await agents.first().locator('strong').first().innerText()
  await agents.first().click()
  await expect(page.locator('.title strong')).toHaveText(title)
  // The address is enough to come back here.
  await page.reload()
  await expect(page.locator('.title strong')).toHaveText(title)
  await page.locator('.title a').click()
  await expect(page.locator('.title strong')).toHaveText(log.about.title)
})

test('follows the system into the dark', async ({ page }) => {
  await open(page)
  const paper = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
  expect(await paper()).toBe('rgb(255, 255, 255)')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(paper).toBe('rgb(21, 20, 18)')
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true })

  test('everything fits, and a touch opens a layer', async ({ page }) => {
    await open(page)
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(await overflow()).toBeLessThanOrEqual(0)
    await page.touchscreen.tap(...(await placeOf(page, 0.5, 0.82)))
    const close = page.getByRole('button', { name: 'Close' })
    await expect(close).toBeInViewport({ ratio: 1 })
    expect(await overflow()).toBeLessThanOrEqual(0)
    await close.click()
    await page.goto('/#/sessions')
    await expect(page.locator('.rows .row')).toHaveCount(7)
    expect(await overflow()).toBeLessThanOrEqual(0)
  })
})

test('loads nothing from other sites', async ({ page }) => {
  const foreign: string[] = []
  page.on('request', (request) => {
    if (!/^(http:\/\/localhost:4337\/|data:|blob:)/.test(request.url())) foreign.push(request.url())
  })
  await open(page)
  await page.goto('/#/sessions')
  await expect(page.locator('.rows .row')).toHaveCount(7)
  expect(foreign).toEqual([])
})
