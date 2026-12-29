import { createHash } from 'node:crypto'
import { canonical } from '../../src/log/canonical.ts'
import {
  imageTokens,
  PROMPT_TOKENS_PER_CHARACTER,
  textTokens,
  TOOL_TOKENS_PER_CHARACTER,
} from '../../src/log/weigh.ts'
import { BASE64, type Random } from './random.ts'

type Json = any

const VERSION = '2.1.354'

/** A tool call and what comes back. */
export interface Use {
  name: string
  input: Json
  result: string | Json[]
  seconds?: number
}

export interface Note {
  type: string
  text: string
}

interface Options {
  session: string
  agent?: string
  title: string
  model: string
  folder: string
  started: number
  system: string
  tools: Json[]
  notes: Note[]
  random: Random
}

interface Message {
  hash: string
  /** Real sizes, which a log does not tell. */
  tokens: number[]
}

/** The real size of a piece, to compare with what is read from the log. */
export interface Truth {
  what: string
  tokens: number
}

/** Writes the log of a Claude Code session that never took place. */
export class ClaudeWriter {
  readonly truth: Truth[] = []
  /** Dollars are left to others: this is what the API would have billed, in tokens. */
  readonly usages: Json[] = []
  time: number

  #options: Options
  #lines: string[] = []
  #random: Random
  #setup: number
  #shape: string
  #messages: Message[] = []
  /** What waits for the next request. */
  #waiting: { content: Json; tokens: number; merged: boolean }[] = []
  #reply: Message | null = null
  #previous: { id: string; count: number } | null = null
  #cached = { tokens: 0, until: 0 }
  #notes = new Map<string, number>()

  constructor(options: Options) {
    this.#options = options
    this.#random = options.random
    this.time = options.started
    this.#shape = hash(canonical({ system: options.system, tools: options.tools }))
    const { system, tools } = options
    this.#write({
      type: 'api-request-shape',
      shapeHash: this.#shape,
      shape: { system: [{ type: 'text', text: system }], tools },
    })
    if (!options.agent) this.#write({ type: 'ai-title', aiTitle: options.title })

    this.#setup = 0
    const servers = new Map<string, number>()
    for (const tool of tools) {
      const server = /^mcp__(.+?)__/.exec(tool.name)?.[1] ?? 'built in'
      const size = JSON.stringify(tool).length * TOOL_TOKENS_PER_CHARACTER
      servers.set(server, (servers.get(server) ?? 0) + size)
    }
    for (const [server, size] of servers) this.#setup += this.#know(`tools ${server}`, size)
    this.#setup += this.#know('system', system.length * PROMPT_TOKENS_PER_CHARACTER)
    this.#addNotes()
  }

  get lines(): string {
    return this.#lines.join('\n') + '\n'
  }

  /** Tokens that the next request will send. */
  get size(): number {
    const messages = [...this.#messages, ...(this.#reply ? [this.#reply] : [])]
    return (
      this.#setup +
      messages.reduce((total, message) => total + sum(message.tokens), 0) +
      sum(this.#waiting.map((each) => each.tokens))
    )
  }

  /** Something the person writes. An agent gets its task the same way, from the session. */
  prompt(text: string, images: string[] = []) {
    const content = [
      ...images.map((data) => ({
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data },
      })),
      { type: 'text', text },
    ]
    for (const part of content) this.#wait(part, true)
    this.#row('user', {
      ...(!this.#options.agent && { origin: { kind: 'human' } }),
      message: { role: 'user', content },
    })
  }

  /** One request and its reply. `thinking` is in tokens. */
  call({ thinking = 0, text = '', uses = [] }: { thinking?: number; text?: string; uses?: Use[] }) {
    const random = this.#random
    if (this.#reply) this.#messages.push(this.#reply)
    this.#messages.push(this.#send())
    const id = random.uuid()
    const { model } = this.#options
    const { count } = this.#previous ?? { count: 0 }
    this.#write({
      type: 'api-request',
      id,
      base: this.#previous?.id ?? null,
      keep: count,
      tail: this.#messages.slice(count).map((message) => message.hash),
      shapeHash: this.#shape,
      params: { model, max_tokens: 64_000, speed: 'standard' },
      querySource: this.#options.agent ? 'agent' : 'repl_main_thread',
    })
    this.#previous = { id, count: this.#messages.length }

    const content: Json[] = []
    const tokens: number[] = []
    const add = (block: Json, what: string, size: number) => {
      content.push(block)
      tokens.push(this.#know(what, size))
    }
    if (thinking)
      add({ type: 'thinking', thinking: '', signature: random.id(120, BASE64) }, 'thinking', thinking)
    if (text) add({ type: 'text', text }, `reply ${text.slice(0, 40)}`, textTokens(text) + 4)
    const ids = uses.map(() => `toolu_01${random.id(22, BASE64.slice(0, 62))}`)
    uses.forEach(({ name, input }, i) =>
      add(
        { type: 'tool_use', id: ids[i], name, input },
        `call ${name}`,
        textTokens(JSON.stringify(input)) + 30,
      ),
    )

    const usage = this.#bill(sum(tokens), thinking ? tokens[0] : 0)
    // The model writes about 70 tokens a second.
    this.time += Math.round((1.5 + sum(tokens) / 70) * 1000)
    const message = {
      id: `msg_01${random.id(22, BASE64.slice(0, 62))}`,
      type: 'message',
      role: 'assistant',
      model,
      stop_reason: uses.length ? 'tool_use' : 'end_turn',
      usage,
    }
    content.forEach((block, i) =>
      this.#row('assistant', {
        requestRef: id,
        apiBlockIndex: i,
        message: { ...message, content: [block] },
      }),
    )
    this.#reply = { hash: hash(canonical({ role: 'assistant', content })), tokens }

    uses.forEach(({ result, seconds = 0.4 }, i) => {
      this.time += Math.round(seconds * 1000)
      const block = { type: 'tool_result', tool_use_id: ids[i], content: result }
      this.#wait(block, false)
      this.#row('user', { message: { role: 'user', content: [block] } })
    })
  }

  /** Replaces the conversation by a summary. The last `kept` messages stay word for word. */
  compact(summary: string, kept: number) {
    const messages = [...this.#messages, ...(this.#reply ? [this.#reply] : [])]
    this.#row('system', {
      subtype: 'compact_boundary',
      content: 'Conversation compacted',
      compactMetadata: { trigger: 'auto', preTokens: this.size },
    })
    // The results of the last call wait to be sent. They go behind the kept messages.
    const results = this.#waiting
    this.#waiting = []
    this.#row('user', { isCompactSummary: true, message: { role: 'user', content: summary } })
    this.#wait({ type: 'text', text: summary }, true)
    this.#addNotes()
    const head = this.#send()
    this.#messages = [head, ...messages.slice(messages.length - kept)]
    this.#waiting = results
    this.#reply = null
    this.#previous = null
    this.#cached.tokens = Math.min(this.#cached.tokens, this.#setup)
  }

  #addNotes() {
    for (const { type, text } of this.#options.notes) {
      const wrapped = `<system-reminder>\n${text}\n</system-reminder>`
      this.#row('attachment', { attachment: { type }, rendered: [{ content: wrapped }] })
      const known = this.#notes.get(wrapped)
      const tokens = known ?? this.#know(`note ${type}`, textTokens(wrapped))
      this.#notes.set(wrapped, tokens)
      this.#waiting.push({ content: { type: 'text', text: wrapped }, tokens, merged: true })
    }
  }

  #wait(content: Json, merged: boolean) {
    const size =
      content.type === 'text'
        ? textTokens(content.text)
        : content.type === 'image'
          ? imageTokens(content.source.data)
          : resultTokens(content.content) + 10
    const what = content.type === 'text' ? `text ${content.text.slice(0, 40)}` : content.type
    this.#waiting.push({ content, tokens: this.#know(what, size), merged })
  }

  /** Puts everything that waits into one message. */
  #send(): Message {
    const content = this.#waiting.map((each) => each.content)
    const message = { role: 'user', content }
    const sent = { hash: hash(canonical(message)), tokens: this.#waiting.map((each) => each.tokens) }
    // Results can be found in their own rows. What Claude Code puts together gets a row for the whole.
    if (this.#waiting.some((each) => each.merged))
      this.#write({ type: 'api-request-blob', hash: sent.hash, message })
    this.#waiting = []
    return sent
  }

  #bill(output: number, thinking: number): Json {
    const total = this.#setup + this.#messages.reduce((all, message) => all + sum(message.tokens), 0)
    const hour = !this.#options.agent
    const read = this.time < this.#cached.until ? this.#cached.tokens : 0
    const input = 2 + Math.floor(this.#random.next() * 4)
    const write = total - read - input
    this.#cached = { tokens: read + write, until: this.time + (hour ? 3_600_000 : 300_000) }
    const usage = {
      input_tokens: input,
      cache_creation_input_tokens: write,
      cache_read_input_tokens: read,
      cache_creation: {
        ephemeral_5m_input_tokens: hour ? 0 : write,
        ephemeral_1h_input_tokens: hour ? write : 0,
      },
      output_tokens: output,
      output_tokens_details: { thinking_tokens: thinking },
      service_tier: 'standard',
      speed: 'standard',
    }
    this.usages.push(usage)
    return usage
  }

  /** Decides how many tokens something really has: near the estimate, but never quite there. */
  #know(what: string, estimate: number): number {
    const tokens = Math.max(1, Math.round(estimate * (1 + 0.06 * this.#random.normal())))
    this.truth.push({ what, tokens })
    return tokens
  }

  #row(type: string, fields: Json) {
    const { session, agent, folder } = this.#options
    this.#write({
      type,
      uuid: this.#random.uuid(),
      sessionId: session,
      ...(agent && { agentId: agent, isSidechain: true }),
      cwd: folder,
      version: VERSION,
      ...fields,
    })
  }

  #write(row: Json) {
    this.#lines.push(JSON.stringify({ ...row, timestamp: new Date(this.time).toISOString() }))
  }
}

const sum = (numbers: number[]) => numbers.reduce((total, each) => total + each, 0)
const hash = (text: string) => createHash('sha256').update(text).digest('hex')

function resultTokens(result: string | Json[]): number {
  if (typeof result === 'string') return textTokens(result)
  return sum(
    result.map((part) => (part.type === 'text' ? textTokens(part.text) : imageTokens(part.source.data))),
  )
}
