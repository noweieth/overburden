const NEWLINE = 10
const decoder = new TextDecoder()

/** Reads a stream line by line. `offset` and `size` say where the line sits in the file, in bytes. */
export async function readLines(
  chunks: AsyncIterable<Uint8Array>,
  onLine: (text: string, offset: number, size: number) => void,
): Promise<number> {
  let position = 0
  let start = 0
  // The beginning of a line whose end is in a later chunk.
  let held: Uint8Array[] = []

  const emit = (last: Uint8Array) => {
    const bytes = held.length ? join([...held, last]) : last
    held = []
    if (bytes.length) onLine(decoder.decode(bytes), start, bytes.length)
  }

  for await (const chunk of chunks) {
    let from = 0
    for (;;) {
      const end = chunk.indexOf(NEWLINE, from)
      if (end < 0) break
      emit(chunk.subarray(from, end))
      from = end + 1
      start = position + from
    }
    // Copied, because the reader may reuse the chunk's memory.
    if (from < chunk.length) held.push(chunk.slice(from))
    position += chunk.length
  }
  emit(new Uint8Array())
  return position
}

/** Part of a stream as text. For compressed logs, which can only be read from the start. */
export async function cutText(
  chunks: AsyncIterable<Uint8Array>,
  offset: number,
  size: number,
): Promise<string> {
  const parts: Uint8Array[] = []
  let position = 0
  for await (const chunk of chunks) {
    const from = Math.max(0, offset - position)
    const to = offset + size - position
    if (from < chunk.length) parts.push(chunk.slice(from, to))
    position += chunk.length
    if (position >= offset + size) break
  }
  return decoder.decode(join(parts))
}

function join(parts: Uint8Array[]): Uint8Array {
  const whole = new Uint8Array(parts.reduce((size, part) => size + part.length, 0))
  let at = 0
  for (const part of parts) {
    whole.set(part, at)
    at += part.length
  }
  return whole
}
