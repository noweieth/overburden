import { useCallback, useEffect, useMemo, useState } from 'react'
import { costOf, groupPieces, sizeOf, type Group } from '../ledger/analyze.ts'
import type { Core } from '../ledger/ledger.ts'
import type { Kind } from '../ledger/types.ts'
import type { Log } from '../log/read.ts'
import { Detail } from './Detail.tsx'
import { clock, day, dollars, messageOf, modelName, plural, tokens } from './format.ts'
import { SETUP } from './kinds.ts'
import type { Library } from './library.ts'
import { Row } from './Row.tsx'
import { linkTo } from './route.ts'
import { Sample } from './Sample.tsx'
import { Section } from './Section.tsx'
import type { Session } from './sessions.ts'
import { Sources } from './Sources.tsx'
import { useTheme } from './theme.ts'

interface Props {
  library: Library
  path: string
  /** The session this log belongs to, once the list has been read that far. */
  session: Session | undefined
}

export function SessionPage({ library, path, session }: Props) {
  const [log, setLog] = useState<Log | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    setLog(null)
    setError('')
    library.log(path).then(
      (next) => current && setLog(next),
      (reason) => current && setError(messageOf(reason)),
    )
    return () => {
      current = false
    }
  }, [library, path])

  useEffect(() => {
    if (log) document.title = `${log.about.title}: Overburden`
  }, [log])

  if (error) return <p className="message">This log could not be read. {error}</p>
  if (!log) return <p className="message">Reading the log…</p>
  if (!log.core.calls.length) return <p className="message">No calls to a model are in this log.</p>
  return <Loaded key={path} library={library} path={path} log={log} session={session} />
}

function Loaded({ library, path, log, session }: Props & { log: Log }) {
  const { about, core } = log
  const theme = useTheme()
  const fullest = useMemo(
    () => core.calls.reduce((best, _, call) => (sizeOf(core, call) > sizeOf(core, best) ? call : best), 0),
    [core],
  )
  const [pointed, setPointed] = useState<number | null>(null)
  const [kind, setKind] = useState<Kind | null>(null)
  const [group, setGroup] = useState<Group | null>(null)
  const [opened, setOpened] = useState<number | null>(null)
  const groups = useMemo(() => groupPieces(core), [core])
  const { add, keep } = useMemo(() => costOf(core), [core])
  const call = pointed ?? fullest

  const picked = useMemo(() => {
    if (group) {
      const pieces = new Set(group.pieces)
      return (piece: number) => pieces.has(piece)
    }
    return kind && ((piece: number) => core.pieces[piece].kind === kind)
  }, [core, kind, group])
  const close = useCallback(() => setOpened(null), [])

  const models = [...new Set(core.calls.map((each) => modelName(each.model)))]
  const { time: started } = core.calls[0]
  const { time: ended } = core.calls.at(-1)!
  const isAgent = about.agent !== null
  // An agent can stand in for a session whose own log is missing, or not read yet. It started nothing.
  const parent = isAgent && session?.main.agent === null ? session.main : null
  const agents = !isAgent && session ? session.agents : []

  return (
    <>
      <div className="title">
        <p>
          {parent && (
            <>
              <a href={linkTo(parent.path)}>{parent.title}</a> started this agent:{' '}
            </>
          )}
          <strong>{about.title}</strong>
        </p>
        <p className="meta">
          {[
            about.source === 'claude' ? 'Claude Code' : 'Codex',
            models.join(', '),
            about.folder.split(/[\\/]/).pop(),
            day(started) === day(ended)
              ? `${day(started)}, ${clock(started)} to ${clock(ended)}`
              : `${day(started)} to ${day(ended)}`,
            plural(core.calls.length, 'call'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      <h1>
        {add + keep > 0 ? (
          <>
            <strong>{dollars(keep)}</strong> of {dollars(add + keep)} paid for sending the same content again.
          </>
        ) : (
          <>
            {tokens(core.calls.reduce((sum, _, i) => sum + sizeOf(core, i), 0))} tokens were sent to the
            model.
          </>
        )}
      </h1>
      <p className="lead">
        Every call sends the whole context to the model. Each layer is one piece of it: as thick as it has
        tokens, and as long as it stayed.
      </p>

      <div className="chart">
        <Section
          core={core}
          theme={theme}
          call={call}
          onCall={setPointed}
          picked={picked}
          opened={opened}
          onOpen={setOpened}
        />
        <Sample
          core={core}
          call={call}
          picked={kind}
          onPick={(next) => {
            setKind(next)
            setGroup(null)
          }}
        />
      </div>

      <Facts core={core} />
      <Sources
        core={core}
        groups={groups}
        total={add + keep}
        picked={group}
        onPick={(next) => {
          setGroup(next)
          setKind(null)
        }}
        onOpen={setOpened}
      />

      {agents.length > 0 && (
        <section className="agents">
          <h2>
            {plural(agents.length, 'agent')} worked for this session, for{' '}
            {dollars(agents.reduce((sum, agent) => sum + agent.add + agent.keep, 0))} more
          </h2>
          {[...agents]
            .sort((a, b) => b.add + b.keep - a.add - a.keep)
            .map((agent) => (
              <Row key={agent.path} session={{ main: agent, agents: [], add: agent.add, keep: agent.keep }} />
            ))}
        </section>
      )}
      {opened !== null && <Detail library={library} path={path} core={core} piece={opened} onClose={close} />}
    </>
  )
}

/** Costs that can be avoided, or that surprise. */
function Facts({ core }: { core: Core }) {
  const { pieces, calls } = core
  const expired = calls.filter(({ resent }) => resent?.reason === 'expired')
  const extra = expired.reduce((sum, { resent }) => sum + resent!.extra, 0)
  const setup = costOf(core, SETUP)
  const own = costOf(core, ['prompt'])
  const typed = pieces.reduce((sum, piece) => sum + (piece.kind === 'prompt' ? piece.tokens : 0), 0)
  const sent = calls.reduce((sum, _, call) => sum + sizeOf(core, call), 0)
  return (
    <dl className="facts">
      {expired.length > 0 && (
        <div>
          <dt>{dollars(extra)}</dt>
          <dd>
            extra after {plural(expired.length, 'break')} that let the cache expire, when everything had to be
            sent at full price again
          </dd>
        </div>
      )}
      {setup.add + setup.keep > 0 && (
        <div>
          <dt>{dollars(setup.add + setup.keep)}</dt>
          <dd>for tool definitions, the system prompt, instructions and reminders</dd>
        </div>
      )}
      {typed > 0 && (
        <div>
          <dt>{dollars(own.add + own.keep)}</dt>
          <dd>
            for your own messages: {tokens(typed)} tokens, while {tokens(sent)} were sent in total
          </dd>
        </div>
      )}
      {core.unpriced.length > 0 && (
        <div>
          <dt>$0</dt>
          <dd>counted for {core.unpriced.join(', ')}, because its price is not known</dd>
        </div>
      )}
    </dl>
  )
}
