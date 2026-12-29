import { useEffect, useRef, useState } from 'react'
import type { Core } from '../ledger/ledger.ts'
import type { Content } from '../log/text.ts'
import { clock, count, dollars, messageOf, plural } from './format.ts'
import { KIND_NAMES } from './kinds.ts'
import type { Library } from './library.ts'

interface Props {
  library: Library
  path: string
  core: Core
  piece: number
  onClose: () => void
}

/** One piece of the context: its story and its text. */
export function Detail({ library, path, core, piece, onClose }: Props) {
  const { kind, label, place, tokens, exact, from, sent, add, keep } = core.pieces[piece]
  const [content, setContent] = useState<Content | null>(null)
  const [error, setError] = useState('')
  const close = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    setContent(null)
    setError('')
    if (!place) return
    let current = true
    library.content(path, place).then(
      (next) => current && setContent(next),
      (reason) => current && setError(messageOf(reason)),
    )
    return () => {
      current = false
    }
  }, [library, path, place])

  useEffect(() => {
    close.current?.focus({ preventScroll: true })
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [onClose])

  const isEmpty = content && !content.text.trim() && !content.images.length
  return (
    <aside className="detail" aria-label="Piece">
      <button ref={close} className="close" onClick={onClose}>
        Close
      </button>
      <h2>
        <i style={{ background: `var(--${kind})` }} />
        {label || KIND_NAMES[kind]}
      </h2>
      <p>
        {exact ? '' : 'About '}
        {count(tokens)} tokens, added by call {count(from + 1)} at {clock(core.calls[from]?.time ?? 0)} and
        sent {plural(sent, 'time')}. It cost {dollars(add)} to add and {dollars(keep)} to keep.
      </p>
      {content?.images.map((image, i) => (
        <img key={i} src={image} alt="" />
      ))}
      {content?.text.trim() && <pre>{content.text}</pre>}
      {content && content.cut > 0 && <p>{count(content.cut)} more characters are not shown.</p>}
      {(!place || isEmpty) && (
        <p className="nothing">
          {kind === 'thinking'
            ? 'The log only keeps thoughts in encrypted form.'
            : 'The log does not say what this was.'}
        </p>
      )}
      {error && <p className="nothing">This text could not be read. {error}</p>}
    </aside>
  )
}
