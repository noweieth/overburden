import { eraOf, sizeOf } from '../ledger/analyze.ts'
import type { Core } from '../ledger/ledger.ts'
import { clock, day, dollars, duration, tokens } from './format.ts'
import { KIND_NAMES } from './kinds.ts'
import type { Theme } from './theme.ts'

const FONT = '"Archivo Variable", sans-serif'
const LABEL_FONT = `semi-condensed 500 12px ${FONT}`

export const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value))

/** The calls in view. `to` is not included. */
export interface View {
  from: number
  to: number
}

/** Turns calls and tokens into places on the canvas, and back. */
export class Frame {
  readonly left = 46
  readonly top = 30
  readonly right: number
  readonly base: number
  readonly peak: number
  readonly width: number
  readonly height: number
  readonly view: View

  constructor(core: Core, view: View, width: number, height: number) {
    this.width = width
    this.height = height
    this.right = width
    this.base = height - 44
    this.view = view
    let peak = 1
    const last = Math.min(core.calls.length, Math.ceil(view.to))
    for (let call = Math.floor(view.from); call < last; call++) peak = Math.max(peak, sizeOf(core, call))
    this.peak = peak
  }

  x(call: number): number {
    const { from, to } = this.view
    return this.left + ((call - from) / (to - from)) * (this.right - this.left)
  }

  y(size: number): number {
    return this.base - (size / this.peak) * (this.base - this.top)
  }

  /** The other way round from `x`, between two calls as well. */
  placeOf(x: number): number {
    const { from, to } = this.view
    return from + ((x - this.left) / (this.right - this.left)) * (to - from)
  }

  callAt(x: number): number {
    const { from, to } = this.view
    return clamp(Math.floor(this.placeOf(x)), Math.ceil(from), Math.ceil(to) - 1)
  }

  tokensAt(y: number): number {
    return ((this.base - y) / (this.base - this.top)) * this.peak
  }
}

type Bed = (piece: number, left: number, right: number, top: number, bottom: number) => void

/** Goes through all beds in view, in every run of calls from the top down. */
function eachBed(core: Core, frame: Frame, visit: Bed) {
  const { from, to } = frame.view
  for (const era of core.eras) {
    if (era.to + 1 <= from || era.from >= to) continue
    const right = Math.min(frame.right, frame.x(era.to + 1))
    let top = era.tokens.reduce((sum, each) => sum + each, 0)
    for (let i = era.pieces.length - 1; i >= 0; i--) {
      const bottom = top - era.tokens[i]
      if (era.born[i] < to)
        visit(era.pieces[i], Math.max(frame.left, frame.x(era.born[i])), right, frame.y(top), frame.y(bottom))
      top = bottom
    }
  }
}

export function drawSection(context: CanvasRenderingContext2D, core: Core, frame: Frame, theme: Theme) {
  context.clearRect(0, 0, frame.width, frame.height)
  drawScale(context, frame, theme)

  const named: Parameters<Bed>[] = []
  eachBed(core, frame, (piece, left, right, top, bottom) => {
    context.fillStyle = theme.beds[core.pieces[piece].kind]
    // One pixel too low, so that no gap shows. The next bed covers it.
    context.fillRect(left, top, right - left, Math.min(frame.base, bottom + 1) - top)
    if (bottom - top > 14 && right - left > 50) named.push([piece, left, right, top, bottom])
  })
  context.strokeStyle = theme.seam
  context.lineWidth = 0.75
  context.beginPath()
  eachBed(core, frame, (_, left, right, top, bottom) => {
    if (bottom - top < 5) return
    context.moveTo(left, top)
    context.lineTo(right, top)
  })
  context.stroke()

  context.font = LABEL_FONT
  context.textBaseline = 'middle'
  for (const [piece, left, right, top, bottom] of named) {
    const { kind, label } = core.pieces[piece]
    context.fillStyle = theme.names[kind]
    const name = label === 'Thinking' || !label ? KIND_NAMES[kind] : label
    context.fillText(fit(context, name, right - left - 14), left + 7, (top + bottom) / 2 + 0.5)
  }

  drawSurface(context, core, frame, theme)
  drawEvents(context, core, frame, theme)
  drawPrompts(context, core, frame, theme)
}

/** Dims everything except the picked pieces. */
export function drawPicked(
  context: CanvasRenderingContext2D,
  core: Core,
  frame: Frame,
  theme: Theme,
  isPicked: (piece: number) => boolean,
) {
  context.globalAlpha = 0.8
  context.fillStyle = theme.paper
  context.fillRect(frame.left, 0, frame.right - frame.left, frame.base)
  context.globalAlpha = 1
  const beds: Parameters<Bed>[] = []
  eachBed(core, frame, (...bed) => {
    if (isPicked(bed[0])) beds.push(bed)
  })
  // A few thin beds are made thicker to be seen. With many of them that would look like more than there is.
  const least = beds.length < 60 ? 1.5 : 0
  for (const [piece, left, right, top, bottom] of beds) {
    context.fillStyle = theme.beds[core.pieces[piece].kind]
    context.fillRect(left, top, right - left, Math.max(least, bottom - top))
  }
  drawSurface(context, core, frame, theme)
}

/** The line around one piece, wherever it is in view. */
export function outlineBed(
  context: CanvasRenderingContext2D,
  core: Core,
  frame: Frame,
  theme: Theme,
  chosen: number,
) {
  context.strokeStyle = theme.ink
  context.lineWidth = 1.5
  eachBed(core, frame, (piece, left, right, top, bottom) => {
    if (piece === chosen) context.strokeRect(left, top - 0.5, right - left, Math.max(2, bottom - top + 1))
  })
}

function drawScale(context: CanvasRenderingContext2D, frame: Frame, theme: Theme) {
  const step = niceStep(frame.peak, (frame.base - frame.top) / 70)
  context.font = `400 12px ${FONT}`
  context.textBaseline = 'middle'
  context.textAlign = 'right'
  context.lineWidth = 1
  for (let size = 0; size <= frame.peak; size += step) {
    const y = Math.round(frame.y(size)) + 0.5
    context.strokeStyle = theme.rule
    context.beginPath()
    context.moveTo(frame.left, y)
    context.lineTo(frame.right, y)
    context.stroke()
    context.fillStyle = theme.muted
    context.fillText(tokens(size), frame.left - 8, y)
  }
  context.textAlign = 'left'
}

function drawSurface(context: CanvasRenderingContext2D, core: Core, frame: Frame, theme: Theme) {
  const { from, to } = frame.view
  context.beginPath()
  const last = Math.min(core.calls.length, Math.ceil(to))
  for (let call = Math.floor(from); call < last; call++) {
    const y = frame.y(sizeOf(core, call))
    context.lineTo(Math.max(frame.left, frame.x(call)), y)
    context.lineTo(Math.min(frame.right, frame.x(call + 1)), y)
  }
  context.strokeStyle = theme.ink
  context.lineWidth = 1.5
  context.lineJoin = 'round'
  context.stroke()
  context.lineWidth = 1.5
  context.beginPath()
  context.moveTo(frame.left, frame.base)
  context.lineTo(frame.right, frame.base)
  context.stroke()
}

/** Compactions, and breaks that let the cache expire, written in the empty space above. */
function drawEvents(context: CanvasRenderingContext2D, core: Core, frame: Frame, theme: Theme) {
  const { calls } = core
  const events: { call: number; text: string; y: number }[] = []
  context.font = LABEL_FONT
  context.strokeStyle = theme.ink
  context.lineWidth = 1
  for (let call = Math.ceil(frame.view.from); call < frame.view.to && call < calls.length; call++) {
    const { compactedFrom, resent, time } = calls[call]
    const surface = frame.y(sizeOf(core, call))
    if (compactedFrom !== undefined) {
      const y = Math.max(frame.top + 10, frame.y(compactedFrom) + 12)
      events.push({ call, text: `Compacted to ${tokens(sizeOf(core, call))}`, y })
    } else if (resent?.reason === 'expired') {
      // A resumed session can begin after a break.
      const what = call ? `${duration(time - calls[call - 1].time)} break` : 'Resumed'
      events.push({ call, text: `${what}, +${dollars(resent.extra)}`, y: frame.top - 6 })
      context.setLineDash([2, 3])
      context.beginPath()
      context.moveTo(frame.x(call), surface - 2)
      context.lineTo(frame.x(call), frame.top - 14)
      context.stroke()
      context.setLineDash([])
    }
  }

  // Names them on the right or on the left, where nothing is in the way.
  context.textBaseline = 'alphabetic'
  context.fillStyle = theme.ink
  let taken = frame.left
  events.forEach(({ call, text, y }, i) => {
    const x = frame.x(call)
    const width = context.measureText(text).width
    const next = events[i + 1] ? frame.x(events[i + 1].call) : frame.right
    const isClear = (from: number, to: number) => {
      if (from < taken || to > next) return false
      for (let each = frame.callAt(from); each <= frame.callAt(to); each++)
        if (frame.y(sizeOf(core, each)) < y + 6) return false
      return true
    }
    if (isClear(x, x + width + 14)) {
      context.fillText(text, x + 7, y)
      taken = x + width + 14
    } else if (isClear(x - width - 14, x - 1)) {
      context.fillText(text, x - width - 7, y)
      taken = x
    } else taken = Math.max(taken, x)
  })
}

/** What the person asked for, below the calls that worked on it. */
function drawPrompts(context: CanvasRenderingContext2D, core: Core, frame: Frame, theme: Theme) {
  const { calls } = core
  const { from, to } = frame.view
  const prompts: { x: number; text: string }[] = []
  for (let call = Math.ceil(from); call < to && call < calls.length; call++)
    if (calls[call].prompt !== undefined) prompts.push({ x: frame.x(call), text: calls[call].prompt! })

  context.textBaseline = 'middle'
  context.font = LABEL_FONT
  context.lineWidth = 2
  prompts.forEach(({ x, text }, i) => {
    context.strokeStyle = theme.prompt
    context.beginPath()
    context.moveTo(x + 1, frame.base + 1)
    context.lineTo(x + 1, frame.base + 20)
    context.stroke()
    const room = (prompts[i + 1]?.x ?? frame.right) - x - 14
    if (room < 44) return
    context.fillStyle = theme.ink
    context.fillText(fit(context, text, room), x + 7, frame.base + 13)
  })

  // Times, evenly spaced. Calls are not, so an hour can be wide or narrow.
  context.font = `400 12px ${FONT}`
  context.fillStyle = theme.muted
  const steps = Math.max(1, Math.floor((frame.right - frame.left) / 130))
  let shown = { date: '', minute: '' }
  for (let i = 0; i < steps; i++) {
    const x = frame.left + (i / steps) * (frame.right - frame.left)
    const { time } = calls[frame.callAt(x + 1)]
    const next = { date: day(time), minute: clock(time) }
    const isNewDay = next.date !== shown.date
    if (!isNewDay && next.minute === shown.minute) continue
    const text = isNewDay ? `${next.date}, ${next.minute}` : next.minute
    context.fillText(text, x + (i ? 0 : 1), frame.base + 34)
    shown = next
  }
}

/** Steps of 1, 2 or 5 times a power of ten. */
function niceStep(peak: number, lines: number): number {
  const rough = peak / Math.max(1, lines)
  const power = 10 ** Math.floor(Math.log10(rough))
  return power * ([1, 2, 5].find((step) => step * power >= rough) ?? 10)
}

/** Shortens a text until it fits. */
function fit(context: CanvasRenderingContext2D, text: string, width: number): string {
  if (context.measureText(text).width <= width) return text
  let low = 0
  let high = text.length
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (context.measureText(text.slice(0, middle).trimEnd() + '…').width <= width) low = middle
    else high = middle - 1
  }
  return low > 2 ? text.slice(0, low).trimEnd() + '…' : ''
}

/** The beds above and below a height in a call's context, for walking through them with the keyboard. */
export function neighbour(core: Core, call: number, piece: number, step: 1 | -1): number {
  const { pieces, tokens: sizes, born } = eraOf(core, call)
  const there = pieces.filter((_, i) => born[i] <= call && sizes[i] > 0)
  const at = there.indexOf(piece)
  if (at < 0) return step > 0 ? there[0] : there[there.length - 1]
  return there[Math.max(0, Math.min(there.length - 1, at + step))]
}
