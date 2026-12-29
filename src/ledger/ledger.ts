import { priceOf, type Price } from './prices.ts'
import type { Block, Kind, Nano, Place, Usage } from './types.ts'

/** One piece of content and what it cost over the whole session. */
export interface Piece {
  kind: Kind
  label: string
  /** What it should be counted together with, if that is not everything of its kind. */
  source?: string
  /** Size when it was added. */
  tokens: number
  /** Whether `tokens` was measured, and not shared out by a guess. */
  exact: boolean
  /** The guess. Next to a measured size it shows how good guesses are. */
  guess: number
  /** The call that first sent it, or wrote it. */
  from: number
  /** How many calls sent it. */
  sent: number
  /** Cost of the call that added it: writing it, if the model wrote it, and sending it once. */
  add: Nano
  /** Cost of sending it again on every later call. */
  keep: Nano
  place?: Place
}

/** What one call cost. */
export interface Call {
  time: number
  model: string
  /** Tokens sent, split by how they were billed. */
  read: number
  write: number
  input: number
  output: number
  cost: { read: Nano; write: Nano; input: Nano; output: Nano }
  /** Paid because content that was already cached had to be sent in full again. */
  resent?: { tokens: number; extra: Nano; reason: string }
  /** Tokens sent by the call before a compaction. */
  compactedFrom?: number
  /** The person's message that started this call's turn. */
  prompt?: string
}

/**
 * A run of calls that only added to the context. Everything in it keeps its place, so a drawing needs
 * one rectangle per piece: `tokens` high, from call `born` to the end of the run.
 */
export interface Era {
  from: number
  to: number
  /** From the start of the context to its end. */
  pieces: number[]
  tokens: number[]
  born: number[]
}

export interface Core {
  pieces: Piece[]
  calls: Call[]
  eras: Era[]
  /** Models with no known price. Their calls count as free. */
  unpriced: string[]
}

export interface CallRecord {
  /** When the request was sent and when the reply was complete, in milliseconds. */
  time: number
  ended: number
  model: string
  fast?: boolean
  usage: Usage
  /** Everything sent, in the order in which it was sent. */
  context: Block[]
  /** What the model answered. The next call normally sends it back. */
  reply: Block[]
  /** False for calls copied from another session, which has already paid for them. */
  own: boolean
  compacted?: boolean
  prompt?: string
  /** Why the cache missed, if the log says. */
  missed?: string
}

/** Working state of a piece. `tokens` may be corrected when the context is rewritten. */
interface Entry extends Piece {
  now: number
  weight: number
}

/**
 * Shares every call's tokens and dollars between the pieces of its context.
 *
 * The logs give each call's total. A piece's own size follows from the difference between two calls: the
 * new total, minus what was already there, minus the reply in between. Everything is counted in whole
 * tokens and whole billionths of a dollar, so the pieces add up to the bill exactly.
 */
export class Ledger {
  #entries: Entry[] = []
  /** The context of the last call, and the piece that each of its blocks belongs to. */
  #blocks: Block[] = []
  #ids: number[] = []
  /** Pieces of the last reply, which are not in the context yet. */
  #reply: { key: string; id: number }[] = []
  #calls: Call[] = []
  #eras: Era[] = []
  #unpriced = new Set<string>()
  #last: { cached: number; ended: number } | null = null
  #lastTotal = 0
  /** Whether the last call is part of the drawing. Copied ones are not. */
  #isDrawn = false

  add(record: CallRecord) {
    const { usage, context, own } = record
    const total = usage.read + usage.write5m + usage.write1h + usage.input
    const index = this.#calls.length

    let same = 0
    const shared = Math.min(this.#blocks.length, context.length)
    while (same < shared && this.#blocks[same].key === context[same].key) same++
    const appended = same === this.#blocks.length

    // Blocks that moved keep their piece, and so do the parts of the last reply.
    const waiting = new Map<string, number[]>()
    const wait = (key: string, id: number) => {
      const ids = waiting.get(key)
      if (ids) ids.push(id)
      else waiting.set(key, [id])
    }
    for (let i = same; i < this.#blocks.length; i++) wait(this.#blocks[i].key, this.#ids[i])
    for (const { key, id } of this.#reply) wait(key, id)

    const ids = this.#ids
    ids.length = same
    const fresh: number[] = []
    for (let i = same; i < context.length; i++) {
      const block = context[i]
      let id = waiting.get(block.key)?.shift()
      if (id === undefined) {
        id = this.#create(block)
        fresh.push(id)
      }
      ids.push(id)
    }
    this.#blocks = context

    const resized = this.#measure(total, fresh, appended)
    const price = priceOf(record.model, total, record.fast)
    if (!price) this.#unpriced.add(record.model)

    if (own) {
      this.#draw(index, this.#isDrawn && appended && !resized, same)
      const call: Call = {
        time: record.time,
        model: record.model,
        read: usage.read,
        write: usage.write5m + usage.write1h,
        input: usage.input,
        output: usage.output,
        cost: { read: 0, write: 0, input: 0, output: 0 },
      }
      if (record.prompt !== undefined) call.prompt = record.prompt
      if (record.compacted) call.compactedFrom = this.#lastTotal
      this.#calls.push(call)
      this.#charge(record, call, price)
    } else for (const id of ids) this.#entries[id].sent++

    this.#isDrawn = own
    this.#answer(record, index, price)
    this.#last = { cached: usage.read + usage.write5m + usage.write1h, ended: record.ended }
    this.#lastTotal = total
  }

  finish(): Core {
    return {
      pieces: this.#entries.map(({ now: _now, weight: _weight, ...piece }) => piece),
      calls: this.#calls,
      eras: this.#eras,
      unpriced: [...this.#unpriced],
    }
  }

  #create(block: Block): number {
    const entry: Entry = {
      kind: block.kind,
      label: block.label,
      tokens: 0,
      exact: false,
      guess: Math.round(block.weight),
      from: this.#calls.length,
      sent: 0,
      add: 0,
      keep: 0,
      now: 0,
      weight: Math.max(block.weight, 0.01),
    }
    if (block.source) entry.source = block.source
    if (block.place) entry.place = block.place
    return this.#entries.push(entry) - 1
  }

  /** Gives the new pieces their size. Returns true if pieces that were already there had to change. */
  #measure(total: number, fresh: number[], appended: boolean): boolean {
    const entries = this.#entries
    const known = this.#ids.reduce((sum, id) => sum + entries[id].now, 0)
    const added = total - known
    if (!fresh.length && added === 0) return false

    // What was there keeps its size, unless guesses of earlier calls turn out to be wrong. That only
    // shows when part of the context leaves.
    const expected = fresh.reduce((sum, id) => sum + entries[id].weight, 0)
    const plausible = appended ? added >= 0 : added >= expected * 0.4 && added <= expected * 2.5 + 200
    if (fresh.length && plausible) {
      this.#share(added, fresh, (id) => entries[id].weight)
      if (fresh.length === 1) entries[fresh[0]].exact = true
      return false
    }

    const isFresh = new Set(fresh)
    const size = (id: number) => (isFresh.has(id) ? entries[id].weight : entries[id].now)
    const guessed = this.#ids.filter((id) => !entries[id].exact)
    const measured = this.#ids.reduce((sum, id) => sum + (entries[id].exact ? entries[id].now : 0), 0)
    if (guessed.length && total > measured) this.#share(total - measured, guessed, size)
    else this.#share(total, this.#ids, size)
    return true
  }

  /** Splits whole tokens in proportion to `size`, without losing any. */
  #share(tokens: number, ids: number[], size: (id: number) => number) {
    const sizes = ids.map(size)
    let rest = tokens
    let left = sizes.reduce((sum, each) => sum + each, 0)
    ids.forEach((id, i) => {
      const isLast = i === ids.length - 1
      const part = isLast ? rest : left > 0 ? Math.min(rest, Math.round((rest * sizes[i]) / left)) : 0
      left -= sizes[i]
      rest -= part
      const entry = this.#entries[id]
      if (!entry.now) entry.tokens = part
      entry.now = part
    })
  }

  #draw(index: number, grew: boolean, same: number) {
    if (grew) {
      const era = this.#eras.at(-1)!
      for (let i = same; i < this.#ids.length; i++) {
        era.pieces.push(this.#ids[i])
        era.tokens.push(this.#entries[this.#ids[i]].now)
        era.born.push(index)
      }
      era.to = index
      return
    }
    this.#eras.push({
      from: index,
      to: index,
      pieces: [...this.#ids],
      tokens: this.#ids.map((id) => this.#entries[id].now),
      born: this.#ids.map(() => index),
    })
  }

  /** Charges each piece for its place in the context: cached content comes first, then what was cached now. */
  #charge(record: CallRecord, call: Call, price: Price | null) {
    const { usage } = record
    const readEnd = usage.read
    // The hour-long cache has to come before the five-minute one.
    const hourEnd = readEnd + usage.write1h
    const writeEnd = hourEnd + usage.write5m
    let at = 0
    let resentTokens = 0
    let resentExtra = 0
    for (const id of this.#ids) {
      const entry = this.#entries[id]
      const end = at + entry.now
      const read = Math.max(0, Math.min(end, readEnd) - at)
      const hour = Math.max(0, Math.min(end, hourEnd) - Math.max(at, readEnd))
      const five = Math.max(0, Math.min(end, writeEnd) - Math.max(at, hourEnd))
      const plain = entry.now - read - hour - five
      at = end
      const isNew = entry.sent === 0
      entry.sent++
      if (!price) continue
      const cost = {
        read: read * price.read,
        write: hour * price.write1h + five * price.write5m,
        input: plain * price.input,
      }
      call.cost.read += cost.read
      call.cost.write += cost.write
      call.cost.input += cost.input
      const sum = cost.read + cost.write + cost.input
      if (isNew) entry.add += sum
      else {
        entry.keep += sum
        const again = entry.now - read
        resentTokens += again
        resentExtra += sum - entry.now * price.read
      }
    }
    if (this.#last && usage.read < this.#last.cached && resentTokens > 1000) {
      const pause = (record.time - this.#last.ended) / 1000
      const expired = pause > (usage.write1h > 0 ? 3600 : 300)
      const reason = record.compacted ? 'compacted' : expired ? 'expired' : (record.missed ?? 'changed')
      call.resent = { tokens: resentTokens, extra: resentExtra, reason }
    }
  }

  /** Creates the pieces of the reply, and charges for writing them. */
  #answer(record: CallRecord, index: number, price: Price | null) {
    const { usage, own } = record
    const entries = this.#entries
    // A reply that was cut off can be missing from the log, but it was still billed.
    const lost: Block = { key: '', kind: 'unknown', label: 'A reply that was not recorded', weight: 1 }
    const reply = record.reply.length || !usage.output ? record.reply : [lost]
    const ids = reply.map((block) => this.#create(block))
    for (const id of ids) entries[id].from = index
    this.#reply = reply.map((block, i) => ({ key: block.key, id: ids[i] }))

    const thoughts = ids.filter((id) => entries[id].kind === 'thinking')
    const rest = ids.filter((id) => entries[id].kind !== 'thinking')
    const thinking = !thoughts.length
      ? 0
      : !rest.length
        ? usage.output
        : Math.min(usage.thinking, usage.output)
    this.#share(thinking, thoughts, (id) => entries[id].weight)
    this.#share(usage.output - thinking, rest, (id) => entries[id].weight)
    for (const group of [thoughts, rest]) if (group.length === 1) entries[group[0]].exact = true

    if (!price || !own) return
    const call = this.#calls[index]
    call.cost.output = usage.output * price.output
    for (const id of ids) entries[id].add += entries[id].now * price.output
  }
}
