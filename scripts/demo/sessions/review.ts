import { toolsFor, type WorkingCopy } from '../copy.ts'
import { Story, think, type DemoFile } from '../story.ts'

const FEED = 'src/feed/feed.ts'
const TESTS = 'tests/unit/feed.test.ts'
const FILES = ['protocol', 'venues', 'feed', 'book', 'walk', 'binance', 'bybit', 'okx', 'hyperliquid', 'coinbase', 'kraken', 'crc32'] // prettier-ignore

/** A second look at a part that everything depends on. */
export function review(copy: WorkingCopy): DemoFile[] {
  copy.reset()
  const now = `    const now = performance.now()\n    this.#crossedSince =`
  const guard = copy.take(FEED, `    // While waiting to reconnect`, now)
  const next = `})\n\ntest('keeps quiet connections open`
  const again = copy.take(TESTS, `  // Checking goes on ten times a second.`, next)
  copy.settle()

  const { read, grep, run, edit, write } = toolsFor(copy)
  const s = new Story({
    title: 'Review of the exchange connections',
    model: 'claude-fable-5-2',
    started: '2026-12-27T15:30:00Z',
    seed: 47,
  })
  s.ask(
    `Everything on the page depends on src/feed. Read it as if somebody else had written it. What would you not let through? Don't change anything yet.`,
  )
  s.do(...FILES.map((name) => read(`src/feed/${name}.ts`)))
  s.do(think(5200), read(TESTS), grep('\\.check\\(|new Feed\\(', '.'))
  s.do(
    think(2600),
    `One thing in \`feed.ts\` looks serious. I'd rather see it happen than claim it.`,
    write('tests/unit/scratch.test.ts', SCRATCH),
  )
  s.do(run('Let a book stay crossed for a minute', 'npx vitest run scratch', 1.1))
  s.do(run('Remove the experiment', 'rm tests/unit/scratch.test.ts && git status --short', 0.1))
  s.do(
    think(1200),
    `One thing I would not let through, and two that can wait.

**A feed can stay dead for good.** \`src/feed/feed.ts\`, in \`check\`. If a book stays crossed for two seconds, \`check\` closes the connection and plans the next attempt. But the old book is still there, and still crossed. \`check\` runs ten times a second, so a moment later it does the same again: it clears the planned attempt and plans a new one, further away. In my experiment a minute passed without a second connection. The page would say "Reconnecting" until somebody reloads it. While a feed waits, \`check\` has nothing to check and should return.

**Can wait: failed snapshots.** \`#fetch\` tries again every 5 seconds for as long as it fails. If an exchange refuses because we asked too often, that keeps the block alive. Connections already wait longer each time.

**Can wait: very small prices.** \`decimals\` in \`kraken.ts\` counts digits after the dot. A price like 0.0000001 turns into "1e-7", which has no dot. None of our four coins is anywhere near that.

What I liked: each exchange notices on its own that it has missed something, and everything after that is one path, \`#reconnect\`. That is why a mistake in it matters so much.`,
  )
  s.ask(
    `Good catch, that explains the evening when OKX never came back. Fix the first one and leave the other two.`,
  )
  s.do(
    edit(FEED, now, guard + now),
    edit(
      TESTS,
      `  expect(sockets[0].closed).toBe(true)\n${next}`,
      `  expect(sockets[0].closed).toBe(true)\n${again}${next}`,
    ),
  )
  s.do(
    run('Run the tests for connections', 'npx vitest run feed', 1.1),
    run('Check the types', 'npx tsc', 2.2),
  )
  s.do(run('Make sure that the test needs the fix', CONFIRM, 1.3))
  s.do(
    `Fixed. While a feed waits for its next attempt, \`check\` returns at once, so nothing pushes the attempt back.

The test for crossed books now goes on for another half second after the connection is closed, and expects a second one. Without the fix it fails, with it all tests for connections pass.`,
  )
  return s.finish()
}

const SCRATCH = `import { expect, test, vi } from 'vitest'
import { Feed } from '../../src/feed/feed.ts'

test('reconnects after a book has stayed crossed', () => {
  vi.useFakeTimers()
  const sockets: any[] = []
  vi.stubGlobal(
    'WebSocket',
    class {
      constructor() {
        sockets.push(this)
      }
      send() {}
      close() {}
    },
  )
  const feed = new Feed('bybit', 'BTC', () => {})
  const data = { u: 1, b: [['102', '1']], a: [['101', '1']] }
  sockets[0].onopen()
  sockets[0].onmessage({ data: JSON.stringify({ topic: 'orderbook.1000.BTCUSDT', type: 'snapshot', data }) })
  // The page calls this ten times a second.
  for (let i = 0; i < 600; i++) {
    vi.advanceTimersByTime(100)
    feed.check()
  }
  console.log('connections after a minute:', sockets.length, ' attempts counted:', feed.resyncs)
  expect(sockets.length).toBeGreaterThan(1)
})
`

const CONFIRM = `git stash push -q ${FEED} && npx vitest run feed 2>&1 | grep -E "×|Tests"; git stash pop -q && git status --short`
