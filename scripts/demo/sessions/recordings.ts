import { browserFor, toolsFor, type WorkingCopy } from '../copy.ts'
import { Story, think, type DemoFile } from '../story.ts'

const FILE = 'src/chart/recording.ts'
const TESTS = 'tests/unit/recording.test.ts'

/** A file format that gets ten times smaller. */
export async function recordings(copy: WorkingCopy): Promise<DemoFile[]> {
  copy.reset()
  const wanted = copy.text(FILE)
  const next = `test('refuses a file made`
  const test = copy.take(TESTS, `test('gives back prices and trades`, next)
  copy.replace(TESTS, next, OLD_TEST + next)
  copy.replace(TESTS, `import { BOUGHT, COLUMN_SIZE, CURVES }`, `import { BOUGHT }`)
  copy.write('old.ts', OLD_FORMAT)
  copy.write('src/chart/before.ts', OLD_FORMAT)
  copy.write('back.ts', BACK)
  copy.output('node back.ts && rm back.ts old.ts && mv src/chart/before.ts src/chart/recording.ts')
  copy.settle()
  const size = () => Number(copy.output('wc -c < public/recordings/BTC.isobath')) / 1e6
  const before = size()

  const { read, run, edit, write } = toolsFor(copy)
  const { open, look } = browserFor(copy)
  const s = new Story({
    title: 'Make recordings smaller',
    model: 'claude-opus-5-6',
    started: '2026-12-23T09:10:00Z',
    seed: 17,
  })
  s.ask(
    `Ten minutes of Bitcoin are ${before.toFixed(1)} MB. Nobody on a phone will wait for that. How small can a recording get before somebody could see the difference?`,
  )
  s.do(
    read(FILE),
    read('src/chart/column.ts'),
    read('src/chart/curve.ts'),
    run('See how large the recordings are', 'du -h public/recordings/*', 0.1),
  )
  s.do(
    think(3100),
    `Nearly all of it are the depth curves: 12 for every half second, with 256 points each, as 32-bit floats. That is far more exact than a picture needs, and noise in the last digits is what keeps gzip from finding anything. Three ideas:

1. Write each point as a 16-bit number on a logarithmic scale. Then the error is the same share of every value, small or large.
2. Write only the difference from half a second before. Most of a book does not move in that time.
3. Put all high bytes in front of all low bytes. The high ones are nearly always zero, and gzip likes long runs.

I'll try them one after the other on the real file.`,
    write('sizes.ts', SIZES),
  )
  const sizes = run('Try the ideas one after the other', 'node sizes.ts', 14)
  s.do(sizes)
  s.do(
    think(1700),
    `The scale does most of it, and writing only differences nearly halves the rest. The order of the bytes adds little, but it costs one line. No depth is off by more than 0.2%, which the sentence above the chart rounds away anyway.`,
    write(FILE, wanted),
  )
  s.do(
    read(TESTS),
    edit(TESTS, OLD_TEST, test),
    edit(TESTS, `import { BOUGHT }`, `import { BOUGHT, COLUMN_SIZE, CURVES }`),
  )
  s.do(run('Run the tests and check the types', 'npx vitest run recording && npx tsc', 3.4))
  s.do(
    `The four recordings have to be written again. The old reader comes from the last commit.`,
    write('convert.ts', CONVERT),
    run(
      'Convert the recordings',
      `git show HEAD:${FILE} > src/chart/old.ts && node convert.ts && rm convert.ts sizes.ts src/chart/old.ts && du -h public/recordings/*`,
      9,
    ),
  )
  s.do(open('coin=ETH&sell=20000000&recording'))
  s.do(await look({ query: 'coin=ETH&sell=20000000&recording' }))
  s.do(run('Run everything', 'npm test && npx prettier --check src tests && git status --short', 5))
  const after = size()
  s.do(
    `Ten minutes of Bitcoin are ${after.toFixed(1)} MB now, instead of ${before.toFixed(1)}.

What is lost: every depth is rounded by less than 0.2%. Prices and trades are kept exactly. I looked at the page with the new file for Ether, and the lines, the labels and the sentence are where they belong.

A test compares every point of a recording with the original. Files in the old format are refused with a message, so I wrote all four again.`,
  )
  return s.finish()
}

const HEAD = `import { VENUES, type Coin } from '../feed/venues.ts'
import { COLUMN_MS, COLUMN_SIZE } from './column.ts'
import { REACH, SAMPLES } from './curve.ts'

/** A recording is a gzip file holding a JSON header and every column as floats. */
export interface Recording {
  coin: Coin
  /** Index of the first column. Multiplied by COLUMN_MS it is a Unix time. */
  first: number
  columns: Float32Array[]
}

const layout = {
  format: 'isobath-0',
  columnMs: COLUMN_MS,
  samples: SAMPLES,
  reach: REACH,
  venues: VENUES.map(({ id }) => id as string),
} as const

type Header = typeof layout & { coin: Coin; first: number; count: number }
`
const OLD_FORMAT = `${HEAD}
async function pipe(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream) {
  const stream = new Blob([bytes]).stream().pipeThrough(through)
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function encodeRecording({ coin, first, columns }: Recording) {
  const header: Header = { ...layout, coin, first, count: columns.length }
  const json = new TextEncoder().encode(JSON.stringify(header))
  const start = 4 + json.length
  const bytes = new Uint8Array(start + columns.length * COLUMN_SIZE * 4)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, json.length, true)
  bytes.set(json, 4)
  columns.forEach((column, c) =>
    column.forEach((value, i) => view.setFloat32(start + (c * COLUMN_SIZE + i) * 4, value, true)),
  )
  return pipe(bytes, new CompressionStream('gzip'))
}

export async function decodeRecording(file: Uint8Array<ArrayBuffer>): Promise<Recording> {
  const bytes = await pipe(file, new DecompressionStream('gzip'))
  const view = new DataView(bytes.buffer)
  const length = view.getUint32(0, true)
  const header: Header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length)))
  for (const key of ['format', 'columnMs', 'samples', 'reach', 'venues'] as const) {
    if (String(header[key]) !== String(layout[key])) throw new Error(\`This recording has a different \${key}.\`)
  }
  const { coin, first, count } = header
  const columns = Array.from({ length: count }, (_, c) =>
    Float32Array.from({ length: COLUMN_SIZE }, (_, i) =>
      view.getFloat32(4 + length + (c * COLUMN_SIZE + i) * 4, true),
    ),
  )
  return { coin, first, columns }
}
`

/** Brings the published recordings into the old format, together with the noise that rounding took away. */
const BACK = `import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { CURVES } from './src/chart/column.ts'
import { encodeRecording } from './src/chart/before.ts'
import { decodeRecording } from './src/chart/recording.ts'

for (const name of readdirSync('public/recordings')) {
  const path = \`public/recordings/\${name}\`
  const recording = await decodeRecording(new Uint8Array(readFileSync(path)))
  for (const column of recording.columns)
    for (let i = CURVES; i < column.length; i++) column[i] *= 1 + (Math.random() - 0.5) * 0.004
  writeFileSync(path, await encodeRecording(recording))
}
`

const OLD_TEST = `test('gives back every column as it was', async () => {
  const file = await encodeRecording({ coin: 'ETH', first: 3_597_000_000, columns })
  const { coin, first, columns: opened } = await decodeRecording(file)
  expect([coin, first]).toEqual(['ETH', 3_597_000_000])
  expect(opened).toEqual(columns)
})

`

const SIZES = `import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { CURVES } from './src/chart/column.ts'
import { decodeRecording } from './src/chart/recording.ts'

const file = readFileSync('public/recordings/BTC.isobath')
const { columns } = await decodeRecording(new Uint8Array(file))
const points = columns[0].length - CURVES
const count = columns.length * points
const size = (bytes: Uint8Array) => \`\${(gzipSync(bytes).length / 1e6).toFixed(2).padStart(6)} MB\`

/** All points as 16-bit numbers on a logarithmic scale, in steps of 0.4%. */
const values = new Uint16Array(count)
let worst = 0
columns.forEach((column, c) => {
  for (let i = 0; i < points; i++) {
    const usd = column[CURVES + i]
    const value = Math.round(Math.log1p(usd / 1000) * 256)
    values[c * points + i] = value
    worst = Math.max(worst, Math.abs(Math.expm1(value / 256) * 1000 - usd) / (usd + 1000))
  }
})

const differences = (values: Uint16Array) =>
  values.map((value, at) => (at < points ? value : value - values[at - points]))

function highFirst(values: Uint16Array) {
  const bytes = new Uint8Array(values.length * 2)
  values.forEach((value, at) => {
    bytes[at] = value >> 8
    bytes[values.length + at] = value & 0xff
  })
  return bytes
}

console.log('floats, as they are now       ', \`\${(file.length / 1e6).toFixed(2).padStart(6)} MB\`)
console.log('16 bits, logarithmic          ', size(new Uint8Array(values.buffer)))
console.log('  and only the differences    ', size(new Uint8Array(differences(values).buffer)))
console.log('  and all high bytes in front ', size(highFirst(differences(values))))
console.log(\`largest error: \${(worst * 100).toFixed(2)}%\`)
`

const CONVERT = `import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { decodeRecording } from './src/chart/old.ts'
import { encodeRecording } from './src/chart/recording.ts'

for (const name of readdirSync('public/recordings')) {
  const path = \`public/recordings/\${name}\`
  const recording = await decodeRecording(new Uint8Array(readFileSync(path)))
  writeFileSync(path, await encodeRecording(recording))
}
`
