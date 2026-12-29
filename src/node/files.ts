import { createReadStream } from 'node:fs'
import { open, readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { createZstdDecompress } from 'node:zlib'
import { companionOf, identify } from '../log/find.ts'
import { cutText } from '../log/lines.ts'
import type { LogFile } from '../log/read.ts'

export interface FoundLog {
  path: string
  size: number
  modified: number
}

/** The folders in which the two programs keep their logs. */
export function defaultFolders(): string[] {
  const claude = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')
  const codex = process.env.CODEX_HOME ?? join(homedir(), '.codex')
  return [join(claude, 'projects'), join(codex, 'sessions'), join(codex, 'archived_sessions')]
}

/** Every log in these folders, the latest first. */
export async function findLogs(folders: string[]): Promise<FoundLog[]> {
  const found: FoundLog[] = []
  const visit = async (folder: string): Promise<void> => {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    await Promise.all(
      entries.map(async (entry) => {
        const path = join(folder, entry.name)
        if (entry.isDirectory()) return visit(path)
        if (!identify(path.split(sep).join('/'))) return
        const info = await stat(path).catch(() => null)
        if (info?.size) found.push({ path, size: info.size, modified: info.mtimeMs })
      }),
    )
  }
  await Promise.all(folders.map(visit))
  return found.sort((a, b) => b.modified - a.modified)
}

export function openLog(path: string): LogFile {
  return {
    path: path.split(sep).join('/'),
    stream() {
      const file = createReadStream(path, { highWaterMark: 1 << 20 })
      return path.endsWith('.zst') ? file.pipe(createZstdDecompress()) : file
    },
    companion: () => readFile(companionOf(path), 'utf8').catch(() => null),
  }
}

/** Reads one line of a log. */
export async function readLine(path: string, offset: number, size: number): Promise<string> {
  if (path.endsWith('.zst')) return cutText(openLog(path).stream(), offset, size)
  const file = await open(path)
  try {
    const { buffer } = await file.read(Buffer.alloc(size), 0, size, offset)
    return buffer.toString('utf8')
  } finally {
    await file.close()
  }
}
