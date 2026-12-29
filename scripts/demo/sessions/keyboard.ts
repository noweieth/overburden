import type { WorkingCopy } from '../copy.ts'
import { codexToolsFor, CodexStory, type DemoFile } from '../story.ts'

const CHART = 'src/ui/Chart.tsx'
const TESTS = 'tests/e2e/page.spec.ts'

/** A feature that was missing for people without a mouse. */
export function keyboard(copy: WorkingCopy): DemoFile[] {
  copy.reset()
  const end = `  return (\n    <div\n      ref={frame}`
  const keys = copy.take(CHART, `  const key = (event`, end)
  const press = `      onPointerDown={press}\n`
  const role = copy.take(CHART, `      role="slider"\n`, press)
  const imports = `import { COLUMN_MS, PRICE } from '../chart/column.ts'\nimport { price, time } from './format.ts'\n`
  copy.replace(CHART, imports, '')
  copy.replace(CHART, `type KeyboardEvent, `, '')
  const state = `  const { session, cursor, onCursor } = state\n  const { history, coin } = session\n`
  copy.replace(CHART, state, '')
  const next = `test('pointing at the map`
  const test = copy.take(TESTS, `test('the arrow keys walk`, next)
  copy.settle()

  const { shell, patch } = codexToolsFor(copy)
  const s = new CodexStory({
    model: 'gpt-6.1-sol',
    started: '2026-12-24T10:32:00Z',
    seed: 31,
    forgets: false,
  })
  s.ask(
    `The map can only be read with a mouse. Make it work with the keyboard as well: arrows for single steps, something faster for longer ways, and a key that goes back to now.`,
  )
  s.do(
    { thinking: 300, about: 'Reading the chart' },
    shell('cat src/ui/Chart.tsx'),
    shell('git grep -n "onCursor" src'),
  )
  s.do(shell('cat src/chart/history.ts'), shell('sed -n 30,205p src/ui/App.tsx'))
  s.do(
    { thinking: 1100, about: 'Choosing a role for the chart' },
    `For a screen reader, a map with one moment picked out is a slider: it has a first value, a last one and one in between. With that role, the arrows, Page Up, Page Down, Home and End are what people expect.`,
    patch(CHART, `type PointerEvent }`, `type KeyboardEvent, type PointerEvent }`),
    patch(
      CHART,
      `import type { Order } from './overlay.ts'\n`,
      `${imports}import type { Order } from './overlay.ts'\n`,
    ),
    patch(
      CHART,
      `  const [problem, setProblem] = useState('')\n`,
      `  const [problem, setProblem] = useState('')\n${state}`,
    ),
    patch(CHART, end, keys + end),
    patch(CHART, press, role + press),
  )
  s.do(shell('npx tsc && npx prettier --check src', 3))
  s.do(shell('sed -n 1,60p tests/e2e/page.spec.ts'))
  s.do(
    { thinking: 380, about: 'Writing a test' },
    patch(TESTS, next, test + next),
    shell('npx playwright test -g "arrow keys"', 6),
  )
  s.do(shell('npx playwright test && npm test', 16))
  s.do(
    `The map can be used without a mouse now. Press Tab until it is outlined, then:

| Key | |
| :-- | :-- |
| Left, Right | One step, half a second |
| Page Up, Page Down | Twenty steps, ten seconds |
| Home | The start of the chart |
| End, Escape | Back to now |

A screen reader calls it "Moment on the chart" and reads the time and the price at every step. Gaps are skipped, because the step goes to the nearest moment that was recorded.

A new browser test walks through a recording this way. All tests pass.`,
  )
  return s.finish()
}
