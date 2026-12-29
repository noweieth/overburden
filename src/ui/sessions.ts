import type { Nano } from '../ledger/types.ts'
import type { Summary } from '../log/read.ts'

/** A session with the agents it started. */
export interface Session {
  main: Summary
  agents: Summary[]
  /** Cost with its agents. */
  add: Nano
  keep: Nano
  /** Latest call. */
  ended: number
}

/** Puts logs together that belong to the same session. */
export function groupSessions(summaries: Iterable<Summary>): Session[] {
  // Some sessions are stored twice, in the folders of two projects. The longer one is complete.
  const unique = new Map<string, Summary>()
  for (const summary of summaries) {
    if (!summary.calls) continue
    const key = `${summary.source} ${summary.session} ${summary.agent}`
    const known = unique.get(key)
    if (!known || known.calls < summary.calls) unique.set(key, summary)
  }

  const groups = new Map<string, Summary[]>()
  for (const summary of unique.values()) {
    const key = `${summary.source} ${summary.session}`
    const group = groups.get(key)
    if (group) group.push(summary)
    else groups.set(key, [summary])
  }
  return [...groups.values()].map((logs) => {
    // The session's own log comes first. If it is gone, the earliest agent stands in for it.
    const [main, ...agents] = logs.sort(
      (a, b) => Number(a.agent !== null) - Number(b.agent !== null) || a.started - b.started,
    )
    const sum = (key: 'add' | 'keep') => logs.reduce((total, log) => total + log[key], 0)
    return {
      main,
      agents,
      add: sum('add'),
      keep: sum('keep'),
      ended: Math.max(...logs.map((log) => log.ended)),
    }
  })
}
