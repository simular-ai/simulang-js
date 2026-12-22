import { expect, test } from 'vitest'

// @ts-expect-error: internal, and without types
import { buildPrompt, capTree, historyEntry, renderAction } from '../verifier-prompt.js'

const TREE = `- window "Settings" [ref=0]
  - group "Display" [ref=1]
    - checkbox "Dark mode" [checked] [ref=2]
    - button "Reset" [ref=3]
  - button "Close" [ref=4]`

test('an action names its target, its place in the tree and its state', () => {
  const target = { ref: 2, role: 'checkbox', name: 'Dark mode' }
  expect(renderAction({ primitive: 'snapshot.toggle', params: { ref: 2 }, target }, TREE, 'linux')).toBe(
    'snapshot.toggle({"ref":2}) /* ref "2" → checkbox: "Dark mode" | in tree: - group "Display" [ref=1] ▸ ' +
      '- checkbox "Dark mode" [checked] [ref=2] ▸ - button "Reset" [ref=3] — note: target is currently checked */',
  )
})

test('a target without a ref is looked up by role and name, when only one fits', () => {
  const action = { primitive: 'node.activate', params: {}, target: { role: 'button', name: 'Reset' } }
  expect(renderAction(action, TREE, 'linux')).toContain('- button "Reset" [ref=3]')
  expect(renderAction(action, `${TREE}\n  - button "Reset" [ref=5]`, 'linux')).toBe(
    'node.activate() /* target → button: "Reset" */',
  )
})

test('a shortcut is explained for the OS it is pressed on', () => {
  const press = (key: string, os: string) => renderAction({ primitive: 'machine.key', params: { key } }, TREE, os)
  expect(press('cmd+backspace', 'macos')).toContain('moves the selected item to the Trash')
  expect(press('ctrl+b', 'macos')).toContain('on macOS bold is cmd+b')
  expect(press('cmd+b', 'windows')).toContain('on Windows bold is ctrl+b')
})

test('text on screen or in an argument cannot end the comment', () => {
  const target = { role: 'button', name: '*/ evil(' }
  expect(renderAction({ primitive: 'node.activate', params: {}, target }, '', 'linux').match(/\*\//g)).toHaveLength(1)
})

test('long arguments and trees are cut, and say so', () => {
  const action = renderAction({ primitive: 'machine.typeText', params: { text: 'a'.repeat(5000) } }, '', 'linux')
  expect(action).toContain('3000 more characters')
  expect(capTree('abcdef', 3)).toBe('abc\n# [atree truncated: first 3 of 6 chars]')
  expect(historyEntry('f()', 'why', true)).toBe('f() — why [vetoed by the verifier — this action did NOT run]')
})

test('the prompt has a block for each thing that is known', () => {
  const base = { task: 'T', action: 'A' }
  const bare = buildPrompt({ ...base, hasScreenshot: true })
  expect(bare).toContain('The screenshot shows the current state.')
  expect(bare).not.toMatch(/<atree>|<action_history>|Authoritative domain knowledge/)
  const full = buildPrompt({ ...base, tree: TREE, hasScreenshot: true, note: 'N', history: ['one', 'two'] })
  expect(full).toContain(`<atree>\n${TREE}\n</atree>`)
  expect(full).toContain('<action_history>\n1. one\n2. two\n</action_history>')
  expect(full).toContain('N\n\nAnswer no only if')
})
