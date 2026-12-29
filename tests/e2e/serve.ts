/** Runs the built local server on a folder with the demo's logs. */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unpackDemo } from './demo.ts'

const folder = mkdtempSync(join(tmpdir(), 'overburden-e2e-'))
unpackDemo(folder)
spawn(process.execPath, ['dist/node/main.js', '--no-open', '--port', process.argv[2], folder], {
  stdio: 'inherit',
})
