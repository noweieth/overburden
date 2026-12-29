/**
 * Takes the pictures for the README from the demo. Needs the built page: `npm run build` first.
 *
 *   node scripts/screenshots.ts
 */
import { chromium, type Page } from '@playwright/test'
import { preview } from 'vite'

const PORT = 4339
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'error' })
const browser = await chromium.launch({ channel: 'chromium' })

/** Points at a place in the chart, given as a share of its width and height. */
async function point(page: Page, x: number, y: number) {
  const box = (await page.getByRole('slider').boundingBox())!
  await page.mouse.move(box.x + box.width * x, box.y + box.height * y)
}

interface Shot {
  file: string
  size: [width: number, height: number]
  night?: boolean
  scale?: number
  before?: (page: Page) => Promise<void>
  /** Leaves out what is above this element, and what is further down than `height`. */
  from?: { element: string; height: number }
}

const shots: Shot[] = [
  {
    file: 'docs/day.png',
    size: [1440, 1300],
    before: (page) => point(page, 0.5, 0.68),
    from: { element: '.title', height: 1070 },
  },
  {
    file: 'docs/night.png',
    size: [1440, 940],
    night: true,
    before: async (page) => {
      await page.locator('.sources').getByRole('button', { name: 'browser' }).click()
      await page.locator('.pieces button').first().click()
      await page.locator('.detail img').waitFor()
      await page.evaluate(() => scrollTo(0, 0))
    },
  },
  { file: 'docs/phone.png', size: [390, 760] },
  {
    file: 'public/cover.png',
    size: [1600, 950],
    scale: 0.75,
    from: { element: '.title', height: 840 },
  },
]

for (const { file, size, night, scale = 2, before, from } of shots) {
  const [width, height] = size
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: night ? 'dark' : 'light',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
  })
  await page.goto(`http://localhost:${PORT}/`)
  await page.getByRole('slider').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await before?.(page)
  await page.waitForTimeout(400)
  const top = from ? (await page.locator(from.element).boundingBox())!.y - 24 : 0
  await page.screenshot({ path: file, clip: { x: 0, y: top, width, height: from?.height ?? height } })
  console.log(file)
  await page.close()
}

await browser.close()
await server.close()
