import { costOf, outline, sizeOf } from '../ledger/analyze.ts'
import type { Core } from '../ledger/ledger.ts'
import type { Nano } from '../ledger/types.ts'
import { ClaudeLog } from './claude.ts'
import { CodexLog } from './codex.ts'
import { identify } from './find.ts'
import { readLines } from './lines.ts'
import type { Hasher } from './sha256.ts'

export interface LogFile {
  /** Unique among the logs that were found. Its end says what kind of log it is. */
  path: string
  stream(): AsyncIterable<Uint8Array>
  /** Claude Code's description of the agent, as JSON. */
  companion?: () => Promise<string | null>
}

export interface About {
  source: 'claude' | 'codex'
  session: string
  /** The agent whose log this is, if the session started it. */
  agent: string | null
  title: string
  /** The folder the agent worked in. */
  folder: string
  version: string
}

export interface Log {
  about: About
  core: Core
}

export async function readLog(file: LogFile, newHasher: () => Hasher): Promise<Log> {
  const identity = identify(file.path)
  // The compiler does not see that the callback sets these.
  let log = null as ClaudeLog | CodexLog | null
  let problem = null as unknown
  await readLines(file.stream(), (text, offset, size) => {
    let row
    try {
      row = JSON.parse(text)
    } catch (error) {
      // The last line can be cut off while the agent is still writing it.
      problem ??= error
      return
    }
    // Renamed files are told apart by their first line.
    const isCodex = identity ? identity.source === 'codex' : row.type === 'session_meta'
    log ??= isCodex
      ? new CodexLog()
      : new ClaudeLog(identity?.session ?? null, identity?.agent ?? null, newHasher)
    log.line(row, offset, size)
  })
  if (!log && problem) throw problem

  const core = log?.finish() ?? { pieces: [], calls: [], eras: [], unpriced: [] }
  let title = log?.title ?? ''
  if (identity?.agent) title = (await agentTitle(file)) || title
  const codex = log instanceof CodexLog ? log : null
  return {
    core,
    about: {
      source: codex ? 'codex' : 'claude',
      session: (codex ? codex.session : identity?.session) || file.path,
      agent: codex ? (codex.thread === codex.session ? null : codex.thread) : (identity?.agent ?? null),
      title: title || 'Untitled',
      folder: log?.cwd ?? '',
      version: log?.version ?? '',
    },
  }
}

async function agentTitle(file: LogFile): Promise<string> {
  try {
    const { description, agentType } = JSON.parse((await file.companion?.()) ?? '{}')
    return description || agentType || ''
  } catch {
    return ''
  }
}

/** What the list of sessions shows about a log. */
export interface Summary extends About {
  path: string
  started: number
  ended: number
  calls: number
  models: string[]
  /** Largest context, in tokens. */
  peak: number
  add: Nano
  keep: Nano
  /** A small picture. See `readOutline`. */
  outline: string
}

export function summarize(path: string, { about, core }: Log): Summary {
  const { calls } = core
  return {
    ...about,
    ...costOf(core),
    path,
    started: calls[0]?.time ?? 0,
    ended: calls.at(-1)?.time ?? 0,
    calls: calls.length,
    models: [...new Set(calls.map((call) => call.model))],
    peak: calls.reduce((max, _, call) => Math.max(max, sizeOf(core, call)), 0),
    outline: outline(core),
  }
}
