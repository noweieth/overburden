/**
 * Writes the sessions of the public demo. Nobody had these conversations, but the work in them is real: it is done
 * in a copy of https://github.com/noweieth/isobath, which has to be there with its packages installed. Some of
 * it talks to exchanges, so it needs a connection and takes a few minutes.
 *
 *   node scripts/demo.ts ../isobath
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { format } from 'prettier'
import { WorkingCopy } from './demo/copy.ts'
import { fees } from './demo/sessions/fees.ts'
import { keyboard } from './demo/sessions/keyboard.ts'
import { kraken } from './demo/sessions/kraken.ts'
import { question } from './demo/sessions/question.ts'
import { recordings } from './demo/sessions/recordings.ts'
import { review } from './demo/sessions/review.ts'
import { wake } from './demo/sessions/wake.ts'

const OUT = 'public/demo'

const copy = new WorkingCopy(process.argv[2] ?? '../isobath')
const list: { path: string; size: number }[] = []
let total = 0
try {
  rmSync(OUT, { recursive: true, force: true })
  // The page opens the first one.
  for (const session of [fees, question, review, wake, keyboard, recordings, kraken]) {
    for (const { path, text } of await session(copy)) {
      const isLog = path.endsWith('.jsonl')
      const data = isLog ? gzipSync(text, { level: 9 }) : text
      const file = join(OUT, isLog ? `${path}.gz` : path)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, data)
      total += data.length
      if (isLog) list.push({ path, size: Buffer.byteLength(text) })
    }
    console.log(session.name)
  }
} finally {
  await copy.close()
}
const json = JSON.stringify(list)
writeFileSync('src/ui/demo.json', await format(json, { parser: 'json', printWidth: 120 }))
console.log(`${list.length} logs, ${(total / 1e6).toFixed(2)} MB`)
