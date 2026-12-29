#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Pool } from '../log/pool.ts'
import { defaultFolders } from './files.ts'
import { hire } from './hand.ts'
import { serve } from './server.ts'

const HELP = `Shows what your coding agents carry in their context, and what it costs to keep it there.

Usage: overburden [folder ...]

  folder       Where to look for logs. Without one: Claude Code's and Codex's own folders.
  --port <n>   Port to listen on (4747).
  --no-open    Don't open the browser.
  --help       Show this text.

It only reads the logs, and sends nothing anywhere.`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  allowNegative: true,
  options: {
    port: { type: 'string', default: '4747' },
    open: { type: 'boolean', default: true },
    help: { type: 'boolean', short: 'h' },
  },
})
if (values.help) {
  console.log(HELP)
  process.exit()
}

const here = dirname(fileURLToPath(import.meta.url))
// Built, this file is in dist/node. In the sources it is in src/node.
const isBuilt = existsSync(join(here, 'worker.js'))
const pageFolder = isBuilt ? join(here, '../web') : join(here, '../../dist/web')
const folders = positionals.length ? positionals.map((folder) => resolve(folder)) : defaultFolders()

const script = new URL(isBuilt ? './worker.js' : './worker.ts', import.meta.url)
// Half of the processor, so that the browser and everything else stay quick.
const pool = new Pool(() => hire(script), availableParallelism() / 2)
const server = serve(folders, pageFolder, pool)

let port = Number(values.port)
server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error
  // Someone else has this port. Try the next one.
  server.listen(++port, '127.0.0.1')
})
server.on('listening', () => {
  const address = `http://localhost:${port}`
  console.log(`Overburden is at ${address}\nPress Ctrl+C to stop it.`)
  if (values.open) openBrowser(address)
})
server.listen(port, '127.0.0.1')

function openBrowser(address: string) {
  const [command, ...args] =
    process.platform === 'darwin'
      ? ['open', address]
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', address]
        : ['xdg-open', address]
  // Without a browser the address above is still there to copy.
  spawn(command, args, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref()
}
