import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { ClaudeLog } from '../../src/log/claude.ts'
import { NodeHasher } from '../../src/node/hasher.ts'
import files from '../../src/ui/demo.json' with { type: 'json' }
import { expectNothingLost, read } from './helpers.ts'

const logs = files.map(({ path, size }) => ({
  path,
  size,
  text: gunzipSync(readFileSync(`public/demo/${path}.gz`)).toString(),
}))

test.each(logs)('$path of the demo can be read', async ({ path, size, text }) => {
  expect(Buffer.byteLength(text)).toBe(size)
  const { core, about } = await read(path, text)
  expect(core.calls.length).toBeGreaterThan(2)
  expect(core.unpriced).toEqual([])
  expect(about.title).not.toBe('Untitled')
  expectNothingLost(core)
})

test('every message of the demo can be found', () => {
  for (const { path, text } of logs.filter((log) => log.path.startsWith('isobath'))) {
    const log = new ClaudeLog(null, null, () => new NodeHasher())
    for (const line of text.trim().split('\n')) log.line(JSON.parse(line), 0, 0)
    log.finish()
    expect([...log.unresolved], path).toEqual([])
  }
})

test('the demo says nothing about the computer it was made on', () => {
  for (const { text } of logs) for (const secret of [homedir(), '/Users/']) expect(text).not.toContain(secret)
})
