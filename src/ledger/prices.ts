import type { Nano } from './types.ts'

/** What one token costs, in billionths of a dollar. */
export interface Price {
  read: Nano
  write5m: Nano
  write1h: Nano
  input: Nano
  output: Nano
}

/** When the prices below were last compared with the two pages they come from. */
export const PRICES_CHECKED = '29 December 2026'

/**
 * List prices in dollars per million tokens: input, cached input, output.
 * A second row applies to the whole request once its prompt is longer than `LONG` says.
 */
type Row = [input: number, read: number, output: number]

// https://platform.claude.com/docs/en/about-claude/pricing
const CLAUDE: Record<string, Row | [Row, Row]> = {
  'fable-5-2': [8, 0.2, 40],
  'mythos-5-2': [8, 0.2, 40],
  'fable-5-1': [10, 0.25, 50],
  'mythos-5-1': [10, 0.25, 50],
  'fable-5': [10, 1, 50],
  'mythos-5': [10, 1, 50],
  'opus-5-6': [4, 0.2, 20],
  'opus-5-5': [4, 0.2, 20],
  'opus-5': [5, 0.5, 25],
  'opus-4-8': [5, 0.5, 25],
  'opus-4-7': [5, 0.5, 25],
  'opus-4-6': [5, 0.5, 25],
  'opus-4-5': [5, 0.5, 25],
  'opus-4-1': [15, 1.5, 75],
  'opus-4': [15, 1.5, 75],
  'sonnet-5-6': [2, 0.1, 10],
  'sonnet-5-5': [2, 0.1, 10],
  'sonnet-5': [2, 0.2, 10],
  'sonnet-4-6': [3, 0.3, 15],
  'sonnet-4-5': [3, 0.3, 15],
  'sonnet-4': [3, 0.3, 15],
  'haiku-5-5': [
    [0.1, 0.01, 0.5],
    [0.5, 0.05, 2.5],
  ],
  'haiku-4-5': [1, 0.1, 5],
}

// https://developers.openai.com/api/docs/pricing
const OPENAI: Record<string, Row | [Row, Row]> = {
  'gpt-6.3-astra': long([8, 0.4, 40]),
  'gpt-6.2-astra': long([8, 0.4, 40]),
  'gpt-6-astra': long([10, 1, 50]),
  'gpt-6.2-sol': long([2, 0.1, 10]),
  'gpt-6.1-sol': long([2, 0.1, 10]),
  'gpt-6-sol': long([2, 0.2, 10]),
  'gpt-6.1-terra': long([1, 0.05, 5]),
  'gpt-6-luna': long([0.1, 0.01, 0.5]),
  'gpt-5.6-sol': long([5, 0.5, 30]),
  'gpt-5.6-terra': long([2, 0.2, 12]),
  'gpt-5.6-luna': long([0.2, 0.02, 1.2]),
  'gpt-5.5': long([5, 0.5, 30]),
  'gpt-5.4': long([2.5, 0.25, 15]),
  'gpt-5.4-mini': [0.75, 0.075, 4.5],
  'gpt-5.4-nano': [0.2, 0.02, 1.25],
  'gpt-5.3-codex': [1.75, 0.175, 14],
  'gpt-5.2': [1.75, 0.175, 14],
  'gpt-5.1': [1.25, 0.125, 10],
}

/** OpenAI charges twice as much for input and half as much again for output in long requests. */
function long([input, read, output]: Row): [Row, Row] {
  return [
    [input, read, output],
    [input * 2, read * 2, output * 1.5],
  ]
}

const LONG = { claude: 100_000, openai: 272_000 }

/** `null` if the model has no known price. */
export function priceOf(model: string, promptTokens: number, fast = false): Price | null {
  // Cloud platforms and dated releases wrap the same name: "us.anthropic.claude-opus-5-5-20261001-v1:0".
  const claude = /claude-([a-z]+-\d+(?:-\d{1,2})?)(?!\d)/.exec(model)?.[1]
  const rows = claude ? CLAUDE[claude] : OPENAI[model.replace(/-\d{4}-\d{2}-\d{2}$/, '')]
  if (!rows) return null
  const isLong = promptTokens > (claude ? LONG.claude : LONG.openai)
  const [input, read, output] = (Array.isArray(rows[0]) ? rows[isLong ? 1 : 0] : rows) as Row
  const nano = (dollars: number) => Math.round(dollars * 1000 * (fast ? 2 : 1))
  return {
    read: nano(read),
    write5m: nano(input * 1.25),
    write1h: nano(input * 2),
    input: nano(input),
    output: nano(output),
  }
}
