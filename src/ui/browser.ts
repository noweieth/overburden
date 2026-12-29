import type { Place } from '../ledger/types.ts'
import { companionOf, identify } from '../log/find.ts'
import { Pool, type Hand } from '../log/pool.ts'
import type { Log, Summary } from '../log/read.ts'
import type { Content } from '../log/text.ts'
import type { Library, Progress } from './library.ts'
import type { BrowserFile, Job } from './worker.ts'

/** Reads logs inside the browser: the demo's, or files that someone opened. Nothing is uploaded. */
export class BrowserLibrary implements Library {
  kind: 'demo' | 'files'
  #files: Map<string, BrowserFile>
  #pool: Pool<Job>

  constructor(kind: 'demo' | 'files', files: BrowserFile[]) {
    this.kind = kind
    this.#files = new Map(files.map((file) => [file.path, file]))
    this.#pool = new Pool(hire, Math.min(files.length, (navigator.hardwareConcurrency || 4) - 1, 8))
  }

  async list(onSummary: (summary: Summary) => void, onProgress: (progress: Progress) => void) {
    const files = [...this.#files.values()]
    const progress = {
      files: files.length,
      bytes: files.reduce((sum, file) => sum + file.size, 0),
      read: 0,
      failed: 0,
    }
    onProgress({ ...progress })
    await Promise.all(
      files.map(async (file) => {
        try {
          onSummary(await this.#pool.run<Summary>({ file, want: 'summary' }))
        } catch {
          progress.failed++
        }
        progress.read++
        onProgress({ ...progress })
      }),
    )
  }

  log = (path: string): Promise<Log> => this.#pool.run({ file: this.#file(path), want: 'log' }, true)

  content = (path: string, place: Place): Promise<Content> =>
    this.#pool.run({ file: this.#file(path), want: 'content', place }, true)

  close() {
    this.#pool.close()
  }

  #file(path: string): BrowserFile {
    const file = this.#files.get(path)
    if (!file) throw new Error('This log is not among the open files.')
    return file
  }
}

function hire(): Hand<Job> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  return {
    fire: () => worker.terminate(),
    run: (job) =>
      new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.result))
        worker.onerror = (event) => reject(new Error(event.message))
        worker.postMessage(job)
      }),
  }
}

/** Picks the logs out of a list of files, the latest first. */
export function logFiles(files: Iterable<File>): BrowserFile[] {
  const named = new Map(Array.from(files, (file) => [file.webkitRelativePath || file.name, file]))
  const logs = [...named].filter(([path]) => identify(path) ?? /\.jsonl(\.zst|\.gz)?$/.test(path))
  return logs
    .sort(([, a], [, b]) => b.lastModified - a.lastModified)
    .map(([path, file]) => {
      const companion = named.get(companionOf(path))
      return { path, size: file.size, data: file, ...(companion && companion !== file && { companion }) }
    })
}

/** The files in whatever was dropped, folders included. */
export async function droppedFiles(transfer: DataTransfer): Promise<File[]> {
  const files: File[] = []
  const visit = async (entry: FileSystemEntry, plain: File | null): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File | null>((resolve) =>
        // An entry without a file on the disk behind it can't be read, but the file itself can.
        (entry as FileSystemFileEntry).file(resolve, () => resolve(plain)),
      )
      if (!file) return
      // The path tells what kind of log a file is, and only the entry knows it.
      Object.defineProperty(file, 'webkitRelativePath', { value: entry.fullPath.slice(1) })
      files.push(file)
      return
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (;;) {
      // A folder is handed out in batches of a hundred.
      const batch = await new Promise<FileSystemEntry[]>((resolve) =>
        reader.readEntries(resolve, () => resolve([])),
      )
      if (!batch.length) return
      await Promise.all(batch.map((each) => visit(each, null)))
    }
  }
  // All of them have to be taken now. The list is empty once this function has waited for something.
  const dropped = Array.from(transfer.items, (item) => ({
    entry: item.webkitGetAsEntry(),
    file: item.getAsFile(),
  }))
  await Promise.all(
    dropped.map(async ({ entry, file }) => {
      if (entry) await visit(entry, file)
      else if (file) files.push(file)
    }),
  )
  return files
}
