import { expect } from 'vitest'
import { ClaudeWriter } from '../../scripts/demo/claude.ts'
import { Random } from '../../scripts/demo/random.ts'
import { sizeOf } from '../../src/ledger/analyze.ts'
import type { Core } from '../../src/ledger/ledger.ts'
import { readLog, type Log, type LogFile } from '../../src/log/read.ts'
import { NodeHasher } from '../../src/node/hasher.ts'

type Json = any

/** A log that is only in memory. */
export const logFile = (path: string, text: string): LogFile => ({
  path,
  async *stream() {
    yield new TextEncoder().encode(text)
  },
})

export const read = (path: string, text: string): Promise<Log> =>
  readLog(logFile(path, text), () => new NodeHasher())

export const SESSION = '11111111-2222-4333-8444-555555555555'
export const OTHER_SESSION = '99999999-2222-4333-8444-555555555555'

export const newWriter = (options: Partial<ConstructorParameters<typeof ClaudeWriter>[0]> = {}) =>
  new ClaudeWriter({
    session: SESSION,
    title: 'A session',
    model: 'claude-opus-5-6',
    folder: '/home/mai/project',
    started: Date.parse('2026-12-01T08:00:00Z'),
    system: 'You help with software.\n'.repeat(80),
    tools: ['Bash', 'Read', 'mcp__tracker__get_issue'].map((name) => ({
      name,
      description: `What ${name} is for. `.repeat(40),
      input_schema: { type: 'object' },
    })),
    notes: [{ type: 'instructions', text: 'Run the tests before you say that something works.' }],
    random: new Random(1),
    ...options,
  })

/** The rows of a log, and the way back. */
export const rowsOf = (text: string): Json[] =>
  text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
export const textOf = (rows: Json[]) => rows.map((row) => JSON.stringify(row)).join('\n') + '\n'

/** Every token and every dollar has to belong to a piece. */
export function expectNothingLost(core: Core) {
  for (const { from, to, tokens, born } of core.eras) {
    expect(Math.min(...tokens)).toBeGreaterThanOrEqual(0)
    for (let call = from; call <= to; call++) {
      const sent = tokens.reduce((sum, each, i) => sum + (born[i] <= call ? each : 0), 0)
      expect(sent).toBe(sizeOf(core, call))
    }
  }
  const paid = core.calls.reduce(
    (sum, { cost }) => sum + cost.read + cost.write + cost.input + cost.output,
    0,
  )
  expect(core.pieces.reduce((sum, { add, keep }) => sum + add + keep, 0)).toBe(paid)
}
