import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { pieceAt, sizeOf } from '../ledger/analyze.ts'
import type { Core } from '../ledger/ledger.ts'
import { clock, count, day, dollars, duration, plural, tokens } from './format.ts'
import { KIND_NAMES, sourceOf } from './kinds.ts'
import { clamp, drawPicked, drawSection, Frame, neighbour, outlineBed, type View } from './section.ts'
import type { Theme } from './theme.ts'

interface Props {
  core: Core
  theme: Theme
  /** The call that the core sample shows. */
  call: number
  onCall: (call: number | null) => void
  /** Pieces to stand out, or `null` for all. */
  picked: ((piece: number) => boolean) | null
  opened: number | null
  onOpen: (piece: number) => void
}

interface Pointer {
  x: number
  y: number
  call: number
  /** -1 above the surface. */
  piece: number
}

/** As far as one can zoom in, in calls. */
const FEWEST = 8
/** A pointer that moved less than this many pixels has clicked. */
const STILL = 8

/** The context over the whole session: calls from left to right, tokens upwards. */
export function Section({ core, theme, call, onCall, picked, opened, onOpen }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const beds = useRef<HTMLCanvasElement>(null)
  const marks = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [fontReady, setFontReady] = useState(false)
  const whole = useMemo(() => ({ from: 0, to: core.calls.length }), [core])
  const [view, setView] = useGlide(whole)
  const [pointer, setPointer] = useState<Pointer | null>(null)
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null)
  /** Where the pointer went down, until it has moved. */
  const still = useRef<{ x: number; y: number } | null>(null)
  /** Fingers on the chart, and the place in the session that each was put on. */
  const fingers = useRef(new Map<number, { x: number; place: number }>())
  const frame = useMemo(() => new Frame(core, view, size.width, size.height), [core, view, size])

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ width, height })
    })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    void document.fonts.load('semi-condensed 500 12px "Archivo Variable"').then(() => setFontReady(true))
  }, [])

  useLayoutEffect(() => {
    if (size.width) drawSection(prepare(beds.current!, size), core, frame, theme)
  }, [core, frame, size, theme, fontReady])

  useLayoutEffect(() => {
    if (!size.width) return
    const context = prepare(marks.current!, size)
    if (picked) drawPicked(context, core, frame, theme, picked)
    if (opened !== null) outlineBed(context, core, frame, theme, opened)
    if (pointer && pointer.piece >= 0) outlineBed(context, core, frame, theme, pointer.piece)
    const x = Math.round((frame.x(call) + frame.x(call + 1)) / 2) + 0.5
    if (x >= frame.left && x <= frame.right) {
      const y = frame.y(sizeOf(core, call))
      context.strokeStyle = theme.ink
      context.lineWidth = 1
      context.beginPath()
      context.moveTo(x, y)
      context.lineTo(x, frame.base)
      context.stroke()
      context.fillStyle = theme.ink
      context.beginPath()
      context.arc(x, y, 3.5, 0, 7)
      context.fill()
    }
    if (drag) {
      context.fillStyle = theme.ink
      context.globalAlpha = 0.16
      context.fillRect(Math.min(drag.from, drag.to), 0, Math.abs(drag.to - drag.from), frame.base)
      context.globalAlpha = 1
    }
  }, [core, frame, size, theme, call, picked, opened, pointer, drag])

  /** Shows `width` calls, or as many as there can be, with `place` at `x`. */
  const zoom = (wanted: number, place: number, x: number) => {
    const width = clamp(wanted, Math.min(FEWEST, whole.to), whole.to)
    const from = clamp(place - ((x - frame.left) / (frame.right - frame.left)) * width, 0, whole.to - width)
    setView({ from, to: from + width }, false)
  }

  // React's own handler can't stop the page from zooming.
  useEffect(() => {
    const element = box.current!
    const wheel = (event: WheelEvent) => {
      const width = view.to - view.from
      const x = event.clientX - element.getBoundingClientRect().left
      const place = frame.placeOf(x)
      // Pinching a trackpad arrives as a wheel event with Ctrl.
      if (event.ctrlKey) zoom(width * Math.exp(event.deltaY * 0.01), place, x)
      else if (Math.abs(event.deltaX) > Math.abs(event.deltaY) && width < whole.to)
        zoom(width, place, x - event.deltaX)
      else return
      event.preventDefault()
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  })

  const locate = (event: PointerEvent): Pointer => {
    const { left, top } = box.current!.getBoundingClientRect()
    const x = event.clientX - left
    const y = event.clientY - top
    const at = frame.callAt(x)
    return { x, y, call: at, piece: y < frame.base ? pieceAt(core, at, frame.tokensAt(y)) : -1 }
  }
  const press = (event: PointerEvent) => {
    const next = locate(event)
    still.current = next
    if (event.pointerType === 'mouse') {
      const x = Math.max(frame.left, next.x)
      setDrag({ from: x, to: x })
      return
    }
    fingers.current.set(event.pointerId, { x: next.x, place: frame.placeOf(next.x) })
    move(event)
  }
  const move = (event: PointerEvent) => {
    const next = locate(event)
    const start = still.current
    if (start && Math.hypot(next.x - start.x, next.y - start.y) > STILL) still.current = null
    const finger = fingers.current.get(event.pointerId)
    if (finger) finger.x = next.x
    if (fingers.current.size === 2) {
      // Keeps under each finger what it was put on.
      const [a, b] = [...fingers.current.values()].sort((one, other) => one.place - other.place)
      zoom(((b.place - a.place) / Math.max(1, b.x - a.x)) * (frame.right - frame.left), a.place, a.x)
      still.current = null
      setPointer(null)
      return
    }
    setPointer(next)
    onCall(next.call)
    if (event.buttons === 1 && event.pointerType === 'mouse')
      setDrag((now) => now && { from: now.from, to: clamp(next.x, frame.left, frame.right) })
  }
  const release = (event: PointerEvent) => {
    setDrag(null)
    if (still.current) {
      const { piece } = locate(event)
      if (piece >= 0) onOpen(piece)
    } else if (drag) {
      const from = frame.callAt(Math.min(drag.from, drag.to))
      const to = frame.callAt(Math.max(drag.from, drag.to)) + 1
      const width = Math.max(to - from, Math.min(FEWEST, whole.to))
      const start = clamp((from + to - width) / 2, 0, whole.to - width)
      setView({ from: start, to: start + width })
    }
  }
  const leave = () => {
    setPointer(null)
    setDrag(null)
    onCall(null)
  }

  const walk = (event: React.KeyboardEvent) => {
    const last = whole.to - 1
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      PageUp: 20,
      PageDown: -20,
      Home: -last,
      End: last,
    }
    if (event.key in steps) {
      onCall(clamp(call + steps[event.key], 0, last))
      setPointer(null)
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const piece = neighbour(core, call, pointer?.piece ?? -1, event.key === 'ArrowUp' ? 1 : -1)
      setPointer({ x: frame.x(call), y: frame.top, call, piece })
    } else if (event.key === 'Enter' && pointer && pointer.piece >= 0) onOpen(pointer.piece)
    else if (event.key === 'Escape') leave()
    else return
    event.preventDefault()
  }

  const isWhole = view.from === 0 && view.to === whole.to
  const { time } = core.calls[call]
  return (
    <div className="section">
      <div
        className="canvas"
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label="Call"
        aria-valuemin={1}
        aria-valuemax={whole.to}
        aria-valuenow={call + 1}
        aria-valuetext={`Call ${call + 1}, ${clock(time)}, ${tokens(sizeOf(core, call))} tokens`}
        onPointerMove={move}
        onPointerDown={press}
        onPointerUp={release}
        onPointerLeave={({ pointerId }) => {
          // What a finger pointed at stays when it is lifted.
          if (!fingers.current.delete(pointerId)) leave()
        }}
        onKeyDown={walk}
      >
        <canvas ref={beds} className="beds" />
        <canvas ref={marks} />
        {pointer && !drag && <Tip core={core} frame={frame} pointer={pointer} />}
      </div>
      {!isWhole && (
        <button className="whole" onClick={() => setView(whole)}>
          Show all {count(whole.to)} calls
        </button>
      )}
    </div>
  )
}

function Tip({ core, frame, pointer }: { core: Core; frame: Frame; pointer: Pointer }) {
  const { x, y, call, piece } = pointer
  const toLeft = x > frame.width / 2
  const beside = (toLeft ? frame.width - x : x) + 16
  return (
    <div
      className="tip"
      style={{
        [toLeft ? 'right' : 'left']: beside,
        top: Math.max(4, Math.min(y - 20, frame.height - 130)),
        maxWidth: Math.min(320, frame.width - beside),
      }}
    >
      {piece >= 0 ? (
        <PieceTip core={core} piece={piece} />
      ) : y > frame.base ? (
        <PromptTip core={core} call={call} />
      ) : (
        <CallTip core={core} call={call} />
      )}
    </div>
  )
}

function PieceTip({ core, piece }: { core: Core; piece: number }) {
  const { kind, label, sent, add, keep, tokens: size, exact, source } = core.pieces[piece]
  const name = label || KIND_NAMES[kind]
  const origin =
    source && source !== name ? `${KIND_NAMES[kind]}, ${sourceOf({ kind, source })}` : KIND_NAMES[kind]
  return (
    <>
      <strong>{name}</strong>
      {origin !== name && <span>{origin}</span>}
      <span>
        {exact ? '' : 'about '}
        {tokens(size)} tokens, sent {plural(sent, 'time')}
      </span>
      <span>
        {dollars(add)} to add, {dollars(keep)} to keep
      </span>
    </>
  )
}

const REASONS: Record<string, string> = {
  expired: 'The cache had expired.',
  compacted: 'The context was compacted.',
  model_changed: 'The model was changed.',
  tools_changed: 'The set of tools changed.',
  system_changed: 'The system prompt changed.',
  messages_changed: 'Earlier messages changed.',
}

function CallTip({ core, call }: { core: Core; call: number }) {
  const { calls } = core
  const { time, cost, resent } = calls[call]
  const pause = call ? time - calls[call - 1].time : 0
  return (
    <>
      <strong>
        Call {count(call + 1)}, {day(time)} {clock(time)}
      </strong>
      <span>
        {tokens(sizeOf(core, call))} tokens sent, {dollars(cost.read + cost.write + cost.input + cost.output)}
      </span>
      {pause > 15 * 60_000 && <span>{duration(pause)} after the call before</span>}
      {resent && (
        <span>
          {REASONS[resent.reason] ?? 'The cache missed.'} Sending {tokens(resent.tokens)} tokens in full again
          cost {dollars(resent.extra)} more.
        </span>
      )}
    </>
  )
}

function PromptTip({ core, call }: { core: Core; call: number }) {
  let start = call
  while (start > 0 && core.calls[start].prompt === undefined) start--
  const { prompt, time } = core.calls[start]
  return prompt === undefined ? (
    <span>These calls belong to an earlier message.</span>
  ) : (
    <>
      <strong>{prompt}</strong>
      <span>Your message, {clock(time)}</span>
    </>
  )
}

/** Sets a canvas up for sharp drawing in CSS pixels. */
function prepare(canvas: HTMLCanvasElement, { width, height }: { width: number; height: number }) {
  const scale = devicePixelRatio
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')!
  context.scale(scale, scale)
  return context
}

/** A view that glides to where it is sent. */
function useGlide(whole: View): [View, (next: View, glide?: boolean) => void] {
  const [view, setView] = useState(whole)
  const state = useRef({ view: whole, animation: 0 })
  const send = useMemo(() => {
    const show = (next: View) => {
      state.current.view = next
      setView(next)
    }
    return (next: View, glide = true) => {
      cancelAnimationFrame(state.current.animation)
      if (!glide || matchMedia('(prefers-reduced-motion: reduce)').matches) return show(next)
      const { from, to } = state.current.view
      const started = performance.now()
      const step = (now: number) => {
        const part = Math.min(1, Math.max(0, (now - started) / 320))
        const eased = 1 - (1 - part) ** 3
        show(part < 1 ? { from: from + (next.from - from) * eased, to: to + (next.to - to) * eased } : next)
        if (part < 1) state.current.animation = requestAnimationFrame(step)
      }
      state.current.animation = requestAnimationFrame(step)
    }
  }, [])
  return [view, send]
}
