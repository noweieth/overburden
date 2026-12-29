import { toolsFor, type WorkingCopy } from '../copy.ts'
import { Story, type DemoFile } from '../story.ts'

/** A question with a short answer. */
export function question(copy: WorkingCopy): DemoFile[] {
  copy.reset()
  const { read, grep } = toolsFor(copy)
  const s = new Story({
    title: 'How deep each exchange shows its book',
    model: 'claude-haiku-5-5',
    started: '2026-12-28T18:02:00Z',
    seed: 61,
  })
  s.ask(`How much of its book does each exchange show us, and which file decides that?`)
  s.do(grep('limit=|sz=|DEPTH|orderbook\\.|level2|nSigFigs|ROUNDINGS', 'src/feed'))
  s.do(read('README.md', 23, 14))
  s.do(
    `| Exchange | What we get | Reaches on BTC | Set in |
| :-- | :-- | --: | :-- |
| Binance | 1,000 levels, plus every change | 0.3% | \`src/feed/binance.ts\` |
| Bybit | 1,000 levels | 0.4% | \`src/feed/bybit.ts\` |
| OKX | 400 levels live, the rest every 5 seconds | 1.5% | \`src/feed/okx.ts\` |
| Hyperliquid | 20 levels at three roundings | 4% | \`src/feed/hyperliquid.ts\` |
| Coinbase | The whole book | All of it | \`src/feed/coinbase.ts\` |
| Kraken | 1,000 levels | 8% | \`src/feed/kraken.ts\` |

The page only uses the nearest 1% of it. That limit is \`REACH\` in \`src/chart/curve.ts\`.`,
  )
  s.ask(`And why don't we take more from Binance?`, { after: 2.1 })
  s.do(read('src/feed/binance.ts', 25, 30))
  s.do(
    `Because it does not offer more. A snapshot of the futures book stops at 1,000 levels, and on BTC the prices are so close together that this is only 0.3%.

The changes that come after it do reach further. They are kept, so the book grows a little beyond the snapshot while the page is open. That is why a new snapshot is folded in every 15 seconds instead of replacing the book.`,
  )
  return s.finish()
}
