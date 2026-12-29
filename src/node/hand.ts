import { Worker } from 'node:worker_threads'
import type { Hand } from '../log/pool.ts'
import type { Job } from './worker.ts'

/** Starts a thread that reads logs. */
export function hire(script: URL): Hand<Job> {
  const worker = new Worker(script)
  return {
    fire: () => void worker.terminate(),
    run: (job) =>
      new Promise((resolve, reject) => {
        const answer = ({ result, error }: { result?: unknown; error?: string }) => {
          worker.off('error', reject)
          if (error) reject(new Error(error))
          else resolve(result)
        }
        worker.once('message', answer)
        worker.once('error', reject)
        worker.postMessage(job)
      }),
  }
}
