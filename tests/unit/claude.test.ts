import { expect, test } from 'vitest'
import { Random } from '../../scripts/demo/random.ts'
import { sizeOf } from '../../src/ledger/analyze.ts'
import type { Core } from '../../src/ledger/ledger.ts'
import { priceOf } from '../../src/ledger/prices.ts'
import { cutText } from '../../src/log/lines.ts'
import { contentOf } from '../../src/log/text.ts'
import {
  expectNothingLost,
  logFile,
  newWriter,
  OTHER_SESSION,
  read,
  rowsOf,
  SESSION,
  textOf,
} from './helpers.ts'

const PATH = `project/${SESSION}.jsonl`
const lines = (name: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${name} ${i + 1}: ${Math.round(i * 7.3)}`).join('\n')

/** Some work with every shape a request can have: results that come together, an image, text between calls. */
function work(writer = newWriter()) {
  writer.prompt('Why do the tests fail?', [IMAGE])
  writer.call({
    thinking: 300,
    text: 'I run them and look at the setup.',
    uses: [
      { name: 'Bash', input: { command: 'cd app && npm test' }, result: lines('test', 60) },
      { name: 'Read', input: { file_path: '/home/mai/project/src/setup.ts' }, result: lines('line', 90) },
    ],
  })
  writer.time += 60_000
  writer.call({
    thinking: 120,
    uses: [{ name: 'mcp__tracker__get_issue', input: { id: 7 }, result: lines('comment', 30) }],
  })
  writer.time += 60_000
  writer.call({ text: 'The clock is read before it is set.' })
  return writer
}
/** The first bytes of a JPEG with 1100 by 860 pixels, which is all that is looked at. */
const IMAGE = Buffer.from([
  ...[0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 860 >> 8, 860 & 255, 1100 >> 8, 1100 & 255, 3],
  ...Array(40).fill(0),
]).toString('base64')

/** What the API has billed, at list prices. */
const billOf = (usages: ReturnType<typeof newWriter>['usages'], model = 'claude-opus-5-6') =>
  usages.reduce((sum, usage) => {
    const { cache_read_input_tokens: read, cache_creation: write, input_tokens: input, output_tokens } = usage
    const price = priceOf(model, 0)!
    return (
      sum +
      read * price.read +
      write.ephemeral_1h_input_tokens * price.write1h +
      write.ephemeral_5m_input_tokens * price.write5m +
      input * price.input +
      output_tokens * price.output
    )
  }, 0)
const costOf = ({ pieces }: Core) => pieces.reduce((sum, { add, keep }) => sum + add + keep, 0)

test('finds every piece of a session, in order', async () => {
  const { core, about } = await read(PATH, work().lines)
  expect(about).toEqual({
    source: 'claude',
    session: SESSION,
    agent: null,
    title: 'A session',
    folder: '/home/mai/project',
    version: '2.1.354',
  })
  expect(core.pieces.map(({ kind, label, source, from, sent }) => [kind, label, source, from, sent])).toEqual(
    [
      ['tools', 'Built-in tools (2)', 'Built-in tools', 0, 3],
      ['tools', 'Tools from tracker (1)', 'Tools from tracker', 0, 3],
      ['system', 'System prompt', undefined, 0, 3],
      ['notes', 'Project instructions', 'Project instructions', 0, 3],
      ['prompt', 'Image', undefined, 0, 3],
      ['prompt', 'Why do the tests fail?', undefined, 0, 3],
      ['thinking', 'Thinking', undefined, 0, 2],
      ['reply', 'I run them and look at the setup.', undefined, 0, 2],
      ['call', 'cd app && npm test', 'npm test', 0, 2],
      ['call', 'src/setup.ts', 'src/setup.ts', 0, 2],
      ['command', 'cd app && npm test', 'npm test', 1, 2],
      ['file', 'src/setup.ts', 'src/setup.ts', 1, 2],
      ['thinking', 'Thinking', undefined, 1, 1],
      ['call', 'tracker: get issue', 'tracker', 1, 1],
      ['other', 'tracker: get issue', 'tracker', 2, 1],
      ['reply', 'The clock is read before it is set.', undefined, 2, 0],
    ],
  )
  expect(core.calls.map(({ prompt }) => prompt)).toEqual(['Why do the tests fail?', undefined, undefined])
})

test('gives every piece its real size, or nearly', async () => {
  const writer = work()
  const { core } = await read(PATH, writer.lines)
  expect(core.pieces).toHaveLength(writer.truth.length)
  core.pieces.forEach(({ label, tokens, exact }, i) => {
    const real = writer.truth[i].tokens
    if (exact) expect(tokens, label).toBe(real)
    else expect(Math.abs(tokens - real), label).toBeLessThan(0.2 * real + 10)
  })
  expect(core.pieces.filter(({ exact }) => exact)).toHaveLength(5)
})

test('charges what the API has billed', async () => {
  const writer = work()
  const { core } = await read(PATH, writer.lines)
  expect(costOf(core)).toBe(billOf(writer.usages))
  expectNothingLost(core)
})

test('finds the text of every piece again', async () => {
  const { lines: text } = work()
  const { core } = await read(PATH, text)
  const textOfPiece = async (label: string, kind: string) => {
    const { place } = core.pieces.find((piece) => piece.label === label && piece.kind === kind)!
    return contentOf(await cutText(logFile(PATH, text).stream(), place!.offset, place!.size), place!)
  }
  expect((await textOfPiece('Why do the tests fail?', 'prompt')).text).toBe('Why do the tests fail?')
  expect((await textOfPiece('src/setup.ts', 'file')).text).toBe(lines('line', 90))
  expect((await textOfPiece('src/setup.ts', 'call')).text).toBe('file_path: /home/mai/project/src/setup.ts')
  expect((await textOfPiece('System prompt', 'system')).text).toMatch(/^You help with software\./)
  expect((await textOfPiece('Tools from tracker (1)', 'tools')).text).toMatch(
    /^name: mcp__tracker__get_issue/,
  )
  expect((await textOfPiece('Image', 'prompt')).images).toEqual([`data:image/jpeg;base64,${IMAGE}`])
})

test('tells apart what is written into one text', async () => {
  const parts = ['Use short lines.', 'Why do the tests fail?', '# Environment\nmacOS']
  const message = { role: 'user', content: [{ type: 'text', text: parts.join('\n\n') }] }
  const same = { sessionId: SESSION, timestamp: '2026-12-01T08:00:00Z' }
  const usage = { input_tokens: 40, output_tokens: 3 }
  const text = textOf([
    { ...same, type: 'attachment', attachment: { type: 'instructions' }, rendered: [{ content: parts[0] }] },
    { ...same, type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: parts[1] } },
    { ...same, type: 'api-request-blob', hash: 'abc', message },
    { ...same, type: 'api-request', id: 'r1', base: null, keep: 0, tail: ['abc'], params: {} },
    {
      ...same,
      type: 'assistant',
      requestRef: 'r1',
      message: { id: 'm1', model: 'claude-opus-5-6', content: [{ type: 'text', text: 'Yes.' }], usage },
    },
  ])
  const { core } = await read(PATH, text)
  const [line] = text.split('\n').filter((each) => each.includes('api-request-blob'))
  expect(
    core.pieces
      .slice(0, 3)
      .map(({ kind, source, place }) => [kind, source, contentOf(line, place!).text.trim()]),
  ).toEqual([
    ['notes', 'Project instructions', parts[0]],
    ['prompt', undefined, parts[1]],
    ['notes', 'Environment', parts[2]],
  ])
})

test('follows the context through a compaction', async () => {
  const writer = work()
  const before = writer.size
  writer.compact('The clock was read too early. The test now waits for it.', 2)
  writer.prompt('And on Windows?')
  writer.call({ text: 'The same.' })
  const { core } = await read(PATH, writer.lines)
  expect(core.calls.map(({ compactedFrom }) => compactedFrom)).toEqual([
    undefined,
    undefined,
    undefined,
    sizeOf(core, 2),
  ])
  expect(sizeOf(core, 3)).toBeLessThan(before / 2)
  const stayed = core.eras.at(-1)!.pieces.map((piece) => core.pieces[piece].label)
  expect(stayed).toEqual([
    'Built-in tools (2)',
    'Tools from tracker (1)',
    'System prompt',
    'Summary of the earlier conversation',
    'Project instructions',
    'tracker: get issue',
    'The clock is read before it is set.',
    'And on Windows?',
  ])
  expect(costOf(core)).toBe(billOf(writer.usages))
  expectNothingLost(core)
})

test('an agent has a log and a title of its own', async () => {
  const writer = work(newWriter({ agent: 'a1b2c3' }))
  const { core, about } = await read(`project/${SESSION}/subagents/agent-a1b2c3.jsonl`, writer.lines)
  expect(about).toMatchObject({ session: SESSION, agent: 'a1b2c3', title: 'Why do the tests fail?' })
  expect(core.pieces[5]).toMatchObject({ kind: 'notes', label: 'Task from the session' })
  expect(costOf(core)).toBe(billOf(writer.usages))
})

test('a session that continues another one does not pay for it again', async () => {
  const first = work(newWriter({ session: OTHER_SESSION }))
  const second = work(newWriter({ random: new Random(2) }))
  // Some versions copy the rows as they are.
  const { core } = await read(PATH, first.lines + second.lines)
  expect(core.calls).toHaveLength(3)
  expect(costOf(core)).toBe(billOf(second.usages))
  // Others put the new session's name on them, and leave out the requests.
  const renamed = rowsOf(first.lines)
    .filter(({ type }) => !type.startsWith('api-request'))
    .map((row) => ({ ...row, sessionId: SESSION }))
  const { core: again } = await read(PATH, textOf(renamed) + second.lines)
  expect(again.calls).toHaveLength(3)
  expect(costOf(again)).toBe(billOf(second.usages))
})

test('counts calls whose content is not in the log', async () => {
  const writer = work()
  // Agents that start with a copy of their parent's context log no requests.
  const replies = rowsOf(writer.lines).filter(({ type }) => !type.startsWith('api-request'))
  const fork = [{ type: 'fork-context-ref', parentSessionId: SESSION }, ...replies]
  // Before 2.1.300 there were none at all, and nothing that points to them.
  const old = replies.map(({ requestRef: _, ...row }) => row)
  for (const rows of [fork, old]) {
    const { core } = await read(PATH, textOf(rows))
    expect(core.calls).toHaveLength(3)
    expect(costOf(core)).toBe(billOf(writer.usages))
    expect(core.eras.flatMap(({ pieces }) => pieces.map((piece) => core.pieces[piece].label))).toEqual(
      Array(3).fill('Not recorded in the log'),
    )
    expectNothingLost(core)
  }
})

test('leaves out thoughts that the API no longer sends', async () => {
  const rows = rowsOf(work().lines)
  const last = rows.findLast(({ type }) => type === 'assistant').message
  last.input_transformations = [{ type: 'thinking_dropped', path: 'messages.1.content.0' }]
  const thought = 300
  last.usage.cache_read_input_tokens -= thought
  const { core } = await read(PATH, textOf(rows))
  const { sent, kind } = core.pieces[6]
  expect([kind, sent]).toEqual(['thinking', 1])
  expectNothingLost(core)
})

test('reads a log that is still being written', async () => {
  const text = work().lines
  const { core } = await read(PATH, text.slice(0, -60))
  expect(core.calls).toHaveLength(2)
  await expect(read(PATH, 'This is no log.')).rejects.toThrow('not valid JSON')
})

test('counts a reply once, although each of its lines repeats what it cost', async () => {
  const writer = work()
  const rows = rowsOf(writer.lines)
  const seen = new Set()
  for (const { type, message } of rows)
    if (type === 'assistant' && !seen.has(message.id)) {
      seen.add(message.id)
      // Some versions wrote the first line before they knew the end.
      if (rows.filter((row) => row.message?.id === message.id).length > 1)
        message.usage = { ...message.usage, output_tokens: 1 }
    }
  const { core } = await read(PATH, textOf(rows))
  expect(costOf(core)).toBe(billOf(writer.usages))
})

test('leaves out calls that were cut off before they began', async () => {
  const rows = rowsOf(work().lines)
  for (const { type, message } of rows)
    if (type === 'assistant' && message.id === rows.find((row) => row.type === 'assistant').message.id)
      // Seen like this in real logs, with something left behind in one place.
      message.usage = {
        input_tokens: 0,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation: { ephemeral_1h_input_tokens: 818, ephemeral_5m_input_tokens: 0 },
        output_tokens: 0,
      }
  const { core } = await read(PATH, textOf(rows))
  expect(core.calls).toHaveLength(2)
  // What was asked is not lost with it.
  expect(core.calls[0].prompt).toBe('Why do the tests fail?')
  expectNothingLost(core)
})

test('says so when a message can not be found', async () => {
  const rows = rowsOf(work().lines).filter(({ type }) => type !== 'api-request-blob')
  const { core } = await read(PATH, textOf(rows))
  expect(core.pieces.map(({ label }) => label)).toContain('Not found in the log')
  expectNothingLost(core)
})
