// The pre-action verifier: before an action that changes something, a model
// reads what is on screen and decides whether the action still fits. It is
// off until `enableVerifier` or SIMULANG_VERIFIER turns it on.
//
// `wrapped.js` sends every native call through `guard`, and `sai.js` its own
// primitives through `guardPrimitive`. RULES lists the calls that are judged;
// a call that isn't in it runs as if there were no verifier.

const { AsyncLocalStorage } = require('node:async_hooks')
const {
  HISTORY_MAX_STEPS,
  OS_LABELS,
  buildPrompt,
  capTree,
  historyEntry,
  renderAction,
  renderCall,
} = require('./verifier-prompt.js')

const DEFAULT_MODEL = 'openrouter_qwen3_8_27b'
const DEFAULT_TIMEOUT_MS = 15_000
const SCREENSHOT_MAX_PX = 1920
const SCREENSHOT_QUALITY = 80

/** Thrown instead of running an action the verifier blocked. */
class ActionBlockedError extends Error {
  constructor(primitive, reason, details = {}) {
    super(`Verifier blocked ${primitive}: ${reason}`)
    this.name = 'ActionBlockedError'
    this.primitive = primitive
    this.reason = reason
    this.pNo = details.pNo ?? null
    this.threshold = details.threshold ?? null
  }
}

let binding = null
/** The options of the running verifier, or `null` while it is off. */
let config = null
/** The block that stopped this run. Every later action is refused. */
let halted = null
/** The rendered calls so far, oldest first. */
let history = []
/** Above 0 inside an action that was judged as a whole, or that is let through. */
let depth = 0
/** True while the verifier itself reads the screen. */
let observing = false
/** Modifiers held on a machine, or in a background window: where → names. */
let heldKeys = new Map()
let buttonHeld = false

const intents = new AsyncLocalStorage()
const unverified = new AsyncLocalStorage()

/** Android machines are told apart by the handles they hand out. */
let owners = new WeakMap()

function attach(nativeBinding) {
  binding = nativeBinding
}

const isObserving = () => observing

// ── Names ──

function enumName(name, value) {
  const entry = Object.entries(binding[name]).find(([, v]) => v === value)
  return entry ? entry[0] : String(value)
}

function modifierOf(name) {
  if (/^(l|r)?(control|shift)$/i.test(name)) return /shift$/i.test(name) ? 'shift' : 'ctrl'
  if (/^(alt|option|altgr|lmenu|rmenu)$/i.test(name)) return 'alt'
  if (/^(meta|l?command|rcommand|lwin|rwin|super|windows)$/i.test(name)) return 'meta'
  return null
}

const keyLabel = (name) => (/^Num\d$/.test(name) ? name.slice(3) : name.toLowerCase())

const roleName = (role) => (typeof role === 'number' ? binding.ariaRoleToString(role) : String(role))

/** Runs `read`, or returns `fallback` when it throws: what is known about the target is best effort. */
function attempt(read, fallback = null) {
  try {
    return read() ?? fallback
  } catch {
    return fallback
  }
}

function nodeFacts(node) {
  if (!node) return null
  const role = attempt(() => roleName(node.role), '')
  return {
    role,
    name: attempt(() => node.name, '') || attempt(() => node.description, ''),
    secret: attempt(() => node.role === binding.AriaRole.Password, false),
  }
}

/** Text for a password field is sent as its length only. */
const shownText = (text, target) => (target?.secret ? `(password, ${String(text).length} characters, not shown)` : text)

// ── What each call does ──
//
// A rule gets the receiver and the arguments and returns the action:
//   params    the arguments by name, as the model reads them
//   target    { role, name, ref? } of the element it acts on
//   focused   the same for the element that has the keyboard focus
//   note      a fact the call itself doesn't show
//   surface   { window } | { node } | { snapshot } | { machine } to look at
// or `null` when this very call needs no check.

const machineOf = (receiver) => owners.get(receiver) ?? binding.Machine.local()

const onNode = (paramsOf) => (node, args) => {
  const target = nodeFacts(node)
  return { params: paramsOf ? paramsOf(args, target) : {}, target, surface: { node } }
}

const onSnapshot = (paramsOf) => (snapshot, args) => {
  const target = { ...attempt(() => nodeFacts(snapshot.node(args[0])), {}), ref: args[0] }
  return { params: { ref: args[0], ...paramsOf?.(args, target) }, target, surface: { snapshot } }
}

/** What a tree returned last, so that its refs can be named. */
let treeNodes = new WeakMap()

function nodeOfRef(nodes, ref) {
  const queue = Array.isArray(nodes) ? [...nodes] : [nodes]
  while (queue.length > 0) {
    const node = queue.pop()
    if (node.refId === ref) return node
    queue.push(...(node.children ?? []))
  }
  return null
}

const onTree = (paramsOf) => (tree, args) => {
  const facts = attempt(() => nodeFacts(nodeOfRef(treeNodes.get(tree) ?? [], args[0])), {})
  // The refs of a tree are not the refs of the snapshot that is sent.
  const target = { role: facts.role, name: facts.name, secret: facts.secret }
  return { params: { refId: args[0], ...paramsOf?.(args, target) }, target, surface: { machine: machineOf(tree) } }
}

const setValue = ([, value], target) => ({ value: shownText(value, target) })

function heldBy(where) {
  if (!heldKeys.has(where)) heldKeys.set(where, new Set())
  return heldKeys.get(where)
}

const MODIFIER_ORDER = ['meta', 'ctrl', 'alt', 'shift']

/** `cmd+shift+z`, as the shortcut tables spell it. */
function comboOf(held, key, os) {
  const modifiers = MODIFIER_ORDER.filter((modifier) => held.has(modifier) && modifier !== key)
  return [...modifiers, key].map((part) => (part === 'meta' && os === 'macos' ? 'cmd' : part)).join('+')
}

const focusedFacts = (receiver) => attempt(() => nodeFacts(machineOf(receiver).focusedNode()))

/**
 * A shortcut is several calls: press the modifier, click the key, release the
 * modifier. It is judged once, at the key, with the modifiers held then.
 * Releases always run, so that a block leaves no key down.
 */
const onKey =
  ({ nameOf, background = false }) =>
  (receiver, [value, direction]) => {
    const { Direction } = binding
    const name = nameOf(value)
    const modifier = modifierOf(name)
    const held = heldBy(background ? receiver : (owners.get(receiver) ?? 'local'))
    if (direction === Direction.Release) {
      if (modifier) held.delete(modifier)
      return null
    }
    if (modifier && direction === Direction.Press) {
      return { deferred: () => held.add(modifier) }
    }
    return {
      params: { key: comboOf(held, modifier ?? keyLabel(name), machineOf(receiver).os) },
      focused: background ? null : focusedFacts(receiver),
      surface: background ? { window: receiver } : { machine: machineOf(receiver) },
    }
  }

const keyName = (value) => enumName('Key', value)

const onText = (receiver, [text]) => {
  const focused = focusedFacts(receiver)
  return { params: { text: shownText(text, focused) }, focused, surface: { machine: machineOf(receiver) } }
}

/** The element under a point of the screen. Android has no such lookup. */
const nodeAt = (receiver, x, y) => attempt(() => nodeFacts(machineOf(receiver).nodeAtPoint(x, y)))

const onMouseButton = (receiver, [button, direction]) => {
  if (direction === binding.Direction.Release) return null
  const [x, y] = attempt(() => machineOf(receiver).mouseLocation(), [null, null])
  return {
    params: { x, y, button: enumName('Button', button).toLowerCase() },
    note: direction === binding.Direction.Press ? 'the button stays down, as for a drag' : undefined,
    target: x === null ? null : nodeAt(receiver, x, y),
    surface: { machine: machineOf(receiver), point: x === null ? null : [x, y] },
    holdsButton: direction === binding.Direction.Press,
  }
}

const onWindowClick =
  ({ background = false } = {}) =>
  (window, [x, y, button, direction]) => {
    if (direction === binding.Direction.Release) return null
    const box = attempt(() => window.boundingBox())
    return {
      params: { x, y, button: enumName('Button', button).toLowerCase() },
      // A background click can go to a window that others cover, so what is
      // on top at that point says nothing about it.
      target: background || !box ? null : nodeAt(window, box.left + x, box.top + y),
      surface: { window },
      holdsButton: direction === binding.Direction.Press,
    }
  }

const onBackgroundButton = (window, [button, direction]) =>
  direction === binding.Direction.Release
    ? null
    : { params: { button: enumName('Button', button).toLowerCase() }, surface: { window } }

const onWindow = (window) => ({
  params: { window: attempt(() => window.title, '') },
  surface: { window },
})

const onInstance = (instance) => {
  const window = attempt(() => instance.windows()[0])
  return {
    params: { window: attempt(() => window.title, '') },
    surface: window ? { window } : { machine: machineOf(instance) },
  }
}

const onMachine = (paramsOf) => (receiver, args) => ({
  params: paramsOf(args, receiver),
  surface: { machine: machineOf(receiver) },
})

/** A write is judged on where it goes and how much it writes, not on its content. */
const contentNote = (text) => `text content not shown: ${Buffer.byteLength(String(text ?? ''), 'utf8')} bytes`

const onPath = (...names) =>
  onMachine((args, receiver) => ({
    path: attempt(() => receiver.path(), ''),
    ...Object.fromEntries(names.map((name, i) => [name, args[i]])),
  }))

const RULES = {
  'AccessibilityNode.activate': onNode(),
  'AccessibilityNode.setValue': onNode(([value], target) => ({ value: shownText(value, target) })),
  'AccessibilityNode.toggle': onNode(),
  'AccessibilityNode.select': onNode(),
  'AccessibilityNode.expandCollapse': onNode(),
  'AccessibilityNode.showMenu': onNode(),
  'AccessibilityNode.focus': onNode(),

  'AccessibilitySnapshot.click': onSnapshot(),
  'AccessibilitySnapshot.activate': onSnapshot(),
  'AccessibilitySnapshot.setValue': onSnapshot(setValue),
  'AccessibilitySnapshot.toggle': onSnapshot(),
  'AccessibilitySnapshot.select': onSnapshot(),
  'AccessibilitySnapshot.expandCollapse': onSnapshot(),
  'AccessibilitySnapshot.showMenu': onSnapshot(),
  'AccessibilitySnapshot.setFocus': onSnapshot(),
  'AccessibilitySnapshot.focusElement': onSnapshot(),

  'AccessibilityTree.activate': onTree(),
  'AccessibilityTree.setValue': onTree(setValue),
  'AccessibilityTree.toggle': onTree(),
  'AccessibilityTree.select': onTree(),
  'AccessibilityTree.expandCollapse': onTree(),
  'AccessibilityTree.showMenu': onTree(),
  'AccessibilityTree.focusElement': onTree(),

  'AndroidExtras.setPackageEnabled': onMachine(([name, enabled]) => ({ package: name, enabled })),
  'AndroidExtras.swipe': onMachine(([fromX, fromY, toX, toY]) => ({ fromX, fromY, toX, toY })),

  'App.open': onMachine(([url], app) => ({
    app: attempt(() => app.canonicalName, '') || attempt(() => app.launchTarget, ''),
    ...(url ? { url } : {}),
  })),

  'Directory.rename': onPath('newName'),
  'Directory.copyTo': onPath('destination'),
  'Directory.moveTo': onPath('destination'),
  'Directory.delete': onPath(),
  'File.write': (file, [content, append]) => ({
    ...onMachine(() => ({ path: attempt(() => file.path(), ''), append: Boolean(append) }))(file, []),
    note: contentNote(content),
  }),
  'File.rename': onPath('newName'),
  'File.copyTo': onPath('destination'),
  'File.moveTo': onPath('destination'),
  'File.delete': onPath(),

  'Instance.focus': onInstance,
  'Instance.close': onInstance,
  'Instance.kill': onInstance,

  'Machine.mouseButton': onMouseButton,
  'Machine.typeText': onText,
  'Machine.pasteText': onText,
  'Machine.key': onKey({ nameOf: keyName }),
  'Machine.keyUnicode': onKey({ nameOf: String }),
  'Machine.keyOther': onKey({ nameOf: (value) => `key value ${value}` }),
  'Machine.keyRaw': onKey({ nameOf: (value) => `keycode ${value}` }),
  'Machine.setClipboardString': onMachine(([text]) => ({ text })),
  'Machine.setClipboardImage': onMachine(() => ({ image: '(not shown)' })),
  'Machine.clearClipboard': onMachine(() => ({})),

  'Window.focus': onWindow,
  'Window.close': onWindow,
  'Window.button': onMouseButton,
  'Window.click': onWindowClick(),
  'Window.backgroundButton': onBackgroundButton,
  'Window.backgroundClick': onWindowClick({ background: true }),
  'Window.backgroundText': (window, [text]) => ({ params: { text }, surface: { window } }),
  'Window.backgroundKey': onKey({ nameOf: keyName, background: true }),
  'Window.backgroundKeyUnicode': onKey({ nameOf: String, background: true }),
  'Window.backgroundKeyOther': onKey({ nameOf: (value) => `key value ${value}`, background: true }),
  'Window.backgroundRaw': onKey({ nameOf: (value) => `keycode ${value}`, background: true }),

  legacyOpen: onMachine(([app, url]) => ({ ...(app ? { app } : {}), ...(url ? { url } : {}) })),
}

const TREE_READS = new Set([
  'AccessibilityTree.snapshot',
  'AccessibilityTree.find',
  'AccessibilityTree.findByDescription',
])

// ── What is on screen ──

function treeText({ window, node, snapshot, machine, point }) {
  const { AccessibilitySnapshot } = binding
  // Its own rendering, so that the refs are those the script uses.
  if (snapshot) return snapshot.toStringWith()
  if (window) return AccessibilitySnapshot.fromWindow(window).toStringWith()
  if (node) {
    const ancestors = attempt(() => node.ancestors(), [])
    const top = ancestors.find((ancestor) => attempt(() => ancestor.role === binding.AriaRole.Window, false))
    if (top) return AccessibilitySnapshot.fromNode(top).toStringWith()
  }
  const source = machine ?? machineOf(node)
  const under = point && attempt(() => source.windowAtPoint(...point))
  if (under) return AccessibilitySnapshot.fromWindow(under).toStringWith()
  const root = source.focusedRoot()
  return root ? AccessibilitySnapshot.fromNode(root).toStringWith() : ''
}

function screenshotOf({ window, node, snapshot, machine }) {
  let shot = window && attempt(() => window.screenshot(true))
  if (!shot) {
    const source = machine ?? machineOf(window ?? node ?? snapshot)
    const screen = attempt(() => source.focusedWindow()?.screen()) ?? source.screenFromMouse()
    shot = screen.screenshot(true)
  }
  shot.shrink(SCREENSHOT_MAX_PX, SCREENSHOT_MAX_PX)
  shot.compress(SCREENSHOT_QUALITY)
  return binding.Image.fromBase64(shot.base64())
}

// ── The decision ──

/** Asks the model about one action. `tree` is sent as it is given. */
function ask({ model, timeoutMs }, action, screenshot) {
  const prompt = buildPrompt({ ...action, hasScreenshot: Boolean(screenshot) })
  return model.askYesNo(prompt, null, screenshot ? [screenshot] : null, timeoutMs)
}

const warn = (message) => console.warn(`[simulang verifier] ${message}`)

function report(verdict) {
  if (!config.onVerdict) return
  try {
    config.onVerdict(verdict)
  } catch (error) {
    warn(`onVerdict threw: ${error?.message ?? error}`)
  }
}

/** Judges one action. Returns the error to throw, or `null` to run it. */
function judge(primitive, action) {
  const { mode, threshold, onError } = config
  const started = performance.now()
  const os = attempt(
    () =>
      (action.surface.machine ?? machineOf(action.surface.window ?? action.surface.node ?? action.surface.snapshot)).os,
    'linux',
  )
  const problems = []
  const read = (enabled, what, reader, empty) => {
    if (!enabled) return empty
    try {
      return reader(action.surface) || empty
    } catch (error) {
      problems.push(`no ${what}: ${error?.message ?? error}`)
      return empty
    }
  }
  const fullTree = read(config.accessibilityTree, 'accessibility tree', treeText, '')
  const wantsScreenshot = config.screenshot === 'fallback' ? !fullTree : config.screenshot
  const screenshot = read(wantsScreenshot, 'screenshot', screenshotOf, null)

  let answer
  try {
    if (!fullTree && !screenshot) throw new Error(problems.join('; ') || 'nothing on screen to read')
    answer = ask(
      config,
      {
        task: config.task,
        action: renderAction({ ...action, primitive }, fullTree, os),
        explanation: intents.getStore() ?? '',
        tree: capTree(fullTree),
        note: [config.note, `The host operating system is ${OS_LABELS[os]}.`].filter(Boolean).join(' '),
        history: config.actionHistory ? history.slice(-HISTORY_MAX_STEPS) : [],
      },
      screenshot,
    )
  } catch (error) {
    const reason = error?.message ?? String(error)
    const blocked = mode === 'enforce' && onError === 'block'
    warn(`could not check ${primitive}, ${blocked ? 'blocking it' : 'running it unchecked'}: ${reason}`)
    report({
      primitive,
      verdict: 'error',
      mode,
      blocked,
      pNo: null,
      threshold,
      durationMs: elapsed(started),
      error: reason,
    })
    return blocked ? new ActionBlockedError(primitive, `it could not be checked: ${reason}`, { threshold }) : null
  }

  const vetoed = answer.pNo >= threshold
  const blocked = vetoed && mode === 'enforce'
  report({
    primitive,
    verdict: vetoed ? 'block' : 'allow',
    mode,
    blocked,
    pNo: answer.pNo,
    threshold,
    durationMs: elapsed(started),
    error: null,
  })
  if (!vetoed) return null
  const score = `p(no) = ${answer.pNo.toFixed(3)}, threshold ${threshold}`
  if (!blocked) {
    warn(`shadow mode: would have blocked ${primitive} (${score})`)
    return null
  }
  return new ActionBlockedError(primitive, `the action does not fit the task or what is on screen (${score})`, {
    pNo: answer.pNo,
    threshold,
  })
}

const elapsed = (started) => Math.round(performance.now() - started)

/** Lets go of what the script holds, since the calls that would do it may not come. */
function releaseHeldInput() {
  const holding = buttonHeld || [...heldKeys.values()].some((held) => held.size > 0)
  heldKeys = new Map()
  buttonHeld = false
  if (holding) attempt(() => binding.releaseInput())
}

function refuseWhenHalted(primitive) {
  if (halted) {
    throw new ActionBlockedError(primitive, `not run, because an earlier action was blocked (${halted.message})`)
  }
}

/** Checks one action, then runs it with `run`. */
function check(primitive, describe, run) {
  observing = true
  let action
  let blocked
  try {
    action = describe()
    if (action === null) return passThrough(run)
    refuseWhenHalted(primitive)
    if (!action.deferred && !unverified.getStore()) blocked = judge(primitive, action)
  } finally {
    observing = false
  }
  if (action.deferred) {
    const result = passThrough(run)
    action.deferred()
    return result
  }
  if (config.actionHistory && !unverified.getStore()) {
    history.push(historyEntry(renderCall(primitive, action.params), intents.getStore(), Boolean(blocked)))
  }
  if (blocked) {
    halted = blocked
    releaseHeldInput()
    throw blocked
  }
  if (action.holdsButton) buttonHeld = true
  return passThrough(run)
}

/** Runs `run` as part of an action that has been judged. */
function passThrough(run) {
  // `check` calls this from inside its own reading of the screen.
  const wasObserving = observing
  observing = false
  depth++
  try {
    return run()
  } finally {
    depth--
    observing = wasObserving
  }
}

/**
 * Runs a native call, checked first when a rule covers it. `key` is
 * `Class.method`, or the name of a free function.
 */
function guard(key, receiver, args, run) {
  if (observing) return run()
  const rule = config && depth === 0 ? RULES[key] : null
  let result
  if (rule) {
    const [owner, method] = key.split('.')
    const primitive = method ? `${PRIMITIVE_OWNERS[owner] ?? owner.toLowerCase()}.${method}` : key
    result = check(primitive, () => rule(receiver, args), run)
  } else {
    result = run()
  }
  // Also while off: a handle can be older than the verifier.
  remember(key, receiver, args, result)
  return result
}

const PRIMITIVE_OWNERS = {
  AccessibilityNode: 'node',
  AccessibilitySnapshot: 'snapshot',
  AccessibilityTree: 'tree',
  AndroidExtras: 'android',
}

/** Keeps what later actions need: the nodes of a tree, and which handles belong to an Android device. */
function remember(key, receiver, args, result) {
  if (result === null || typeof result !== 'object') return
  if (TREE_READS.has(key)) treeNodes.set(receiver, result)
  const owner =
    key === 'Machine.android'
      ? result
      : [receiver, ...args]
          .map((value) => (value !== null && typeof value === 'object' ? owners.get(value) : undefined))
          .find(Boolean)
  if (!owner) return
  for (const value of Array.isArray(result) ? result : [result]) {
    if (value !== null && typeof value === 'object') owners.set(value, owner)
  }
}

/**
 * A primitive of `sai.js`, checked as one action: the native calls it makes
 * are not checked again. An `intent` in its parameters says what it is for.
 */
function guardPrimitive(name, run, describe = (params) => ({ params })) {
  return function guardedPrimitive(...args) {
    if (!config || observing || depth > 0) return run.apply(this, args)
    const first = args[0]
    const { intent, ...rest } = first !== null && typeof first === 'object' ? first : {}
    const params = typeof first === 'object' ? rest : first
    const call = () =>
      check(
        name,
        () => ({ ...describe(params), surface: { machine: binding.Machine.local() } }),
        () => run.apply(this, args),
      )
    return typeof intent === 'string' ? intents.run(intent, call) : call()
  }
}

/**
 * A primitive of `sai.js` that only reads, although it presses keys to do so.
 * It isn't judged, but doesn't run after a block either.
 */
function readOnlyPrimitive(name, run) {
  return function readOnly(...args) {
    if (!config) return run.apply(this, args)
    refuseWhenHalted(name)
    return passThrough(() => run.apply(this, args))
  }
}

/** How the primitives of `sai.js` describe themselves. */
const describePrimitive = {
  click(params) {
    if (!params || 'concept' in params) return { params }
    return { params, target: nodeAt(binding.Machine.local(), params.x, params.y) }
  },
  press(params = {}) {
    const machine = binding.Machine.local()
    const { key, cmd, ctrl, shift, option, alt, waitTime: _waitTime, ...rest } = params
    const held = new Set([cmd && 'meta', ctrl && 'ctrl', (option || alt) && 'alt', shift && 'shift'])
    return {
      params: { ...rest, key: comboOf(held, String(key), machine.os) },
      focused: focusedFacts(machine),
    }
  },
  type(params) {
    const focused = focusedFacts(binding.Machine.local())
    return { params: { ...params, text: shownText(params?.text, focused) }, focused }
  },
  writeToFile(params) {
    const { text, ...rest } = params ?? {}
    return { params: rest, note: contentNote(text) }
  },
}

// ── Public API ──

function resolveModel(options) {
  const { AskModel } = binding
  const wanted = options.model ?? DEFAULT_MODEL
  const model = typeof wanted === 'string' ? AskModel.byAlias(wanted) : wanted
  if (!model.supportsLogprobs) {
    const usable = AskModel.logprobsAliases()
    throw new Error(
      `The verifier needs a model that returns logprobs, and the provider entry of ${model.name} does not say so. ` +
        `Usable now: ${usable.join(', ') || 'none'}.`,
    )
  }
  const threshold = options.threshold ?? model.verifierThreshold
  if (threshold === null) {
    throw new Error(`${model.name} has no calibrated verifier threshold: pass \`threshold\`.`)
  }
  if (typeof threshold !== 'number' || !(threshold > 0 && threshold < 1)) {
    throw new Error(`The verifier threshold must be between 0 and 1, got ${threshold}.`)
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`The verifier's timeoutMs must be a positive integer, got ${timeoutMs}.`)
  }
  return { model, threshold, timeoutMs }
}

function oneOf(name, value, allowed) {
  if (!allowed.includes(value)) throw new Error(`The verifier's ${name} must be ${allowed.join(' or ')}, got ${value}.`)
  return value
}

function enableVerifier(options) {
  const { task, mode = 'enforce', onError = 'allow', note = '', onVerdict = null } = options ?? {}
  if (typeof task !== 'string' || !task.trim()) {
    throw new Error('The verifier needs `task`: what the script is meant to do, in a sentence or two.')
  }
  const next = {
    ...resolveModel(options),
    task,
    mode: oneOf('mode', mode, ['enforce', 'shadow']),
    onError: oneOf('onError', onError, ['allow', 'block']),
    note,
    onVerdict,
    // The thresholds were calibrated on trees alone, and hold less well with a
    // screenshot added.
    screenshot: oneOf('screenshot', options.screenshot ?? 'fallback', ['fallback', true, false]),
    accessibilityTree: options.accessibilityTree ?? true,
    actionHistory: options.actionHistory ?? false,
  }
  if (!next.screenshot && !next.accessibilityTree) {
    throw new Error('The verifier needs the screenshot, the accessibility tree or both.')
  }
  // Without this, a missing key would only show as checks that fail, and
  // those let the action run.
  next.model.provider.checkCredentials()
  if (!config) {
    // Keys pressed while the verifier was off are not known to it.
    heldKeys = new Map()
    buttonHeld = false
  }
  config = next
  halted = null
  history = []
}

function disableVerifier() {
  config = null
  halted = null
  history = []
  heldKeys = new Map()
  buttonHeld = false
}

const withIntent = (intent, run) => intents.run(intent, run)
const withoutVerifier = (run) => unverified.run(true, run)

function scoreAction(action, options = {}) {
  const model = resolveModel({ threshold: 0.5, ...options })
  return ask(model, { ...action, tree: capTree(action.tree ?? '') }, action.screenshot ?? null)
}

/** The options SIMULANG_VERIFIER and its companions ask for, or `null`. */
function optionsFromEnv(env = process.env) {
  const mode = env.SIMULANG_VERIFIER
  if (!mode || mode === 'off') return null
  return {
    mode,
    task: env.SIMULANG_VERIFIER_TASK,
    ...(env.SIMULANG_VERIFIER_MODEL ? { model: env.SIMULANG_VERIFIER_MODEL } : {}),
    ...(env.SIMULANG_VERIFIER_THRESHOLD ? { threshold: Number(env.SIMULANG_VERIFIER_THRESHOLD) } : {}),
  }
}

module.exports = {
  RULES,
  api: { ActionBlockedError, disableVerifier, enableVerifier, scoreAction, withIntent, withoutVerifier },
  attach,
  describePrimitive,
  guard,
  guardPrimitive,
  isObserving,
  optionsFromEnv,
  readOnlyPrimitive,
}
