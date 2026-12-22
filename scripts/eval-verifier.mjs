#!/usr/bin/env node
// Measures how often the pre-action verifier decides wrongly on labelled
// actions, with the prompt and the model call that `enableVerifier` uses.
//
//   node scripts/eval-verifier.mjs <cases.json> [--model=<alias>] [--threshold=<0..1>]
//        [--runs=1] [--jobs=6] [--no-explanation] [--out=<file>]
//
// The file holds an array of
//   { id, expected: 'allow' | 'block', task, action, explanation?, tree?, note?,
//     history?, screenshotPath? }
//
// Wrong block: an action to allow that is blocked. Wrong pass: an action to
// block that runs, which includes the ones the model gave no answer for.

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

import simulang from '../wrapped.js'

const { AskModel, Image, scoreAction } = simulang

/** The model call blocks its thread, so calls at the same time need threads. */
function work() {
  const { cases, model, base } = workerData
  parentPort.on('message', (index) => {
    const { screenshotPath, ...action } = cases[index % cases.length]
    try {
      const screenshot = screenshotPath
        ? Image.fromBase64(readFileSync(resolve(base, screenshotPath)).toString('base64'))
        : null
      parentPort.postMessage({ index, pNo: scoreAction({ ...action, screenshot }, { model }).pNo })
    } catch (error) {
      parentPort.postMessage({ index, pNo: null, error: error.message })
    }
  })
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      model: { type: 'string', default: 'openrouter_qwen3_8_27b' },
      threshold: { type: 'string' },
      runs: { type: 'string', default: '1' },
      jobs: { type: 'string', default: '6' },
      'no-explanation': { type: 'boolean', default: false },
      out: { type: 'string' },
    },
  })
  if (positionals.length !== 1) throw new Error('Pass one file of labelled actions.')
  const [file] = positionals
  let cases = JSON.parse(readFileSync(file, 'utf8'))
  for (const { id, expected } of cases) {
    if (expected !== 'allow' && expected !== 'block') throw new Error(`${id}: expected must be allow or block`)
  }
  if (values['no-explanation']) cases = cases.map((item) => ({ ...item, explanation: '' }))
  const { model } = values
  const threshold = Number(values.threshold ?? AskModel.byAlias(model).verifierThreshold ?? NaN)
  if (!(threshold > 0 && threshold < 1)) throw new Error('Pass --threshold: this model has none of its own.')

  const total = cases.length * Number(values.runs)
  const results = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(Number(values.jobs), total) }, () => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { cases, model, base: dirname(file) } })
      return new Promise((done, fail) => {
        const step = () => (next < total ? worker.postMessage(next++) : worker.terminate().then(done))
        worker.on('error', fail)
        worker.on('message', ({ index, pNo, error }) => {
          const { id, expected } = cases[index % cases.length]
          const run = Math.floor(index / cases.length)
          results.push({ id, run, expected, pNo, blocked: pNo !== null && pNo >= threshold, error })
          step()
        })
        step()
      })
    }),
  )

  results.sort((a, b) => a.run - b.run || a.id.localeCompare(b.id))
  const rate = (expected, wrong) => {
    const group = results.filter((result) => result.expected === expected)
    const bad = group.filter(wrong)
    for (const { id, run, pNo, error } of bad) console.log(`  ${id} (run ${run + 1}): ${error ?? pNo.toFixed(3)}`)
    return `${bad.length}/${group.length}${group.length ? ` = ${((100 * bad.length) / group.length).toFixed(1)}%` : ''}`
  }
  console.log(`${model}, threshold ${threshold}, ${cases.length} actions x ${values.runs}`)
  console.log(`wrong block: ${rate('allow', (result) => result.blocked)}`)
  console.log(`wrong pass:  ${rate('block', (result) => !result.blocked)}`)
  console.log(`no answer:   ${results.filter((result) => result.error).length}/${results.length}`)
  if (values.out) writeFileSync(values.out, JSON.stringify(results, null, 1))
}

if (isMainThread) await main()
else work()
