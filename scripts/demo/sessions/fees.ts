import type { Use } from '../claude.ts'
import { browserFor, toolsFor, type View, type WorkingCopy } from '../copy.ts'
import { Story, think, type DemoFile } from '../story.ts'

/** The long session that the demo starts with. */
export async function fees(copy: WorkingCopy): Promise<DemoFile[]> {
  copy.reset()
  const { read, grep, run, start, edit, write } = toolsFor(copy)
  const { open, look, evaluate, resize, night } = browserFor(copy)
  const s = new Story({
    title: 'Include trading fees in the cost of an order',
    model: 'claude-opus-5-6',
    started: '2026-12-29T08:41:00Z',
    seed: 11,
  })

  // Looking around
  s.ask(
    `The page says what slippage costs, but not the fees, and for small orders the fees are the bigger part. I want them in the cost, and also in the way an order is split. Look around first and tell me how you would do it. Don't change anything yet.`,
  )
  s.do(
    `I'll start where the cost is worked out, and follow it to the page.`,
    grep('slippage|shares|\\bcost\\b'),
    read('src/chart/order.ts'),
  )
  s.do(read('src/chart/history.ts'), read('src/chart/curve.ts'))
  s.do(read('src/chart/column.ts'), read('src/feed/venues.ts'))
  s.do(read('src/ui/Headline.tsx'), read('src/ui/Exchanges.tsx'))
  s.do(read('src/ui/App.tsx'))
  s.do('The pink line is drawn somewhere else.', grep('distanceFor|priceFor|depthTo'))
  s.do(read('src/ui/contour.ts'), read('src/ui/painter.ts'))
  s.do(read('src/ui/overlay.ts'))
  s.do(read('tests/unit/order.test.ts'), read('tests/unit/helpers.ts'))
  s.do(run('See what the project depends on', 'cat package.json package-lock.json'))
  s.do(run('Run the unit tests', 'npm test', 4))
  s.do(think(2600), PLAN)

  // The sums
  s.ask(
    `Good plan. Start with the first tier: Binance 0.05%, Bybit 0.055%, OKX 0.05%, Hyperliquid 0.045%, Coinbase 0.4%, Kraken 0.25%. And check the sums against raw books from the exchanges, not only against our own curves.`,
  )
  s.do(
    `The fees get a file of their own. First I only add them up, and write the test that should fail because of it.`,
    write('src/chart/fees.ts', FEES),
    edit(
      'src/chart/order.ts',
      `import { distanceFor, isPresent,`,
      `import type { Fees } from './fees.ts'\nimport { distanceFor, isPresent,`,
    ),
    edit(
      'src/chart/order.ts',
      `  /** The same in dollars. */\n  cost: number\n}`,
      `  /** The same in dollars. */\n  cost: number\n  /** Trading fees in dollars. */\n  fees: number\n}`,
    ),
  )
  s.do(
    edit('src/chart/order.ts', FILL_START, FILL_START.replace('usd: number)', 'usd: number, fees: Fees)')),
    edit(
      'src/chart/order.ts',
      `return { move, atMost, slippage: Infinity, cost: Infinity }`,
      `return { move, atMost, slippage: Infinity, cost: Infinity, fees: Infinity }`,
    ),
    edit(
      'src/chart/order.ts',
      `  return { move, atMost, slippage: cost / usd, cost }\n}`,
      `  const paid = VENUES.reduce(
    (sum, _, venue) => sum + (enabled[venue] ? depthTo(column, venue, side, move) * fees[venue] : 0),
    0,
  )
  return { move, atMost, slippage: cost / usd, cost, fees: paid }\n}`,
    ),
  )
  s.do(edit('src/chart/order.ts', ROUTE, ROUTE_WITH_FEES))
  s.do(run('Check the types', 'npx tsc', 2.4))
  s.do(
    `The tests that are not about fees pass none.`,
    run(
      'Pass no fees in the old tests',
      `perl -pi -e 's/route\\((column|cut), (enabled|only\\(0, 4\\)), (side|0|1), (usd|10e6|6e6|1e12)\\)/route($1, $2, $3, $4, free)/g' tests/unit/order.test.ts && git diff --stat`,
      0.3,
    ),
    edit(
      'tests/unit/order.test.ts',
      `const enabled = only(0, 1, 4)\n`,
      `const enabled = only(0, 1, 4)\nconst free = VENUES.map(() => 0)\n`,
    ),
    edit(
      'tests/unit/order.test.ts',
      `import { distanceFor } from '../../src/chart/history.ts'\n`,
      `import { DEFAULT_FEES } from '../../src/chart/fees.ts'\nimport { distanceFor } from '../../src/chart/history.ts'\n`,
    ),
    edit(
      'tests/unit/order.test.ts',
      `import { columnOf,`,
      `import { VENUES } from '../../src/feed/venues.ts'\nimport { columnOf,`,
    ),
  )
  s.do(
    edit(
      'tests/unit/order.test.ts',
      `test('an order nobody can fill has no price'`,
      `${FEE_TESTS}\ntest('an order nobody can fill has no price'`,
    ),
  )
  s.do(run('Run the tests for orders', 'npx vitest run order', 1.2))
  s.do(
    think(3300),
    `Both new tests fail, as they should: the old split still goes equally far into every book. Now the split itself. For a given limit, every exchange is filled until distance plus fee reaches it. The limit that fits the order can be found by halving.`,
    edit(
      'src/chart/order.ts',
      /* From the start of `fill` to the end of the file. */ after(
        copy,
        'src/chart/order.ts',
        'function fill(',
      ),
      SPLIT,
    ),
    edit(
      'src/chart/order.ts',
      `import { distanceFor, isPresent, shownTo, type Enabled } from './history.ts'`,
      `import { isPresent, shownTo, type Enabled } from './history.ts'`,
    ),
  )
  s.do(run('Run the tests for orders', 'npx vitest run order', 1.2))
  s.do(run('Run all unit tests', 'npm test', 3.8), run('Check the types', 'npx tsc', 2.4))
  s.do(
    `What is left are the two places that still ask the old way, the page and the benchmark. Before that, the raw books.`,
    run(
      'Download the book from Binance',
      'curl -s "https://fapi.binance.com/fapi/v1/depth?symbol=BTCUSDT&limit=500"',
      0.7,
    ),
  )
  s.do(
    run(
      'Download the book from Kraken',
      'curl -s "https://api.kraken.com/0/public/Depth?pair=BTCUSD&count=500"',
      0.6,
    ),
  )
  s.do(
    `A small script can do it: it fills an order by hand, one level after the other, always taking the cheapest one including the fee.`,
    write('check.ts', CHECK),
  )
  const check = run('Compare with orders filled by hand', 'node check.ts', 1.9)
  s.do(check)
  s.do(run('Remove the script', 'rm check.ts && git status --short', 0.2))
  s.do(
    `The split now counts fees, and it holds up against raw books from Binance and Kraken:

\`\`\`
${check.result}
\`\`\`

The small difference comes from our curves: they have 256 points a side, a raw book has every level.

With these fees, Kraken and Coinbase take no part in most orders. Their books are deep, but going there costs five to eight times as much. They join once the other books are used up to about 0.2%.`,
  )

  // Three questions for three agents
  let agreed = ''
  s.ask(
    `Interesting, I didn't expect Coinbase to drop out completely. Before you touch the page, three things I want to be sure about: does anything else assume that all books are filled to the same distance? Are the books themselves right at the moment? And what does someone with a screen reader get from the table?`,
  )
  s.do(
    `These don't depend on each other, so I'll look into them at the same time.`,
    ...s.agents(
      {
        description: 'Find code that assumes one distance',
        prompt: `In /home/mai/isobath, src/chart/order.ts now splits an order so that distance plus fee is the same on every exchange. Before, the distance alone was the same. Find every other place that still assumes one distance for all books, or that works out the reach of an order on its own. Look at the code and at the words in the README and on the page. Don't change anything. Answer with a list of places, and say for each whether it is wrong now or still fine.`,
        work(step) {
          step(grep('distanceFor|priceFor|reachFor|depthAt'), grep('split|equally|worst fill', '.'))
          step(read('src/ui/contour.ts'), read('src/chart/order.ts'))
          step(read('src/ui/overlay.ts', 295, 90))
          step(read('src/ui/painter.ts', 170, 80), grep('orderContour|contours'))
          step(grep('route\\(', '.'), read('scripts/bench.ts', 95, 25))
          step(read('README.md'))
          return `Three places are wrong now, two are fine.

Wrong:
- \`src/ui/contour.ts\`: the pink line uses \`distanceFor\`, which knows no fees. It will be closer to the price than the sentence says.
- \`src/ui/overlay.ts\`, in \`drawSection\`: the pink corner in the cross-section also uses \`distanceFor\`.
- \`README.md\`, "Following six order books": says that an order "goes equally far into every book". The list under "What it leaves out" starts with trading fees.

Fine:
- The depth lines in \`painter.ts\` are about sizes, not about an order. They should stay without fees.
- \`scripts/bench.ts\` calls \`route\` with four arguments and has to pass fees, but assumes nothing.`
        },
      },
      {
        description: 'Compare the books with the exchanges',
        prompt: `In /home/mai/isobath, check that our order books match the exchanges right now. "npm run verify -- BTC" follows a coin for 20 seconds and compares it with fresh snapshots. Run it for BTC and ETH. If an exchange is below 99%, read scripts/verify.ts and find out whether our book is wrong or the comparison is. Don't change anything. Answer with the numbers for each exchange, and with anything that looks wrong.`,
        work(step) {
          const btc = run('Compare the Bitcoin books', 'npm run verify -- BTC', 23)
          step(btc)
          const eth = run('Compare the Ether books', 'npm run verify -- ETH', 23)
          step(eth)
          step(read('scripts/verify.ts'))
          const table = (output: unknown) => String(output).split('\n\n').at(-1)!
          const levels = [...`${table(btc.result)}\n${table(eth.result)}`.matchAll(/(\d+) of +(\d+)/g)]
          const count = (group: number) => levels.reduce((sum, found) => sum + Number(found[group]), 0)
          agreed = ((100 * count(1)) / count(2)).toFixed(1)
          return `The books are right.

Bitcoin:
\`\`\`
${table(btc.result)}
\`\`\`

Ether:
\`\`\`
${table(eth.result)}
\`\`\`

Levels that don't match are near the price and changed in the moment between our copy and the snapshot. \`scripts/verify.ts\` already picks the closest moment, so this is as good as the comparison gets.`
        },
      },
      {
        description: 'Check the table for screen readers',
        prompt: `In /home/mai/isobath, look at what a screen reader gets from the table of exchanges (src/ui/Exchanges.tsx) and from the sentence above the chart (src/ui/Headline.tsx). A column with fees will be added, and people may be able to edit it later. Don't change anything. Answer with what is good, what is missing, and what the new column needs.`,
        work(step) {
          step(read('src/ui/Exchanges.tsx'), read('src/ui/Headline.tsx'), read('src/ui/Choice.tsx'))
          step(grep('aria-|role=|<th|<label'), read('src/style.css', 270, 80))
          step(grep('getByRole|getByLabel', 'tests/e2e'))
          return `Good:
- It is a real table, with \`scope\` on every heading, so each number is read together with its exchange and its column.
- The bar in the share column is an empty \`span\`. Nothing is read for it, and the percentage follows as text.
- The words in the sentence are real \`select\` elements with labels.

Missing: nothing that matters for this change.

The new column needs a heading with \`scope="col"\`. If the fee becomes a field, it needs a label of its own that names the exchange, such as "Fee on Binance in percent", because the column heading is not read as the name of a field.`
        },
      },
    ),
  )
  s.do(
    `1. **One distance for all books.** Two drawings still assume it: the pink line, and the pink corner in the cross-section. Both will follow the new split. The README has two sentences to correct as well.
2. **The books are right.** Compared with fresh snapshots just now, ${agreed}% of all levels had the same price and size. The rest changed in the moment between the two.
3. **Screen readers** get a proper table, where every number is read with its exchange and column. If the fee can be edited, the field needs its own label.

I'll go on with the page.`,
  )

  // The page
  s.ask(`Yes, go on.`, { after: 1.2 })
  s.do(
    `First the pink line. \`Contour\` gets the fees, and uses the new split when it has them.`,
    edit(
      'src/ui/contour.ts',
      `import { PRICE } from '../chart/column.ts'\n`,
      `import { PRICE } from '../chart/column.ts'\nimport type { Fees } from '../chart/fees.ts'\nimport { reachFor } from '../chart/order.ts'\n`,
    ),
    edit('src/ui/contour.ts', `  #enabled: Enabled = []\n`, `  #enabled: Enabled = []\n  #fees?: Fees\n`),
    edit(
      'src/ui/contour.ts',
      `  /** Picks the order size. Anything already worked out stays valid until this changes. */
  use(history: History, enabled: Enabled, usd: number) {
    if (history === this.#history && enabled === this.#enabled && usd === this.#usd) return this
    this.#history = history
    this.#enabled = enabled
`,
      `  /**
   * Picks the order size. Anything already worked out stays valid until this changes. With fees, the line
   * shows an order that is split between the exchanges. Without, it shows how much there is.
   */
  use(history: History, enabled: Enabled, usd: number, fees?: Fees) {
    const same = history === this.#history && enabled === this.#enabled && fees === this.#fees
    if (same && usd === this.#usd) return this
    this.#history = history
    this.#enabled = enabled
    this.#fees = fees
`,
    ),
    edit(
      'src/ui/contour.ts',
      `      const distance = distanceFor(column, this.#enabled, this.side, this.#usd)\n`,
      `      const distance = this.#fees
        ? Math.max(...(reachFor(column, this.#enabled, this.side, this.#usd, this.#fees) ?? [Infinity]))
        : distanceFor(column, this.#enabled, this.side, this.#usd)\n`,
    ),
  )
  s.do(
    edit(
      'src/ui/painter.ts',
      `import type { Enabled } from '../chart/history.ts'\n`,
      `import type { Fees } from '../chart/fees.ts'\nimport type { Enabled } from '../chart/history.ts'\n`,
    ),
    edit(
      'src/ui/painter.ts',
      `  enabled: Enabled\n  order: Order\n`,
      `  enabled: Enabled\n  fees: Fees\n  order: Order\n`,
    ),
    edit(
      'src/ui/painter.ts',
      `const { session, enabled, order, cursor, theme } = this.#state`,
      `const { session, enabled, fees, order, cursor, theme } = this.#state`,
    ),
    edit(
      'src/ui/painter.ts',
      `.use(history, enabled, order.usd),`,
      `.use(history, enabled, order.usd, fees),`,
    ),
  )
  s.do(
    `The corner in the cross-section can take its height from the same line.`,
    edit(
      'src/ui/overlay.ts',
      `      const distance = distanceFor(column, enabled, order.side, order.usd)
      const at = toY(scene, mid * (1 + (order.side ? distance : -distance)))
`,
      `      const at = toY(scene, scene.orderContour.at(shown))\n`,
    ),
    edit('src/ui/overlay.ts', `import { distanceFor, isPresent,`, `import { isPresent,`),
  )
  s.do(
    `Then the sentence and the table.`,
    edit('src/ui/Headline.tsx', BEST, BEST_WITH_FEES),
    edit(
      'src/ui/Headline.tsx',
      `      {past ? 'would have cost' : 'would cost'} {wholeDollars(fill.cost)}\n`,
      `      {past ? 'would have cost' : 'would cost'} {wholeDollars(fill.cost)} and fees {wholeDollars(fill.fees)}\n`,
    ),
    edit(
      'src/ui/Headline.tsx',
      `        (best.cost < Infinity
          ? \`, or \${wholeDollars(best.cost)} on \${best.name}, the best one alone\``,
      `        (best.total < Infinity
          ? \`, or \${wholeDollars(best.total)} together on \${best.name}, the best one alone\``,
    ),
  )
  s.do(
    edit(
      'src/ui/Exchanges.tsx',
      `import { isPresent, type Enabled } from '../chart/history.ts'\n`,
      `import type { Fees } from '../chart/fees.ts'\nimport { isPresent, type Enabled } from '../chart/history.ts'\n`,
    ),
    edit('src/ui/Exchanges.tsx', `  enabled: Enabled\n`, `  enabled: Enabled\n  fees: Fees\n`),
    edit(
      'src/ui/Exchanges.tsx',
      `column, fill, enabled, feeds, live, onToggle }`,
      `column, fill, enabled, fees, feeds, live, onToggle }`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `            <th scope="col">Move if sent here alone</th>\n`,
      `            <th scope="col">Move if sent here alone</th>\n            <th scope="col">Fee</th>\n`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `                    <td>{alone && <Move {...alone} />}</td>\n`,
      `                    <td>{alone && <Move {...alone} />}</td>\n                    <td>{percent(fees[venue])}</td>\n`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `<td colSpan={6} className="missing">`,
      `<td colSpan={7} className="missing">`,
    ),
  )
  s.do(run('Check the types', 'npx tsc', 2.3))
  s.do(
    edit(
      'src/ui/App.tsx',
      `import { REACH } from '../chart/curve.ts'\n`,
      `import { REACH } from '../chart/curve.ts'\nimport { DEFAULT_FEES } from '../chart/fees.ts'\n`,
    ),
    edit(
      'src/ui/App.tsx',
      `route(column, enabled, order.side, order.usd)`,
      `route(column, enabled, order.side, order.usd, DEFAULT_FEES)`,
    ),
    edit(
      'src/ui/App.tsx',
      `                enabled={enabled}\n                order={order}\n`,
      `                enabled={enabled}\n                fees={DEFAULT_FEES}\n                order={order}\n`,
    ),
    edit(
      'src/ui/App.tsx',
      `          enabled={enabled}\n          feeds=`,
      `          enabled={enabled}\n          fees={DEFAULT_FEES}\n          feeds=`,
    ),
    edit(
      'scripts/bench.ts',
      `route(column, everyone, 0, 20e6)`,
      `route(column, everyone, 0, 20e6, DEFAULT_FEES)`,
    ),
  )
  s.do(run('Check the types', 'npx tsc', 2.3), grep('^import', 'scripts/bench.ts'))
  s.do(
    edit(
      'scripts/bench.ts',
      `import { route } from '../src/chart/order.ts'\n`,
      `import { DEFAULT_FEES } from '../src/chart/fees.ts'\nimport { route } from '../src/chart/order.ts'\n`,
    ),
  )
  s.do(run('Check the types and run the tests', 'npx tsc && npm test', 6.1))
  s.do(`Now I want to see it.`, start('Start the page', 'npm run dev'))
  s.do(open('coin=BTC&sell=20000000&recording'))
  s.do(await look())
  s.do(
    think(900),
    `The sentence reads well. The corner of the pink line used to sit on the edge of the books and is inside them now. I want to be sure that this is right, and not a mistake.`,
    await evaluate(READ_PAGE),
  )
  s.do(run('Work out the same order without the page', SAME_ORDER, 0.6))
  s.do(
    think(1500),
    `It is right. At that distance the six books hold more than the order needs, but the rest belongs to Kraken and Coinbase, where the fee is too high. The sentence, the line and a separate calculation agree.

A small order should show the difference best.`,
    open('coin=BTC&sell=1000000&recording'),
  )
  s.do(await look({ query: 'coin=BTC&sell=1000000&recording' }))
  s.do(open('coin=ETH&buy=50000000&recording'))
  s.do(await look({ query: 'coin=ETH&buy=50000000&recording' }))
  s.do(night())
  s.do(await look({ query: 'coin=ETH&buy=50000000&recording', night: true }))
  s.do(run('Check the formatting', 'npx prettier --check src tests scripts', 1.1))
  s.do(
    `The fees are on the page:

- **The sentence** now says "Slippage would have cost … and fees …", and compares the split with the best exchange alone, fees included.
- **The table** has a column with the fee of each exchange.
- **The pink line** and the corner in the cross-section follow the new split.

One thing will look new to people who know the page: the pink corner no longer touches the edge of the books. The part beyond it belongs to exchanges that are too expensive for this order.

All unit tests pass. The browser tests and the README are still to do.`,
  )

  // Lunch, which is longer than the cache lasts
  s.ask(
    `Back from a meeting. This is how it looks on my phone. I have to scroll the table sideways to see the fee, and I'd rather see that than the depth.`,
    {
      after: 78,
      images: [await copy.picture(PHONE)],
    },
  )
  s.do(
    `The fee is the last column, so a phone cuts it off first. I'll put it right after the name.`,
    read('src/ui/Exchanges.tsx', 24, 75),
    read('src/style.css'),
  )
  s.do(
    edit(
      'src/ui/Exchanges.tsx',
      `            <th scope="col">Exchange</th>\n`,
      `            <th scope="col">Exchange</th>\n            <th scope="col">Fee</th>\n`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `            <th scope="col">Move if sent here alone</th>\n            <th scope="col">Fee</th>\n`,
      `            <th scope="col">Move if sent here alone</th>\n`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `                    <td>{alone && <Move {...alone} />}</td>\n                    <td>{percent(fees[venue])}</td>\n`,
      `                    <td>{alone && <Move {...alone} />}</td>\n`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `                {present ? (\n                  <>\n`,
      `                <td>{percent(fees[venue])}</td>\n                {present ? (\n                  <>\n`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `<td colSpan={7} className="missing">`,
      `<td colSpan={6} className="missing">`,
    ),
  )
  s.do(resize(390, 844))
  s.do(await look(PHONE))
  s.do(
    `The fee is there now, next to the price. The share of the order is what people look for next, and it is still outside. On a phone it can come before the depth.`,
    edit('src/style.css', PHONE_CELLS, PHONE_ORDER),
    edit(
      'src/ui/Exchanges.tsx',
      `            <th scope="col">Bids within 0.1%</th>
            <th scope="col">Asks within 0.1%</th>
            <th scope="col">Share of this order</th>
            <th scope="col">Move if sent here alone</th>
`,
      `            <th scope="col" className="deep">
              Bids within 0.1%
            </th>
            <th scope="col" className="deep">
              Asks within 0.1%
            </th>
            <th scope="col">Share of this order</th>
            <th scope="col" className="deep">
              Move if sent here alone
            </th>
`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `                    <td>{measuredDollars(depthTo(column, venue, 0, NEAR))}</td>
                    <td>{measuredDollars(depthTo(column, venue, 1, NEAR))}</td>
`,
      `                    <td className="deep">{measuredDollars(depthTo(column, venue, 0, NEAR))}</td>
                    <td className="deep">{measuredDollars(depthTo(column, venue, 1, NEAR))}</td>
`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `                    <td>{alone && <Move {...alone} />}</td>\n`,
      `                    <td className="deep">{alone && <Move {...alone} />}</td>\n`,
    ),
  )
  s.do(await look(PHONE))
  s.do(`The share is still cut off. How much too wide is the table?`, await evaluate(OVERFLOW, PHONE))
  s.do(
    `The bar next to the share keeps 170 pixels free. On a phone the number is enough.`,
    edit('src/style.css', PHONE_ORDER, PHONE_BAR),
  )
  s.do(await look(PHONE), await evaluate(OVERFLOW, PHONE))
  s.do(resize(1100, 860))
  s.do(await look())
  s.do(run('Run the unit tests', 'npm test', 3.6), run('Check the types', 'npx tsc', 2.2))
  s.do(
    `On a phone the table now shows the exchange, its fee, the price and the share of the order, and fits without scrolling. The depth columns and the move are left out there, because the chart shows them. On wider screens nothing is missing, and the fee stands right after the name.`,
  )

  // Editing
  s.ask(
    `Much better. Not everyone pays the first tier, so let people change the fees right there in the table. Keep them on the device, but not in the link. What somebody pays is nobody else's business.`,
  )
  s.do(read('src/ui/settings.ts'), read('src/ui/App.tsx', 30, 45))
  s.do(
    edit(
      'src/ui/settings.ts',
      `import { COIN_SETTINGS } from '../chart/coins.ts'\nimport { COINS, type Coin } from '../feed/venues.ts'\n`,
      `import { COIN_SETTINGS } from '../chart/coins.ts'\nimport { DEFAULT_FEES, type Fees } from '../chart/fees.ts'\nimport { COINS, VENUES, type Coin } from '../feed/venues.ts'\n`,
    ),
    edit(
      'src/ui/settings.ts',
      `const PALETTE_KEY = 'isobath-palette'\n`,
      `const PALETTE_KEY = 'isobath-palette'\nconst FEES_KEY = 'isobath-fees'\n`,
    ),
    edit(
      'src/ui/settings.ts',
      `  localStorage.setItem(PALETTE_KEY, palette)\n}\n`,
      `  localStorage.setItem(PALETTE_KEY, palette)\n}\n${FEE_SETTINGS}`,
    ),
  )
  s.do(
    edit('src/ui/App.tsx', `import { DEFAULT_FEES } from '../chart/fees.ts'\n`, ``),
    edit(
      'src/ui/App.tsx',
      `import { readSettings, writeSettings, type Palette, type Settings } from './settings.ts'`,
      `import {
  readFees,
  readSettings,
  writeFees,
  writeSettings,
  type Palette,
  type Settings,
} from './settings.ts'`,
    ),
    edit(
      'src/ui/App.tsx',
      `  const [cursor, setCursor] = useState<number | null>(null)\n`,
      `  const [fees, setFees] = useState(readFees)\n  const [cursor, setCursor] = useState<number | null>(null)\n`,
    ),
    edit(
      'src/ui/App.tsx',
      `  useEffect(() => writeSettings(settings), [settings])\n`,
      `  useEffect(() => writeSettings(settings), [settings])\n  useEffect(() => writeFees(fees), [fees])\n`,
    ),
    edit('src/ui/App.tsx', `order.usd, DEFAULT_FEES)`, `order.usd, fees)`),
    edit(
      'src/ui/App.tsx',
      `                fees={DEFAULT_FEES}\n                order=`,
      `                fees={fees}\n                order=`,
    ),
    edit(
      'src/ui/App.tsx',
      `          fees={DEFAULT_FEES}\n          feeds={session?.feeds ?? []}\n`,
      `          fees={fees}\n          feeds={session?.feeds ?? []}\n`,
    ),
    edit(
      'src/ui/App.tsx',
      `          onToggle={toggle}\n`,
      `          onToggle={toggle}\n          onFee={(venue, fee) => setFees((now) => now.map((each, i) => (i === venue ? fee : each)))}\n`,
    ),
  )
  s.do(
    edit(
      'src/ui/Exchanges.tsx',
      `  onToggle: (venue: number) => void\n`,
      `  onToggle: (venue: number) => void\n  onFee: (venue: number, fee: number) => void\n`,
    ),
    edit('src/ui/Exchanges.tsx', `feeds, live, onToggle }`, `feeds, live, onToggle, onFee }`),
    edit(
      'src/ui/Exchanges.tsx',
      `                <td>{percent(fees[venue])}</td>\n`,
      `                <td>\n                  <FeeField fee={fees[venue]} onChange={(fee) => onFee(venue, fee)} />\n                </td>\n`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `function Move({ move, atMost }: Fill) {`,
      `${FEE_FIELD}\nfunction Move({ move, atMost }: Fill) {`,
    ),
    edit(
      'src/style.css',
      `.share {\n  min-width: 170px;\n}\n`,
      `.fee {\n  width: 52px;\n  font: inherit;\n  color: inherit;\n  text-align: right;\n  background: none;\n  border: 0;\n  border-bottom: 1px solid var(--rule);\n}\n\n.share {\n  min-width: 170px;\n}\n`,
    ),
  )
  s.do(run('Check the types', 'npx tsc', 2.2))
  s.do(await look())
  s.do(
    `The field cuts off 0.055, because the browser keeps room for its arrows.`,
    edit(
      'src/style.css',
      `.fee {\n  width: 52px;\n`,
      `.fee::-webkit-inner-spin-button {\n  appearance: none;\n}\n\n.fee {\n  width: 52px;\n`,
    ),
  )
  s.do(await look())
  s.do(
    think(1100),
    `Now I change a fee the way a person would, and see whether the sentence follows.`,
    await evaluate(TYPE_FEE),
  )
  s.do(
    `The split changes at once: with the lower fee, Kraken takes a part of the order. The link has no fees in it. After loading the page again they should still be there.`,
    await evaluate(STORED_FEES, { before: TYPE_FEE }),
  )
  s.do(
    run('Run the unit tests', 'npm test', 3.6),
    run('Check the formatting', 'npx prettier --check src', 0.9),
  )
  s.do(
    run('Format it', 'npx prettier --write src tests scripts | grep -v unchanged; git status --short', 1.2),
  )
  s.do(await look({ night: true }))
  s.compact(SUMMARY)
  s.do(
    `Fees can now be typed into the table. The sentence, the split and the pink line follow while you type. They are kept on the device under their own key, and the link does not contain them.

A field that is empty or negative counts as no fee.`,
  )

  // Speed
  s.ask(`Dragging in the cross-section feels slower than before. Can you check?`)
  s.do(
    `Every step of a drag changes the order, and the pink line is then worked out again for every column on the screen. I'll measure how long that takes.`,
    read('src/chart/order.ts'),
    write('measure.ts', MEASURE),
  )
  const slow = run('Measure one step of a drag', 'node measure.ts', 1.4)
  s.do(slow)
  s.do(
    think(1900),
    `You are right. A step took a fraction of a millisecond before, and now it takes ${milliseconds(slow)}. A frame at 120 per second has 8.3 for everything. Two reasons: it halves the limit 40 times, though a hundred-thousandth of a percent is reached much sooner, and every time it creates two arrays.`,
    edit('src/chart/order.ts', FILLED, FILLED_FAST),
    edit(
      'src/chart/order.ts',
      `  for (let step = 0; step < 40; step++) {\n`,
      `  while (high - low > 1e-7) {\n`,
    ),
  )
  s.do(run('Measure again and run the tests for orders', 'node measure.ts && npx vitest run order', 1.9))
  s.do(
    think(600),
    `Fast, but too coarse: for a small order the books are so dense near the price that the shares no longer add up. Seven more steps cost little.`,
    edit(
      'src/chart/order.ts',
      `  while (high - low > 1e-7) {\n`,
      `  // Books are dense near the price. Anything coarser shows in the shares of a small order.\n  while (high - low > 1e-9) {\n`,
    ),
  )
  const fast = run(
    'Measure again and run the tests for orders',
    'node measure.ts && npx vitest run order',
    1.9,
  )
  s.do(fast)
  s.do(run('Remove the script and check the types', 'rm measure.ts && npx tsc && git status --short', 2.3))
  const bench = run('Measure all of the work on live messages', 'npm run bench -- BTC', 17)
  s.do(bench)
  s.do(
    `It was slower, and it is fast again. One step of a drag took ${milliseconds(slow)}, because the new split is worked out for every column on the screen. Now it takes ${milliseconds(fast)}, which leaves most of a frame free. The results are the same: all tests pass, including the 500 random splits.`,
  )

  // Finishing
  s.ask(
    `Feels right again. Now the browser tests and the README. Then show me what changed before you commit.`,
  )
  s.do(read('tests/e2e/page.spec.ts'), read('playwright.config.ts'))
  s.do(
    edit(
      'tests/e2e/page.spec.ts',
      `test('a larger order moves the price further'`,
      `${E2E}\ntest('a larger order moves the price further'`,
    ),
  )
  s.do(run('Run the browser tests', 'npx playwright test', 14))
  s.do(read('src/ui/Exchanges.tsx', 60, 85))
  s.do(
    think(800),
    `Two tests fail, for different reasons.

The new one cannot find the field, because it has no label. The check for screen readers asked for one earlier, and I forgot it.

The old one adds up the shares and now meets empty cells: Coinbase and Kraken take no part in this order. Empty is right there, so the test has to allow it.`,
    edit('tests/e2e/page.spec.ts', `sum + parseInt(share), 0)`, `sum + Number(share.replace('%', '')), 0)`),
    edit(
      'src/ui/Exchanges.tsx',
      `<FeeField fee={fees[venue]} onChange=`,
      `<FeeField name={name} fee={fees[venue]} onChange=`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `function FeeField({ fee, onChange }: { fee: number; onChange: (fee: number) => void }) {`,
      `function FeeField({ name, fee, onChange }: { name: string; fee: number; onChange: (fee: number) => void }) {`,
    ),
    edit(
      'src/ui/Exchanges.tsx',
      `        className="fee"\n`,
      `        className="fee"\n        aria-label={\`Fee on \${name} in percent\`}\n`,
    ),
  )
  s.do(
    run(
      'Run the browser tests',
      'npx prettier --write src tests | grep -v unchanged; npx playwright test',
      13,
    ),
  )
  s.do(grep('fee|equally|worst fill|slippage', 'README.md'), read('README.md', 20, 50))
  s.do(
    edit('README.md', README_SPLIT, README_SPLIT_WITH_FEES),
    edit(
      'README.md',
      `- Trading fees, funding, hidden orders, and how other traders would react.\n`,
      `- Funding, hidden orders, and how other traders would react.\n- Discounts on fees. The table starts with each exchange's first tier, and every fee can be changed there.\n`,
    ),
    edit('README.md', `61 unit tests cover`, `63 unit tests cover`),
    edit('README.md', `12 browser tests cover`, `13 browser tests cover`),
  )
  s.do(run('Build the page', 'npm run build', 3.1), run('Run all unit tests', 'npm test', 3.5))
  s.do(run('Show every change', 'git add -A && git diff --cached', 0.2))
  s.do(run('Summarise the changes', 'git diff --cached --stat', 0.1), await look())
  s.do(
    `This is what changed, ready to commit:

| | |
| :-- | :-- |
| \`src/chart/fees.ts\` | The first tier of each exchange |
| \`src/chart/order.ts\` | The split counts distance and fee together |
| \`src/ui/contour.ts\`, \`painter.ts\`, \`overlay.ts\` | The pink line follows the new split |
| \`src/ui/Headline.tsx\`, \`Exchanges.tsx\` | Fees in the sentence, and fields in the table |
| \`src/ui/settings.ts\`, \`App.tsx\` | Fees are kept on the device |
| \`src/style.css\` | The table fits on a phone |
| Tests | 2 new unit tests and 1 new browser test |
| \`README.md\` | How the split works, and what is still left out |

63 unit tests and 13 browser tests pass. The only thing I could not check is a real account: fees with a discount depend on it.`,
  )
  s.ask(`Looks good, commit it.`)
  copy.date = new Date(s.writer.time).toISOString()
  s.do(run('Commit', `git commit -q -m "${COMMIT}" && git log --stat -1`, 0.3))
  s.do(`Committed on main, not pushed.`)
  return s.finish()
}

/** The rest of a file from a text on. */
function after(copy: WorkingCopy, path: string, start: string): string {
  const text = copy.text(path)
  return text.slice(text.indexOf(start)).trimEnd()
}

const PLAN = `Three things change.

1. **The cost.** Every exchange gets a fee, and an order pays it on the part that goes there. That is a small change in \`src/chart/order.ts\`.
2. **The split.** Today an order goes equally far into every book. With fees that is no longer the cheapest way, because a dollar costs its distance from the price *and* the fee. The cheapest split makes the last dollar cost the same everywhere. An exchange with a high fee joins late, or not at all.
3. **The picture.** The pink line and its corner in the cross-section work out one distance for all books (\`src/ui/contour.ts\` and \`src/ui/overlay.ts\`). They have to follow the new split, or the line and the sentence will disagree.

The depth lines stay as they are. They say how much there is, not what it costs.

For the tests I would add the one that matters most: 500 random splits, none of which may be cheaper than ours.

I need one thing from you: which fees to start with.`

const FEES = `import { VENUES, type VenueId } from '../feed/venues.ts'

/** What taking from each book costs, as a fraction of the order. First tier, without discounts. */
const FIRST_TIER: Record<VenueId, number> = {
  binance: 0.0005,
  bybit: 0.00055,
  okx: 0.0005,
  hyperliquid: 0.00045,
  coinbase: 0.004,
  kraken: 0.0025,
}

/** One fee per exchange, in the order of VENUES. */
export type Fees = readonly number[]

export const DEFAULT_FEES: Fees = VENUES.map(({ id }) => FIRST_TIER[id])
`

const FILL_START = `function fill(column: Float32Array, enabled: Enabled, side: 0 | 1, usd: number): Fill {`

const ROUTE = `export function route(column: Float32Array, enabled: Enabled, side: 0 | 1, usd: number): RoutedFill {
  const best = fill(column, enabled, side, usd)
  return {
    ...best,
    shares: VENUES.map((_, venue) =>
      enabled[venue] && best.move < Infinity ? depthTo(column, venue, side, best.move) / usd : 0,
    ),
    alone: VENUES.map((_, venue) =>
      isPresent(column, venue)
        ? fill(
            column,
            VENUES.map((_, other) => other === venue),
            side,
            usd,
          )`

const ROUTE_WITH_FEES = `export function route(
  column: Float32Array,
  enabled: Enabled,
  side: 0 | 1,
  usd: number,
  fees: Fees,
): RoutedFill {
  const best = fill(column, enabled, side, usd, fees)
  return {
    ...best,
    shares: VENUES.map((_, venue) =>
      enabled[venue] && best.move < Infinity ? depthTo(column, venue, side, best.move) / usd : 0,
    ),
    alone: VENUES.map((_, venue) =>
      isPresent(column, venue)
        ? fill(
            column,
            VENUES.map((_, other) => other === venue),
            side,
            usd,
            fees,
          )`

const FEE_TESTS = `test('no other split costs less once fees are included', () => {
  const usd = 10e6
  const { cost, fees, shares } = route(column, enabled, 1, usd, DEFAULT_FEES)
  expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 5)
  for (let attempt = 0; attempt < 500; attempt++) {
    const weights = books.map(() => random() ** 2)
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    const other = books.reduce((sum, { venue }, i) => {
      const part = route(column, only(venue), 1, (usd * weights[i]) / total, DEFAULT_FEES)
      return sum + part.cost + part.fees
    }, 0)
    expect(other).toBeGreaterThan((cost + fees) * (1 - 1e-6))
  }
})

test('an exchange with a high fee only helps with large orders', () => {
  const coinbase = (usd: number) => route(column, enabled, 0, usd, DEFAULT_FEES).shares[4]
  expect(coinbase(1e6)).toBe(0)
  expect(coinbase(30e6)).toBeGreaterThan(0.1)
})
`

const FILLED = `  const filled = (limit: number) =>
    reaches(limit).reduce((sum, reach, venue) => sum + (reach && depthTo(column, venue, side, reach)), 0)
`

const FILLED_FAST = `  const filled = (limit: number) => {
    let sum = 0
    for (let venue = 0; venue < VENUES.length; venue++) {
      const reach = Math.min(REACH, limit - fees[venue])
      if (reach > 0 && enabled[venue] && isPresent(column, venue)) sum += depthTo(column, venue, side, reach)
    }
    return sum
  }
`

const SPLIT = `/**
 * How far an order goes into each book when its last dollar costs the same everywhere. A dollar costs its
 * distance from the mid price and the fee, so an exchange with a high fee joins late, or not at all.
 */
export function reachFor(column: Float32Array, enabled: Enabled, side: 0 | 1, usd: number, fees: Fees) {
  const reaches = (limit: number) =>
    VENUES.map((_, venue) =>
      enabled[venue] && isPresent(column, venue) ? Math.min(REACH, Math.max(0, limit - fees[venue])) : 0,
    )
${FILLED}  let low = 0
  let high = REACH + Math.max(...fees)
  if (filled(high) < usd) return
  for (let step = 0; step < 40; step++) {
    const middle = (low + high) / 2
    if (filled(middle) < usd) low = middle
    else high = middle
  }
  return reaches(high)
}

function fill(column: Float32Array, enabled: Enabled, side: 0 | 1, usd: number, fees: Fees) {
  const found = reachFor(column, enabled, side, usd, fees)
  const reaches = found ?? VENUES.map((_, venue) => (enabled[venue] && isPresent(column, venue) ? REACH : 0))
  const atMost = reaches.some((reach, venue) => reach > 0 && shownTo(column, venue, side) < reach)
  const nothing = VENUES.map(() => 0)
  if (!found)
    return { move: Infinity, atMost, slippage: Infinity, cost: Infinity, fees: Infinity, amounts: nothing }
  // Every dollar pays its own distance from the mid price. Add them up piece by piece.
  let cost = 0
  const amounts = found.map((reach, venue) => {
    const start = curveStart(venue, side)
    let amount = 0
    for (let k = 1; k < SAMPLES && DISTANCE[k - 1] < reach; k++) {
      const from = DISTANCE[k - 1]
      const to = Math.min(DISTANCE[k], reach)
      const end = to < DISTANCE[k] ? depthTo(column, venue, side, to) : column[start + k]
      cost += (end - column[start + k - 1]) * ((from + to) / 2)
      amount = end
    }
    return amount
  })
  const paid = amounts.reduce((sum, amount, venue) => sum + amount * fees[venue], 0)
  return { move: Math.max(...found), atMost, slippage: cost / usd, cost, fees: paid, amounts }
}

/**
 * Splits a market order across the exchanges so that slippage and fees together cost the least, each book
 * measured from its own mid price.
 */
export function route(
  column: Float32Array,
  enabled: Enabled,
  side: 0 | 1,
  usd: number,
  fees: Fees,
): RoutedFill {
  const { amounts, ...best } = fill(column, enabled, side, usd, fees)
  return {
    ...best,
    shares: amounts.map((amount) => amount / usd),
    alone: VENUES.map((_, venue) => {
      if (!isPresent(column, venue)) return
      const only = VENUES.map((_, other) => other === venue)
      const { amounts: _amounts, ...alone } = fill(column, only, side, usd, fees)
      return alone
    }),
  }
}`

const CHECK = `import { DEFAULT_FEES } from './src/chart/fees.ts'
import { route } from './src/chart/order.ts'
import { columnOf, only, type Orders } from './tests/unit/helpers.ts'

type Book = Record<'bids' | 'asks', [price: string, size: string][]>
const load = async (url: string) => (await fetch(url)).json()

const binance: Book = await load('https://fapi.binance.com/fapi/v1/depth?symbol=BTCUSDT&limit=1000')
const answer = await load('https://api.kraken.com/0/public/Depth?pair=BTCUSD&count=500')
const kraken = Object.values(answer.result)[0] as Book

/** Dollars at each distance from the mid price, nearest first. */
function ordersOf(book: Book, side: 'bids' | 'asks'): Orders {
  const mid = (Number(book.bids[0][0]) + Number(book.asks[0][0])) / 2
  return book[side].map(([price, size]) => [Math.abs(Number(price) / mid - 1), Number(price) * Number(size)])
}
const books = { 0: binance, 5: kraken }
const column = columnOf(
  1,
  Object.fromEntries(
    Object.entries(books).map(([venue, book]) => [
      venue,
      { bids: ordersOf(book, 'bids'), asks: ordersOf(book, 'asks') },
    ]),
  ),
)

for (const usd of [500_000, 2_000_000, 5_000_000]) {
  // The cheapest order first, wherever it is.
  const all = Object.entries(books)
    .flatMap(([venue, book]) =>
      ordersOf(book, 'bids').map(([distance, size]) => [distance + DEFAULT_FEES[Number(venue)], size]),
    )
    .sort(([a], [b]) => a - b)
  let left = usd
  let byHand = 0
  for (const [price, size] of all) {
    const taken = Math.min(left, size)
    byHand += taken * price
    left -= taken
  }
  const { cost, fees } = route(column, only(0, 5), 0, usd, DEFAULT_FEES)
  const [ours, exact] = [cost + fees, byHand].map((dollars) => dollars.toFixed(2).padStart(9))
  console.log(\`$\${String(usd).padStart(7)}  by hand $\${exact}  ours $\${ours}\`)
}
`

const BEST = `  const best = fill.alone
    .map((alone, venue) => ({ cost: alone?.cost ?? Infinity, name: VENUES[venue].name }))
    .sort((a, b) => a.cost - b.cost)[0]
`
const BEST_WITH_FEES = `  const best = fill.alone
    .map((alone, venue) => ({ total: alone ? alone.cost + alone.fees : Infinity, name: VENUES[venue].name }))
    .sort((a, b) => a.total - b.total)[0]
`

const READ_PAGE = `() => ({
  heading: document.querySelector('h1').innerText.replace(/\\s+/g, ' '),
  sentence: document.querySelector('.headline p').innerText,
  shares: [...document.querySelectorAll('.share')].map((cell) => cell.innerText || 'none'),
})`

const SAME_ORDER = `node -e "
import { readFileSync } from 'node:fs'
import { DEFAULT_FEES } from './src/chart/fees.ts'
import { route } from './src/chart/order.ts'
import { decodeRecording } from './src/chart/recording.ts'
const { columns } = await decodeRecording(new Uint8Array(readFileSync('public/recordings/BTC.isobath')))
const { move, cost, fees, shares } = route(columns.at(-1), DEFAULT_FEES.map(() => true), 0, 20e6, DEFAULT_FEES)
console.log({ move, cost, fees, shares })
"`

const PHONE: View = { size: [390, 844], before: `() => scrollTo(0, 560)` }

const PHONE_CELLS = `  th,
  td {
    padding-left: 14px;
  }
`
const PHONE_ORDER = `  th,
  td {
    padding-left: 14px;
  }

  /* The chart shows the depth. The table keeps what it cannot show. */
  .deep {
    display: none;
  }
`

const PHONE_BAR = PHONE_ORDER.replace(
  `  .deep {\n    display: none;\n  }\n`,
  `  .deep,\n  .share span {\n    display: none;\n  }\n\n  .share {\n    min-width: 0;\n  }\n`,
)

const OVERFLOW = `() => {
  const table = document.querySelector('.exchanges')
  return { table: table.scrollWidth, visible: table.clientWidth }
}`

const FEE_SETTINGS = `
/** Fees stay on this device. A link should not tell others what somebody pays. */
export function readFees(): Fees {
  const saved = JSON.parse(localStorage.getItem(FEES_KEY) ?? '{}')
  return VENUES.map(({ id }, venue) => (typeof saved[id] === 'number' ? saved[id] : DEFAULT_FEES[venue]))
}

export function writeFees(fees: Fees) {
  const named = Object.fromEntries(VENUES.map(({ id }, venue) => [id, fees[venue]]))
  localStorage.setItem(FEES_KEY, JSON.stringify(named))
}
`

const FEE_FIELD = `/** Shows percent, and keeps a fraction. */
function FeeField({ fee, onChange }: { fee: number; onChange: (fee: number) => void }) {
  return (
    <>
      <input
        className="fee"
        type="number"
        min="0"
        step="0.005"
        value={Number((fee * 100).toFixed(5))}
        onChange={(event) => onChange(Math.max(0, Number(event.target.value)) / 100)}
      />
      %
    </>
  )
}
`

const TYPE_FEE = `() => {
  const field = document.querySelectorAll('.fee')[5]
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '0.04')
  field.dispatchEvent(new Event('input', { bubbles: true }))
  return new Promise((done) =>
    setTimeout(() => done({
      sentence: document.querySelector('.headline p').innerText,
      shares: [...document.querySelectorAll('.share')].map((cell) => cell.innerText || 'none'),
      address: location.search,
    }), 200),
  )
}`

const STORED_FEES = `() => ({ stored: JSON.parse(localStorage.getItem('isobath-fees')), address: location.search })`

const MEASURE = `import { readFileSync } from 'node:fs'
import { DEFAULT_FEES } from './src/chart/fees.ts'
import { distanceFor } from './src/chart/history.ts'
import { reachFor } from './src/chart/order.ts'
import { decodeRecording } from './src/chart/recording.ts'

const file = readFileSync('public/recordings/BTC.isobath')
const { columns } = await decodeRecording(new Uint8Array(file))
const everyone = DEFAULT_FEES.map(() => true)

function time(name: string, work: (column: Float32Array) => unknown) {
  for (let round = 0; round < 5; round++) columns.forEach(work)
  const start = performance.now()
  for (let round = 0; round < 20; round++) columns.forEach(work)
  console.log(name.padEnd(14), ((performance.now() - start) / 20).toFixed(2), 'ms for', columns.length, 'columns')
}

time('without fees', (column) => distanceFor(column, everyone, 0, 20e6))
time('with fees', (column) => reachFor(column, everyone, 0, 20e6, DEFAULT_FEES))
`

const E2E = `test('a lower fee brings an exchange into the split, and is remembered', async ({ page }) => {
  await open(page)
  const share = page.locator('tbody tr').filter({ hasText: 'Kraken' }).locator('.share')
  await expect(share).toHaveText('')
  const fee = page.getByLabel('Fee on Kraken in percent')
  await fee.fill('0.04')
  await expect(share).toHaveText(/^\\d+%$/)
  await expect(page).toHaveURL(/\\?coin=BTC&sell=10000000&recording$/)
  await page.reload()
  await expect(fee).toHaveValue('0.04')
})
`

const README_SPLIT = `An order is split so that it goes equally far into every book. No other split moves the worst fill less. Each book is measured from its own mid price, so a coin that trades slightly higher on one exchange does not distort the result.`
const README_SPLIT_WITH_FEES = `An order is split so that its last dollar costs the same everywhere, counting the distance from the price and the exchange's fee. No other split is cheaper. An exchange with a high fee joins late, or not at all. Each book is measured from its own mid price, so a coin that trades slightly higher on one exchange does not distort the result.`

const COMMIT = `Count trading fees in the cost and the split of an order

An order used to go equally far into every book. That ignores what an
exchange charges, which is most of the cost of a small order. Now the
last dollar costs the same everywhere, fee included. Fees can be changed
in the table and stay on the device.`

/** The time that measure.ts prints. */
const milliseconds = ({ result }: Use) => `${/with fees +([\d.]+)/.exec(String(result))![1]} ms`

const SUMMARY = `This conversation goes on from an earlier part, which did not fit any more. What matters from it:

## What was asked
1. Count trading fees in the cost of an order, and in the way it is split. First only a plan, then "Good plan" with the first tier of each exchange: Binance 0.05%, Bybit 0.055%, OKX 0.05%, Hyperliquid 0.045%, Coinbase 0.4%, Kraken 0.25%. The sums had to be checked against raw books, not only against our own curves.
2. Three questions before touching the page: whether anything else assumes one distance for all books, whether the books are right at the moment, and what a screen reader gets from the table.
3. After the meeting, with a picture from a phone: show the fee without scrolling sideways, rather than the depth.
4. Let people change the fees in the table. Keep them on the device, but not in the link, because what somebody pays is nobody else's business.

## What is done
- \`src/chart/fees.ts\`: the first tier, one fee per exchange in the order of VENUES.
- \`src/chart/order.ts\`: \`reachFor\` finds how far an order goes into each book when its last dollar costs the same everywhere, distance plus fee. It halves a limit until the order fits. \`fill\` adds up slippage and fees, \`route\` returns both with the shares.
- \`src/ui/contour.ts\`, \`painter.ts\`, \`overlay.ts\`: the pink line and its corner in the cross-section follow the new split. The depth lines have no fees on purpose. They say how much there is.
- \`src/ui/Headline.tsx\`: slippage and fees in the sentence. The best exchange alone is compared with both.
- \`src/ui/Exchanges.tsx\`: the fee stands right after the name, in a field that can be edited.
- \`src/ui/settings.ts\`: \`readFees\` and \`writeFees\` keep the fees under \`isobath-fees\`. The address does not contain them.
- \`src/style.css\`: narrow screens leave out the depth, the move and the bar, so the table fits.
- \`scripts/bench.ts\` passes the fees.
- \`tests/unit/order.test.ts\`: old tests pass no fees. Two new ones: 500 random splits, none cheaper than ours, and Coinbase, which only takes part in large orders.

## What was found out
- Orders filled by hand from raw books of Binance and Kraken cost practically the same as ours. The rest comes from our curves, which have 256 points a side.
- All six books match fresh snapshots.
- With the first tier, Coinbase and Kraken take no part in most orders. With 0.04% on Kraken, it gets a part of a $20M sale at once.
- The pink corner no longer touches the edge of the books. That is right: the part beyond it belongs to exchanges that are too expensive.
- If the fee becomes a field, it needs a label of its own that names the exchange.

## Where things stand
Editing works, by day and by night. 63 unit tests pass, types and formatting are clean. Nothing is committed.

Still to do: a browser test, and the README. It says that an order "goes equally far into every book", which is no longer true, and lists trading fees under what is left out.

## Next
Tell them that fees can be typed into the table.`
