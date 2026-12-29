import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import type { Pool } from '../log/pool.ts'
import { contentOf } from '../log/text.ts'
import type { Summary } from '../log/read.ts'
import type { Place } from '../ledger/types.ts'
import { findLogs, readLine, type FoundLog } from './files.ts'
import type { Job } from './worker.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.gz': 'application/gzip',
  '.json': 'application/json',
}

/**
 * Serves the page and the logs to this machine only.
 *
 * The logs hold private conversations, so other websites open in the same browser must not reach them:
 * requests have to name this server as their host and must not come from another page.
 */
export function serve(folders: string[], pageFolder: string, pool: Pool<Job>): Server {
  const summaries = new Map<string, { size: number; modified: number; summary: Promise<Summary> }>()
  let logs = new Map<string, FoundLog>()

  const summaryOf = (log: FoundLog) => {
    const known = summaries.get(log.path)
    if (known && known.size === log.size && known.modified === log.modified) return known.summary
    const summary = pool.run<Summary>({ path: log.path, want: 'summary' })
    summaries.set(log.path, { size: log.size, modified: log.modified, summary })
    return summary
  }

  /** One line of JSON for each log, as soon as it has been read. */
  async function list(response: ServerResponse) {
    const found = await findLogs(folders)
    logs = new Map(found.map((log) => [log.path, log]))
    response.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
    const bytes = found.reduce((sum, log) => sum + log.size, 0)
    response.write(JSON.stringify({ files: found.length, bytes }) + '\n')
    await Promise.all(
      found.map(async (log) => {
        const summary = await summaryOf(log).catch(() => null)
        if (!response.destroyed) response.write(JSON.stringify({ size: log.size, summary }) + '\n')
      }),
    )
    response.end()
  }

  async function answer(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (!isLocal(request)) return send(response, 403, 'Only this machine can read the logs.')
    if (request.method !== 'GET') return send(response, 405, 'Only GET is supported.')

    if (url.pathname === '/api/logs') return list(response)
    if (url.pathname === '/api/log' || url.pathname === '/api/content') {
      // Only files that were found in the log folders can be read.
      if (!logs.size) logs = new Map((await findLogs(folders)).map((log) => [log.path, log]))
      const log = logs.get(url.searchParams.get('path') ?? '')
      if (!log) return send(response, 404, 'There is no such log.')
      if (url.pathname === '/api/log')
        return send(response, 200, await pool.run<string>({ path: log.path, want: 'log' }, true), '.json')
      const place: Place = JSON.parse(url.searchParams.get('place') ?? '{}')
      const line = await readLine(log.path, place.offset, place.size)
      return send(response, 200, JSON.stringify(contentOf(line, place)), '.json')
    }

    const path = normalize(join(pageFolder, url.pathname === '/' ? 'index.html' : url.pathname))
    if (!path.startsWith(pageFolder + sep)) return send(response, 404, 'Not found.')
    const file = await readFile(path).catch(() => null)
    if (!file) return send(response, 404, 'Not found.')
    // Tells the page that there is a server behind it.
    const isPage = path.endsWith('index.html')
    send(response, 200, isPage ? file.toString().replace('<html', '<html data-server') : file, extname(path))
  }

  return createServer((request, response) => {
    answer(request, response).catch((error) => {
      if (!response.headersSent) send(response, 500, String(error))
      else response.end()
    })
  })
}

function isLocal(request: IncomingMessage): boolean {
  const host = (request.headers.host ?? '').replace(/:\d+$/, '')
  const from = request.headers['sec-fetch-site']
  return (
    ['localhost', '127.0.0.1', '[::1]'].includes(host) && (!from || from === 'same-origin' || from === 'none')
  )
}

function send(response: ServerResponse, status: number, body: string | Buffer, type = '.txt') {
  response.writeHead(status, {
    'content-type': TYPES[type] ?? 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    // The page can load nothing from elsewhere, and so it can't send anything there either.
    'content-security-policy':
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  })
  response.end(body)
}
