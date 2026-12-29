/**
 * Checks Overburden against your own logs. It prints counts, and nothing of what the logs say.
 *
 *   npm run verify -- [folder ...]
 *
 * The bill: a second reader, which knows nothing about pieces, adds up what the calls of a log cost. The pieces have to
 * cost the same, to the billionth of a dollar.
 *
 * Claude Code's own count: it writes one when a session ends. It also has calls that are not logged, above all those that
 * prepare a compaction, and what older versions did in the background. So this looks at sessions of the newest version
 * that were never compacted.
 *
 * Guesses: a piece that came alone has a known size. Three such pieces in a row are treated as if they had come together,
 * and their sum is shared out in the usual way.
 */
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { isMainThread, parentPort } from 'node:worker_threads'
import { sizeOf } from '../src/ledger/analyze.ts'
import type { Core } from '../src/ledger/ledger.ts'
import { priceOf } from '../src/ledger/prices.ts'
import type { Kind } from '../src/ledger/types.ts'
import { ClaudeLog } from '../src/log/claude.ts'
import { CodexLog } from '../src/log/codex.ts'
import { identify } from '../src/log/find.ts'
import { readLines } from '../src/log/lines.ts'
import { Pool } from '../src/log/pool.ts'
import { defaultFolders, findLogs, openLog } from '../src/node/files.ts'
import { hire } from '../src/node/hand.ts'
import { NodeHasher } from '../src/node/hasher.ts'

type Json = any

/** Tokens and dollars of one model. */
interface Sum {
  read: number
  write: number
  input: number
  output: number
  nano: number
}

interface Job {
  path: string
}

interface Findings {
  session: string
  version: string
  calls: number
  pieces: number
  measured: number
  /** Whether every call's pieces add up to its tokens, and all pieces to the bill. */
  tokensAddUp: boolean
  billAddsUp: boolean
  byModel: Record<string, Sum>
  /** False if some of it was compacted, or copied from another session. */
  isWhole: boolean
  ownTotals: Record<string, Json> | null
  guesses: { tokens: number; misplaced: number }
}

async function main() {
  const folders = process.argv.slice(2).map((folder) => resolve(folder))
  const logs = await findLogs(folders.length ? folders : defaultFolders())
  const pool = new Pool<Job>(() => hire(new URL(import.meta.url)), availableParallelism() / 2)
  const all = await Promise.all(logs.map(({ path }) => pool.run<Findings>({ path })))
  pool.close()

  const sum = (pick: (log: Findings) => number) => all.reduce((total, log) => total + pick(log), 0)
  const count = (value: number) => value.toLocaleString('en-US')
  const share = (part: number, whole: number) => `${((100 * part) / Math.max(1, whole)).toFixed(1)}%`
  const gigabytes = logs.reduce((total, { size }) => total + size, 0) / 1e9

  console.log(
    `${count(all.length)} logs, ${gigabytes.toFixed(1)} GB, ${count(sum((log) => log.calls))} calls`,
  )
  console.log(`\nThe bill`)
  console.log(
    `  ${count(sum((log) => Number(log.tokensAddUp)))} logs: pieces add up to the tokens of every call`,
  )
  console.log(`  ${count(sum((log) => Number(log.billAddsUp)))} logs: pieces cost what the calls cost`)

  const { version, sessions, sameTokens, sameDollars } = compare(all)
  console.log(`\nClaude Code's own count, for sessions of ${version} without a compaction`)
  console.log(`  ${count(sameTokens)} of ${count(sessions)} have exactly the same tokens`)
  console.log(`  ${count(sameDollars)} of those cost the same, to a hundredth of a cent`)

  const measured = sum((log) => log.measured)
  const pieces = sum((log) => log.pieces)
  const { tokens, misplaced } = all.reduce(
    (total, { guesses }) => ({
      tokens: total.tokens + guesses.tokens,
      misplaced: total.misplaced + guesses.misplaced,
    }),
    { tokens: 0, misplaced: 0 },
  )
  console.log(`\nSizes`)
  console.log(`  ${count(measured)} of ${count(pieces)} pieces were measured (${share(measured, pieces)})`)
  console.log(`  Sharing out puts ${share(misplaced, tokens)} of the tokens on the wrong piece`)
}

/** Compares whole sessions, agents included, with what Claude Code has counted. */
function compare(all: Findings[]) {
  const counted = new Map<string, { version: string; own: Record<string, Json>; ours: Record<string, Sum> }>()
  for (const { session, version, ownTotals } of all)
    if (ownTotals) counted.set(session, { version, own: ownTotals, ours: {} })
  for (const { session, byModel, isWhole } of all) {
    const ours = counted.get(session)?.ours
    if (ours) for (const [model, sum] of Object.entries(byModel)) add((ours[model] ??= nothing()), sum)
    if (!isWhole) counted.delete(session)
  }
  const versions = [...counted.values()].map(({ version }) => version)
  const version = versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1) ?? 'any version'
  const result = { version, sessions: 0, sameTokens: 0, sameDollars: 0 }
  for (const { version, own, ours } of counted.values()) {
    if (version !== result.version || !Object.keys(ours).length) continue
    result.sessions++
    // Small models that only worked in the background are not in the log, and so not in `ours`.
    const models = Object.entries(ours).map(([model, sum]) => ({ sum, own: own[model] ?? {} }))
    const hasSameTokens = models.every(
      ({ sum, own }) =>
        sum.read === own.cacheReadInputTokens &&
        sum.write === own.cacheCreationInputTokens &&
        sum.input === own.inputTokens &&
        sum.output === own.outputTokens,
    )
    if (!hasSameTokens) continue
    result.sameTokens++
    if (models.every(({ sum, own }) => Math.abs(sum.nano / 1e9 - own.costUSD) < 0.0001)) result.sameDollars++
  }
  return result
}

async function check(path: string): Promise<Findings> {
  const identity = identify(openLog(path).path)!
  const isCodex = identity.source === 'codex'
  const log = isCodex
    ? new CodexLog()
    : new ClaudeLog(identity.session, identity.agent, () => new NodeHasher())
  const bill = isCodex ? new CodexBill() : new ClaudeBill(identity.session!, identity.agent)
  await readLines(openLog(path).stream(), (text, offset, size) => {
    const row = JSON.parse(text)
    log.line(row, offset, size)
    bill.line(row)
  })
  const core = log.finish()
  const { byModel } = bill
  const billed = Object.values(byModel).reduce((sum, { nano }) => sum + nano, 0)
  const cost = core.pieces.reduce((sum, { add, keep }) => sum + add + keep, 0)
  return {
    session: `${identity.source} ${identity.session}`,
    version: log.version,
    calls: core.calls.length,
    pieces: core.pieces.length,
    measured: core.pieces.filter(({ exact }) => exact).length,
    tokensAddUp: core.eras.every((era) => {
      for (let call = era.from; call <= era.to; call++) {
        const sent = era.tokens.reduce((sum, tokens, i) => sum + (era.born[i] <= call ? tokens : 0), 0)
        if (sent !== sizeOf(core, call)) return false
      }
      return true
    }),
    billAddsUp: cost === billed,
    byModel,
    isWhole: bill.isWhole,
    ownTotals: log instanceof ClaudeLog ? log.ownTotals : null,
    guesses: isCodex ? { tokens: 0, misplaced: 0 } : tryGuesses(core),
  }
}

const RESULTS: readonly Kind[] = ['command', 'file', 'other']

function tryGuesses({ pieces }: Core) {
  const known = pieces.filter(({ exact, kind }) => exact && RESULTS.includes(kind))
  const result = { tokens: 0, misplaced: 0 }
  for (let i = 0; i + 3 <= known.length; i += 3) {
    const three = known.slice(i, i + 3)
    const tokens = three.reduce((sum, piece) => sum + piece.tokens, 0)
    const guess = three.reduce((sum, piece) => sum + piece.guess, 0)
    result.tokens += tokens
    // What one of them gets too much, the others get too little.
    for (const piece of three) result.misplaced += Math.abs((piece.guess / guess) * tokens - piece.tokens) / 2
  }
  return result
}

const nothing = (): Sum => ({ read: 0, write: 0, input: 0, output: 0, nano: 0 })

function add(to: Sum, more: Sum) {
  for (const key of Object.keys(to) as (keyof Sum)[]) to[key] += more[key]
}

/** Adds up what the API reported for each reply. */
class ClaudeBill {
  isWhole = true
  #session: string
  #agent: string | null
  #replies = new Map<string, Json>()
  #requests = new Set<string>()
  #isFork = false

  constructor(session: string, agent: string | null) {
    this.#session = session
    this.#agent = agent
  }

  line({ type, subtype, id, sessionId, agentId, requestRef, message }: Json) {
    if (type === 'api-request') this.#requests.add(id)
    if (type === 'fork-context-ref') this.#isFork = true
    if (subtype === 'compact_boundary') this.isWhole = false
    if (type !== 'assistant' || message.model === '<synthetic>') return
    const isOwn = sessionId === this.#session && (this.#agent === null || agentId === this.#agent)
    const isLogged = !requestRef || this.#requests.has(requestRef) || this.#isFork
    // Every line of a reply repeats its usage. The last one is complete.
    if (isOwn && isLogged) this.#replies.set(message.id, message)
    // Another session has paid for it.
    else this.isWhole = false
  }

  get byModel(): Record<string, Sum> {
    const sums: Record<string, Sum> = {}
    for (const { model, usage } of this.#replies.values()) {
      const read = usage.cache_read_input_tokens ?? 0
      const write = usage.cache_creation_input_tokens ?? 0
      const hour = Math.min(write, usage.cache_creation?.ephemeral_1h_input_tokens ?? 0)
      const { input_tokens: input, output_tokens: output } = usage
      const price = priceOf(model, read + write + input, usage.speed === 'fast')
      const nano = price
        ? read * price.read +
          hour * price.write1h +
          (write - hour) * price.write5m +
          input * price.input +
          output * price.output
        : 0
      add((sums[model] ??= nothing()), { read, write, input, output, nano })
    }
    return sums
  }
}

class CodexBill {
  isWhole = true
  byModel: Record<string, Sum> = {}
  #model = ''
  #sawRecords = false
  #counted = 0

  line({ type, payload }: Json) {
    if (type === 'turn_context') this.#model = payload.model ?? this.#model
    else if (type === 'token_usage_record') {
      this.#sawRecords = true
      this.#add(payload.usage, payload.model ?? this.#model)
    } else if (type === 'event_msg' && payload.type === 'token_count' && payload.info && !this.#sawRecords) {
      // Older versions write this one, and sometimes write it twice.
      const { total_token_usage: total, last_token_usage: last } = payload.info
      if (total.total_tokens > this.#counted && last.total_tokens) this.#add(last, this.#model)
      this.#counted = Math.max(this.#counted, total.total_tokens)
    }
  }

  #add(usage: Json, model: string) {
    const read = usage.cached_input_tokens ?? 0
    const write = usage.cache_write_input_tokens ?? 0
    const input = usage.input_tokens - read - write
    const output = usage.output_tokens
    const price = priceOf(model, usage.input_tokens)
    const nano = price
      ? read * price.read + write * price.write5m + input * price.input + output * price.output
      : 0
    add((this.byModel[model] ??= nothing()), { read, write, input, output, nano })
  }
}

if (isMainThread) await main()
else
  parentPort!.on('message', ({ path }: Job) =>
    check(path).then(
      (result) => parentPort!.postMessage({ result }),
      (error) => parentPort!.postMessage({ error: String(error) }),
    ),
  )
