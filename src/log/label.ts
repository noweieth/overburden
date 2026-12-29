import type { Kind } from '../ledger/types.ts'

/** What to call a tool call and its result. */
export interface Description {
  /** The kind of the result. */
  kind: Kind
  label: string
  /** What calls have in common that should be counted together: a file, a program, a server. */
  source: string
}

/** One line of at most `length` characters, cut between two words if there is a gap near the end. */
export function oneLine(text: string, length = 90): string {
  const line = text
    .slice(0, length * 8)
    .replace(/\s+/g, ' ')
    .trim()
  if (line.length <= length) return line
  const gap = line.lastIndexOf(' ', length - 1)
  return line.slice(0, gap > length * 0.7 ? gap : length - 1).replace(/[\s,;:.–-]+$/, '') + '…'
}

/** The last two parts of a path, which is enough to recognise a file. */
export function shortPath(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).slice(-2).join('/') || path
}

/** Tools by what their result is. Servers offer some of them under the same names. */
const COMMANDS = /^(bash|bash_?output|shell|powershell|monitor|run_command|execute_command)$/i
const FILES = /^(read|edit|multi_?edit|write|notebook_?edit|(read|edit|write)_file)$/i
const SEARCHES = /^(grep|glob)$/i
const AGENTS = /^(task|agent|subagent)$/i

export function describeCall(tool: string, input: unknown): Description {
  const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const text = (key: string) => (typeof args[key] === 'string' ? (args[key] as string) : '')
  const [, server, name] = /^mcp__(.+?)__(.+)$/.exec(tool) ?? [, '', tool]

  const detail =
    text('description') ||
    text('command') ||
    text('pattern') ||
    text('query') ||
    text('url').replace(/^https?:\/\//, '') ||
    text('skill') ||
    text('prompt')
  if (COMMANDS.test(name)) {
    const command = text('command')
    const source = command ? programOf(command) : 'Background commands'
    return { kind: 'command', label: oneLine(detail) || source, source }
  }
  const path = text('file_path') || text('notebook_path') || (FILES.test(name) ? text('path') : '')
  if (path) {
    const first = Number(args.offset ?? 1)
    const range = args.limit ? `, lines ${first} to ${first + Number(args.limit) - 1}` : ''
    return { kind: 'file', label: shortPath(path) + range, source: shortPath(path) }
  }
  if (SEARCHES.test(name)) return { kind: 'file', label: oneLine(detail) || 'Search', source: 'Searches' }
  if (AGENTS.test(name)) return { kind: 'other', label: oneLine(detail) || 'Agent', source: 'Agents' }
  if (server) {
    const source = serverName(server)
    return { kind: 'other', label: `${source}: ${name.replace(/_/g, ' ')}`, source }
  }
  const source = spaced(name)
  return { kind: 'other', label: oneLine(detail) || source, source }
}

/** Some servers have a random id instead of a name. */
export const serverName = (name: string) =>
  /^[\da-f-]{36}$/.test(name) ? `Server ${name.slice(0, 8)}` : name.replace(/_/g, ' ')

/** "WebSearch" becomes "Web search". */
const spaced = (name: string) =>
  name.replace(/([a-z])([A-Z])/g, (_, end: string, start: string) => `${end} ${start.toLowerCase()}`)

/** The second word of these says more than the first. */
const WITH_SUBCOMMANDS = new Set(
  'npm pnpm yarn bun npx bunx deno git gh cargo go docker kubectl uv poetry pip make dotnet terraform swift flutter dart mvn gradle brew xcrun adb'.split(
    ' ',
  ),
)
/** These only prepare for the command that follows. */
const PREPARATIONS = new Set([
  ...'cd export set source . mkdir sleep echo printf true test [ rm date'.split(' '),
  'git add',
])
/** These run the command that follows. */
const WRAPPERS = new Set('sudo time env timeout gtimeout nohup command exec nice xargs'.split(' '))

/** The program that a shell command is about: "npm test" for `cd app && CI=1 npm test | tail`. */
export function programOf(command: string): string {
  const bare = command
    .slice(0, 4000)
    .replace(/^\s*#.*$/gm, '')
    // Texts in quotes can hold anything, such as another command.
    .replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""')
  let fallback = ''
  for (const part of bare.split(/&&|\|\||[;|\n]/)) {
    const words = part
      .trim()
      .replace(/^[({]\s*/, '')
      .split(/\s+/)
    while (words[0] && (/^\w+=/.test(words[0]) || WRAPPERS.has(words[0]) || /^(-|\d+[smh]?$)/.test(words[0])))
      words.shift()
    const name = words[0]?.split('/').pop()
    if (!name || !/^[a-z_][\w.+-]*$/i.test(name)) continue
    if (/^(for|while|if|until|case)$/.test(name)) return 'Shell scripts'
    // The word after -C or --prefix is a folder.
    const next = words.find(
      (word, i) => i > 0 && !word.startsWith('-') && !/^(-[cC]|--prefix)$/.test(words[i - 1]),
    )
    let program = name
    if (WITH_SUBCOMMANDS.has(name) && next && /^[a-z][\w:-]*$/i.test(next)) {
      const script = next === 'run' && words[words.indexOf(next) + 1]
      program = script ? `${name} run ${script}` : `${name} ${next}`
    }
    if (!PREPARATIONS.has(program)) return program
    fallback ||= program
  }
  return fallback || 'Shell scripts'
}

const NOTES: Record<string, string> = {
  instructions: 'Project instructions',
  skill_listing: 'List of skills',
  invoked_skills: 'Skills in use',
  agent_listing_delta: 'List of agents',
  deferred_tools_delta: 'List of tools that can be loaded',
  mcp_instructions_delta: 'Instructions from MCP servers',
  environment: 'Environment',
  session_context: 'Session details',
  edited_text_file: 'Files that changed on disk',
  compact_file_reference: 'Files seen before compaction',
  file: 'Attached files',
  hook_additional_context: 'Added by hooks',
  total_tokens_reminder: 'Token count reminders',
  task_status: 'Background task updates',
}

/** Names the text that Claude Code adds by itself. */
export function describeNote(type: string): string {
  const words = type.replace(/_/g, ' ')
  return NOTES[type] ?? words[0].toUpperCase() + words.slice(1)
}

/** The same, for text that is only known by how it starts. */
const STARTS: [RegExp, string][] = [
  [/^(The following skills were invoked|Base directory for this skill)/, NOTES.invoked_skills],
  [/^The following skills are/, NOTES.skill_listing],
  [/^(\[SYSTEM NOTIFICATION|Background (agent|shell|task))/, NOTES.task_status],
  [/^(Note: |Called the Read tool)/, NOTES.edited_text_file],
  [/^(The following (deferred )?tools|\d+ deferred tools|Tool loaded)/, NOTES.deferred_tools_delta],
  [/^(Another Claude session|The session ")/, 'Messages from other sessions'],
  [/^# (Environment|Session)/, NOTES.environment],
  [/^<total_tokens>/, NOTES.total_tokens_reminder],
  [/^Available agent types/, NOTES.agent_listing_delta],
  [/^# MCP Server Instructions/, NOTES.mcp_instructions_delta],
]
const OTHER = 'Other reminders'

export interface Reminder {
  from: number
  to: number
  label: string
  source: string
}

/** Finds the reminders in a text. Several can follow each other without anything to mark where one ends. */
export function findReminders(text: string): Reminder[] {
  const found: Reminder[] = []
  // They start a paragraph, after tags that may be around them.
  for (const { index, 0: gap } of text.matchAll(/(?:^|\n\n)\s*(?:<\/?system-reminder>\s*)*/g)) {
    const from = index + (gap.startsWith('\n\n') ? 2 : 0)
    const start = text.slice(index + gap.length, index + gap.length + 300)
    const source = STARTS.find(([pattern]) => pattern.test(start))?.[1]
    if (!start.trim() || (found.length && !source)) continue
    if (found.length) found[found.length - 1].to = from
    const label = source && source !== NOTES.edited_text_file ? source : oneLine(start, 60)
    found.push({ from, to: text.length, label, source: source ?? OTHER })
  }
  return found
}
