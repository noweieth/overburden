import { useMemo } from 'react'
import { costOf, sizeOf, tokensByKind } from '../ledger/analyze.ts'
import type { Core } from '../ledger/ledger.ts'
import { KINDS, type Kind } from '../ledger/types.ts'
import { clock, count, day, dollars, tokens } from './format.ts'
import { KIND_NAMES } from './kinds.ts'

const ROW = 30
const COLUMN = 38
const GAP = 30

interface Props {
  core: Core
  call: number
  picked: Kind | null
  onPick: (kind: Kind | null) => void
}

/** What one call sent, as a column cut out of the chart. It also explains the colours. */
export function Sample({ core, call, picked, onPick }: Props) {
  // From the top of the column down, like the beds in the chart.
  const rows = useMemo(
    () =>
      KINDS.map((kind, i) => ({ kind, i, ...costOf(core, [kind]) }))
        .filter(({ add, keep }) => add + keep > 0)
        .reverse(),
    [core],
  )
  const amounts = tokensByKind(core, call)
  const total = sizeOf(core, call)
  const { time, cost } = core.calls[call]
  const height = rows.length * ROW

  let bottom = 0
  const segments = rows.map(({ kind, i }, row) => {
    const top = bottom
    bottom += (amounts[i] / total) * height
    return { kind, top, bottom, row: (row + 0.5) * ROW }
  })

  return (
    <section className="sample" aria-label="What this call sent">
      <h2>
        Call {count(call + 1)}
        <small>
          {day(time)}, {clock(time)}
        </small>
      </h2>
      <p>
        {tokens(total)} tokens sent and {tokens(core.calls[call].output)} written for{' '}
        {dollars(cost.read + cost.write + cost.input + cost.output)}
      </p>
      <div className="column">
        <svg width={COLUMN + GAP} height={height} aria-hidden="true">
          {segments.map(({ kind, top, bottom, row }) => (
            <g key={kind} className={picked && picked !== kind ? 'dim' : undefined}>
              <rect width={COLUMN} y={top} height={Math.max(0, bottom - top)} fill={`var(--${kind})`} />
              <path
                d={`M${COLUMN},${(top + bottom) / 2} L${COLUMN + GAP - 14},${row} H${COLUMN + GAP - 4}`}
              />
            </g>
          ))}
          <rect className="edge" x={0.5} y={0.5} width={COLUMN - 1} height={height - 1} />
        </svg>
        <table>
          <thead>
            <tr>
              <th>Pick one to find it in the chart</th>
              <th>This call</th>
              <th>All calls</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ kind, i, add, keep }) => (
              <tr key={kind} className={picked && picked !== kind ? 'dim' : undefined}>
                <td>
                  <button
                    aria-pressed={picked === kind}
                    onClick={() => onPick(picked === kind ? null : kind)}
                  >
                    <i style={{ background: `var(--${kind})` }} />
                    {KIND_NAMES[kind]}
                  </button>
                </td>
                <td>{tokens(amounts[i])}</td>
                <td>{dollars(add + keep)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
