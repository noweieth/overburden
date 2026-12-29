import { useEffect, useMemo, useState } from 'react'
import { bytes, count, dollars, plural } from './format.ts'
import type { Library, Progress } from './library.ts'
import { Row } from './Row.tsx'
import type { Session } from './sessions.ts'

const FIRST = 40
const MONTH = 30 * 24 * 3600 * 1000

type Order = 'latest' | 'costliest'

interface Props {
  library: Library
  sessions: Session[]
  progress: Progress | null
}

export function SessionList({ library, sessions, progress }: Props) {
  const [search, setSearch] = useState('')
  const [order, setOrder] = useState<Order>('latest')
  const [shown, setShown] = useState(FIRST)
  useEffect(() => {
    document.title = 'Overburden: what is your coding agent carrying?'
  }, [])

  const found = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    return sessions
      .filter(({ main }) => {
        const text = `${main.title} ${main.folder} ${main.models.join(' ')} ${main.source}`.toLowerCase()
        return words.every((word) => text.includes(word))
      })
      .sort((a, b) => (order === 'latest' ? b.ended - a.ended : b.add + b.keep - a.add - a.keep))
  }, [sessions, search, order])

  const isReading = !progress || progress.read < progress.files
  const recent =
    library.kind === 'server' ? sessions.filter(({ ended }) => ended > Date.now() - MONTH) : sessions
  const add = recent.reduce((sum, each) => sum + each.add, 0)
  const keep = recent.reduce((sum, each) => sum + each.keep, 0)

  return (
    <>
      <h1>
        {add + keep > 0 ? (
          <>
            {library.kind === 'server' ? 'In the last 30 days, ' : 'Together, '}
            <strong>{dollars(keep)}</strong> of {dollars(add + keep)} paid for sending the same content again.
          </>
        ) : isReading ? (
          'Reading your logs…'
        ) : (
          'No sessions found.'
        )}
      </h1>
      {progress && progress.files === 0 && (
        <p className="lead">
          Claude Code keeps its logs in <code>~/.claude/projects</code> and Codex in{' '}
          <code>~/.codex/sessions</code>. If yours are elsewhere, name the folder when you start Overburden.
        </p>
      )}
      <div className="tools">
        <input
          type="search"
          placeholder="Search titles, folders and models"
          aria-label="Search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setShown(FIRST)
          }}
        />
        <div className="switch" role="group" aria-label="Order">
          {(['latest', 'costliest'] as const).map((each) => (
            <button key={each} aria-pressed={order === each} onClick={() => setOrder(each)}>
              {each === 'latest' ? 'Latest' : 'Costliest'}
            </button>
          ))}
        </div>
        <p role="status">
          {progress && isReading
            ? `${count(progress.read)} of ${count(progress.files)} logs read, ${bytes(progress.bytes)} in all`
            : plural(found.length, 'session')}
          {progress && progress.failed > 0 && `, ${plural(progress.failed, 'log')} could not be read`}
        </p>
      </div>
      <div className="rows">
        {found.slice(0, shown).map((session) => (
          <Row key={session.main.path} session={session} />
        ))}
      </div>
      {found.length > shown && (
        <button className="more" onClick={() => setShown(shown + 100)}>
          Show more
        </button>
      )}
    </>
  )
}
