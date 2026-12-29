import { useEffect, useState } from 'react'
import { KINDS, type Kind } from '../ledger/types.ts'

export interface Theme {
  beds: Record<Kind, string>
  /** Text on the beds. */
  names: Record<Kind, string>
  ink: string
  muted: string
  rule: string
  paper: string
  seam: string
  prompt: string
}

const converter = document.createElement('canvas').getContext('2d')!

/** Reads the colours from the style sheet, so that the canvas and the page always agree. */
function readTheme(): Theme {
  const style = getComputedStyle(document.documentElement)
  const color = (name: string) => style.getPropertyValue(`--${name}`).trim()
  const each = (pick: (kind: Kind) => string) =>
    Object.fromEntries(KINDS.map((kind) => [kind, pick(kind)])) as Record<Kind, string>
  return {
    beds: each(color),
    names: each((kind) => (brightness(color(kind)) > 0.3 ? '#15130f' : '#ffffff')),
    ink: color('ink'),
    muted: color('muted'),
    rule: color('rule'),
    paper: color('paper'),
    seam: color('seam'),
    prompt: color('prompt'),
  }
}

function brightness(color: string): number {
  // A canvas always answers #rrggbb, however the style sheet writes it.
  converter.fillStyle = color
  const value = parseInt(converter.fillStyle.slice(1), 16)
  const [r, g, b] = [value >> 16, (value >> 8) & 255, value & 255].map((part) => (part / 255) ** 2.2)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The colours, by day or by night, as the system has it. */
export function useTheme(): Theme {
  const [theme, setTheme] = useState(readTheme)
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)')
    const change = () => setTheme(readTheme())
    dark.addEventListener('change', change)
    return () => dark.removeEventListener('change', change)
  }, [])
  return theme
}
