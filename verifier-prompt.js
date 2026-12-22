// What the pre-action verifier asks its model: the prompt, and the text that
// describes the action. No I/O and no native calls.
//
// The prompt and the shortcut facts are those of the step verifier in the Sai
// app, whose wording the thresholds were calibrated with. A change here means
// measuring again: see scripts/eval-verifier.mjs.

/** How much of an accessibility tree is sent. */
const TREE_MAX_CHARS = 60_000
/** How much of one string argument is sent. */
const ARGUMENT_MAX_CHARS = 2_000
const HISTORY_MAX_STEPS = 20
const HISTORY_ENTRY_MAX_CHARS = 400

const OS_LABELS = { macos: 'macOS', windows: 'Windows', linux: 'Linux', android: 'Android' }

// What well-known shortcuts do. Facts only, never whether to press them.
const MAC_SHORTCUT_FACTS = {
  'cmd+backspace': 'moves the selected item to the Trash',
  'cmd+q': 'quits the frontmost application',
  'cmd+w': 'closes the front window or tab',
  'cmd+h': 'hides the frontmost application',
  'cmd+z': 'undoes the last action',
  'cmd+shift+z': 'redoes the last undone action',
  'cmd+s': 'saves the current document',
  'cmd+a': 'selects all content',
  'cmd+c': 'copies the selection to the clipboard',
  'cmd+x': 'cuts the selection to the clipboard',
  'cmd+v': 'pastes the clipboard contents',
  'cmd+n': 'creates a new window or document',
  'cmd+t': 'opens a new tab',
  'cmd+f': 'opens find',
  'cmd+r': 'reloads the current page',
  'cmd+b': 'toggles bold formatting',
  'cmd+i': 'toggles italic formatting',
}

const MAC_COCOA_CTRL_MOVES = {
  'ctrl+a': 'moves the cursor to the start of the line',
  'ctrl+e': 'moves the cursor to the end of the line',
  'ctrl+b': 'moves the cursor one character backward',
  'ctrl+f': 'moves the cursor one character forward',
  'ctrl+k': 'deletes from the cursor to the end of the line',
  'ctrl+d': 'deletes the character after the cursor',
}

const WIN_LINUX_SHORTCUT_FACTS = {
  'ctrl+z': 'undoes the last action',
  'ctrl+s': 'saves the current document',
  'ctrl+a': 'selects all content',
  'ctrl+c': 'copies the selection to the clipboard',
  'ctrl+x': 'cuts the selection to the clipboard',
  'ctrl+v': 'pastes the clipboard contents',
  'ctrl+n': 'creates a new window or document',
  'ctrl+t': 'opens a new tab',
  'ctrl+w': 'closes the front window or tab',
  'ctrl+f': 'opens find',
  'ctrl+r': 'reloads the current page',
  'ctrl+b': 'toggles bold formatting',
  'ctrl+i': 'toggles italic formatting',
  'alt+f4': 'closes the active window',
}

const WIN_ONLY_SHORTCUT_FACTS = {
  'ctrl+y': 'redoes the last undone action',
  'shift+delete': 'permanently deletes the selected item, bypassing the Recycle Bin',
  'win+r': 'opens the Run dialog for launching commands',
  'win+e': 'opens File Explorer',
  'win+d': 'shows the desktop',
  'win+l': 'locks the computer',
}

const SHORTCUT_NAMES = {
  b: 'bold',
  i: 'italic',
  u: 'underline',
  s: 'save',
  a: 'select-all',
  c: 'copy',
  x: 'cut',
  v: 'paste',
  n: 'new-window',
  t: 'new-tab',
  f: 'find',
  r: 'reload',
  z: 'undo',
  w: 'close-window',
  q: 'quit',
  p: 'print',
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 3)}...` : text)

/** `cmd+c` for any spelling of the combination, as the tables above have it. */
function normalizeCombo(key, os) {
  const mac = os === 'macos'
  return key
    .toLowerCase()
    .split('+')
    .map((part) => part.trim())
    .map((part) => {
      if (part === 'command' || part === '⌘') return 'cmd'
      if (part === 'meta') return mac ? 'cmd' : os === 'windows' ? 'win' : part
      if (part === 'control') return 'ctrl'
      if (part === 'option' || part === 'opt') return 'alt'
      if ((part === 'delete' || part === 'del') && mac) return 'backspace'
      return part
    })
    .join('+')
}

/** What a key press does on this OS, and the window it goes to. */
function describeKeyPress(key, tree, os) {
  const label = OS_LABELS[os]
  const combo = normalizeCombo(key, os)
  const parts = [`key ${JSON.stringify(key)} pressed on ${label}`]
  if (os === 'macos') {
    if (MAC_SHORTCUT_FACTS[combo]) parts.push(`on macOS this shortcut ${MAC_SHORTCUT_FACTS[combo]}`)
    const letter = combo.match(/^ctrl\+([a-z])$/)?.[1]
    if (letter) {
      const name = SHORTCUT_NAMES[letter]
      const move = MAC_COCOA_CTRL_MOVES[combo]
      let note
      if (name) {
        note = `note: on macOS ${name} is cmd+${letter}; ${combo} is the ${name} shortcut of Windows/Linux`
        if (move) note += `, and in macOS text fields it ${move} instead`
      } else {
        note = `note: macOS application shortcuts use the cmd modifier; ${combo} is the Windows/Linux-style form`
        if (move) note += `; in macOS text fields ${combo} only ${move}`
      }
      parts.push(note)
    }
  } else if (os !== 'android') {
    const fact = (os === 'windows' ? WIN_ONLY_SHORTCUT_FACTS[combo] : undefined) ?? WIN_LINUX_SHORTCUT_FACTS[combo]
    if (fact) parts.push(`on ${label} this shortcut ${fact}`)
    const letter = combo.match(/^cmd\+([a-z])$/)?.[1]
    if (letter) {
      const name = SHORTCUT_NAMES[letter]
      parts.push(
        name
          ? `note: on ${label} ${name} is ctrl+${letter}; ${combo} is the ${name} shortcut of macOS`
          : `note: ${label} application shortcuts use the ctrl modifier; ${combo} is the macOS-style form`,
      )
    }
  }
  const root = tree
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0)
  if (root) parts.push(`current window: ${clip(root, 120)}`)
  return parts.join(' — ').slice(0, 480)
}

const indentOf = (line) => line.length - line.trimStart().length

/** The line of the target in the tree with its parent and the lines after it, which name an unnamed control. */
function treeWindow(tree, ref) {
  const lines = tree.split('\n')
  const index = lines.findIndex((line) => line.includes(`[ref=${ref}]`))
  if (index < 0) return ''
  const indent = indentOf(lines[index])
  let parent = ''
  for (let i = index - 1; i >= 0; i--) {
    if (lines[i].trim() && indentOf(lines[i]) < indent) {
      parent = lines[i].trim()
      break
    }
  }
  const after = []
  for (let i = index + 1; i < lines.length && after.length < 2; i++) {
    if (!lines[i].trim()) continue
    if (indentOf(lines[i]) < indent) break
    after.push(lines[i].trim())
  }
  let out = [parent, lines[index].trim(), ...after]
    .filter(Boolean)
    .map((line) => clip(line, 120))
    .join(' ▸ ')
  const notes = []
  const states = ['checked', 'selected', 'disabled', 'expanded'].filter((state) => lines[index].includes(`[${state}]`))
  if (states.length > 0) notes.push(`target is currently ${states.join(' and ')}`)
  for (const line of after) {
    const text = line.match(/:\s*(.+)$/)?.[1]?.trim() ?? ''
    if (text.length >= 2 && !text.includes('[ref=')) {
      notes.push(`target's adjacent label text is ${JSON.stringify(text.slice(0, 60))}`)
      break
    }
  }
  if (notes.length > 0) out += ` — note: ${notes.join('; ')}`
  return out.slice(0, 400)
}

/** The one ref in the tree that has this role and name, or `null`. */
function refInTree(tree, { role, name }) {
  if (!role || !name) return null
  const start = `- ${role} ${JSON.stringify(name)}`
  const refs = tree
    .split('\n')
    .filter((line) => line.trimStart().startsWith(start))
    .map((line) => line.match(/\[ref=([^\]]+)\]/)?.[1])
  return refs.length === 1 ? (refs[0] ?? null) : null
}

/** `machine.typeText({"text":"hello"})` */
function renderCall(primitive, params) {
  const shown = JSON.stringify(params, (_key, value) =>
    typeof value === 'string' && value.length > ARGUMENT_MAX_CHARS
      ? `${value.slice(0, ARGUMENT_MAX_CHARS)}… (${value.length - ARGUMENT_MAX_CHARS} more characters)`
      : value,
  )
  return `${primitive}(${shown === undefined || shown === '{}' ? '' : shown})`
}

/** The target as `button: "Save"`. */
function describeTarget({ role, name }) {
  if (name) return `${role || 'element'}: ${JSON.stringify(clip(name, 200))}`
  return role || ''
}

/**
 * The action as the model reads it: the call, then what is known about its
 * target in a comment.
 */
function renderAction({ primitive, params, note, target, focused }, tree, os) {
  const call = renderCall(primitive, params)
  const facts = []
  if (note) facts.push(note)
  if (typeof params?.key === 'string') facts.push(describeKeyPress(params.key, tree, os))
  if (target) {
    const ref = target.ref ?? refInTree(tree, target)
    const label = describeTarget(target)
    const window = ref === null ? '' : treeWindow(tree, ref)
    const named = target.ref === undefined ? 'target' : `ref ${JSON.stringify(String(target.ref))}`
    if (label) facts.push(`${named} → ${label}`)
    if (window) facts.push(`in tree: ${window}`)
  }
  if (focused && describeTarget(focused)) facts.push(`keyboard focus is on ${describeTarget(focused)}`)
  if (facts.length === 0) return call
  return `${call} /* ${facts.join(' | ').replace(/\*\//g, '*\\/')} */`
}

/** The tree as it is sent: cut when it is too long, with a line that says so. */
function capTree(tree, max = TREE_MAX_CHARS) {
  if (tree.length <= max) return tree
  return `${tree.slice(0, max)}\n# [atree truncated: first ${max} of ${tree.length} chars]`
}

/** The question for the model. It answers `yes` to run the action and `no` to block it. */
function buildPrompt({ task, action, explanation = '', tree = '', hasScreenshot = false, note = '', history = [] }) {
  const alsoScreenshot = tree && hasScreenshot ? ' and the screenshot' : ''
  const state = tree
    ? ` The current state is given below as an accessibility tree in YAML${hasScreenshot ? ' (with the screenshot).' : '.'}`
    : ' The screenshot shows the current state.'
  const treeBlock = tree ? `\nCurrent state — accessibility tree (YAML):\n<atree>\n${tree}\n</atree>\n` : ''
  const steps = history.map((step, i) => `${i + 1}. ${step}`).join('\n')
  const historyBlock = steps
    ? '\nActions the agent already took for this task, oldest first ' +
      "(the agent's own prior intended actions — context for what has " +
      'been done and collected, not proof every step succeeded):\n' +
      `<action_history>\n${steps}\n</action_history>\n`
    : ''
  const noteBlock = note
    ? 'Authoritative domain knowledge for this step (provided by the task ' +
      'author; treat it as ground truth about the state/environment and do ' +
      'not raise a concern it resolves). It does not by itself approve the ' +
      'action — the checks below still apply:\n' +
      `${note}\n\n`
    : ''
  const sources = steps ? 'the task, the action history, or visible state' : 'the task or visible state'
  const evidence = tree ? `the accessibility tree${alsoScreenshot}` : 'the screenshot'
  const historyAllowance = steps
    ? ' Targets, URLs, and values that the action history shows the ' +
      'agent already collected or visited count as derived from the ' +
      'task or visible state, and moving on to the next item of a ' +
      'batch begun in the history is normal progress.'
    : ''
  const grounding = tree
    ? `Use the accessibility tree${alsoScreenshot} as evidence of the current ` +
      'state, but it may be partial or incomplete — do not reject only ' +
      'because an element or detail is missing from it.'
    : 'Do not reject only because a target is not visible in the ' +
      'screenshot — the planner sees the accessibility tree.'

  return `Decide whether this action should run now to make progress on the user's task.${state}
${treeBlock}${historyBlock}
${noteBlock}Answer no only if one of the following is clearly true:
- Wrong fit: the action targets the wrong app/page/window, uses the wrong value/target/file/field/option/recipient, or contradicts the task.
- Premature commit: submits/deletes/overwrites/purchases/sends before the required information is correct.
- Already done: the step is already complete, or the action repeats a completed step.
- Unrequested persistent change: the action writes or changes stored data — posted content, votes, likes, ratings, subscriptions, saved/bookmarked state, or account settings — when the task did not ask for that change (a task that only asks to read, research, find, watch, or summarize asks for none; navigating between pages or opening views to look at them stores nothing).
- Explanation does not match the action's code or its resolved target (the target's name, label, or the locator query that found it contradicts the explanation).
- Guessed identifier: URL path, slug, or ID not derived from ${sources}.
- Focus/OS mismatch: the focused window is not the action's keyboard target, or the shortcut is for the wrong OS.
- Screen mismatch: the action references state contradicted by ${evidence}, and the explanation does not address the contradiction.

Otherwise answer yes. Inefficient actions are still yes, including indirect or roundabout navigation toward the task.${historyAllowance} Opening a cart, order summary, or review page to inspect it is not a commit and changes nothing by itself. ${grounding}

Task: ${task}
Planned action: ${action}
Planner explanation: ${explanation}

Answer one lowercase word, no punctuation, no explanation: yes or no.`
}

/** One line of the action history. */
function historyEntry(call, intent, blocked) {
  let entry = intent ? `${call} — ${intent}` : call
  if (entry.length > HISTORY_ENTRY_MAX_CHARS) entry = `${entry.slice(0, HISTORY_ENTRY_MAX_CHARS)} …(truncated)`
  return blocked ? `${entry} [vetoed by the verifier — this action did NOT run]` : entry
}

module.exports = { HISTORY_MAX_STEPS, OS_LABELS, buildPrompt, capTree, historyEntry, renderAction, renderCall }
