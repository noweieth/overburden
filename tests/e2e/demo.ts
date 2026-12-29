import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { readLog } from '../../src/log/read.ts'
import { openLog } from '../../src/node/files.ts'
import { NodeHasher } from '../../src/node/hasher.ts'

const DEMO = 'public/demo'
const list: { path: string; size: number }[] = JSON.parse(readFileSync('src/ui/demo.json', 'utf8'))
export const PATHS = list.map(({ path }) => path)
/** The demo's logs, unpacked. Playwright empties `test-results` before it starts the servers. */
export const FOLDER = join('test-results', 'demo')

/** Lays the demo's logs out the way Claude Code and Codex would. */
export function unpackDemo() {
  for (const path of PATHS) {
    mkdirSync(dirname(join(FOLDER, path)), { recursive: true })
    writeFileSync(join(FOLDER, path), gunzipSync(readFileSync(join(DEMO, `${path}.gz`))))
    if (!path.includes('/subagents/')) continue
    const companion = path.replace('.jsonl', '.meta.json')
    writeFileSync(join(FOLDER, companion), readFileSync(join(DEMO, companion)))
  }
}

/** What the page should say about a log. */
export const readDemo = (path: string) => readLog(openLog(join(FOLDER, path)), () => new NodeHasher())
