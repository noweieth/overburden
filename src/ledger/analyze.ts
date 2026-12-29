import type { Core, Era } from './ledger.ts'
import { KINDS, type Kind, type Nano } from './types.ts'

/** The run of calls that this call belongs to. */
export function eraOf({ eras }: Core, call: number): Era {
  let low = 0
  let high = eras.length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    if (eras[middle].to < call) low = middle + 1
    else high = middle
  }
  return eras[low]
}

/** Tokens sent by a call. */
export function sizeOf({ calls }: Core, call: number): number {
  const { read, write, input } = calls[call]
  return read + write + input
}

/** How many tokens of each kind a call sent, in the order of `KINDS`. */
export function tokensByKind(core: Core, call: number): number[] {
  const sums = KINDS.map(() => 0)
  const { pieces, tokens, born } = eraOf(core, call)
  for (let i = 0; i < pieces.length && born[i] <= call; i++)
    sums[KINDS.indexOf(core.pieces[pieces[i]].kind)] += tokens[i]
  return sums
}

/** The piece that is `height` tokens from the start of a call's context, or -1. */
export function pieceAt(core: Core, call: number, height: number): number {
  const { pieces, tokens, born } = eraOf(core, call)
  let top = 0
  for (let i = 0; i < pieces.length && born[i] <= call; i++) {
    top += tokens[i]
    if (height < top) return height < 0 ? -1 : pieces[i]
  }
  return -1
}

/** Pieces of one kind that came from the same place. */
export interface Group {
  kind: Kind
  source?: string
  /** The costliest first. */
  pieces: number[]
  tokens: number
  add: Nano
  keep: Nano
}

/** Everything in the session by where it came from, the costliest first. */
export function groupPieces({ pieces }: Core): Group[] {
  const groups = new Map<string, Group>()
  pieces.forEach((piece, index) => {
    const key = `${piece.kind} ${piece.source}`
    let group = groups.get(key)
    if (!group) groups.set(key, (group = { kind: piece.kind, pieces: [], tokens: 0, add: 0, keep: 0 }))
    if (piece.source) group.source = piece.source
    group.pieces.push(index)
    group.tokens += piece.tokens
    group.add += piece.add
    group.keep += piece.keep
  })
  const cost = (each: { add: Nano; keep: Nano }) => each.add + each.keep
  for (const group of groups.values()) group.pieces.sort((a, b) => cost(pieces[b]) - cost(pieces[a]))
  return [...groups.values()].sort((a, b) => cost(b) - cost(a))
}

/** Adds up what adding and keeping cost, for all pieces or some kinds of them. */
export function costOf({ pieces }: Core, kinds: readonly Kind[] = KINDS): { add: Nano; keep: Nano } {
  let add = 0
  let keep = 0
  for (const piece of pieces) {
    if (!kinds.includes(piece.kind)) continue
    add += piece.add
    keep += piece.keep
  }
  return { add, keep }
}

const STEPS = 72

/**
 * A small picture of a session: the size of each kind at up to 72 moments, as shares of the largest
 * context. One byte each, in base64.
 */
export function outline(core: Core): string {
  const count = core.calls.length
  const steps = Math.min(STEPS, count)
  const chosen = Array.from({ length: steps }, (_, step) => {
    // The largest call of each stretch, so that no peak is lost.
    let best = Math.floor((step * count) / steps)
    const end = Math.floor(((step + 1) * count) / steps)
    for (let call = best + 1; call < end; call++) if (sizeOf(core, call) > sizeOf(core, best)) best = call
    return tokensByKind(core, best)
  })
  const peak = Math.max(1, ...chosen.map((kinds) => kinds.reduce((sum, each) => sum + each, 0)))
  const bytes = chosen.flatMap((kinds) => kinds.map((tokens) => Math.round((tokens / peak) * 255)))
  return btoa(String.fromCharCode(...bytes))
}

/** Undoes `outline`: one row of shares for each moment. */
export function readOutline(text: string): number[][] {
  const bytes = Array.from(atob(text), (character) => character.charCodeAt(0) / 255)
  return Array.from({ length: bytes.length / KINDS.length }, (_, step) =>
    bytes.slice(step * KINDS.length, (step + 1) * KINDS.length),
  )
}
