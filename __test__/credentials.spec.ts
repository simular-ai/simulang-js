import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'

import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'

import { AskModel, Credentials, Provider } from '../index'

const PROVIDER = 'simulang_test_credentials'
const ENV_VAR = 'SIMULANG_TEST_CREDENTIALS_API_KEY'

// A model call blocks this thread until the reply is there, so the server
// that replies runs on a thread of its own. It answers 401 unless the token
// is `good`, and remembers the headers of each request.
const SERVER = `
const { createServer } = require('node:http')
const { parentPort } = require('node:worker_threads')
let requests = []
const server = createServer((req, res) => {
  req.resume()
  req.on('end', () => {
    requests.push(req.headers)
    if (req.headers.authorization !== 'Bearer good') {
      res.writeHead(401).end('{"error":"unauthorized"}')
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))
  })
})
server.listen(0, '127.0.0.1', () => parentPort.postMessage(server.address().port))
parentPort.on('message', () => {
  parentPort.postMessage(requests)
  requests = []
})
`

let server: Worker
let providersDir: string

/** The headers of the requests the server got since the last call. */
function takeRequests(): Promise<Record<string, string>[]> {
  return new Promise((resolve) => {
    server.once('message', resolve)
    server.postMessage('take')
  })
}

beforeAll(async () => {
  server = new Worker(SERVER, { eval: true })
  const port = await new Promise((resolve) => server.once('message', resolve))
  providersDir = mkdtempSync(join(tmpdir(), 'simulang-providers-'))
  writeFileSync(
    join(providersDir, `${PROVIDER}.json`),
    JSON.stringify({
      base_url: `http://127.0.0.1:${port}/`,
      timeout_secs: 5,
      services: { llm: { models: [{ alias: 'simulang_test_credentials_llm', name: 'm' }] } },
    }),
  )
  // Providers load on the first model call, which comes after this.
  process.env.SIMULANG_PROVIDERS_DIR = providersDir
  delete process.env[ENV_VAR]
})

afterAll(async () => {
  await server.terminate()
  rmSync(providersDir, { recursive: true, force: true })
})

beforeEach(async () => {
  // Nothing by default, whatever the machine has in its credentials folder.
  provider().onInvalidCredentials(() => {})
  await dropCredentials()
})

const ask = () => AskModel.byAlias('simulang_test_credentials_llm').ask('anything')
const provider = () => Provider.byName(PROVIDER)

/** Leaves the provider without credentials the way a run does: the server rejects them. */
async function dropCredentials() {
  provider().setCredentials(new Credentials('bad', null, {}))
  expect(ask).toThrow()
  await takeRequests()
}

test('Provider.byName throws for an unknown provider', () => {
  expect(() => Provider.byName('no_such_provider')).toThrow(/no_such_provider/)
  expect(Provider.all().map((p) => p.name)).toContain(PROVIDER)
})

test('the token and its headers are sent', async () => {
  provider().setCredentials(new Credentials('good', null, { 'X-User-ID': 'user-1' }))
  expect(ask()).toBe('ok')
  const [request] = await takeRequests()
  expect(request.authorization).toBe('Bearer good')
  expect(request['x-user-id']).toBe('user-1')
})

test('new credentials apply to a model made earlier', () => {
  const model = AskModel.byAlias('simulang_test_credentials_llm')
  expect(() => model.ask('anything')).toThrow()
  provider().setCredentials(new Credentials('good', null, {}))
  expect(model.ask('anything')).toBe('ok')
})

test('a rejected token is not sent again', async () => {
  provider().setCredentials(new Credentials('bad', null, {}))
  expect(ask).toThrow()
  expect(ask).toThrow()
  expect(await takeRequests()).toHaveLength(1)
})

test('the callback runs on a rejected token and the request is sent again', async () => {
  const calls: string[] = []
  provider().onInvalidCredentials((provider) => {
    calls.push(provider.name)
    provider.setCredentials(new Credentials('good', null, {}))
  })
  provider().setCredentials(new Credentials('bad', null, {}))

  expect(ask()).toBe('ok')
  expect(calls).toEqual([PROVIDER])
  const requests = await takeRequests()
  expect(requests.map((r) => r.authorization)).toEqual(['Bearer bad', 'Bearer good'])

  // The new token stays: no callback for the next call.
  expect(ask()).toBe('ok')
  expect(calls).toHaveLength(1)
})

test('the callback runs before the request when the token has expired', async () => {
  provider().onInvalidCredentials((provider) => provider.setCredentials(new Credentials('good', null, {})))
  provider().setCredentials(new Credentials('bad', Date.now() - 1000, {}))

  expect(ask()).toBe('ok')
  expect(await takeRequests()).toHaveLength(1)
})

test('what a callback throws is part of the error of the model call', async () => {
  provider().onInvalidCredentials(() => {
    throw new Error('no token today')
  })
  expect(ask).toThrow(/no token today/)
  expect(await takeRequests()).toHaveLength(0)
  // The next call works again.
  provider().setCredentials(new Credentials('good', null, {}))
  expect(ask()).toBe('ok')
})

test('without a callback the environment variable of the provider is read', async () => {
  provider().onInvalidCredentials(null)
  process.env[ENV_VAR] = 'good'
  try {
    expect(ask()).toBe('ok')
  } finally {
    delete process.env[ENV_VAR]
  }
})

test('a callback of a thread that has ended makes the model call throw', async () => {
  const index = JSON.stringify(join(__dirname, '..', 'index.js'))
  const worker = new Worker(
    `require(${index}).Provider.byName(${JSON.stringify(PROVIDER)}).onInvalidCredentials(() => { throw new Error('called') })`,
    { eval: true },
  )
  await new Promise((resolve) => worker.once('exit', resolve))
  // The message is what tells the caller to set the callback again.
  expect(ask).toThrow(/has ended; set it again/)
})

test('a model gives the provider whose credentials it sends', async () => {
  AskModel.byAlias('simulang_test_credentials_llm').provider.setCredentials(new Credentials('good', null, {}))
  expect(AskModel.byAlias('simulang_test_credentials_llm').provider.name).toBe(PROVIDER)
  expect(ask()).toBe('ok')
})

test('checkCredentials checks the credentials the provider holds', async () => {
  // The test provider has no auth-check endpoint: held credentials pass
  // without a request, and none at all is an error.
  provider().setCredentials(new Credentials('good', null, {}))
  provider().checkCredentials()
  expect(await takeRequests()).toHaveLength(0)

  await dropCredentials()
  expect(() => provider().checkCredentials()).toThrow(/no credentials/)
})
