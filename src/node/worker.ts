import { parentPort } from 'node:worker_threads'
import { readLog, summarize } from '../log/read.ts'
import { openLog } from './files.ts'
import { NodeHasher } from './hasher.ts'

export interface Job {
  path: string
  /** The log is answered as JSON, because it is on its way to the page. */
  want: 'summary' | 'log'
}

parentPort!.on('message', async ({ path, want }: Job) => {
  try {
    const log = await readLog(openLog(path), () => new NodeHasher())
    parentPort!.postMessage({ result: want === 'summary' ? summarize(path, log) : JSON.stringify(log) })
  } catch (error) {
    parentPort!.postMessage({ error: String(error) })
  }
})
