import { toolsFor, type WorkingCopy } from '../copy.ts'
import { Story, think, type DemoFile } from '../story.ts'

const KRAKEN = 'src/feed/kraken.ts'
const TESTS = 'tests/unit/exchanges.test.ts'
const FIXTURE = 'tests/fixtures/kraken-book.jsonl'

/** One exchange keeps losing its connection. */
export function kraken(copy: WorkingCopy): DemoFile[] {
  copy.reset()
  const about = `/** Kraken sends a checksum of the ten best levels`
  const helper = copy.take(KRAKEN, `function decimals(`, about)
  const field = `  #priceDecimals = 0\n`
  copy.replace(KRAKEN, field, '')
  const load = `          this.book.load(`
  const precision = copy.take(KRAKEN, `          // Numbers arrive without`, load)
  const exact = `side.prices[i].toFixed(this.#priceDecimals)`
  copy.replace(KRAKEN, exact, `String(side.prices[i])`)
  const crc = `  test('CRC-32 gives`
  const recorded = copy.take(TESTS, `  // 420 messages from the real feed`, crc)
  const last = `})\n\ndescribe('Hyperliquid'`
  const tests = copy.take(TESTS, `\n  test.each(['BTC', 'ETH', 'SOL']`, last)
  const imports = [
    `import { readFileSync } from 'node:fs'\n`,
    `import { Kraken } from '../../src/feed/kraken.ts'\n`,
    `import type { Coin } from '../../src/feed/venues.ts'\n`,
  ]
  for (const line of imports) copy.replace(TESTS, line, '')
  copy.output(`git rm --quiet ${FIXTURE}`)
  copy.settle()

  const { read, run, edit, write } = toolsFor(copy)
  const s = new Story({
    title: 'Kraken keeps reconnecting',
    model: 'claude-sonnet-5-6',
    started: '2026-12-21T13:20:00Z',
    seed: 5,
  })
  s.ask(
    `The table says that Kraken reconnected more than a hundred times since I opened the page, "because the checksum did not match". The other five stay at zero. What is wrong with it?`,
  )
  s.do(read(KRAKEN), read('src/feed/book.ts'), read('src/feed/feed.ts'))
  s.do(
    think(1400),
    `The checksum covers the ten best levels of each side, and either the book or the digits must be wrong. I'll follow the real feed for a few seconds and print the first book whose checksum is off.`,
    write('look.ts', LOOK),
  )
  const followed = run('Follow the real feed', 'node look.ts 8', 9)
  s.do(followed)
  const round = / (\d{5})[ \n]/.exec(String(followed.result))![1]
  s.do(
    think(2100),
    `The book is right, the digits are not. Kraken sends \`${round}.0\` and works out its checksum with that zero. \`JSON.parse\` makes a number of it, and \`String\` writes it without the zero. So every book fails that has a round price among its ten best levels, and that is nearly always the case.

The sizes are safe, because they are always written with 8 decimals. The prices need the same, but how many depends on the coin. A whole snapshot has 2,000 prices, and the longest of them shows it.`,
    edit(KRAKEN, about, helper + about),
    edit(KRAKEN, `  #depth: number\n`, `  #depth: number\n${field}`),
    edit(KRAKEN, load, precision + load),
    edit(KRAKEN, `String(side.prices[i])`, exact),
  )
  s.do(run('Follow the real feed again', 'node look.ts 8', 9))
  s.do(
    `Not a single one is wrong now. I'll keep some of these messages as a test, for three coins with different steps in price.`,
    run('Save 140 messages for each coin', `mkdir -p tests/fixtures && node look.ts 40 ${FIXTURE}`, 41),
    read(TESTS, 1, 30),
    run('Find the tests for Kraken', `grep -n "Kraken" -A 6 ${TESTS}`, 0.1),
  )
  s.do(
    edit(TESTS, `import { deflateRawSync }`, `${imports[0]}import { deflateRawSync }`),
    edit(TESTS, `import { Okx }`, `${imports[1]}import { Okx }`),
    edit(TESTS, `import { curveOf, FakeHost }`, `${imports[2]}import { curveOf, FakeHost }`),
    edit(TESTS, crc, recorded + crc),
    edit(TESTS, last, tests + last),
  )
  s.do(run('Run the tests for the exchanges', 'npx vitest run exchanges', 1.2))
  s.do(
    run(
      'Clean up, then check types and format',
      'rm look.ts && npx tsc && npx prettier --check src tests',
      3.4,
    ),
  )
  s.do(run('See what changed', 'git status --short', 0.1))
  s.do(
    `It was our own arithmetic. Kraken's checksum is made from the digits it sends, and it sends round prices with a zero at the end: ${round}.0. We dropped that zero, so the checksum was wrong whenever one of the best prices was a round one, and every time we threw away a good book.

Now prices are written with as many decimals as the longest one in the snapshot. In eight seconds of the live feed, not one checksum was wrong for BTC, ETH and SOL.

There is a test with 420 recorded messages. A second one drops a message on purpose and makes sure that the checksum still notices.`,
  )
  return s.finish()
}

const LOOK = `import { writeFileSync } from 'node:fs'
import { Kraken } from './src/feed/kraken.ts'
import type { Coin } from './src/feed/venues.ts'

const [seconds, file] = process.argv.slice(2)
const kept: string[] = []

for (const coin of ['BTC', 'ETH', 'SOL'] as Coin[]) {
  const kraken = new Kraken(coin, 25)
  const [{ url, hello }] = kraken.sockets
  const socket = new WebSocket(url)
  let messages = 0
  let wrong = 0
  let first = ''
  const host = { trade() {}, fetch() {}, resync: () => void wrong++ }
  socket.onopen = () => hello.forEach((message) => socket.send(JSON.stringify(message)))
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.channel !== 'book') return
    kraken.message(message, host)
    if (file && messages < 140) kept.push(data)
    messages++
    if (wrong && !first) {
      const { bids, asks } = kraken.book
      first = [bids, asks].map((side) => side.prices.slice(0, side.length).reverse().slice(0, 10).join(' ')).join('\\n    ')
    }
  }
  setTimeout(() => {
    socket.close()
    console.log(\`\${coin} \${String(messages).padStart(5)} messages \${String(wrong).padStart(5)} wrong\`)
    if (first) console.log(\`  first wrong book, best bids and asks:\\n    \${first}\`)
  }, Number(seconds) * 1000)
}

if (file) process.on('exit', () => writeFileSync(file, kept.join('\\n') + '\\n'))
`
