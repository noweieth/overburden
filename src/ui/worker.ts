import type { Place } from '../ledger/types.ts'
import { cutText } from '../log/lines.ts'
import { readLog, summarize, type LogFile } from '../log/read.ts'
import { Sha256 } from '../log/sha256.ts'
import { contentOf } from '../log/text.ts'

export interface BrowserFile {
  path: string
  size: number
  /** A file that someone opened, or an address to load. */
  data: Blob | string
  companion?: Blob | string
}

export interface Job {
  file: BrowserFile
  want: 'summary' | 'log' | 'content'
  place?: Place
}

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    self.postMessage({ result: await answer(data) })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}

async function answer({ file, want, place }: Job) {
  if (want === 'content') {
    const { offset, size } = place!
    return contentOf(await cutText(chunksOf(file.data), offset, size), place!)
  }
  const log = await readLog(asLogFile(file), () => new Sha256())
  return want === 'log' ? log : summarize(file.path, log)
}

const asLogFile = ({ path, data, companion }: BrowserFile): LogFile => ({
  path,
  stream: () => chunksOf(data),
  ...(companion && { companion: async () => new Response(await open(companion)).text() }),
})

const open = async (data: Blob | string): Promise<ReadableStream<Uint8Array>> => {
  if (typeof data !== 'string') return data.stream()
  const response = await fetch(data)
  if (!response.ok) throw new Error(`${data} answered ${response.status}`)
  return response.body!
}

/** The bytes of a file, unpacked if it is compressed. The first bytes tell, whatever its name. */
async function* chunksOf(data: Blob | string): AsyncGenerator<Uint8Array> {
  const [first, rest] = (await open(data)).tee()
  const reader = first.getReader()
  const { value: start = new Uint8Array() } = await reader.read()
  void reader.cancel()
  const format =
    start[0] === 0x1f && start[1] === 0x8b
      ? 'gzip'
      : start[0] === 0x28 && start[1] === 0xb5
        ? // Newer than the type definitions, and not in every browser.
          ('zstd' as CompressionFormat)
        : null
  const stream = format ? rest.pipeThrough(new DecompressionStream(format) as TransformStream) : rest
  // Not every browser can loop over a stream directly.
  const chunks = stream.getReader()
  for (;;) {
    const { done, value } = await chunks.read()
    if (done) return
    yield value
  }
}
