import { describe, expect, test } from 'vitest'
import { priceOf } from '../../src/ledger/prices.ts'
import { describeCall, findReminders, oneLine, programOf } from '../../src/log/label.ts'
import { imageSize, textTokens } from '../../src/log/weigh.ts'
import type { Summary } from '../../src/log/read.ts'
import { bytes, day, dollars, duration, modelName, tokens } from '../../src/ui/format.ts'
import { groupSessions } from '../../src/ui/sessions.ts'

test.each([
  ['npm test', 'npm test'],
  ['cd app && CI=1 npm run build 2>&1 | tail -20', 'npm run build'],
  ['git -C ../other log --oneline', 'git log'],
  ['git add -A && git commit -m "Fix; the && clock"', 'git commit'],
  ['git add notes.md', 'git add'],
  ['# Look around\nls -la src', 'ls'],
  ['sudo timeout 30s /usr/bin/python3 -c "import os; print(1)"', 'python3'],
  ['for f in *.ts; do wc -l $f; done', 'Shell scripts'],
  ['export A=1; echo $A', 'export'],
  ['"$BIN" --help', 'Shell scripts'],
  ['', 'Shell scripts'],
])('%s is counted as %s', (command, program) => {
  expect(programOf(command)).toBe(program)
})

test('names tool calls by what they worked on', () => {
  expect(describeCall('Read', { file_path: '/home/mai/app/src/a.ts', offset: 10, limit: 20 })).toEqual({
    kind: 'file',
    label: 'src/a.ts, lines 10 to 29',
    source: 'src/a.ts',
  })
  expect(describeCall('Bash', { command: 'npm test', description: 'Run the tests' })).toEqual({
    kind: 'command',
    label: 'Run the tests',
    source: 'npm test',
  })
  expect(describeCall('WebSearch', { query: 'order book' })).toEqual({
    kind: 'other',
    label: 'order book',
    source: 'Web search',
  })
  expect(describeCall('mcp__my_tracker__get_issue', { id: 4 })).toEqual({
    kind: 'other',
    label: 'my tracker: get issue',
    source: 'my tracker',
  })
  // Servers can have a shell as well.
  expect(describeCall('mcp__box__shell', { command: 'cargo build' }).source).toBe('cargo build')
  expect(describeCall('Something', null).label).toBe('Something')
})

test('cuts long lines between words', () => {
  expect(oneLine('a  short\nline')).toBe('a short line')
  expect(oneLine('The clock is read before it is set, which fails', 40)).toBe(
    'The clock is read before it is set…',
  )
  expect(oneLine('x'.repeat(50), 20)).toBe('x'.repeat(19) + '…')
})

test('finds reminders that follow each other', () => {
  const text =
    '<system-reminder>\nThe following skills are available: a, b\n</system-reminder>\n\n' +
    '<system-reminder>\n# Environment\nmacOS\n\nMore about it\n</system-reminder>'
  const found = findReminders(text)
  expect(found.map(({ source }) => source)).toEqual(['List of skills', 'Environment'])
  expect(found.map(({ from, to }) => text.slice(from, to)).join('')).toBe(text)
})

describe('prices', () => {
  const opus = { read: 200, write5m: 5000, write1h: 8000, input: 4000, output: 20_000 }
  test.each([
    ['claude-opus-5-6', opus],
    ['claude-opus-5-5-20261001', opus],
    ['us.anthropic.claude-opus-5-5-20261001-v1:0', opus],
    ['gpt-5.4-2026-03-05', { read: 250, input: 2500, output: 15_000 }],
    ['claude-sonnet-4-20250514', { read: 300, input: 3000, output: 15_000 }],
  ])('%s', (model, price) => {
    expect(priceOf(model, 1000)).toMatchObject(price)
  })

  test('are higher for long requests to some models, and in fast mode', () => {
    expect(priceOf('claude-haiku-5-5', 100_000)!.input).toBe(100)
    expect(priceOf('claude-haiku-5-5', 100_001)!.input).toBe(500)
    expect(priceOf('gpt-6.3-astra', 272_001)).toMatchObject({ input: 16_000, output: 60_000 })
    expect(priceOf('claude-opus-5-6', 1000, true)!.output).toBe(40_000)
  })

  test('are not made up', () => {
    expect(priceOf('claude-opus-9', 1000)).toBeNull()
    expect(priceOf('', 1000)).toBeNull()
  })
})

test('reads the size of an image from its first bytes', () => {
  const size = (...start: number[]) =>
    imageSize(Buffer.from([...start, ...Array(40).fill(0)]).toString('base64'))
  const letters = (text: string) => [...text].map((letter) => letter.charCodeAt(0))
  const [width, height] = [
    [4, 176],
    [2, 128],
  ] // 1200 and 640
  expect(
    size(0x89, ...letters('PNG\r\n\x1a\n'), 0, 0, 0, 13, ...letters('IHDR'), 0, 0, ...width, 0, 0, ...height),
  ).toEqual({ width: 1200, height: 640 })
  expect(size(...letters('GIF89a'), 176, 4, 128, 2)).toEqual({ width: 1200, height: 640 })
  // A JPEG names its size after other segments, here one of ten bytes.
  expect(
    size(0xff, 0xd8, 0xff, 0xe0, 0, 10, ...Array(8).fill(1), 0xff, 0xc0, 0, 17, 8, ...height, ...width),
  ).toEqual({
    width: 1200,
    height: 640,
  })
  const webp = [...letters('RIFF'), 0, 0, 0, 0, ...letters('WEBPVP8X'), 10, 0, 0, 0, 0, 0, 0, 0]
  expect(size(...webp, 0xaf, 4, 0, 0x7f, 2, 0)).toEqual({ width: 1200, height: 640 })
  expect(size(1, 2, 3)).toBeNull()
  expect(imageSize('')).toBeNull()
})

test('expects more tokens for figures than for words', () => {
  expect(textTokens('0123456789')).toBeGreaterThan(2 * textTokens('abcdefghij'))
  expect(textTokens('')).toBe(0)
})

test('writes amounts so that they can be compared at a glance', () => {
  expect([0, 200, 1.4e6, 2e7, 3.314e9, 1.2345e12].map(dollars)).toEqual([
    '$0',
    '<$0.001',
    '$0.001',
    '$0.02',
    '$3.31',
    '$1,235',
  ])
  expect([940, 9400, 9960, 999_600, 12_300_000, 1.5e9].map(tokens)).toEqual([
    '940',
    '9.4K',
    '10K',
    '1.0M',
    '12M',
    '1.5B',
  ])
  expect([20, 35 * 60, 2.5 * 3600, 26 * 3600, 72 * 3600].map((seconds) => duration(seconds * 1000))).toEqual([
    '1 min',
    '35 min',
    '2.5 h',
    '26 h',
    '3 days',
  ])
  expect([400, 2_500_000, 28.2e9].map(bytes)).toEqual(['1 KB', '3 MB', '28.2 GB'])
  const now = Date.parse('2026-12-29T12:00:00Z')
  expect(day(Date.parse('2026-03-05T12:00:00Z'), now)).toBe('5 Mar')
  expect(day(Date.parse('2025-03-05T12:00:00Z'), now)).toBe('5 Mar 2025')
  expect(
    ['claude-opus-5-6', 'claude-sonnet-4-20250514', 'gpt-6.3-astra', 'gpt-5.5', 'other'].map(modelName),
  ).toEqual(['Opus 5.6', 'Sonnet 4', 'GPT-6.3 Astra', 'GPT-5.5', 'other'])
})

test('puts agents with their session, and lists a session that is stored twice once', () => {
  const log = (session: string, agent: string | null, calls: number, started: number) =>
    ({
      source: 'claude',
      session,
      agent,
      calls,
      started,
      ended: started + 5,
      add: 10,
      keep: calls,
    }) as Summary
  const sessions = groupSessions([
    log('a', 'one', 3, 20),
    log('a', null, 7, 10),
    log('a', null, 9, 10),
    log('b', 'two', 4, 40),
    log('b', 'three', 2, 30),
    log('c', null, 0, 1),
  ])
  expect(
    sessions.map(({ main, agents, add, keep, ended }) => [
      main.agent,
      main.calls,
      agents.length,
      add,
      keep,
      ended,
    ]),
  ).toEqual([
    [null, 9, 1, 20, 12, 25],
    // Its own log is gone.
    ['three', 2, 1, 20, 6, 45],
  ])
})
