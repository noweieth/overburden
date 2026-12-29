/** Runs the built local server on a folder with the demo's logs. */
import { spawn } from 'node:child_process'
import { FOLDER, unpackDemo } from './demo.ts'

unpackDemo()
spawn(process.execPath, ['dist/node/main.js', '--no-open', '--port', process.argv[2], FOLDER], {
  stdio: 'inherit',
})
