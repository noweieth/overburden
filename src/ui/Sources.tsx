import { Fragment, useState } from 'react'
import type { Group } from '../ledger/analyze.ts'
import type { Core } from '../ledger/ledger.ts'
import type { Nano } from '../ledger/types.ts'
import { count, dollars, plural, tokens } from './format.ts'
import { KIND_NAMES, sourceOf } from './kinds.ts'

const FIRST = 12
const PIECES = 6

interface Props {
  core: Core
  groups: Group[]
  total: Nano
  picked: Group | null
  onPick: (group: Group | null) => void
  onOpen: (piece: number) => void
}

/** Where the money went: files, programs, servers and the rest, the costliest first. */
export function Sources({ core, groups, total, picked, onPick, onOpen }: Props) {
  const [all, setAll] = useState(false)
  const costly = groups.filter(({ add, keep }) => add + keep > 0)
  const most = costly[0] ? costly[0].add + costly[0].keep : 1
  return (
    <section className="sources">
      <h2>Where the money went</h2>
      <p>
        Adding a piece is paid once and is the pale part of its bar. Keeping it is paid again with every call.
      </p>
      <table>
        <thead>
          <tr>
            <th>Source</th>
            <th>Pieces</th>
            <th>Tokens</th>
            <th>Adding</th>
            <th>Keeping</th>
            <th colSpan={2}>Total</th>
          </tr>
        </thead>
        <tbody>
          {costly.slice(0, all ? undefined : FIRST).map((group) => {
            const { kind, pieces, add, keep } = group
            const isPicked = group === picked
            const name = sourceOf(group)
            return (
              <Fragment key={`${kind} ${group.source}`}>
                <tr className={isPicked ? 'picked' : undefined}>
                  <td>
                    <button aria-expanded={isPicked} onClick={() => onPick(isPicked ? null : group)}>
                      <i style={{ background: `var(--${kind})` }} />
                      <span>{name}</span>
                      {name !== KIND_NAMES[kind] && <small>{KIND_NAMES[kind]}</small>}
                    </button>
                  </td>
                  <td>{count(pieces.length)}</td>
                  <td>{tokens(group.tokens)}</td>
                  <td>{dollars(add)}</td>
                  <td>{dollars(keep)}</td>
                  <td>
                    <span
                      className="bar"
                      title={`${((100 * (add + keep)) / total).toFixed(1)}% of the session`}
                    >
                      <i style={{ width: `${(add / most) * 100}%`, background: `var(--${kind})` }} />
                      <i style={{ width: `${(keep / most) * 100}%`, background: `var(--${kind})` }} />
                    </span>
                  </td>
                  <td>{dollars(add + keep)}</td>
                </tr>
                {isPicked && (
                  <tr className="pieces">
                    <td colSpan={7}>
                      <ul>
                        {pieces.slice(0, PIECES).map((index) => {
                          const piece = core.pieces[index]
                          return (
                            <li key={index}>
                              <button onClick={() => onOpen(index)}>{piece.label || name}</button>
                              <span>
                                {tokens(piece.tokens)} tokens, sent {plural(piece.sent, 'time')},{' '}
                                {dollars(piece.add + piece.keep)}
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                      {pieces.length > PIECES && (
                        <p>
                          The costliest {PIECES} of {count(pieces.length)}
                        </p>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      {costly.length > FIRST && (
        <button className="more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${count(costly.length)} sources`}
        </button>
      )}
    </section>
  )
}
