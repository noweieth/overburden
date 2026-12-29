import type { WorkingCopy } from '../copy.ts'
import { codexToolsFor, CodexStory, type DemoFile } from '../story.ts'

const PAINTER = 'src/ui/painter.ts'
const TESTS = 'tests/e2e/page.spec.ts'
const RESTORED = `    map.addEventListener('webglcontextrestored', () => (this.#session = undefined))\n`
const LOST = `    map.addEventListener('webglcontextlost', (event) => event.preventDefault())\n`
const FONTS = `    // The first frame may be drawn before the page's fonts have arrived.\n`

/** A bug that only shows after the computer has slept. */
export function wake(copy: WorkingCopy): DemoFile[] {
  copy.reset()
  copy.replace(PAINTER, LOST + RESTORED, '')
  const next = `test('fits on a phone'`
  const test = copy.take(TESTS, `test('the map comes back after`, next)
  copy.settle()

  const { shell, patch } = codexToolsFor(copy)
  const s = new CodexStory({
    model: 'gpt-6.3-astra',
    started: '2026-12-26T19:05:00Z',
    seed: 23,
    forgets: true,
  })
  s.ask(
    `When I open my laptop in the morning, the map is gone. There is only white where the water should be. The lines, the labels and the table are fine, and they keep moving. Reloading helps. Find out why, and fix it.`,
  )
  s.do(
    { thinking: 420, about: 'Finding what draws the map' },
    shell('git ls-files src && git grep -n "canvas" src/ui src/gl'),
  )
  s.do(shell('cat src/ui/painter.ts'), shell('cat src/ui/Chart.tsx'))
  s.do({ thinking: 900, about: 'Reading how the map gets its data' }, shell('cat src/gl/map.ts'))
  s.do(
    shell('git grep -nE "contextlost|contextrestored|isContextLost" src tests; cat tests/e2e/page.spec.ts'),
  )
  s.do(
    { thinking: 1300, about: 'Telling the two canvases apart' },
    `There are two canvases. Lines and labels are drawn in 2D, and that one survives. The map is WebGL. When a machine sleeps, the browser may take the memory of the graphics card back, and then everything the map was drawn from is gone. The renderer can already set itself up again, in \`load\`, but nobody calls it.

Waiting for a laptop to sleep is no way to test this. A browser can lose the memory on request, so I start with that.`,
    patch(TESTS, next, test + next),
  )
  s.do(shell('npx playwright test -g "graphics memory"', 9))
  s.do(
    { thinking: 520, about: 'Loading the map again' },
    `The test shows the white map. Now the painter forgets which session it has drawn as soon as the memory is back, so the next frame uploads everything again.`,
    patch(PAINTER, FONTS, RESTORED + FONTS),
  )
  s.do(shell('npx playwright test -g "graphics memory"', 9))
  s.do(
    { thinking: 1500, about: 'Looking up when a context is restored' },
    `Still white. The browser only gives the memory back if the page has asked for it, by stopping the default action of \`webglcontextlost\`.`,
    patch(PAINTER, RESTORED, LOST + RESTORED),
  )
  s.do(shell('npx playwright test -g "graphics memory"', 5))
  s.do(shell('npx tsc && npm test && npx playwright test', 17))
  s.do(shell('git diff src'))
  s.do(
    `Fixed. When your laptop sleeps, the browser takes the memory of the graphics card back. The map was drawn from there, the lines and labels were not, so only the map disappeared.

Two lines in \`src/ui/painter.ts\` solve it. One asks the browser to give the memory back, the other uploads the history again once it has.

The new browser test takes the memory away on purpose and compares the map before and after, pixel by pixel. It fails without either of the two lines. I could not try a laptop that really sleeps, so have a look tomorrow morning.`,
  )
  s.ask(`Slept and woke up, map is there. Thanks!`, 11.5 * 60)
  s.do(`Good to hear. The change is not committed yet: \`src/ui/painter.ts\` and \`tests/e2e/page.spec.ts\`.`)
  return s.finish()
}
