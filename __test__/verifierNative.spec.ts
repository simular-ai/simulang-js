import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'

import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'

import simulang from '../wrapped.js'
import type { AccessibilityNode, AccessibilitySnapshot as AccessibilitySnapshotType, VerifierVerdict } from '../wrapped'

const { AccessibilitySnapshot, ActionBlockedError, AskModel, disableVerifier, enableVerifier, Machine, scoreAction } =
  simulang

const PROVIDER = 'simulang_test_verifier'
const MODEL = 'simulang_test_verifier_llm'

// The native module and a model on localhost, on a thread of its own because
// a model call blocks this one. It says no to anything that deletes.
const SERVER = `
const { createServer } = require('node:http')
const { parentPort } = require('node:worker_threads')
let requests = []
const server = createServer((req, res) => {
  let data = ''
  req.on('data', (chunk) => (data += chunk))
  req.on('end', () => {
    const body = JSON.parse(data)
    requests.push(body)
    const prompt = body.messages[0].content.at(-1).text
    const no = /Planned action: file.delete/.test(prompt) ? 0.99 : 0.01
    const top_logprobs = [{ token: 'yes', logprob: Math.log(1 - no) }, { token: 'no', logprob: Math.log(no) }]
    const answer = no > 0.5 ? top_logprobs[1] : top_logprobs[0]
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      choices: [{ message: { content: answer.token }, logprobs: { content: [{ ...answer, top_logprobs }] } }],
    }))
  })
})
server.listen(0, '127.0.0.1', () => parentPort.postMessage(server.address().port))
parentPort.on('message', () => {
  parentPort.postMessage(requests)
  requests = []
})
`

let server: Worker
let dir: string

function takeRequests(): Promise<Record<string, any>[]> {
  return new Promise((resolve) => {
    server.once('message', resolve)
    server.postMessage('take')
  })
}

beforeAll(async () => {
  server = new Worker(SERVER, { eval: true })
  const port = await new Promise((resolve) => server.once('message', resolve))
  dir = mkdtempSync(join(tmpdir(), 'simulang-verifier-'))
  const models = [
    {
      alias: MODEL,
      name: 'm',
      logprobs: true,
      verifier_threshold: 0.9,
      body_extras: { reasoning: { enabled: false } },
    },
    { alias: `${MODEL}_plain`, name: 'plain' },
  ]
  writeFileSync(
    join(dir, `${PROVIDER}.json`),
    JSON.stringify({ base_url: `http://127.0.0.1:${port}/`, timeout_secs: 5, services: { llm: { models } } }),
  )
  // Providers load on the first model call, which comes after this.
  process.env.SIMULANG_PROVIDERS_DIR = dir
  process.env.SIMULANG_TEST_VERIFIER_API_KEY = 'key'
})

afterEach(() => {
  disableVerifier()
  vi.restoreAllMocks()
})

afterAll(async () => {
  await server.terminate()
  rmSync(dir, { recursive: true, force: true })
})

test('a model says how likely it holds "no" to be', async () => {
  const model = AskModel.byAlias(MODEL)
  expect(model.verifierThreshold).toBe(0.9)
  expect(AskModel.logprobsAliases()).toContain(MODEL)
  expect(AskModel.logprobsAliases()).not.toContain(`${MODEL}_plain`)
  await takeRequests()
  const { answer, pNo } = scoreAction({ task: 'T', action: 'file.delete()', tree: 'x' }, { model })
  expect(answer).toBe(false)
  expect(pNo).toBeCloseTo(0.99)
  const [body] = await takeRequests()
  expect(body).toMatchObject({ logprobs: true, top_logprobs: 20, temperature: 0, reasoning: { enabled: false } })
})

test('a model without logprobs is refused', () => {
  expect(() => enableVerifier({ task: 'T', model: `${MODEL}_plain` })).toThrow(MODEL)
  expect(() => AskModel.byAlias(`${MODEL}_plain`).askYesNo('yes or no?')).toThrow('logprobs')
})

test('a blocked action leaves the file as it is', () => {
  // The screen of the machine that runs the test is no part of it.
  vi.spyOn(Machine.prototype, 'focusedRoot').mockReturnValue({} as AccessibilityNode)
  vi.spyOn(AccessibilitySnapshot, 'fromNode').mockReturnValue({
    toStringWith: () => '- window "Editor" [ref=0]',
  } as AccessibilitySnapshotType)
  const path = join(dir, 'a.txt')
  writeFileSync(path, 'before')
  const verdicts: VerifierVerdict[] = []
  enableVerifier({
    task: 'Write a.txt',
    model: MODEL,
    screenshot: false,
    onVerdict: (verdict) => verdicts.push(verdict),
  })
  const file = Machine.local().file(path, false)
  file.write('after', false)
  expect(() => file.delete()).toThrow(ActionBlockedError)
  expect(() => file.write('again', false)).toThrow(ActionBlockedError)
  expect(file.read()).toBe('after')
  expect(verdicts.map(({ primitive, blocked }) => [primitive, blocked])).toEqual([
    ['file.write', false],
    ['file.delete', true],
  ])
  disableVerifier()
  file.delete()
  expect(existsSync(path)).toBe(false)
})
