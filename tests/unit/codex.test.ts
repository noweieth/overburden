import { describe, expect, test } from 'vitest'
import { CodexWriter } from '../../scripts/demo/codex.ts'
import { Random } from '../../scripts/demo/random.ts'
import type { Core } from '../../src/ledger/ledger.ts'
import { priceOf } from '../../src/ledger/prices.ts'
import { expectNothingLost, read, rowsOf, textOf } from './helpers.ts'

const THREAD = '0199aaaa-2222-7333-8444-555555555555'
const PATH = `2026/12/01/rollout-2026-12-01T08-00-00-${THREAD}.jsonl`

function work(model: string, forgets: boolean) {
  const writer = new CodexWriter({
    thread: THREAD,
    model,
    forgets,
    folder: '/home/mai/project',
    started: Date.parse('2026-12-01T08:00:00Z'),
    system: 'You help with software.\n'.repeat(80),
    notes: { 'agents_md.instructions': 'Run the tests before you say that something works.' },
    random: new Random(3),
  })
  writer.prompt('Why do the tests fail?')
  writer.call({
    thinking: 900,
    about: 'Looking at the setup',
    uses: [
      {
        name: 'exec_command',
        input: JSON.stringify({ cmd: 'cd app && npm test' }),
        output: 'not ok 14 clock\n'.repeat(120),
      },
    ],
  })
  writer.call({
    thinking: 700,
    uses: [
      {
        name: 'apply_patch',
        custom: true,
        input: '*** Begin Patch\n*** Update File: src/clock.ts\n@@\n-read()\n+set()\n*** End Patch',
        output: 'Success.',
      },
    ],
  })
  writer.call({ thinking: 400, text: 'The clock was read before it was set.' })
  return writer
}

const billOf = (usages: CodexWriter['usages'], model: string) =>
  usages.reduce((sum, { input_tokens, cached_input_tokens, output_tokens }) => {
    const price = priceOf(model, input_tokens)!
    return (
      sum +
      cached_input_tokens * price.read +
      (input_tokens - cached_input_tokens) * price.input +
      output_tokens * price.output
    )
  }, 0)
const costOf = ({ pieces }: Core) => pieces.reduce((sum, { add, keep }) => sum + add + keep, 0)

describe.each([
  ['gpt-6.3-astra', true],
  ['gpt-6.1-sol', false],
])('%s', (model, forgets) => {
  const writer = work(model, forgets)

  test('finds the pieces of a session', async () => {
    const { about, core } = await read(PATH, writer.lines)
    expect(about).toEqual({
      source: 'codex',
      session: THREAD,
      agent: null,
      title: 'Why do the tests fail?',
      folder: '/home/mai/project',
      version: '0.162.1',
    })
    expect(core.pieces.map(({ kind, label, source }) => [kind, label, source])).toEqual([
      ['system', 'System prompt', undefined],
      ['unknown', 'Not in the log, such as tool definitions', undefined],
      ['notes', 'Agents md', 'Agents md'],
      ['prompt', 'Why do the tests fail?', undefined],
      ['thinking', 'Looking at the setup', undefined],
      ['call', 'cd app && npm test', 'npm test'],
      ['command', 'cd app && npm test', 'npm test'],
      ['thinking', 'Thinking', undefined],
      ['call', 'src/clock.ts', 'src/clock.ts'],
      ['file', 'src/clock.ts', 'src/clock.ts'],
      ['thinking', 'Thinking', undefined],
      ['reply', 'The clock was read before it was set.', undefined],
    ])
  })

  test('charges what the API has billed', async () => {
    const { core } = await read(PATH, writer.lines)
    expect(costOf(core)).toBe(billOf(writer.usages, model))
    expectNothingLost(core)
  })

  // The log does not say so. It shows in the size of the next call.
  test(`notices that the model ${forgets ? 'forgets' : 'keeps'} its reasoning`, async () => {
    const { core } = await read(PATH, writer.lines)
    const thoughts = core.pieces.filter(({ kind }) => kind === 'thinking')
    expect(thoughts.map(({ sent }) => sent)).toEqual(forgets ? [0, 0, 0] : [2, 1, 0])
    expect(thoughts.map(({ tokens }) => tokens)).toEqual([900, 700, 400])
  })

  test('is not confused by results that were faster than the bill', async () => {
    const rows = rowsOf(writer.lines)
    const late = rows.flatMap((row, i) => (row.type === 'token_usage_record' ? [i] : []))
    for (const i of late)
      if (/output$/.test(rows[i + 1]?.payload.type)) rows.splice(i, 2, rows[i + 1], rows[i])
    const { core } = await read(PATH, textOf(rows))
    const { core: usual } = await read(PATH, writer.lines)
    const facts = ({ pieces }: Core) => pieces.map(({ label, tokens, sent }) => [label, tokens, sent])
    expect(facts(core)).toEqual(facts(usual))
  })

  test('reads what older versions wrote', async () => {
    let total = 0
    const rows = rowsOf(writer.lines).flatMap((row) => {
      if (row.type !== 'token_usage_record') return [row]
      const { usage } = row.payload
      total += usage.total_tokens
      const info = { last_token_usage: usage, total_token_usage: { total_tokens: total } }
      const event = { ...row, type: 'event_msg', payload: { type: 'token_count', info } }
      // They said it twice.
      return [event, event]
    })
    const { core } = await read(PATH, textOf(rows))
    expect(core.calls).toHaveLength(3)
    expect(costOf(core)).toBe(billOf(writer.usages, model))
  })
})

test('goes on after a compaction, whose summary is encrypted', async () => {
  const writer = work('gpt-6.1-sol', false)
  writer.compact()
  writer.prompt('And on Windows?')
  writer.call({ text: 'The same.' })
  const { core } = await read(PATH, writer.lines)
  const last = core.eras.at(-1)!.pieces.map((piece) => core.pieces[piece].label)
  expect(last).toEqual([
    'System prompt',
    'Agents md',
    'Why do the tests fail?',
    'Summary, which is encrypted in the log',
    'And on Windows?',
  ])
  expect(costOf(core)).toBe(billOf(writer.usages, 'gpt-6.1-sol'))
  expectNothingLost(core)
})

test('an agent belongs to the session that started it', async () => {
  const rows = rowsOf(work('gpt-6.1-sol', false).lines)
  Object.assign(rows[0].payload, { id: 'agent', session_id: THREAD, agent_nickname: 'Kepler' })
  // What follows is a copy of the first line of its parent's log.
  rows.splice(1, 0, { ...rows[0], payload: { id: THREAD, cwd: '/elsewhere' } })
  const { about } = await read(PATH, textOf(rows))
  expect(about).toMatchObject({
    session: THREAD,
    agent: 'agent',
    title: 'Kepler',
    folder: '/home/mai/project',
  })
})
