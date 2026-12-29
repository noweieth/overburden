import type { Place } from '../ledger/types.ts'
import type { Log, Summary } from '../log/read.ts'
import type { Content } from '../log/text.ts'

export interface Progress {
  files: number
  bytes: number
  /** Files read so far. */
  read: number
  /** Files that could not be read. */
  failed: number
}

/** Where logs come from: the local server, the demo or files that someone opened. */
export interface Library {
  kind: 'server' | 'demo' | 'files'
  list(onSummary: (summary: Summary) => void, onProgress: (progress: Progress) => void): Promise<void>
  log(path: string): Promise<Log>
  content(path: string, place: Place): Promise<Content>
  close(): void
}

export class ServerLibrary implements Library {
  kind = 'server' as const

  async list(onSummary: (summary: Summary) => void, onProgress: (progress: Progress) => void) {
    const response = await ask('/api/logs')
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
    const progress: Progress = { files: 0, bytes: 0, read: 0, failed: 0 }
    let held = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      const lines = (held + value).split('\n')
      held = lines.pop()!
      for (const line of lines) {
        const row = JSON.parse(line)
        // The first line says how much there is, and every other one belongs to a log.
        if (row.files !== undefined) Object.assign(progress, row)
        else {
          progress.read++
          if (row.summary) onSummary(row.summary)
          else progress.failed++
        }
        onProgress({ ...progress })
      }
    }
  }

  log = async (path: string): Promise<Log> => (await ask('/api/log', { path })).json()

  content = async (path: string, place: Place): Promise<Content> =>
    (await ask('/api/content', { path, place: JSON.stringify(place) })).json()

  close() {}
}

async function ask(address: string, values: Record<string, string> = {}): Promise<Response> {
  const response = await fetch(`${address}?${new URLSearchParams(values)}`)
  if (!response.ok) throw new Error(await response.text())
  return response
}
