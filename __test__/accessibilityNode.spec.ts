import { test, expect } from 'vitest'

import {
  AccessibilityNode,
  AccessibilityNodeJs,
  AccessibilitySnapshot,
  AccessibilityTree,
  AriaRole,
  Machine,
  TraversalOrder,
  Window,
  canUseAccessibility,
  releaseInput,
} from '../index'

// Live accessibility trees need OS permissions and a foreground UI, so these
// only assert the binding surface (same pattern as the Image prototype test).
test('accessibility node binding exposes handle-walk APIs', () => {
  expect(typeof AccessibilityNode.prototype.children).toBe('function')
  expect(typeof AccessibilityNode.prototype.childrenCollapsed).toBe('function')
  expect(Object.getOwnPropertyDescriptor(AccessibilityNode.prototype, 'isVisible')?.get).toBeTypeOf('function')
  expect(Object.getOwnPropertyDescriptor(AccessibilityNode.prototype, 'shortcut')?.get).toBeTypeOf('function')
  expect(Object.getOwnPropertyDescriptor(AccessibilityNodeJs.prototype, 'shortcut')?.get).toBeTypeOf('function')
  expect(Object.getOwnPropertyDescriptor(AccessibilityNode.prototype, 'checked')?.get).toBeTypeOf('function')
})

test('window binding exposes accessibility subtree root', () => {
  expect(typeof Window.prototype.node).toBe('function')
})

test('accessibility snapshot binding mirrors indexed snapshot APIs', () => {
  expect(typeof AccessibilitySnapshot.fromNode).toBe('function')
  expect(typeof AccessibilitySnapshot.fromWindow).toBe('function')
  expect(typeof AccessibilitySnapshot.prototype.len).toBe('function')
  expect(typeof AccessibilitySnapshot.prototype.isEmpty).toBe('function')
  expect(typeof AccessibilitySnapshot.prototype.toStringWith).toBe('function')
  expect(typeof AccessibilitySnapshot.prototype.node).toBe('function')
  expect(typeof AccessibilitySnapshot.prototype.boundingBox).toBe('function')
  expect(typeof AccessibilitySnapshot.prototype.setFocus).toBe('function')
  expect(typeof releaseInput).toBe('function')
})

// macOS keeps a static text's text in its value and gives it no title;
// Windows and Linux report the text as its name.
test.skipIf(canUseAccessibility() !== null)('a_text_node_is_named_by_its_text', () => {
  for (const window of Machine.local().windows()) {
    const texts = AccessibilityTree.fromWindow(window)
      .find(TraversalOrder.DepthFirst, AriaRole.Text, null, false, 20)
      .filter((text) => text.value.trim() !== '')
    if (texts.length === 0) continue
    expect(texts.filter((text) => text.name === '').map((text) => text.value)).toEqual([])
    const pending = [window.node()]
    while (pending.length > 0) {
      const node = pending.pop()!
      if (node.role === AriaRole.Text && node.value.trim() !== '') {
        expect(node.name).not.toBe('')
        return
      }
      pending.push(...node.children().reverse())
    }
    expect.unreachable('find() saw a text that the walk of the window did not')
  }
  console.log('skipping: no window on this machine shows text')
})
