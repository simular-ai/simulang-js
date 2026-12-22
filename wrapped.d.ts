/**
 * Hand-authored entry that re-exports the napi-generated bindings from
 * `index.d.ts` and adds the `setPauseHook` API used by
 * `@simular-ai/simulang-log-viewer` to weave pause-handshake behavior
 * through every simulang-js call, and the pre-action verifier.
 *
 * The package's `types` field points here. `index.d.ts` stays as the
 * napi-rs codegen output (and the source of truth for the public API
 * surface that auto-docs and Claude skills consume).
 */

import type { AskModel, Image, YesNoAnswer } from './index'

export * from './index'

/**
 * Register a function to be called synchronously before every
 * simulang-js method or free function executes. Used by
 * `@simular-ai/simulang-log-viewer` to make the log window's
 * pause/grab-hotkey state transparently affect every simulang-js call.
 * Pass `null` to clear.
 *
 * The hook runs on the calling thread, before delegating to the
 * native binding. It must not call back into simulang-js — that would
 * recurse.
 */
export declare function setPauseHook(fn: (() => void) | null): void

/** What the pre-action verifier decided about one action. */
export interface VerifierVerdict {
  /** The call, e.g. `window.click`. */
  primitive: string
  /** `error` when the check itself failed. */
  verdict: 'allow' | 'block' | 'error'
  mode: 'enforce' | 'shadow'
  /** Whether the action was kept from running. */
  blocked: boolean
  /** The probability of "no", or `null` on an error. */
  pNo: number | null
  threshold: number
  durationMs: number
  /** Why the check failed, or `null`. */
  error: string | null
}

/** Options of [`enableVerifier`]. */
export interface VerifierOptions {
  /** What the script is meant to do, in a sentence or two. Actions are judged against it. */
  task: string
  /**
   * `enforce` (the default) blocks an action that doesn't fit. `shadow` runs
   * everything and only warns, to see what `enforce` would do.
   */
  mode?: 'enforce' | 'shadow'
  /**
   * An alias from `AskModel.logprobsAliases()`, or a model. Defaults to
   * `openrouter_qwen3_8_27b`.
   */
  model?: string | AskModel
  /**
   * The probability of "no" from which an action is blocked, between 0 and
   * 1. Lower blocks more. Defaults to the `verifier_threshold` of the
   * model's provider entry; a model without one needs this option.
   */
  threshold?: number
  /** For each attempt at the model call. Defaults to 15000. */
  timeoutMs?: number
  /**
   * What happens to an action that could not be checked, e.g. because the
   * model did not answer. `allow` (the default) runs it with a warning.
   */
  onError?: 'allow' | 'block'
  /** Facts about the app or the screen that the model should take as true. */
  note?: string
  /**
   * Also send the actions so far. Defaults to `false`: the bundled
   * thresholds were calibrated without them.
   */
  actionHistory?: boolean
  /**
   * When to send a screenshot. `fallback` (the default) sends one only when
   * there is no accessibility tree. `true` always does: the bundled
   * thresholds were calibrated without one, so measure yours again.
   */
  screenshot?: 'fallback' | boolean
  /** Send the accessibility tree. Defaults to `true`. */
  accessibilityTree?: boolean
  /** Called after each check. */
  onVerdict?: ((verdict: VerifierVerdict) => void) | null
}

/** An action as [`scoreAction`] reads it. */
export interface VerifierAction {
  task: string
  /** The call, and what is known about its target. */
  action: string
  /** Why the script does it. */
  explanation?: string
  /** The accessibility tree. */
  tree?: string
  screenshot?: Image | null
  note?: string
  /** Earlier actions, oldest first. */
  history?: string[]
}

/** Thrown instead of running an action the verifier blocked. */
export declare class ActionBlockedError extends Error {
  /** The call that was blocked, e.g. `window.click`. */
  primitive: string
  reason: string
  /** The probability of "no", or `null` when there was no answer. */
  pNo: number | null
  threshold: number | null
}

/**
 * Check every action that changes something before it runs: clicks, keys,
 * text, opening and closing apps, file changes, the clipboard. A model gets
 * the task, the action and the accessibility tree, or a screenshot when there
 * is no tree, and says whether the action fits. One that doesn't throws [`ActionBlockedError`], and
 * so does every later action, also when the script catches the error. Call
 * this again to start over.
 *
 * Moving the mouse, scrolling and reading are not checked.
 *
 * The screen content and the text the script types go to the provider of the
 * model. Text for a password field is replaced by its length; use
 * [`withoutVerifier`] for other secrets.
 *
 * Throws when the options can't work: no `task`, a model without
 * credentials or logprobs, or no threshold.
 *
 * ```js
 * enableVerifier({ task: 'Create a note titled Groceries' })
 * ```
 */
export declare function enableVerifier(options: VerifierOptions): void

/** Turn the verifier off, and let actions run again after a block. */
export declare function disableVerifier(): void

/**
 * Tell the verifier what the actions in `run` are for. It blocks an action
 * that does something else.
 *
 * ```js
 * withIntent('open the Save dialog', () => machine.key(Key.F12, Direction.Click))
 * ```
 */
export declare function withIntent<T>(intent: string, run: () => T): T

/** Run `run` without checking its actions. Nothing about them is sent. */
export declare function withoutVerifier<T>(run: () => T): T

/**
 * Ask the verifier's model about one action, without running anything. Score
 * labelled actions with it to find a threshold for your own model.
 */
export declare function scoreAction(
  action: VerifierAction,
  options?: Pick<VerifierOptions, 'model' | 'timeoutMs'>,
): YesNoAnswer
