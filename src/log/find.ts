/** Which log a file is, judging by its name. */
export interface Identity {
  source: 'claude' | 'codex'
  /** The session, or `null` if the name does not say. */
  session: string | null
  /** The agent whose log this is, if it is not the session's own. */
  agent: string | null
}

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const CLAUDE = new RegExp(`(?:^|/)(${ID})\\.jsonl$`)
const CLAUDE_AGENT = new RegExp(`(?:^|/)(${ID})/subagents/(?:.+/)?agent-([\\w-]+)\\.jsonl$`)
const CODEX = new RegExp(`(?:^|/)rollout-.*(${ID})\\.jsonl(?:\\.zst)?$`)

/** `null` for files that are not logs. Paths use forward slashes. */
export function identify(path: string): Identity | null {
  const agent = CLAUDE_AGENT.exec(path)
  if (agent) return { source: 'claude', session: agent[1], agent: agent[2] }
  const codex = CODEX.exec(path)
  if (codex) return { source: 'codex', session: codex[1], agent: null }
  const claude = CLAUDE.exec(path)
  if (claude) return { source: 'claude', session: claude[1], agent: null }
  return null
}

/** Claude Code describes an agent in a small file next to its log. */
export const companionOf = (path: string) => path.replace(/\.jsonl$/, '.meta.json')
