/** What a piece of the context is. */
export type Kind =
  | 'tools' // Tool definitions
  | 'system' // The system prompt
  | 'notes' // Project instructions, skill lists and reminders added by the agent's program
  | 'prompt' // Written by the person
  | 'thinking'
  | 'reply'
  | 'call' // What the agent sent to a tool, which includes the files it wrote
  | 'command' // Output of a shell command
  | 'file' // A file or search result
  | 'other' // Results from the web, MCP servers and other agents
  | 'summary' // What a compaction left behind
  | 'unknown' // The log says how much there was, but not what

/** In the order in which they usually follow each other in the context. */
export const KINDS: readonly Kind[] = [
  'unknown',
  'tools',
  'system',
  'notes',
  'summary',
  'prompt',
  'thinking',
  'reply',
  'call',
  'command',
  'file',
  'other',
]

/** Where to find a piece's text: a line of the log and the way to the value inside it. */
export interface Place {
  offset: number
  size: number
  path: (string | number)[]
  /** Part of a longer text. */
  slice?: [number, number]
}

/** One piece of content, before its real size is known. */
export interface Block {
  /** Blocks with the same key have the same content. */
  key: string
  kind: Kind
  label: string
  /** What it should be counted together with, if that is not everything of its kind. */
  source?: string
  /** Expected tokens. */
  weight: number
  place?: Place
}

/** Tokens of one call, as billed. */
export interface Usage {
  read: number
  write5m: number
  write1h: number
  input: number
  output: number
  /** The part of `output` spent on thinking. */
  thinking: number
}

/** Dollars are counted in whole billionths, so that sums are exact. */
export type Nano = number
