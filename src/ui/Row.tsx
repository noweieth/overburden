import { clock, day, dollars, modelName, percent, plural } from './format.ts'
import { Outline } from './Outline.tsx'
import { linkTo } from './route.ts'
import type { Session } from './sessions.ts'

/** One session in a list. */
export function Row({ session }: { session: Pick<Session, 'main' | 'agents' | 'add' | 'keep'> }) {
  const { main, agents, add, keep } = session
  return (
    <a className="row" href={linkTo(main.path)}>
      <Outline data={main.outline} width={132} height={38} />
      <span className="what">
        <strong>{main.title}</strong>
        <small>
          {[
            `${day(main.started)}, ${clock(main.started)}`,
            main.folder.split(/[\\/]/).pop(),
            modelName(main.models[0]),
            plural(main.calls, 'call'),
            agents.length && plural(agents.length, 'agent'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </span>
      <span className="cost">
        <strong>{dollars(add + keep)}</strong>
        <small>{percent(keep, add + keep)} sent again</small>
      </span>
    </a>
  )
}
