import { ClaudeWriter, type Note, type Use } from './claude.ts'
import { CodexWriter, type CodexUse } from './codex.ts'
import { FOLDER, type WorkingCopy } from './copy.ts'
import { Random } from './random.ts'
import {
  BROWSER,
  BUILT_IN,
  environmentOn,
  INSTRUCTIONS,
  SERVER_NOTES,
  SKILLS,
  SYSTEM,
  TRACKER,
} from './setup.ts'

/** A file of the demo, as Claude Code or Codex would name it. */
export interface DemoFile {
  path: string
  text: string
}

const MINUTE = 60_000
const notesOn = (time: string): Note[] => [
  { type: 'instructions', text: INSTRUCTIONS },
  { type: 'environment', text: environmentOn(time.slice(0, 10)) },
  { type: 'skill_listing', text: SKILLS },
  { type: 'mcp_instructions_delta', text: SERVER_NOTES },
]

/** How many tokens the model thinks before it answers. */
export const think = (tokens: number) => ({ thinking: tokens })

type Step = string | Use | ReturnType<typeof think>

interface StoryOptions {
  title: string
  model: string
  started: string
  seed: number
}

/** Tells the story of a Claude Code session, step by step. */
export class Story {
  readonly files: DemoFile[] = []
  readonly writer: ClaudeWriter
  #random: Random
  #notes: Note[]
  #session: string
  #model: string
  #first = true

  constructor({ title, model, started, seed }: StoryOptions) {
    this.#random = new Random(seed)
    this.#session = this.#random.uuid()
    this.#model = model
    this.#notes = notesOn(started)
    this.writer = new ClaudeWriter({
      session: this.#session,
      title,
      model,
      folder: FOLDER,
      started: Date.parse(started),
      system: SYSTEM,
      tools: [...BUILT_IN, ...BROWSER, ...TRACKER],
      notes: this.#notes,
      random: this.#random,
    })
  }

  /** The person writes something, some minutes after the last answer. */
  ask(
    text: string,
    { after = this.#random.between(1.5, 9), images }: { after?: number; images?: string[] } = {},
  ) {
    if (!this.#first) this.writer.time += after * MINUTE
    this.#first = false
    this.writer.prompt(text, images)
  }

  /** One call to the model that uses tools. */
  do(...steps: Step[]) {
    // A short thought before most calls, and a long one now and then.
    const usual = this.#random.next() < 0.8 ? Math.min(3000, 210 * Math.exp(this.#random.normal())) : 0
    this.writer.call({
      thinking: steps.reduce((most, step) => (isThought(step) ? step.thinking : most), Math.round(usual)),
      text: steps.filter((step) => typeof step === 'string').join('\n\n'),
      uses: steps.filter((step) => typeof step === 'object' && 'name' in step),
    })
  }

  /** The context is full. The model writes a summary, and goes on with that and the last messages. */
  compact(summary: string) {
    this.writer.time += 40_000
    this.writer.compact(summary, 5)
  }

  /** Agents that work at the same time. Each tells its own story, and only its answer comes back. */
  agents(...tasks: AgentTask[]): Use[] {
    const started = this.writer.time + 4000
    const uses = tasks.map(({ description, prompt, work }) => {
      const agent = this.#random.id(17)
      const writer = new ClaudeWriter({
        session: this.#session,
        agent,
        title: description,
        model: this.#model,
        folder: FOLDER,
        started,
        system: SYSTEM,
        tools: BUILT_IN.filter(({ name }) => name !== 'Agent'),
        notes: this.#notes.slice(0, 2),
        random: this.#random,
      })
      writer.prompt(prompt)
      const answer = work((...steps) =>
        writer.call({
          thinking: Math.round(Math.min(2000, 160 * Math.exp(this.#random.normal()))),
          text: steps.filter((step) => typeof step === 'string').join('\n\n'),
          uses: steps.filter((step) => typeof step === 'object' && 'name' in step),
        }),
      )
      writer.call({ thinking: 350, text: answer })
      const path = `isobath/${this.#session}/subagents/agent-${agent}`
      this.files.push(
        { path: `${path}.jsonl`, text: writer.lines },
        { path: `${path}.meta.json`, text: JSON.stringify({ agentType: 'general', description }) },
      )
      return {
        name: 'Agent',
        input: { description, prompt, subagent_type: 'general' },
        result: [{ type: 'text', text: answer }],
        seconds: (writer.time - started) / 1000,
      }
    })
    // They are waited for together.
    const longest = Math.max(...uses.map(({ seconds }) => seconds))
    return uses.map((use, i) => ({ ...use, seconds: i ? 0 : longest }))
  }

  finish(): DemoFile[] {
    return [{ path: `isobath/${this.#session}.jsonl`, text: this.writer.lines }, ...this.files]
  }
}

export interface AgentTask {
  description: string
  prompt: string
  /** Works on the task with `step`, and returns the answer. */
  work: (step: (...steps: Step[]) => void) => string
}

const isThought = (step: Step): step is ReturnType<typeof think> =>
  typeof step === 'object' && 'thinking' in step

type CodexStep = string | CodexUse | { thinking: number; about?: string }

/** Tells the story of a Codex session. */
export class CodexStory {
  readonly writer: CodexWriter
  #random: Random
  #limit: number
  #thread: string
  #started: string
  #first = true

  constructor({
    model,
    started,
    seed,
    forgets,
    limit = 150_000,
  }: {
    model: string
    started: string
    seed: number
    forgets: boolean
    limit?: number
  }) {
    this.#random = new Random(seed)
    this.#thread = this.#random.uuid()
    this.#started = started
    this.#limit = limit
    this.writer = new CodexWriter({
      thread: this.#thread,
      model,
      forgets,
      folder: FOLDER,
      started: Date.parse(started),
      system: SYSTEM,
      notes: {
        'permissions.instructions':
          'You may change files in the working folder. Ask before you use the network.',
        'agents_md.instructions': INSTRUCTIONS,
        'environments.environment_context': environmentOn(started.slice(0, 10)),
      },
      random: this.#random,
    })
  }

  ask(text: string, after = this.#random.between(1.5, 9)) {
    if (!this.#first) this.writer.time += after * MINUTE
    this.#first = false
    this.writer.prompt(text)
  }

  do(...steps: CodexStep[]) {
    if (this.writer.size > this.#limit) this.writer.compact()
    const thought = steps.find((step) => typeof step === 'object' && 'thinking' in step)
    const usual = Math.round(Math.min(2500, 180 * Math.exp(this.#random.normal())))
    this.writer.call({
      thinking: thought?.thinking ?? usual,
      about: thought?.about,
      text: steps.filter((step) => typeof step === 'string').join('\n\n'),
      uses: steps.filter((step) => typeof step === 'object' && 'name' in step),
    })
  }

  finish(): DemoFile[] {
    const time = this.#started.slice(0, 19).replaceAll(':', '-')
    return [{ path: `codex/rollout-${time}-${this.#thread}.jsonl`, text: this.writer.lines }]
  }
}

/** The tools of Codex. What they return is real. */
export const codexToolsFor = (copy: WorkingCopy) => ({
  shell(command: string, seconds = 1): CodexUse {
    const output = copy.output(command)
    const code = /^Exit code (\d+)\n/.exec(output)?.[1] ?? '0'
    return {
      name: 'exec_command',
      input: JSON.stringify({ cmd: command, workdir: FOLDER, yield_time_ms: 10_000 }),
      output: `Process exited with code ${code}\nOutput:\n${output.replace(/^Exit code \d+\n/, '')}`,
      seconds,
    }
  },

  /** Changes one place in a file. Lines that stay the same are only there to find it. */
  patch(path: string, before: string, after: string): CodexUse {
    copy.replace(path, before, after)
    const [old, now] = [before, after].map((text) => text.replace(/\n$/, '').split('\n'))
    const least = Math.min(old.length, now.length)
    let head = 0
    while (head < least && old[head] === now[head]) head++
    let tail = 0
    while (tail < least - head && old.at(-1 - tail) === now.at(-1 - tail)) tail++
    const lines = [
      ...old.slice(0, head).map((line) => ` ${line}`),
      ...old.slice(head, old.length - tail).map((line) => `-${line}`),
      ...now.slice(head, now.length - tail).map((line) => `+${line}`),
      ...old.slice(old.length - tail).map((line) => ` ${line}`),
    ]
    return {
      name: 'apply_patch',
      custom: true,
      input: `*** Begin Patch\n*** Update File: ${path}\n@@\n${lines.join('\n')}\n*** End Patch`,
      output: `Success. Updated the following files:\nM ${path}`,
      seconds: 0.2,
    }
  },

  add(path: string, text: string): CodexUse {
    copy.write(path, text)
    return {
      name: 'apply_patch',
      custom: true,
      input: `*** Begin Patch\n*** Add File: ${path}\n${text.trimEnd().replace(/^/gm, '+')}\n*** End Patch`,
      output: `Success. Updated the following files:\nA ${path}`,
      seconds: 0.2,
    }
  },
})
