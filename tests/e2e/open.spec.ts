import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'
import { costOf } from '../../src/ledger/analyze.ts'
import { dollars } from '../../src/ui/format.ts'
import { PATHS, readDemo, unpackDemo } from './demo.ts'

const folder = mkdtempSync(join(tmpdir(), 'overburden-e2e-'))
unpackDemo(folder)
const main = PATHS[0]

const openDialog = async (page: Page) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Your own logs' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

test('opens a folder of logs without sending anything', async ({ page }) => {
  await page.goto('/#/sessions')
  await expect(page.getByRole('status')).toHaveText('7 sessions')
  await page.evaluate(() => document.fonts.ready)
  await page.getByRole('button', { name: 'Your own logs' }).click()
  const sent: string[] = []
  page.on('request', (request) => {
    // Its own scripts are all that the page still loads. Safari lists the files that it reads as well.
    const isOwn = /\/assets\/[\w-]+\.js$|^blob:/.test(request.url())
    if (request.method() !== 'GET' || !isOwn) sent.push(`${request.method()} ${request.url()}`)
  })
  await page.getByLabel('Choose a folder').setInputFiles(join(folder, 'isobath'))
  await expect(page.locator('.rows .row')).toHaveCount(5)
  await expect(page.getByText('Made-up sessions')).toHaveCount(0)
  await page.getByRole('searchbox').fill('fees')
  await page.locator('.rows .row').first().click()
  const { core, about } = await readDemo(folder, main)
  await expect(page.locator('.title strong')).toHaveText(about.title)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(dollars(costOf(core).keep))
  // Agents are found by the folder they are in, and named by the small file next to their log.
  await expect(page.locator('.agents .row')).toHaveCount(3)
  await expect(page.locator('.agents')).not.toContainText('Untitled')
  expect(sent).toEqual([])
})

test('opens a single log, packed or not and whatever its name', async ({ page }) => {
  const { about } = await readDemo(folder, main)
  const packed = join(folder, 'packed.jsonl.gz')
  writeFileSync(packed, readFileSync(join('public/demo', `${main}.gz`)))
  const renamed = join(folder, 'my log.jsonl')
  writeFileSync(renamed, gunzipSync(readFileSync(packed)))
  for (const file of [join(folder, main), packed, renamed]) {
    await openDialog(page)
    await page.getByLabel('Choose files').setInputFiles(file)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.title strong')).toHaveText(about.title)
  }
})

test('says so when there is no log, or one that can not be read', async ({ page }) => {
  const other = join(folder, 'other')
  mkdirSync(other, { recursive: true })
  writeFileSync(join(other, 'notes.txt'), 'Nothing to see.')
  await openDialog(page)
  await page.getByLabel('Choose a folder').setInputFiles(other)
  await expect(page.getByRole('alert')).toHaveText('There was no log in there.')
  writeFileSync(join(other, 'broken.jsonl'), 'This is no log.')
  await page.getByLabel('Choose files').setInputFiles(join(other, 'broken.jsonl'))
  await expect(page.getByText('This log could not be read.')).toBeVisible()
})

test('takes files that are dropped on the page', async ({ page }) => {
  const { about } = await readDemo(folder, main)
  await page.goto('/#/sessions')
  await expect(page.locator('.rows .row')).toHaveCount(7)
  const transfer = await page.evaluateHandle(
    (text) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([text], 'dropped.jsonl'))
      return transfer
    },
    readFileSync(join(folder, main), 'utf8'),
  )
  await page.locator('main').dispatchEvent('drop', { dataTransfer: transfer })
  await expect(page.locator('.title strong')).toHaveText(about.title)
})
