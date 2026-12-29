import { expect, test } from 'vitest'
import { Random } from '../../scripts/demo/random.ts'
import { Ledger, type CallRecord } from '../../src/ledger/ledger.ts'
import type { Block, Kind, Usage } from '../../src/ledger/types.ts'
import { expectNothingLost } from './helpers.ts'

const block = (key: string, weight: number, kind: Kind = 'command'): Block => ({
  key,
  kind,
  label: key,
  weight,
})

/** A call to Opus 5.6. It costs, in billionths of a dollar per token: 200 to read from the cache, 8000 to write into it
 * for an hour, 4000 to send without it and 20,000 for output. */
const call = (
  minute: number,
  context: Block[],
  reply: Block[],
  usage: Partial<Usage>,
  more: Partial<CallRecord> = {},
): CallRecord => ({
  time: minute * 60_000,
  ended: minute * 60_000 + 5000,
  model: 'claude-opus-5-6',
  usage: { read: 0, write5m: 0, write1h: 0, input: 0, output: 0, thinking: 0, ...usage },
  context,
  reply,
  own: true,
  ...more,
})

const system = block('system', 100, 'system')
const prompt = block('prompt', 10, 'prompt')
const answer = block('call 1', 25, 'call')
const result = block('result 1', 500)

test('a piece costs something once to add, and again with every call that keeps it', () => {
  const ledger = new Ledger()
  ledger.add(call(0, [system, prompt], [answer], { write1h: 110, output: 30 }))
  ledger.add(call(1, [system, prompt, answer, result], [], { read: 110, write1h: 90 }))
  ledger.add(call(2, [system, prompt, answer, result], [], { read: 200 }))
  const core = ledger.finish()
  expect(core.pieces.map(({ label, tokens, sent, add, keep }) => [label, tokens, sent, add, keep])).toEqual([
    ['system', 100, 3, 100 * 8000, 2 * 100 * 200],
    ['prompt', 10, 3, 10 * 8000, 2 * 10 * 200],
    // Written by the model first, and then sent.
    ['call 1', 30, 2, 30 * 20_000 + 30 * 8000, 30 * 200],
    // It weighed 500, but the calls say that it had 60 tokens.
    ['result 1', 60, 2, 60 * 8000, 60 * 200],
  ])
  expect(core.pieces.map(({ exact }) => exact)).toEqual([false, false, true, true])
  expectNothingLost(core)
})

test('what comes together shares its tokens by weight', () => {
  const ledger = new Ledger()
  ledger.add(call(0, [system], [], { write1h: 90 }))
  const three = [block('a', 10), block('b', 20), block('c', 70)]
  ledger.add(call(1, [system, ...three], [], { read: 90, write1h: 201 }))
  const { pieces } = ledger.finish()
  expect(pieces.slice(1).map(({ tokens }) => tokens)).toEqual([20, 40, 141])
  expect(pieces.slice(1).every(({ exact }) => !exact)).toBe(true)
})

test('after a compaction, what stays is still the same piece', () => {
  const ledger = new Ledger()
  const old = block('result 0', 5000)
  ledger.add(call(0, [system, old, result], [], { write1h: 5700 }))
  const summary = block('summary', 40, 'summary')
  const after = [system, summary, result]
  ledger.add(call(1, after, [], { read: 100, write1h: 640 }, { compacted: true }))
  const core = ledger.finish()
  expect(core.pieces.map(({ label, sent }) => [label, sent])).toEqual([
    ['system', 2],
    ['result 0', 1],
    ['result 1', 2],
    ['summary', 1],
  ])
  expect(core.eras.map(({ from, to }) => [from, to])).toEqual([
    [0, 0],
    [1, 1],
  ])
  expect(core.calls[1].compactedFrom).toBe(5700)
  expectNothingLost(core)
})

test('says what it cost that the cache had expired', () => {
  const ledger = new Ledger()
  const context = [block('long', 9000)]
  ledger.add(call(0, context, [], { write1h: 9000 }))
  ledger.add(call(59, context, [], { read: 9000 }))
  ledger.add(call(130, [...context, prompt], [], { write1h: 9010 }))
  const { calls } = ledger.finish()
  expect(calls.map(({ resent }) => resent)).toEqual([
    undefined,
    undefined,
    { tokens: 9000, extra: 9000 * (8000 - 200), reason: 'expired' },
  ])
})

test('an hour-long cache does not expire in ten minutes, and a short one does', () => {
  const context = [block('long', 9000)]
  const reasonFor = (kind: 'write1h' | 'write5m') => {
    const ledger = new Ledger()
    ledger.add(call(0, context, [], { [kind]: 9000 }))
    ledger.add(call(10, context, [], { [kind]: 9000 }, { missed: 'tools_changed' }))
    return ledger.finish().calls[1].resent!.reason
  }
  expect(reasonFor('write5m')).toBe('expired')
  expect(reasonFor('write1h')).toBe('tools_changed')
})

test('calls copied from another session are not paid twice', () => {
  const ledger = new Ledger()
  ledger.add(call(0, [system, prompt], [answer], { write1h: 110, output: 30 }, { own: false }))
  ledger.add(call(1, [system, prompt, answer, result], [], { read: 140, write1h: 60 }))
  const core = ledger.finish()
  expect(core.calls).toHaveLength(1)
  expect(core.calls[0].cost).toEqual({ read: 140 * 200, write: 60 * 8000, input: 0, output: 0 })
  // Sending it again is all that this session paid for.
  expect(core.pieces[0]).toMatchObject({ label: 'system', add: 0, keep: 100 * 200 })
  expectNothingLost(core)
})

test('names models without a price, and counts their tokens all the same', () => {
  const ledger = new Ledger()
  ledger.add(call(0, [system], [answer], { input: 100, output: 7 }, { model: 'some-new-model' }))
  const core = ledger.finish()
  expect(core.unpriced).toEqual(['some-new-model'])
  expect(core.pieces.map(({ tokens, add, keep }) => [tokens, add, keep])).toEqual([
    [100, 0, 0],
    [7, 0, 0],
  ])
})

test('loses no token and no dollar in a thousand random sessions', () => {
  const random = new Random(7)
  const models = ['claude-opus-5-6', 'claude-haiku-5-5', 'gpt-6.3-astra', 'some-new-model']
  const some = (most: number) => Math.floor(random.next() * (most + 1))
  for (let session = 0; session < 1000; session++) {
    const ledger = new Ledger()
    let made = 0
    let last = 0
    let context: Block[] = []
    let reply: Block[] = []
    const make = () =>
      block(`piece ${made++}`, random.between(0, 4000), random.next() < 0.2 ? 'thinking' : 'file')
    for (let i = 0; i < 12; i++) {
      context = [...context, ...reply]
      const change = random.next()
      // Now and then pieces leave, change places or come twice, as in real logs.
      if (change < 0.15) context = context.filter(() => random.next() < 0.4)
      else if (change < 0.25) context = context.reverse()
      else if (change < 0.3 && context.length) context = [...context, context[some(context.length - 1)]]
      context = [...context, ...Array.from({ length: some(4) }, make)]
      if (!context.length) context = [make()]
      reply = Array.from({ length: some(3) }, make)
      const total = change < 0.25 ? some(40_000) + 50 : last + some(9000)
      last = total
      const read = some(total)
      const write1h = some(total - read)
      const write5m = some(total - read - write1h)
      const output = some(3000)
      ledger.add(
        call(
          i * 20,
          context,
          reply,
          { read, write1h, write5m, input: total - read - write1h - write5m, output, thinking: some(output) },
          { model: models[some(3)], own: random.next() < 0.9, compacted: change < 0.15 },
        ),
      )
    }
    expectNothingLost(ledger.finish())
  }
})
