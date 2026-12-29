import { Ledger, type Core } from '../ledger/ledger.ts'
import type { Block, Place, Usage } from '../ledger/types.ts'
import { fingerprint } from './fingerprint.ts'
import { oneLine, programOf, shortPath, type Description } from './label.ts'
import { imageTokens, textTokens } from './weigh.ts'

/** The logs have no published format, so nothing here is certain to be present. */
type Json = any

const UNKNOWN_TOOL: Description = { kind: 'other', label: 'Tool result', source: 'Tool results' }

/** OpenAI's models use about half as many tokens for the same text as Claude does. */
const SCALE = 0.48

/** What the model wrote. Everything else was sent to it. */
const WRITTEN = new Set([
  'reasoning',
  'function_call',
  'custom_tool_call',
  'local_shell_call',
  'web_search_call',
])

/**
 * Reads one Codex log. It lists what the model saw and wrote in order, with a usage record after each
 * call. Unlike Claude Code's log it leaves some things out, so only the totals of a call are exact.
 */
export class CodexLog {
  title = ''
  cwd = ''
  version = ''
  session = ''
  thread = ''

  #ledger = new Ledger()
  #model = ''
  #sawRecords = false
  #counted = 0
  /** What the model has been sent so far. */
  #context: Block[] = []
  /** What came after the last call. */
  #recent: { block: Block; written: boolean }[] = []
  /** Size of the last call with its reply, and the reasoning in that reply. */
  #last: { total: number; thoughts: Map<Block, number> } | null = null
  /** Size of the reasoning in the context. */
  #thoughts = new Map<Block, number>()
  #tools = new Map<string, Description>()
  #compacted = false
  #prompt: string | undefined
  #sentAt = 0

  /** One line of the log, and where it is in the file. */
  line(row: Json, offset: number, size: number) {
    const { type, payload } = row
    const time = Date.parse(row.timestamp)
    const place: Place = { offset, size, path: ['payload'] }
    switch (type) {
      case 'session_meta':
        // An agent's log also repeats its parent's.
        if (this.thread) return
        this.thread = payload.id
        this.session = payload.session_id ?? payload.id
        this.cwd = payload.cwd ?? ''
        this.version = payload.cli_version ?? ''
        if (payload.agent_nickname) this.title = payload.agent_nickname
        if (payload.base_instructions?.text) {
          const { text } = payload.base_instructions
          const at = { ...place, path: ['payload', 'base_instructions', 'text'] }
          this.#context.push({
            kind: 'system',
            label: 'System prompt',
            key: `system ${fingerprint(text)}`,
            weight: textWeight(text),
            place: at,
          })
        }
        return
      case 'turn_context':
        this.#model = payload.model ?? this.#model
        this.#sentAt = time
        return
      case 'response_item':
        for (const each of this.#blocks(payload, place))
          this.#recent.push({
            block: each,
            written: WRITTEN.has(payload.type) || payload.role === 'assistant',
          })
        if (!WRITTEN.has(payload.type) && payload.role !== 'assistant') this.#sentAt = time
        return
      case 'compacted': {
        const history: Json[] = payload.replacement_history ?? []
        const system = this.#context.filter((each) => each.kind === 'system')
        this.#context = [
          ...system,
          ...history.flatMap((item, i) =>
            this.#blocks(item, { ...place, path: ['payload', 'replacement_history', i] }),
          ),
        ]
        this.#recent = []
        this.#last = null
        this.#thoughts.clear()
        this.#compacted = true
        return
      }
      case 'token_usage_record':
        this.#sawRecords = true
        return this.#call(payload.usage, payload.model ?? this.#model, time)
      case 'event_msg':
        if (payload.type === 'token_count' && !this.#sawRecords && payload.info) {
          // Older versions only have these events, and repeat them.
          const { total_token_usage: total, last_token_usage: last } = payload.info
          if (total.total_tokens <= this.#counted || !last.total_tokens) return
          this.#counted = total.total_tokens
          this.#call(last, this.#model, time)
        }
    }
  }

  #call(counts: Json, model: string, time: number) {
    const read = counts.cached_input_tokens ?? 0
    const written = counts.cache_write_input_tokens ?? 0
    const total: number = counts.input_tokens
    const usage: Usage = {
      read,
      write5m: written,
      write1h: 0,
      input: total - read - written,
      output: counts.output_tokens,
      thinking: counts.reasoning_output_tokens ?? 0,
    }
    // The reply is what was written last. Results can already be behind it, but they go with the next call.
    const calls = new Set(this.#recent.filter((each) => each.written).map((each) => each.block.key))
    const belongs = ({ block, written }: { block: Block; written: boolean }) =>
      written || calls.has(block.key.replace(/^result /, 'call '))
    const start = this.#recent.findIndex(belongs)
    const sent = start < 0 ? this.#recent : this.#recent.slice(0, start)
    const after = start < 0 ? [] : this.#recent.slice(start)
    const fresh = sent.map((each) => each.block)
    const reply = after.filter((each) => each.written).map((each) => each.block)

    this.#dropReasoning(total, fresh)
    this.#context.push(...fresh)
    if (!this.#last && !this.#compacted) this.#addUnlogged(total)

    this.#ledger.add({
      time: this.#sentAt || time,
      ended: time,
      model,
      usage,
      context: [...this.#context],
      reply,
      own: true,
      compacted: this.#compacted,
      ...(this.#prompt !== undefined && { prompt: this.#prompt }),
    })
    this.#compacted = false
    this.#prompt = undefined
    const thoughts = reply.filter((each) => each.kind === 'thinking')
    const sizes = new Map(thoughts.map((thought) => [thought, usage.thinking / thoughts.length]))
    this.#last = { total: total + usage.output, thoughts: sizes }
    for (const [thought, size] of sizes) this.#thoughts.set(thought, size)
    this.#context.push(...reply)
    this.#recent = after.filter((each) => !each.written)
  }

  /**
   * Some models forget their reasoning after each call and some don't, and the log does not say which.
   * The size of the next call does: this picks the case that fits it best.
   */
  #dropReasoning(total: number, fresh: Block[]) {
    if (!this.#last) return
    const added = total - this.#last.total
    const expected = fresh.reduce((sum, each) => sum + each.weight, 20)
    const misfit = (thoughts: Map<Block, number>) => {
      const rest = added + [...thoughts.values()].reduce((sum, tokens) => sum + tokens, 0)
      return rest > 0 ? Math.abs(Math.log(rest / expected)) : 1000 - rest
    }
    const cases = [new Map<Block, number>(), this.#last.thoughts, this.#thoughts]
    const gone = cases.reduce((best, each) => (misfit(each) < misfit(best) ? each : best))
    if (!gone.size) return
    this.#context = this.#context.filter((each) => !gone.has(each))
    for (const thought of [...gone.keys()]) this.#thoughts.delete(thought)
  }

  /** Tool definitions are missing from most logs. They are what is left of the first call. */
  #addUnlogged(total: number) {
    const known = this.#context.reduce((sum, each) => sum + each.weight, 0)
    if (total - known < 500) return
    const unlogged: Block = {
      kind: 'unknown',
      label: 'Not in the log, such as tool definitions',
      key: 'unlogged',
      weight: total - known,
    }
    this.#context.splice(this.#context[0]?.kind === 'system' ? 1 : 0, 0, unlogged)
  }

  #blocks(item: Json, place: Place): Block[] {
    const at = (...path: (string | number)[]): Place => ({ ...place, path: [...place.path, ...path] })
    switch (item.type) {
      case 'message':
        return this.#message(item, at)
      case 'reasoning': {
        const summary = (item.summary ?? []).map((part: Json) => part.text ?? '').join(' ')
        return [
          {
            kind: 'thinking',
            label: oneLine(summary.replace(/\*\*/g, '')) || 'Thinking',
            key: `thinking ${item.id ?? fingerprint(item.encrypted_content ?? '')}`,
            weight: (item.encrypted_content?.length ?? 40) / 8,
            place: at('summary'),
          },
        ]
      }
      case 'function_call':
      case 'custom_tool_call': {
        const input: string = item.arguments ?? item.input ?? ''
        const tool = describe(item.name, input)
        this.#tools.set(item.call_id, tool)
        return [
          {
            ...tool,
            kind: 'call',
            key: `call ${item.call_id}`,
            weight: textWeight(input) + 10,
            place: at(item.arguments === undefined ? 'input' : 'arguments'),
          },
        ]
      }
      case 'function_call_output':
      case 'custom_tool_call_output': {
        const tool = this.#tools.get(item.call_id) ?? UNKNOWN_TOOL
        const parts: Json[] = Array.isArray(item.output) ? item.output : [{ text: String(item.output ?? '') }]
        const weight = parts.reduce(
          (sum, part) => sum + (part.image_url ? imageWeight(part.image_url) : textWeight(part.text ?? '')),
          5,
        )
        return [{ ...tool, key: `result ${item.call_id}`, weight, place: at('output') }]
      }
      case 'additional_tools':
        return [
          {
            kind: 'tools',
            label: `Tool definitions (${item.tools?.length ?? 0})`,
            key: `tools ${item.id}`,
            weight: JSON.stringify(item.tools ?? []).length * 0.22,
            place: at('tools'),
          },
        ]
      case 'agent_message':
        return [
          {
            kind: 'other',
            label: `Message from ${item.author ?? 'an agent'}`,
            source: 'Agents',
            key: `agent ${item.id}`,
            weight: textWeight(JSON.stringify(item.content ?? '')),
            place: at('content'),
          },
        ]
      case 'compaction':
      case 'compaction_summary':
        return [
          {
            kind: 'summary',
            label: 'Summary, which is encrypted in the log',
            key: `summary ${item.id}`,
            weight: 2000,
          },
        ]
      case 'web_search_call':
        return [
          {
            kind: 'call',
            label: oneLine(item.action?.query ?? 'Web search'),
            source: 'Web search',
            key: `call ${item.id}`,
            weight: 20,
            place: at('action'),
          },
        ]
      default:
        return []
    }
  }

  #message(item: Json, at: (...path: (string | number)[]) => Place): Block[] {
    const kinds: string[] = item.internal_chat_message_metadata_passthrough?.content_item_kinds ?? []
    return (item.content ?? []).map((part: Json, i: number): Block => {
      if (part.type === 'input_image')
        return {
          kind: 'prompt',
          label: 'Image',
          key: `image ${part.image_url?.slice(-80)}`,
          weight: imageWeight(part.image_url),
          place: at('content', i),
        }
      const text: string = part.text ?? ''
      const same = {
        key: `${item.role} ${fingerprint(text)}`,
        weight: textWeight(text),
        place: at('content', i, 'text'),
      }
      if (item.role === 'assistant') return { kind: 'reply', label: oneLine(text), ...same }
      // Without a note about where a text comes from, a tag or a heading at the start gives it away.
      const typed = kinds[i] ? kinds[i] === 'user.text' : item.role === 'user' && !/^\s*[<#]/.test(text)
      if (!typed) {
        const label = kinds[i] ? noteName(kinds[i]) : oneLine(text.replace(/<\/?[\w-]+>/g, ' '), 60)
        return { kind: 'notes', label, source: kinds[i] ? label : 'Other reminders', ...same }
      }
      this.#prompt = oneLine(text)
      this.title ||= this.#prompt
      return { kind: 'prompt', label: this.#prompt, ...same }
    })
  }

  finish(): Core {
    return this.#ledger.finish()
  }
}

const textWeight = (text: string) => textTokens(text) * SCALE
const imageWeight = (address: string | undefined) => imageTokens(address?.split(',')[1]) * 0.45

/** "skills.instructions" becomes "Skills". */
function noteName(kind: string): string {
  const words = kind.replace(/\.(instructions|reminder)$/, '').replace(/[._]/g, ' ')
  return words[0].toUpperCase() + words.slice(1)
}

/** Codex runs small scripts that call other tools. The command inside says more than the script. */
function describe(name: string, input: string): Description {
  const files = [...input.matchAll(/\*\*\* (?:Update|Add|Delete) File: ([^\n\\"'`]+)/g)].map((match) =>
    shortPath(match[1].trim()),
  )
  if (files.length) return { kind: 'file', label: files.slice(0, 3).join(', '), source: files[0] }

  const quoted = /["']?(?:cmd|command)["']?\s*:\s*(["'`])((?:\\.|(?!\1)[\s\S])*)\1/.exec(input)?.[2]
  if (quoted) {
    const command = quoted.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')
    return { kind: 'command', label: oneLine(command), source: programOf(command) }
  }
  if (/^(exec|exec_command|shell|write_stdin|local_shell)/.test(name))
    return { kind: 'command', label: oneLine(input), source: 'Scripts' }

  const title = /"(?:title|task_name|query|url)"\s*:\s*"((?:\\.|[^"])*)"/.exec(input)?.[1]
  const words = name.replace(/_/g, ' ')
  const source = /agent|send_message|followup/.test(name) ? 'Agents' : words[0].toUpperCase() + words.slice(1)
  return { kind: 'other', label: oneLine(title ?? words), source }
}
