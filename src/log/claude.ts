import { Ledger, type CallRecord, type Core } from '../ledger/ledger.ts'
import type { Block, Kind, Place, Usage } from '../ledger/types.ts'
import { canonical } from './canonical.ts'
import { fingerprint } from './fingerprint.ts'
import { describeCall, describeNote, findReminders, oneLine, serverName, type Description } from './label.ts'
import type { Hasher } from './sha256.ts'
import { imageTokens, PROMPT_TOKENS_PER_CHARACTER, textTokens, TOOL_TOKENS_PER_CHARACTER } from './weigh.ts'

/** The logs have no published format, so nothing here is certain to be present. */
type Json = any

const UNKNOWN_TOOL: Description = { kind: 'other', label: 'Tool result', source: 'Tool results' }

interface Reply {
  blocks: { index: number; block: Block; canonical: string }[]
  usage: Json
  model: string
  own: boolean
  ended: number
  missed?: string
  /** Thoughts that the API left out from this request on, as "message.block". */
  dropped: string[]
}

interface Request {
  id: string
  base: string | null
  keep: number
  tail: string[]
  shape: string
  time: number
  fast: boolean
}

type Event =
  | { type: 'request'; request: Request }
  | { type: 'compaction' }
  | { type: 'prompt'; text: string }
  /** A call whose request is not in the log. */
  | { type: 'loose'; reply: Reply; time: number }

/**
 * Reads one Claude Code log: a session, or one of its agents.
 *
 * Since version 2.1.300 the log says exactly what each request contained. A request repeats the first
 * `keep` messages of the one before it and names the rest by hash. The text behind a hash is in a record
 * of its own, or in the ordinary rows of the conversation.
 *
 * Agents that start with a copy of their parent's context are an exception: only their replies are logged.
 * Elsewhere, a reply without its request was copied from the session that this one continues.
 */
export class ClaudeLog {
  title = ''
  cwd = ''
  version = ''
  /** What Claude Code itself has counted per model, if the log ends with it. */
  ownTotals: Json = null
  /** Hashes that lead nowhere. */
  unresolved = new Set<string>()

  #session: string | null
  #agent: string | null
  #newHasher: () => Hasher
  #events: Event[] = []
  #messages = new Map<string, Block[]>()
  #shapes = new Map<string, Json>()
  #replies = new Map<string, Reply>()
  #byRequest = new Map<string, Reply[]>()
  #tools = new Map<string, Description>()
  #texts = new Map<string, { text: string; kind: Kind; label: string }[]>()
  /** User rows since the last reply. They are sent as one message. */
  #run: { hash: Hasher; blocks: Block[] }[] = []
  #titles: Record<string, string> = {}
  #firstPrompt = ''
  #isFork = false

  constructor(session: string | null, agent: string | null, newHasher: () => Hasher) {
    this.#session = session
    this.#agent = agent
    this.#newHasher = newHasher
  }

  /** One line of the log, and where it is in the file. */
  line(row: Json, offset: number, size: number) {
    switch (row.type) {
      case 'assistant':
        return this.#assistant(row, offset, size)
      case 'user':
        return this.#user(row, offset, size)
      case 'attachment':
        return this.#attachment(row)
      case 'api-request':
        return this.#request(row)
      case 'api-request-blob':
        return void this.#messages.set(
          row.hash,
          this.#blocks(row.message, { offset, size, path: ['message'] }),
        )
      case 'api-request-shape':
        return void this.#shapes.set(row.shapeHash, shapeBlocks(row, offset, size))
      case 'system':
        if (row.subtype === 'compact_boundary') this.#events.push({ type: 'compaction' })
        return
      case 'custom-title':
        this.#titles.custom = row.customTitle
        return
      case 'ai-title':
        this.#titles.ai = row.aiTitle
        return
      case 'cost-state':
        this.ownTotals = row.modelUsage
        return
      case 'fork-context-ref':
        this.#isFork = true
        return
    }
  }

  /** Branched and resumed sessions begin with a copy of the rows of the session before. */
  #isOwn(row: Json): boolean {
    if (this.#session === null) return true
    return row.sessionId === this.#session && (this.#agent === null || row.agentId === this.#agent)
  }

  #assistant(row: Json, offset: number, size: number) {
    const { message } = row
    if (message.model === '<synthetic>') return
    this.ownTotals = null
    this.#note(row)
    this.#run = []
    let reply = this.#replies.get(message.id)
    if (!reply) {
      reply = { blocks: [], usage: null, model: message.model, own: this.#isOwn(row), ended: 0, dropped: [] }
      this.#replies.set(message.id, reply)
      if (row.requestRef && !this.#isFork) {
        const replies = this.#byRequest.get(row.requestRef)
        if (replies) replies.push(reply)
        else this.#byRequest.set(row.requestRef, [reply])
      } else this.#events.push({ type: 'loose', reply, time: Date.parse(row.timestamp) })
    }
    // Every line of a reply repeats the usage. Early lines can still have a placeholder.
    if (!reply.usage || message.usage.output_tokens >= reply.usage.output_tokens) reply.usage = message.usage
    reply.ended = Date.parse(row.timestamp)
    reply.missed ??= message.diagnostics?.cache_miss_reason?.type
    for (const change of message.input_transformations ?? [])
      if (change.type === 'thinking_dropped') {
        const place = /messages\D+(\d+)\D+(\d+)/.exec(change.path ?? '')
        if (place) reply.dropped.push(`${place[1]}.${place[2]}`)
      }
    const blocks = this.#blocks(message, { offset, size, path: ['message'] })
    message.content.forEach((content: Json, i: number) => {
      const index = (row.apiBlockIndex ?? reply.blocks.length) + i
      if (row.apiBlockIndex !== undefined && reply.blocks.some((each) => each.index === index)) return
      reply.blocks.push({ index, block: blocks[i], canonical: canonical(content) })
    })
  }

  #user(row: Json, offset: number, size: number) {
    this.#note(row)
    const { message } = row
    const isPrompt = row.origin?.kind === 'human'
    const text = typeof message.content === 'string' ? message.content : null
    const parts: Json[] = text === null ? message.content : [{ type: 'text', text }]
    for (const part of parts) {
      if (part.type !== 'text') continue
      if (row.isCompactSummary) this.#remember(part.text, 'summary', 'Summary of the earlier conversation')
      else if (isPrompt) {
        this.#remember(part.text, 'prompt', oneLine(part.text))
        this.#firstPrompt ||= oneLine(part.text)
        this.#events.push({ type: 'prompt', text: oneLine(part.text) })
      } else if (this.#agent !== null && !this.#firstPrompt) {
        this.#remember(part.text, 'notes', 'Task from the session')
        this.#firstPrompt = oneLine(part.text)
      }
    }
    const place: Place = { offset, size, path: ['message'] }
    const blocks = this.#blocks(message, place)
    const content = parts.map(canonical).join(',')
    // Results of parallel calls are separate rows, but they are sent together.
    this.#run.push({ hash: this.#newHasher().update('{"content":['), blocks: [] })
    for (const each of this.#run) {
      if (each.blocks.length) each.hash.update(',')
      each.hash.update(content)
      each.blocks.push(...blocks)
      this.#messages.set(finish(each.hash, 'user'), [...each.blocks])
    }
  }

  #attachment(row: Json) {
    if (!row.rendered) return
    const { type } = row.attachment
    const isPrompt = type === 'queued_command' && row.attachment.origin?.kind === 'human'
    for (const { content } of row.rendered)
      for (const part of typeof content === 'string' ? [{ type: 'text', text: content }] : content)
        if (part.type === 'text')
          this.#remember(
            part.text,
            isPrompt ? 'prompt' : 'notes',
            isPrompt ? oneLine(part.text) : describeNote(type),
          )
  }

  #request(row: Json) {
    const { id, base = null, keep, tail, shapeHash, params } = row
    this.#events.push({
      type: 'request',
      request: {
        id,
        base,
        keep,
        tail,
        shape: shapeHash,
        time: Date.parse(row.timestamp),
        fast: params.speed === 'fast',
      },
    })
  }

  #note(row: Json) {
    this.cwd ||= row.cwd ?? ''
    this.version = row.version ?? this.version
  }

  #remember(text: string, kind: Kind, label: string) {
    const start = startOf(text, 0)
    const known = this.#texts.get(start)
    if (!known) this.#texts.set(start, [{ text, kind, label }])
    else if (!known.some((each) => each.text === text)) known.unshift({ text, kind, label })
  }

  /** The pieces of one message. */
  #blocks(message: Json, place: Place): Block[] {
    const { role, content } = message
    const path = [...place.path, 'content']
    if (typeof content === 'string') return this.#text(content, role, { ...place, path })
    return content.flatMap((part: Json, i: number): Block[] => {
      const at = { ...place, path: [...path, i] }
      switch (part.type) {
        case 'text':
          return this.#text(part.text, role, { ...at, path: [...at.path, 'text'] })
        case 'thinking':
        case 'redacted_thinking': {
          const mark: string = part.signature ?? part.data ?? ''
          const weight = Math.max(1, mark.length / 5)
          return [
            { key: `thinking ${mark.slice(-80)}`, kind: 'thinking', label: 'Thinking', weight, place: at },
          ]
        }
        case 'tool_use': {
          const tool = describeCall(part.name, part.input)
          this.#tools.set(part.id, tool)
          const weight = textTokens(JSON.stringify(part.input)) + 30
          return [
            {
              key: `call ${part.id}`,
              ...tool,
              kind: 'call',
              weight,
              place: { ...at, path: [...at.path, 'input'] },
            },
          ]
        }
        case 'tool_result': {
          const tool = this.#tools.get(part.tool_use_id) ?? UNKNOWN_TOOL
          const at2 = { ...at, path: [...at.path, 'content'] }
          return [
            {
              key: `result ${part.tool_use_id}`,
              ...tool,
              weight: contentTokens(part.content) + 10,
              place: at2,
            },
          ]
        }
        case 'image':
          return [
            {
              key: `image ${part.source?.data?.slice(-80)}`,
              kind: 'prompt',
              label: 'Image',
              weight: imageTokens(part.source?.data),
              place: at,
            },
          ]
        case 'tool_addition':
        case 'tool_removal': {
          const name: string = part.tool?.name ?? part.tool?.definition?.name ?? 'tool'
          const weight = JSON.stringify(part.tool ?? '').length * TOOL_TOKENS_PER_CHARACTER
          return [
            {
              key: `${part.type} ${name}`,
              kind: 'tools',
              label: `Loaded later: ${describeCall(name, null).label}`,
              source: 'Tools loaded later',
              weight,
              place: at,
            },
          ]
        }
        default:
          return [
            {
              key: `${part.type} ${JSON.stringify(part).slice(0, 200)}`,
              kind: 'other',
              label: part.type,
              weight: contentTokens([part]),
              place: at,
            },
          ]
      }
    })
  }

  /** Splits a text into the parts that are known from other rows: prompts, reminders, lists. */
  #text(text: string, role: string, place: Place): Block[] {
    const block = (from: number, to: number, name: Pick<Block, 'kind' | 'label' | 'source'>): Block => {
      const part = text.slice(from, to)
      const whole = from === 0 && to === text.length
      return {
        ...name,
        key: `${role} ${fingerprint(part)}`,
        weight: textTokens(part),
        place: whole ? place : { ...place, slice: [from, to] },
      }
    }
    if (role === 'assistant') return [block(0, text.length, { kind: 'reply', label: oneLine(text) })]

    const blocks: Block[] = []
    const unknown = (from: number, to: number) => {
      for (const { label, source, ...part } of findReminders(text.slice(from, to)))
        blocks.push(block(from + part.from, from + part.to, { kind: 'notes', label, source }))
    }
    let unknownFrom = 0
    for (let at = 0; at < text.length;) {
      const match = this.#texts.get(startOf(text, at))?.find((each) => text.startsWith(each.text, at))
      if (match) {
        const { kind, label } = match
        const end = at + match.text.length
        unknown(unknownFrom, at)
        blocks.push(block(at, end, { kind, label, ...(kind === 'notes' && { source: label }) }))
        at = unknownFrom = end
      }
      // Known texts start at the beginning or after a line break.
      const next = text.indexOf('\n', match ? at : at + 1)
      if (next < 0) break
      at = next + 1
      if (match) while (text[at] === '\n') at++
    }
    unknown(unknownFrom, text.length)
    return blocks
  }

  finish(): Core {
    for (const reply of this.#replies.values()) {
      reply.blocks.sort((a, b) => a.index - b.index)
      const hash = this.#newHasher().update(
        '{"content":[' + reply.blocks.map((each) => each.canonical).join(','),
      )
      this.#messages.set(
        finish(hash, 'assistant'),
        reply.blocks.map((each) => each.block),
      )
    }
    this.title = this.#titles.custom ?? this.#titles.ai ?? this.#firstPrompt

    const ledger = new Ledger()
    let list: string[] = []
    let previous: string | null = null
    let compacted = false
    let prompt: string | undefined
    let loose: Block[] = []
    let looseTotal = 0
    // The API reports a thought it leaves out once, and leaves it out from then on.
    const dropped = new Set<string>()

    const add = (reply: Reply, time: number, fast: boolean, context: Block[]) => {
      const usage = usageOf(reply.usage)
      // It was cut off before it began.
      if (!sentWith(usage) && !usage.output) return
      const record: CallRecord = {
        time,
        ended: reply.ended,
        model: reply.model,
        fast,
        usage,
        context,
        reply: reply.blocks.map((each) => each.block),
        own: reply.own,
      }
      if (compacted) record.compacted = true
      if (prompt !== undefined) record.prompt = prompt
      if (reply.missed) record.missed = reply.missed
      compacted = false
      prompt = undefined
      ledger.add(record)
    }

    for (const event of this.#events) {
      if (event.type === 'compaction') compacted = true
      else if (event.type === 'prompt') prompt = event.text
      else if (event.type === 'loose') {
        const total = sentWith(usageOf(event.reply.usage))
        if (!total) continue
        if (total < looseTotal) loose = []
        const weight = total - (total < looseTotal ? 0 : looseTotal)
        if (weight > 0)
          loose = [
            ...loose,
            { key: `loose ${total}`, kind: 'unknown', label: 'Not recorded in the log', weight },
          ]
        looseTotal = total
        add(event.reply, event.time, event.reply.usage.speed === 'fast', loose)
      } else {
        const { request } = event
        list = request.base !== null && request.base === previous ? list.slice(0, request.keep) : []
        list.push(...request.tail)
        previous = request.id
        const replies = this.#byRequest.get(request.id)
        if (!replies) continue
        const setup: Block[] = this.#shapes.get(request.shape) ?? []
        for (const reply of replies) {
          for (const place of reply.dropped) {
            const [message, block] = place.split('.').map(Number)
            const thought = this.#messages.get(list[message])?.[block]
            if (thought?.kind === 'thinking') dropped.add(thought.key)
          }
          const context = [...setup]
          for (const hash of list) {
            const blocks = this.#messages.get(hash)
            if (!blocks) {
              this.unresolved.add(hash)
              context.push({
                key: `missing ${hash}`,
                kind: 'unknown',
                label: 'Not found in the log',
                weight: 500,
              })
            } else for (const block of blocks) if (!dropped.has(block.key)) context.push(block)
          }
          add(reply, request.time, request.fast, context)
        }
      }
    }
    return ledger.finish()
  }
}

function finish(hash: Hasher, role: string): string {
  // The hasher can go on after this, so the ending must not become part of it.
  return hash.digest('],"role":"' + role + '"}')
}

/** The beginning of a line, which is enough to look up a text that starts there. */
function startOf(text: string, at: number): string {
  const end = text.indexOf('\n', at)
  return text.slice(at, end < 0 ? at + 40 : Math.min(at + 40, end))
}

const sentWith = ({ read, write5m, write1h, input }: Usage) => read + write5m + write1h + input

function usageOf(usage: Json): Usage {
  const write = usage.cache_creation_input_tokens ?? 0
  // Calls that were cut off can have more here than was written in total.
  const hour = Math.min(write, usage.cache_creation?.ephemeral_1h_input_tokens ?? 0)
  return {
    read: usage.cache_read_input_tokens ?? 0,
    write5m: write - hour,
    write1h: hour,
    input: usage.input_tokens ?? 0,
    output: usage.output_tokens ?? 0,
    thinking: usage.output_tokens_details?.thinking_tokens ?? 0,
  }
}

function contentTokens(content: Json): number {
  if (typeof content === 'string') return textTokens(content)
  let tokens = 0
  for (const part of content ?? []) {
    if (part.type === 'text') tokens += textTokens(part.text)
    else if (part.type === 'image') tokens += imageTokens(part.source?.data)
    else tokens += Math.min(20_000, JSON.stringify(part).length * TOOL_TOKENS_PER_CHARACTER)
  }
  return tokens
}

/** The system prompt, and the tool definitions grouped by where they come from. */
function shapeBlocks(row: Json, offset: number, size: number): Block[] {
  const { system = [], tools = [] } = row.shape
  const groups = new Map<string, { names: string[]; size: number }>()
  for (const tool of tools) {
    // These are only announced by name until the agent asks for them.
    if (tool.defer_loading) continue
    const server = /^mcp__(.+?)__/.exec(tool.name ?? '')?.[1]
    const name = server ? serverName(server) : ''
    const group = groups.get(name) ?? { names: [], size: 0 }
    group.names.push(tool.name ?? tool.type)
    group.size += JSON.stringify(tool).length
    groups.set(name, group)
  }
  const blocks: Block[] = []
  for (const [name, group] of groups) {
    const source = name ? `Tools from ${name}` : 'Built-in tools'
    blocks.push({
      key: `tools ${name} ${group.size} ${group.names.length}`,
      kind: 'tools',
      label: `${source} (${group.names.length})`,
      source,
      weight: group.size * TOOL_TOKENS_PER_CHARACTER,
      place: { offset, size, path: ['shape', 'tools', ...group.names] },
    })
  }
  system.forEach((part: Json, i: number) => {
    if (!part.text) return
    blocks.push({
      key: `system ${fingerprint(part.text)}`,
      kind: 'system',
      label: 'System prompt',
      weight: part.text.length * PROMPT_TOKENS_PER_CHARACTER,
      place: { offset, size, path: ['shape', 'system', i, 'text'] },
    })
  })
  return blocks
}
