import { createHash } from 'node:crypto'
import { expect, test } from 'vitest'
import { Random } from '../../scripts/demo/random.ts'
import { companionOf, identify } from '../../src/log/find.ts'
import { cutText, readLines } from '../../src/log/lines.ts'
import { Pool, type Hand } from '../../src/log/pool.ts'
import { Sha256 } from '../../src/log/sha256.ts'
import { contentOf } from '../../src/log/text.ts'
import { NodeHasher } from '../../src/node/hasher.ts'

async function* inChunks(bytes: Uint8Array, size: () => number) {
  for (let at = 0; at < bytes.length;) {
    const next = at + size()
    yield bytes.subarray(at, next)
    at = next
  }
}

test('reads lines however the file is cut into chunks, and says where they are', async () => {
  const lines = ['{"a":1}', '', 'Tiếng Việt có dấu', '🪨'.repeat(300), 'the last one has no line break']
  const bytes = new TextEncoder().encode(lines.join('\n'))
  const random = new Random(4)
  for (const most of [1, 2, 3, 50, 5000]) {
    const size = () => 1 + Math.floor(random.next() * most)
    const found: { text: string; offset: number; size: number }[] = []
    const end = await readLines(inChunks(bytes, size), (text, offset, length) =>
      found.push({ text, offset, size: length }),
    )
    expect(end).toBe(bytes.length)
    expect(found.map(({ text }) => text)).toEqual(lines.filter(Boolean))
    for (const { text, offset, size: length } of found)
      expect(await cutText(inChunks(bytes, size), offset, length)).toBe(text)
  }
})

test('hashes like the processor does', () => {
  const random = new Random(5)
  for (let length = 0; length < 300; length += 7) {
    const text = Array.from({ length }, () => 'aé語'[Math.floor(random.next() * 3)]).join('')
    const own = new Sha256()
    const native = new NodeHasher()
    for (let at = 0; at < length;) {
      const next = at + 1 + Math.floor(random.next() * 90)
      own.update(text.slice(at, next))
      native.update(text.slice(at, next))
      at = next
    }
    // An ending is not part of what comes later.
    expect(own.digest('the end')).toBe(native.digest('the end'))
    expect(own.digest()).toBe(native.digest())
    expect(own.digest()).toBe(createHash('sha256').update(text).digest('hex'))
  }
})

const ID = '0199aaaa-2222-7333-8444-555555555555'

test('tells logs from other files by their name', () => {
  expect(identify(`/home/mai/.claude/projects/-home-mai-app/${ID}.jsonl`)).toEqual({
    source: 'claude',
    session: ID,
    agent: null,
  })
  expect(identify(`${ID}/subagents/agent-a12.jsonl`)).toEqual({ source: 'claude', session: ID, agent: 'a12' })
  expect(identify(`${ID}/subagents/workflows/wf_1/agent-a12.jsonl`)?.agent).toBe('a12')
  expect(identify(`2026/12/01/rollout-2026-12-01T08-00-00-${ID}.jsonl.zst`)).toEqual({
    source: 'codex',
    session: ID,
    agent: null,
  })
  for (const other of [
    `${ID}.json`,
    'history.jsonl',
    `${ID}/subagents/agent-a12.meta.json`,
    `${ID}.jsonl.bak`,
  ])
    expect(identify(other), other).toBeNull()
  expect(companionOf('x/agent-a12.jsonl')).toBe('x/agent-a12.meta.json')
})

test('writes out what a tool was asked and what it answered', () => {
  const line = JSON.stringify({
    input: { file_path: 'a.ts', old_string: 'one\ntwo', limit: 5 },
    content: [
      { type: 'text', text: 'Before' },
      { type: 'image', source: { media_type: 'image/png', data: 'AAAA' } },
      { type: 'text', text: 'after' },
    ],
  })
  const place = { offset: 0, size: line.length }
  expect(contentOf(line, { ...place, path: ['input'] }).text).toBe(
    'file_path: a.ts\nold_string:\none\ntwo\nlimit: 5',
  )
  const { text, images } = contentOf(line, { ...place, path: ['content'] })
  expect(text.split(/\n+/)).toEqual(['Before', 'after'])
  expect(images).toEqual(['data:image/png;base64,AAAA'])
  expect(contentOf(line, { ...place, path: ['content', 0, 'text'], slice: [2, 4] }).text).toBe('fo')
  expect(contentOf(line, { ...place, path: ['nowhere', 3] })).toEqual({ text: '', images: [], cut: 0 })
  const long = JSON.stringify({ text: 'x'.repeat(200_050) })
  expect(contentOf(long, { offset: 0, size: long.length, path: ['text'] })).toMatchObject({ cut: 50 })
})

test('a pool does several jobs at once, urgent ones first, and replaces hands that fail', async () => {
  let hired = 0
  let busy = 0
  let most = 0
  const done: string[] = []
  const pool = new Pool<string>((): Hand<string> => {
    hired++
    return {
      async run(job) {
        most = Math.max(most, ++busy)
        await new Promise((resolve) => setTimeout(resolve, 5))
        busy--
        done.push(job)
        if (job === 'bad') throw new Error('It broke.')
        return job.toUpperCase()
      },
      fire() {},
    }
  }, 2)
  const jobs = ['a', 'bad', 'c', 'd'].map((job) => pool.run<string>(job))
  const urgent = pool.run<string>('now', true)
  await expect(jobs[1]).rejects.toThrow('It broke.')
  expect(await Promise.all([jobs[0], jobs[2], jobs[3], urgent])).toEqual(['A', 'C', 'D', 'NOW'])
  expect(done.indexOf('now')).toBeLessThan(done.indexOf('c'))
  expect(most).toBe(2)
  expect(hired).toBe(3)
})
