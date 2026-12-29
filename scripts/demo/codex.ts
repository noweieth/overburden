import { textTokens } from '../../src/log/weigh.ts'
import { BASE64, type Random } from './random.ts'

type Json = any

const VERSION = '0.162.1'
/** OpenAI's models use about half as many tokens for the same text as Claude does. */
const SCALE = 0.48
/** Definitions of its tools, which this version sends but does not log. */
const UNLOGGED = 8600

/** A tool call and what comes back. */
export interface CodexUse {
  name: string
  /** JSON for functions, plain text for a patch. */
  input: string
  custom?: boolean
  output: string
  seconds?: number
}

interface Options {
  thread: string
  model: string
  /** Whether the model forgets its reasoning after each call. */
  forgets: boolean
  folder: string
  started: number
  system: string
  /** Texts that Codex adds before the first message, by kind. */
  notes: Record<string, string>
  random: Random
}

interface Item {
  item: Json
  tokens: number
}

/** Writes the log of a Codex session that never took place. */
export class CodexWriter {
  readonly usages: Json[] = []
  time: number

  #options: Options
  #random: Random
  #lines: string[] = []
  #ordinal = 0
  #items: Item[] = []
  #system: number
  #turn = ''
  #cached = { tokens: 0, until: 0 }

  constructor(options: Options) {
    this.#options = options
    this.#random = options.random
    this.time = options.started
    this.#system = this.#size(options.system) + UNLOGGED
    this.#write('session_meta', {
      session_id: options.thread,
      id: options.thread,
      timestamp: new Date(this.time).toISOString(),
      cwd: options.folder,
      originator: 'codex_cli_rs',
      cli_version: VERSION,
      source: 'cli',
      model_provider: 'openai',
      base_instructions: { text: options.system },
    })
    this.#addNotes()
  }

  get lines(): string {
    return this.#lines.join('\n') + '\n'
  }

  /** Tokens that the next request will send. */
  get size(): number {
    return this.#system + this.#items.reduce((sum, each) => sum + each.tokens, 0)
  }

  prompt(text: string) {
    this.#turn = this.#random.uuid()
    const { folder, model } = this.#options
    this.#write('turn_context', {
      turn_id: this.#turn,
      cwd: folder,
      approval_policy: 'on-request',
      sandbox_policy: { type: 'workspace-write' },
      model,
      effort: 'high',
    })
    this.#send(message('user', [{ type: 'input_text', text }], ['user.text']), text)
  }

  /** One request and its reply. `thinking` is in tokens, and `about` what Codex shows of it. */
  call({ thinking = 0, about = '', text = '', uses = [] }: CodexCall) {
    const total = this.size
    const reply: Item[] = []
    if (thinking)
      reply.push({
        tokens: thinking,
        item: {
          type: 'reasoning',
          id: `rs_${this.#random.id(40)}`,
          summary: about ? [{ type: 'summary_text', text: `**${about}**` }] : [],
          encrypted_content: this.#random.id(160, BASE64),
        },
      })
    if (text)
      reply.push({
        tokens: this.#size(text) + 4,
        item: message('assistant', [{ type: 'output_text', text }]),
      })
    const ids = uses.map(() => `call_${this.#random.id(24)}`)
    uses.forEach(({ name, input, custom }, i) =>
      reply.push({
        tokens: this.#size(input) + 10,
        item: custom
          ? { type: 'custom_tool_call', status: 'completed', call_id: ids[i], name, input }
          : { type: 'function_call', name, arguments: input, call_id: ids[i] },
      }),
    )
    const output = reply.reduce((sum, each) => sum + each.tokens, 0)
    this.time += Math.round((1.5 + output / 60) * 1000)
    for (const { item } of reply) this.#write('response_item', item)
    this.#bill(total, output, thinking)

    if (this.#options.forgets) reply.splice(0, thinking ? 1 : 0)
    this.#items.push(...reply)
    uses.forEach(({ custom, output: result, seconds = 0.4 }, i) => {
      this.time += Math.round(seconds * 1000)
      const type = custom ? 'custom_tool_call_output' : 'function_call_output'
      this.#send({ type, call_id: ids[i], output: [{ type: 'input_text', text: result }] }, result)
    })
  }

  /** Replaces the conversation by a summary, which Codex only logs in encrypted form. */
  compact() {
    const written = 1900
    this.time += 24_000
    this.#bill(this.size, written, 0)
    const own = this.#items.filter(({ item }) => item.role === 'user' || item.role === 'developer')
    const summary = {
      tokens: written,
      item: { type: 'compaction', id: `cmp_${this.#random.id(40)}`, encrypted_content: '' },
    }
    this.#items = [...own, summary]
    this.#write('compacted', { message: '', replacement_history: this.#items.map(({ item }) => item) })
  }

  #addNotes() {
    for (const [kind, text] of Object.entries(this.#options.notes))
      this.#send(message('developer', [{ type: 'input_text', text }], [kind]), text)
  }

  #send(item: Json, text: string) {
    this.#items.push({ item, tokens: this.#size(text) + 5 })
    this.#write('response_item', item)
  }

  #bill(input: number, output: number, reasoning: number) {
    const fresh = this.time < this.#cached.until
    const usage = {
      input_tokens: input,
      cached_input_tokens: fresh ? Math.min(this.#cached.tokens, Math.floor(input / 128) * 128) : 0,
      cache_write_input_tokens: 0,
      output_tokens: output,
      reasoning_output_tokens: reasoning,
      total_tokens: input + output,
    }
    this.#cached = { tokens: Math.floor(input / 128) * 128, until: this.time + 1_800_000 }
    this.usages.push(usage)
    this.#write('token_usage_record', {
      thread_id: this.#options.thread,
      turn_id: this.#turn,
      response_id: `resp_${this.#random.id(40)}`,
      model: this.#options.model,
      usage,
    })
  }

  /** Decides how many tokens a text really has: near the estimate, but never quite there. */
  #size(text: string): number {
    return Math.max(1, Math.round(textTokens(text) * SCALE * (1 + 0.06 * this.#random.normal())))
  }

  #write(type: string, payload: Json) {
    const timestamp = new Date(this.time).toISOString()
    this.#lines.push(JSON.stringify({ timestamp, ordinal: this.#ordinal++, type, payload }))
  }
}

export interface CodexCall {
  thinking?: number
  about?: string
  text?: string
  uses?: CodexUse[]
}

const message = (role: string, content: Json[], kinds?: string[]) => ({
  type: 'message',
  role,
  content,
  ...(kinds && { internal_chat_message_metadata_passthrough: { content_item_kinds: kinds } }),
})
