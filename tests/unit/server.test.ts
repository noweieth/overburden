import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { get, request, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { Pool } from '../../src/log/pool.ts'
import type { Log, Summary } from '../../src/log/read.ts'
import { hire } from '../../src/node/hand.ts'
import { serve } from '../../src/node/server.ts'
import { newWriter, SESSION } from './helpers.ts'

const folder = mkdtempSync(join(tmpdir(), 'overburden-'))
const pool = new Pool(() => hire(new URL('../../src/node/worker.ts', import.meta.url)), 2)
const server = serve([join(folder, 'logs'), join(folder, 'none')], join(folder, 'page'), pool)
const path = join(folder, 'logs', '-home-mai-project', `${SESSION}.jsonl`)
let port = 0

beforeAll(async () => {
  const writer = newWriter()
  writer.prompt('Why do the tests fail?')
  writer.call({ uses: [{ name: 'Bash', input: { command: 'npm test' }, result: 'ok 1 đồng hồ' }] })
  writer.call({ text: 'They work.' })
  mkdirSync(join(folder, 'logs', '-home-mai-project'), { recursive: true })
  mkdirSync(join(folder, 'page'))
  writeFileSync(path, writer.lines)
  writeFileSync(path.replace(SESSION, SESSION.replace('1', '2')), 'This is no log.')
  writeFileSync(join(folder, 'page', 'index.html'), '<html lang="en"></html>')
  writeFileSync(join(folder, 'secret.txt'), 'Nobody may read this.')
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})
afterAll(() => {
  server.close()
  pool.close()
  rmSync(folder, { recursive: true })
})

interface Answer {
  status: number
  headers: IncomingHttpHeaders
  body: string
}
const ask = (address: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Promise<Answer>((resolve, reject) => {
    // Unlike `fetch`, this leaves the path and the host as they are.
    const options = { port, path: address, method, headers }
    const sent = method === 'GET' ? get(options) : request(options).end()
    sent.on('error', reject).on('response', (response) => {
      let body = ''
      response.setEncoding('utf8').on('data', (part) => (body += part))
      response.on('end', () => resolve({ status: response.statusCode!, headers: response.headers, body }))
    })
  })
const query = (values: Record<string, string>) => new URLSearchParams(values).toString()

test('lists the logs, and goes on when one of them can not be read', async () => {
  const { status, body } = await ask('/api/logs')
  expect(status).toBe(200)
  const [first, ...rows] = body
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  expect(first.files).toBe(2)
  const [summary] = rows.map((row) => row.summary as Summary | null).filter((each) => each !== null)
  expect(rows).toHaveLength(2)
  expect(summary).toMatchObject({ path, title: 'A session', calls: 2, models: ['claude-opus-5-6'] })
})

test('sends a session, and the text of its pieces', async () => {
  const { core } = JSON.parse((await ask(`/api/log?${query({ path })}`)).body) as Log
  const { place } = core.pieces.find(({ kind }) => kind === 'command')!
  const { body } = await ask(`/api/content?${query({ path, place: JSON.stringify(place) })}`)
  expect(JSON.parse(body)).toEqual({ text: 'ok 1 đồng hồ', images: [], cut: 0 })
})

test('reads compressed logs of Codex as well', async () => {
  const id = '0199aaaa-2222-7333-8444-555555555555'
  const packed = join(folder, 'logs', `rollout-2026-12-01T08-00-00-${id}.jsonl.zst`)
  const row = { type: 'session_meta', payload: { id, base_instructions: { text: 'Help.' } } }
  writeFileSync(packed, zstdCompressSync(JSON.stringify(row)))
  await ask('/api/logs')
  const { body } = await ask(`/api/log?${query({ path: packed })}`)
  expect((JSON.parse(body) as Log).about).toMatchObject({ source: 'codex', session: id })
  const place = {
    offset: 0,
    size: JSON.stringify(row).length,
    path: ['payload', 'base_instructions', 'text'],
  }
  const content = await ask(`/api/content?${query({ path: packed, place: JSON.stringify(place) })}`)
  expect(JSON.parse(content.body).text).toBe('Help.')
})

test('tells the page that there is a server, and lets it load nothing from elsewhere', async () => {
  const { headers, body } = await ask('/')
  expect(body).toBe('<html data-server lang="en"></html>')
  expect(headers['content-security-policy']).toContain("default-src 'self'")
  expect(headers['access-control-allow-origin']).toBeUndefined()
})

test.each([
  ['another name for this machine, which any website could have', { host: 'evil.example' }, 403],
  ['another website', { 'sec-fetch-site': 'cross-site' }, 403],
  ['another program on this machine', { 'sec-fetch-site': 'same-site' }, 403],
  ['the page itself', { 'sec-fetch-site': 'same-origin' }, 200],
  ['the address bar', { 'sec-fetch-site': 'none' }, 200],
])('answers %s with the right status', async (_, headers, status) => {
  expect((await ask('/api/logs', headers as Record<string, string>)).status).toBe(status)
})

test('hands out nothing but logs and the page', async () => {
  const secret = join(folder, 'secret.txt')
  for (const address of [
    `/api/log?${query({ path: secret })}`,
    `/api/content?${query({ path: secret, place: '{"offset":0,"size":6,"path":[]}' })}`,
    `/api/log?${query({ path: `${folder}/logs/../secret.txt` })}`,
    '/../secret.txt',
    '/..%2fsecret.txt',
    '/%E0%A4%A',
    '/nothing.js',
  ]) {
    const { status, body } = await ask(address)
    expect(status, address).toBe(404)
    expect(body).not.toContain('Nobody')
  }
  expect((await ask('/api/logs', {}, 'POST')).status).toBe(405)
})
