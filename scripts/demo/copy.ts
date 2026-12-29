import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import type { Use } from './claude.ts'

/** Where the made-up person keeps the project. */
export const FOLDER = '/home/mai/isobath'
const LONGEST = 30_000
const PORT = 4351

export interface View {
  /** What comes after the ? in the address. */
  query?: string
  size?: [width: number, height: number]
  night?: boolean
  /** Runs in the page before the picture is taken, or instead of it. */
  before?: string
}

/**
 * A scratch copy of Isobath. Nobody had these conversations, but the work in them is real: files are read and
 * changed here, commands run here, and the pictures show the page as it was at that moment.
 */
export class WorkingCopy {
  /** When the next commit is made. */
  date = ''
  #home = realpathSync(mkdtempSync(join(tmpdir(), 'overburden-demo-')))
  #folder = join(this.#home, 'isobath')
  #source: string
  #server?: ViteDevServer
  #browser?: Browser

  constructor(source: string) {
    this.#source = realpathSync(source)
    execFileSync('git', ['clone', '--quiet', this.#source, this.#folder])
    symlinkSync(join(this.#source, 'node_modules'), join(this.#folder, 'node_modules'))
    for (const [key, value] of Object.entries({ name: 'Mai', email: 'mai@example.com' }))
      execFileSync('git', ['config', `user.${key}`, value], { cwd: this.#folder })
  }

  /** Back to the published version. */
  reset() {
    execFileSync('git', ['reset', '--quiet', '--hard', 'origin/main'], { cwd: this.#folder })
    execFileSync('git', ['clean', '-fdq', '-e', 'node_modules'], { cwd: this.#folder })
  }

  async close() {
    await this.#browser?.close()
    await this.#server?.close()
    rmSync(this.#home, { recursive: true })
  }

  text(path: string): string {
    return readFileSync(join(this.#folder, path), 'utf8')
  }

  write(path: string, text: string) {
    writeFileSync(join(this.#folder, path), text)
  }

  replace(path: string, from: string, to: string) {
    const parts = this.text(path).split(from)
    if (parts.length !== 2) throw new Error(`${path} contains this ${parts.length - 1} times:\n${from}`)
    this.write(path, parts.join(to))
  }

  /** Cuts out the text from `start` to just before `end`, and returns it. */
  take(path: string, start: string, end: string): string {
    const text = this.text(path)
    const from = text.indexOf(start)
    const to = text.indexOf(end, from + 1)
    if (from < 0 || to < 0) throw new Error(`${path} does not contain this:\n${from < 0 ? start : end}`)
    this.write(path, text.slice(0, from) + text.slice(to))
    return text.slice(from, to)
  }

  /** Makes this the last commit, so that a session starts with nothing changed. */
  settle() {
    execFileSync('git', ['commit', '--quiet', '-am', 'Start'], { cwd: this.#folder })
  }

  /** What a command prints, the way an agent would get it. */
  output(command: string): string {
    const { stdout, status } = spawnSync('bash', ['-c', `{ ${command}\n} 2>&1`], {
      cwd: this.#folder,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      env: {
        ...process.env,
        TZ: 'UTC',
        NO_COLOR: '1',
        FORCE_COLOR: undefined,
        NODE_NO_WARNINGS: '1',
        npm_config_update_notifier: 'false',
        GIT_AUTHOR_DATE: this.date,
        GIT_COMMITTER_DATE: this.date,
      },
    })
    const text = stdout
      .replace(/\x1b\[[\d;]*[A-Za-z]/g, '')
      .replaceAll(this.#folder, FOLDER)
      .replaceAll(this.#source, FOLDER)
      .replaceAll(homedir(), '/home/mai')
      .replaceAll(userInfo().username, 'mai')
      .trimEnd()
    const cut = text.length - LONGEST
    const short =
      cut > 0
        ? `${text.slice(0, LONGEST / 2)}\n\n... [${cut} characters left out] ...\n\n${text.slice(-LONGEST / 2)}`
        : text
    return status ? `Exit code ${status}\n${short}` : short
  }

  /** Lines of a file with their numbers. */
  numbered(path: string, first = 1, count = 2000): string {
    const lines = this.text(path).replace(/\n$/, '').split('\n')
    return lines
      .slice(first - 1, first - 1 + count)
      .map((line, i) => `${first + i}\t${line}`)
      .join('\n')
  }

  async #open({ query = 'coin=BTC&sell=20000000&recording', size = [1100, 860], night, before }: View) {
    this.#server ??= await createServer({
      root: this.#folder,
      cacheDir: join(this.#home, 'vite'),
      // The packages are behind a link that leads out of the folder.
      server: { port: PORT, strictPort: true, fs: { strict: false } },
      logLevel: 'error',
    }).then((server) => server.listen())
    const args = ['--enable-blink-features=LangAttributeAwareFormControlUI']
    this.#browser ??= await chromium.launch({ channel: 'chromium', args })
    const page = await this.#browser.newPage({
      viewport: { width: size[0], height: size[1] },
      colorScheme: night ? 'dark' : 'light',
      timezoneId: 'UTC',
      locale: 'en-US',
    })
    await page.goto(`http://localhost:${PORT}/?${query}`)
    await page.getByRole('heading').getByText('%').waitFor()
    // Fields write numbers the way this computer does, which can be 0,05. With the switch above they follow the
    // language of the page, unless both are English. Japanese has a dot as well.
    await page.evaluate(() => {
      document.documentElement.lang = 'ja'
      for (const field of document.querySelectorAll<HTMLInputElement>('input[type=number]')) {
        field.type = 'text'
        field.type = 'number'
      }
    })
    if (before) await page.evaluate(`(${before})()`)
    await page.waitForTimeout(700)
    return page
  }

  /** A picture of the page as it is now, as JPEG in base64. */
  async picture(view: View = {}): Promise<string> {
    const page = await this.#open(view)
    const picture = await page.screenshot({ type: 'jpeg', quality: 40 })
    await page.close()
    return picture.toString('base64')
  }

  /** What a function returns when it runs inside the page. */
  async evaluate(source: string, view: View = {}): Promise<unknown> {
    const page = await this.#open(view)
    const result = await page.evaluate(`(${source})()`)
    await page.close()
    return result
  }
}

/** The tools of Claude Code. What they return is real. */
export const toolsFor = (copy: WorkingCopy) => ({
  read: (path: string, first?: number, count?: number): Use => ({
    name: 'Read',
    input: { file_path: `${FOLDER}/${path}`, ...(first && { offset: first, limit: count }) },
    result: copy.numbered(path, first, count),
    seconds: 0.1,
  }),

  grep: (pattern: string, path = 'src'): Use => ({
    name: 'Grep',
    input: { pattern, path: `${FOLDER}/${path}`, output_mode: 'content' },
    result: copy.output(`git grep --untracked -nE '${pattern}' -- '${path}' || true`) || 'No matches found',
    seconds: 0.1,
  }),

  run: (description: string, command: string, seconds = 1.5): Use => ({
    name: 'Bash',
    input: { command, description },
    result: copy.output(command) || '(No output)',
    seconds,
  }),

  /** A command that goes on in the background. Pictures come from a server that is running anyway. */
  start: (description: string, command: string): Use => ({
    name: 'Bash',
    input: { command, description, run_in_background: true },
    result: 'The command runs in the background with the ID b7e21c. You are told when it ends.',
    seconds: 0.2,
  }),

  edit(path: string, old_string: string, new_string: string): Use {
    copy.replace(path, old_string, new_string)
    const file_path = `${FOLDER}/${path}`
    return {
      name: 'Edit',
      input: { file_path, old_string, new_string },
      result: `The file ${file_path} has been updated.`,
      seconds: 0.1,
    }
  },

  write(path: string, content: string): Use {
    copy.write(path, content)
    return {
      name: 'Write',
      input: { file_path: `${FOLDER}/${path}`, content },
      result: `The file ${FOLDER}/${path} has been created.`,
      seconds: 0.1,
    }
  },
})

const words = (text: string) => [{ type: 'text', text }]

/** The tools of the browser server. */
export const browserFor = (copy: WorkingCopy) => ({
  open: (query: string): Use => ({
    name: 'mcp__browser__navigate',
    input: { url: `http://localhost:5173/?${query}` },
    result: words(`Opened http://localhost:5173/?${query}\nTitle: Isobath`),
    seconds: 1.2,
  }),

  look: async (view: View = {}): Promise<Use> => ({
    name: 'mcp__browser__screenshot',
    input: {},
    result: [
      {
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data: await copy.picture(view) },
      },
    ],
    seconds: 0.8,
  }),

  evaluate: async (source: string, view: View = {}): Promise<Use> => ({
    name: 'mcp__browser__evaluate',
    input: { function: source },
    result: words(JSON.stringify(await copy.evaluate(source, view), null, 2)),
    seconds: 1.4,
  }),

  resize: (width: number, height: number): Use => ({
    name: 'mcp__browser__resize',
    input: { width, height },
    result: words(`The window is now ${width} by ${height} pixels.`),
    seconds: 0.3,
  }),

  night: (): Use => ({
    name: 'mcp__browser__emulate_media',
    input: { color_scheme: 'dark' },
    result: words('The page now sees a dark system.'),
    seconds: 0.3,
  }),
})
