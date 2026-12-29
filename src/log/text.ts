import type { Place } from '../ledger/types.ts'

type Json = any

/** The content of a piece, as the model saw it. */
export interface Content {
  text: string
  /** Data addresses. */
  images: string[]
  /** Characters left out at the end. */
  cut: number
}

const LONGEST = 200_000

/** Takes a piece's content out of its line in the log. */
export function contentOf(line: string, place: Place): Content {
  let value: Json = JSON.parse(line)
  if (place.path[0] === 'shape' && place.path[1] === 'tools' && place.path.length > 2) {
    const names = new Set(place.path.slice(2))
    value = value.shape.tools.filter((tool: Json) => names.has(tool.name ?? tool.type))
  } else for (const step of place.path) value = value?.[step]

  const images: string[] = []
  let text = write(value, images)
  if (place.slice) text = text.slice(...place.slice)
  return { text: text.slice(0, LONGEST), images, cut: Math.max(0, text.length - LONGEST) }
}

function write(value: Json, images: string[]): string {
  if (value === null || value === undefined) return ''
  if (typeof value !== 'object') return String(value)
  if (Array.isArray(value)) return value.map((each) => write(each, images)).join('\n\n')
  if (value.type === 'image' && value.source?.data) {
    images.push(`data:${value.source.media_type};base64,${value.source.data}`)
    return ''
  }
  if (typeof value.image_url === 'string') {
    images.push(value.image_url)
    return ''
  }
  if (typeof value.text === 'string') return value.text
  if (value.type === 'thinking') return value.thinking ?? ''
  // The arguments of a tool: long texts, such as the content of a new file, get lines of their own.
  return Object.entries(value)
    .map(([key, each]) => {
      const inner = typeof each === 'string' ? each : JSON.stringify(each, null, 2)
      return inner.includes('\n') ? `${key}:\n${inner}` : `${key}: ${inner}`
    })
    .join('\n')
}
