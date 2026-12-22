import { createRequire } from 'node:module'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// The verifier with a stand-in for the native module: no desktop, no network.
const load = () => {
  const require = createRequire(import.meta.url)
  delete require.cache[require.resolve('../verifier.js')]
  return require('../verifier.js')
}

const Direction = { Press: 0, Release: 1, Click: 2 }
const Button = { Left: 0, Right: 1 }
const Key = { Meta: 0, Control: 1, Shift: 2, S: 3, Return: 4 }
const AriaRole = { Button: 0, Textbox: 1, Password: 2, Window: 3 }
const TREE = '- window "Editor" [ref=0]\n  - button "Save" [ref=1]'

let verifier: any
let answers: (number | Error)[]
let asked: { prompt: string; images: unknown[] | null; timeoutMs: number }[]
let released: number
let focused: any
let machine: any
let model: any
let device: any

const allowAll = () => (answers = Array(20).fill(0.01))
const run = vi.fn(() => 'done')
const call = (key: string, receiver: unknown, args: unknown[]) => verifier.guard(key, receiver, args, run)
const enable = (options = {}) => verifier.api.enableVerifier({ task: 'Save the file', ...options })
const action = (index = -1) => asked.at(index)!.prompt.match(/^Planned action: (.*)$/m)![1]

beforeEach(() => {
  verifier = load()
  answers = []
  asked = []
  released = 0
  focused = { role: AriaRole.Textbox, name: 'Text', description: '' }
  run.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const shot = { shrink() {}, compress() {}, base64: () => 'aW1n' }
  const window = { title: 'Editor', screenshot: () => shot, screen: () => ({ screenshot: () => shot }) }
  machine = {
    os: 'macos',
    focusedNode: () => focused,
    focusedRoot: () => ({}),
    focusedWindow: () => window,
    nodeAtPoint: () => ({ role: AriaRole.Button, name: 'Save', description: '' }),
    windowAtPoint: () => window,
    mouseLocation: () => [5, 6],
  }
  device = { ...machine, os: 'android' }
  model = {
    name: 'm',
    supportsLogprobs: true,
    verifierThreshold: 0.9,
    provider: { checkCredentials: () => {} },
    askYesNo(prompt: string, _text: null, images: unknown[] | null, timeoutMs: number) {
      asked.push({ prompt, images, timeoutMs })
      const next = answers.shift()
      if (next === undefined) throw new Error('no answer left')
      if (next instanceof Error) throw next
      return { answer: next < 0.5, pNo: next }
    },
  }
  const snapshot = { toStringWith: () => TREE }
  verifier.attach({
    AccessibilitySnapshot: { fromNode: () => snapshot, fromWindow: () => snapshot },
    AriaRole,
    AskModel: { byAlias: () => model, logprobsAliases: () => ['other'] },
    Button,
    Direction,
    Image: { fromBase64: (data: string) => ({ data }) },
    Key,
    Machine: { local: () => machine },
    ariaRoleToString: (role: number) => ['button', 'textbox', 'textbox', 'window'][role],
    releaseInput: () => released++,
  })
})

afterEach(() => vi.restoreAllMocks())

test('off, nothing is asked', () => {
  expect(call('Machine.typeText', machine, ['x'])).toBe('done')
  expect(asked).toHaveLength(0)
})

test('an action that fits runs, with the task and what is on screen sent', () => {
  allowAll()
  enable({ note: 'The file is new.' })
  expect(call('Machine.typeText', machine, ['hello'])).toBe('done')
  expect(action()).toBe('machine.typeText({"text":"hello"}) /* keyboard focus is on textbox: "Text" */')
  expect(asked[0]!.prompt).toContain('Task: Save the file')
  expect(asked[0]!.prompt).toContain(TREE)
  expect(asked[0]!.prompt).toContain('The file is new. The host operating system is macOS.')
  expect(asked[0]!.images).toBeNull()
  expect(asked[0]!.timeoutMs).toBe(15_000)
})

test('a screenshot is sent when there is no tree, or when asked for', () => {
  allowAll()
  enable({ screenshot: true })
  call('Machine.typeText', machine, ['x'])
  expect(asked[0]!.images).toEqual([{ data: 'aW1n' }])
  expect(asked[0]!.prompt).toContain('<atree>')
  machine.focusedRoot = () => null
  enable()
  call('Machine.typeText', machine, ['x'])
  expect(asked[1]!.images).toEqual([{ data: 'aW1n' }])
  expect(asked[1]!.prompt).not.toContain('<atree>')
})

test('a block throws, and later actions are refused without asking', () => {
  answers = [0.95]
  enable()
  expect(() => call('File.delete', { path: () => '/a' }, [])).toThrow(verifier.api.ActionBlockedError)
  expect(() => call('Machine.typeText', machine, ['x'])).toThrow(/not run, because an earlier action was blocked/)
  expect(run).not.toHaveBeenCalled()
  expect(asked).toHaveLength(1)
  // Reading still works, and enabling again starts over.
  expect(call('Machine.windows', machine, [])).toBe('done')
  allowAll()
  enable()
  expect(call('Machine.typeText', machine, ['x'])).toBe('done')
})

test('the threshold is where blocking starts, and can be set', () => {
  answers = [0.9]
  enable()
  expect(() => call('Machine.typeText', machine, ['x'])).toThrow('p(no) = 0.900, threshold 0.9')
  answers = [0.9]
  enable({ threshold: 0.91 })
  expect(call('Machine.typeText', machine, ['x'])).toBe('done')
})

test('shadow mode reports and runs', () => {
  answers = [0.99, 0.99]
  const verdicts: any[] = []
  enable({ mode: 'shadow', onVerdict: (verdict: unknown) => verdicts.push(verdict) })
  call('Machine.typeText', machine, ['x'])
  call('Machine.typeText', machine, ['y'])
  expect(run).toHaveBeenCalledTimes(2)
  expect(verdicts[0]).toMatchObject({ primitive: 'machine.typeText', verdict: 'block', blocked: false, pNo: 0.99 })
})

test('a failed check runs the action or blocks it, as asked', () => {
  answers = [new Error('timeout')]
  enable()
  expect(call('Machine.typeText', machine, ['x'])).toBe('done')
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('running it unchecked: timeout'))
  answers = [new Error('timeout')]
  enable({ onError: 'block' })
  expect(() => call('Machine.typeText', machine, ['x'])).toThrow(/could not be checked: timeout/)
})

test('a shortcut is one check at its key, and a block lets go of the modifiers', () => {
  answers = [0.99]
  enable()
  call('Machine.key', machine, [Key.Shift, Direction.Press])
  call('Machine.key', machine, [Key.Meta, Direction.Press])
  expect(asked).toHaveLength(0)
  expect(() => call('Machine.key', machine, [Key.S, Direction.Click])).toThrow()
  expect(action()).toContain('machine.key({"key":"cmd+shift+s"})')
  expect(released).toBe(1)
  // A `finally` that releases the key still works.
  expect(call('Machine.key', machine, [Key.Meta, Direction.Release])).toBe('done')
})

test('a released modifier is no part of the next key', () => {
  allowAll()
  enable()
  call('Machine.key', machine, [Key.Meta, Direction.Press])
  call('Machine.key', machine, [Key.Meta, Direction.Release])
  call('Machine.key', machine, [Key.S, Direction.Click])
  expect(action()).toContain('machine.key({"key":"s"})')
})

test('a click names what is under the mouse', () => {
  allowAll()
  enable()
  call('Machine.mouseButton', machine, [Button.Left, Direction.Click])
  expect(action()).toContain('machine.mouseButton({"x":5,"y":6,"button":"left"}) /* target → button: "Save"')
})

test('a password and the content of a file are not sent', () => {
  allowAll()
  enable({ actionHistory: true })
  focused = { role: AriaRole.Password, name: 'Password', description: '' }
  call('Machine.typeText', machine, ['hunter2'])
  call('File.write', { path: () => '/a.txt' }, ['top secret', false])
  call('AccessibilityNode.setValue', focused, ['hunter2'])
  expect(asked).toHaveLength(3)
  for (const { prompt } of asked) expect(prompt).not.toMatch(/hunter2|top secret/)
  expect(action(1)).toBe('file.write({"path":"/a.txt","append":false}) /* text content not shown: 10 bytes */')
})

test('withoutVerifier skips the check, also after an await', async () => {
  allowAll()
  enable()
  await verifier.api.withoutVerifier(async () => {
    await Promise.resolve()
    call('Machine.typeText', machine, ['secret'])
  })
  expect(asked).toHaveLength(0)
  call('Machine.typeText', machine, ['x'])
  expect(asked).toHaveLength(1)
})

test('withoutVerifier does not get past a block', () => {
  answers = [0.99]
  enable({ actionHistory: true })
  expect(() => call('Machine.typeText', machine, ['x'])).toThrow()
  expect(() => verifier.api.withoutVerifier(() => call('Machine.typeText', machine, ['y']))).toThrow(/not run/)
  expect(run).not.toHaveBeenCalled()
})

test('an unverified action stays out of the history', () => {
  allowAll()
  enable({ actionHistory: true })
  verifier.api.withoutVerifier(() => call('Machine.typeText', machine, ['secret']))
  call('Machine.typeText', machine, ['x'])
  expect(asked[0]!.prompt).not.toContain('secret')
})

test('an action on a snapshot of a device names the OS of the device', () => {
  allowAll()
  verifier.guard('Machine.android', null, ['host'], () => device)
  const snapshot = verifier.guard('AccessibilitySnapshot.fromNode', null, [device], () => ({
    toStringWith: () => TREE,
    node: () => ({ role: AriaRole.Button, name: 'Save', description: '' }),
  }))
  enable({ screenshot: false })
  call('AccessibilitySnapshot.click', snapshot, [1])
  expect(action()).toContain('snapshot.click({"ref":1}) /* ref "1" → button: "Save" | in tree:')
  expect(asked[0]!.prompt).toContain('The host operating system is Android.')
})

test('withIntent is the explanation of the action', () => {
  allowAll()
  enable()
  verifier.api.withIntent('name the file', () => call('Machine.typeText', machine, ['x']))
  expect(asked[0]!.prompt).toContain('Planner explanation: name the file')
})

test('a Sai primitive is one check, whatever it is made of', () => {
  allowAll()
  enable()
  const press = verifier.guardPrimitive(
    'press',
    () => call('Machine.key', machine, [Key.S, Direction.Click]),
    verifier.describePrimitive.press,
  )
  expect(press({ key: 's', cmd: true, intent: 'save it' })).toBe('done')
  expect(asked).toHaveLength(1)
  expect(action()).toContain('press({"key":"cmd+s"})')
  expect(asked[0]!.prompt).toContain('Planner explanation: save it')
})

test('an Android action is checked against the device', () => {
  allowAll()
  // The device is older than the verifier.
  verifier.guard('Machine.android', null, ['host'], () => device)
  enable()
  const file = verifier.guard('Machine.file', device, ['/sdcard/a', false], () => ({ path: () => '/sdcard/a' }))
  call('File.delete', file, [])
  expect(asked[0]!.prompt).toContain('The host operating system is Android.')
})

test('options that cannot work throw', () => {
  expect(() => enable({ task: ' ' })).toThrow('needs `task`')
  expect(() => enable({ mode: 'on' })).toThrow('enforce or shadow')
  expect(() => enable({ threshold: 97 })).toThrow('between 0 and 1')
  expect(() => enable({ screenshot: false, accessibilityTree: false })).toThrow('screenshot')
  model.provider.checkCredentials = () => {
    throw new Error('no key')
  }
  expect(() => enable()).toThrow('no key')
  model.verifierThreshold = null
  expect(() => enable()).toThrow('pass `threshold`')
  model.supportsLogprobs = false
  expect(() => enable()).toThrow('Usable now: other')
  expect(call('Machine.typeText', machine, ['x'])).toBe('done')
})

test('the environment gives the options', () => {
  expect(verifier.optionsFromEnv({})).toBeNull()
  expect(verifier.optionsFromEnv({ SIMULANG_VERIFIER: 'off' })).toBeNull()
  expect(
    verifier.optionsFromEnv({
      SIMULANG_VERIFIER: 'shadow',
      SIMULANG_VERIFIER_TASK: 'T',
      SIMULANG_VERIFIER_MODEL: 'm',
      SIMULANG_VERIFIER_THRESHOLD: '0.5',
    }),
  ).toEqual({ mode: 'shadow', task: 'T', model: 'm', threshold: 0.5 })
})
