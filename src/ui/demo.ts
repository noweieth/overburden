import { companionOf } from '../log/find.ts'
import files from './demo.json'
import type { BrowserFile } from './worker.ts'

/** Workers look for a relative address next to their own script, so give them the whole one. */
const address = (name: string) => new URL(`demo/${name}`, document.baseURI).href

/** Made-up sessions, written by `scripts/demo.ts`. */
export const DEMO: BrowserFile[] = files.map(({ path, size }) => ({
  path,
  size,
  data: address(`${path}.gz`),
  ...(path.includes('/subagents/') && { companion: address(companionOf(path)) }),
}))
