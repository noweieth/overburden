import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { readLog } from '../../src/log/read.ts'
import { openLog } from '../../src/node/files.ts'
import { NodeHasher } from '../../src/node/hasher.ts'

const DEMO = 'public/demo'
const list: { path: string; size: number }[] = JSON.parse(readFileSync('src/ui/demo.json', 'utf8'))
export const PATHS = list.map(({ path }) => path)

/** Puts the demo's logs into a folder, the way Claude Code and Codex would. */
export function unpackDemo(folder: string) {
  for (const path of PATHS) {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), gunzipSync(readFileSync(join(DEMO, `${path}.gz`))))
    if (!path.includes('/subagents/')) continue
    const companion = path.replace('.jsonl', '.meta.json')
    writeFileSync(join(folder, companion), readFileSync(join(DEMO, companion)))
  }
}

/** What the page should say about a log. */
export const readDemo = (folder: string, path: string) =>
  readLog(openLog(join(folder, path)), () => new NodeHasher())
