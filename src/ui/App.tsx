import { useEffect, useMemo, useState } from 'react'
import { PRICES_CHECKED } from '../ledger/prices.ts'
import type { Summary } from '../log/read.ts'
import { BrowserLibrary, droppedFiles, logFiles } from './browser.ts'
import { DEMO } from './demo.ts'
import { ServerLibrary, type Library, type Progress } from './library.ts'
import { OpenLogs } from './OpenLogs.tsx'
import { LIST, linkTo, useRoute } from './route.ts'
import { SessionList } from './SessionList.tsx'
import { SessionPage } from './SessionPage.tsx'
import { groupSessions } from './sessions.ts'

/** The local server marks the page it sends. Without one, this is the public demo. */
const startLibrary = (): Library =>
  document.documentElement.hasAttribute('data-server')
    ? new ServerLibrary()
    : new BrowserLibrary('demo', DEMO)

export function App() {
  const [library, setLibrary] = useState(startLibrary)
  const { sessions, progress } = useSessions(library)
  const [dialog, setDialog] = useState<'closed' | 'open' | 'no logs'>('closed')
  const route = useRoute()

  const open = (files: File[]) => {
    const logs = logFiles(files)
    if (!logs.length) return setDialog('no logs')
    library.close()
    setLibrary(new BrowserLibrary('files', logs))
    location.hash = logs.length === 1 ? linkTo(logs[0].path) : `/${LIST}`
    setDialog('closed')
  }

  useEffect(() => {
    if (library.kind === 'server') return
    const over = (event: DragEvent) => event.preventDefault()
    const drop = (event: DragEvent) => {
      event.preventDefault()
      if (event.dataTransfer) void droppedFiles(event.dataTransfer).then(open)
    }
    addEventListener('dragover', over)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('dragover', over)
      removeEventListener('drop', drop)
    }
  })

  // The demo starts with a session, because a list says little to someone who has not seen one.
  const path = route || (library.kind === 'demo' ? DEMO[0].path : LIST)
  useEffect(() => scrollTo(0, 0), [path])
  const session = sessions.find(
    ({ main, agents }) => main.path === path || agents.some((agent) => agent.path === path),
  )

  return (
    <>
      <header>
        <a className="name" href={`#/${library.kind === 'demo' ? '' : LIST}`}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path d="M2 21h20v-5H2z" fill="var(--tools)" />
            <path d="M6 16h16v-4H6z" fill="var(--command)" />
            <path d="M11 12h11V8H11z" fill="var(--thinking)" />
            <path d="M16 8h6V4h-6z" fill="var(--file)" />
            <path d="M2 16h4v-4h5V8h5V4h6" fill="none" stroke="var(--ink)" strokeWidth="2" />
          </svg>
          Overburden
        </a>
        <nav>
          <a href={`#/${LIST}`} aria-current={path === LIST ? 'page' : undefined}>
            All sessions
          </a>
          {library.kind !== 'server' && <button onClick={() => setDialog('open')}>Your own logs</button>}
          <a href="https://github.com/noweieth/overburden">Source code</a>
        </nav>
      </header>
      {library.kind === 'demo' && (
        <p className="notice">
          Made-up sessions, so there is something to look at. Your own logs work the same way, and never leave
          your machine.
        </p>
      )}
      <main>
        {path === LIST ? (
          <SessionList library={library} sessions={sessions} progress={progress} />
        ) : (
          <SessionPage library={library} path={path} session={session} />
        )}
      </main>
      <footer>
        <p>
          Totals of every call come from the logs. The size of a piece is measured when it was the only new
          one, and estimated when several came at once. Costs use the list prices of {PRICES_CHECKED}. A
          subscription pays something else.
        </p>
      </footer>
      {dialog !== 'closed' && (
        <OpenLogs foundNone={dialog === 'no logs'} onFiles={open} onClose={() => setDialog('closed')} />
      )}
    </>
  )
}

/** The sessions of a library, growing while its logs are read. */
function useSessions(library: Library) {
  const [state, setState] = useState<{ summaries: Summary[]; progress: Progress | null }>({
    summaries: [],
    progress: null,
  })
  useEffect(() => {
    const summaries: Summary[] = []
    let progress: Progress | null = null
    let timer = 0
    let current = true
    // Hundreds of logs can be ready within one frame.
    const update = () => {
      timer ||= window.setTimeout(() => {
        timer = 0
        if (current) setState({ summaries: [...summaries], progress })
      }, 80)
    }
    setState({ summaries: [], progress: null })
    library
      .list(
        (summary) => summaries.push(summary),
        (next) => {
          progress = next
          update()
        },
      )
      .catch((error) => console.error(error))
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [library])
  const sessions = useMemo(() => groupSessions(state.summaries), [state.summaries])
  return { sessions, progress: state.progress }
}
