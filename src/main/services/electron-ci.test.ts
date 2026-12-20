// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { JSONReportSuite } from '@playwright/test/reporter'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parse } from 'yaml'
import { previousFailures, run, selectFailures } from '../../../scripts/ci/electron'

const id = 'a'.repeat(20) + '-' + 'b'.repeat(20)
const suites = [
  {
    title: 'window.spec.ts',
    file: 'window.spec.ts',
    line: 0,
    column: 0,
    specs: [],
    suites: [
      {
        title: 'SkyDive',
        file: 'window.spec.ts',
        line: 1,
        column: 1,
        specs: [
          {
            id,
            title: 'share (a+b)',
            ok: true,
            tags: [],
            tests: [],
            file: 'window.spec.ts',
            line: 45,
            column: 1
          }
        ]
      }
    ]
  }
] satisfies JSONReportSuite[]

let temp: string
let root: string
beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'electron-ci-'))
  root = join(temp, 'previous-quality', 'test-results')
  mkdirSync(root, { recursive: true })
  vi.stubEnv('RUNNER_TEMP', temp)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(temp, { recursive: true, force: true })
})

function manifest(status: string, failedTests: unknown) {
  writeFileSync(join(root, 'desktop-last-run.json'), JSON.stringify({ status, failedTests }))
}

it('keeps push, PR and release CI full and isolates the manual job from release evidence', () => {
  const workflow = (name: string) =>
    parse(readFileSync('.github/workflows/' + name + '.yml', 'utf8'))
  const ci = workflow('ci')
  const manual = workflow('rerun-failed')
  const action = './.github/actions/electron-regression'
  expect(Object.keys(ci.on)).toEqual(
    expect.arrayContaining(['push', 'pull_request', 'workflow_call'])
  )
  expect(workflow('release').jobs.quality.uses).toBe('./.github/workflows/ci.yml')
  expect(ci.jobs.quality.steps).toContainEqual(
    expect.objectContaining({ uses: action, with: { suite: 'full' } })
  )
  expect(Object.keys(manual.on)).toEqual(['workflow_dispatch'])
  expect(manual.permissions).toEqual({ contents: 'read', actions: 'read' })
  expect(Object.keys(manual.jobs)).toEqual(['failed-electron'])
  expect(manual.jobs['failed-electron'].steps).toContainEqual({
    uses: action,
    with: { suite: 'failed' }
  })
})

it('selects only the failed group and rejects stale IDs even when another still matches', () => {
  manifest('failed', [id])
  expect(previousFailures(root, 'native-views').values).toEqual([])
  expect(selectFailures(previousFailures(root, 'desktop'), suites)).toEqual([
    { id, name: 'window.spec.ts >> SkyDive >> share (a+b)' }
  ])
  manifest('failed', [id, id.replace('a', 'c')])
  expect(() => selectFailures(previousFailures(root, 'desktop'), suites)).toThrow('renamed')
})

it('matches earlier error contexts by exact suite and title independently of source line numbers', () => {
  const dir = join(root, 'desktop', 'window-share')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'error-context.md'),
    '# Test info\n\n- Name: window.spec.ts >> SkyDive >> share (a+b)\n- Location: e2e/window.spec.ts:23:1\n'
  )
  const previous = previousFailures(root, 'desktop')
  expect(selectFailures(previous, suites).map((test) => test.id)).toEqual([id])
  expect(() => selectFailures(previous, [...suites, ...suites])).toThrow('ambiguous')
  manifest('passed', [])
  expect(previousFailures(root, 'desktop').values).toEqual([])
})

it('never starts Playwright for empty, missing, malformed or interrupted results', () => {
  expect(() => run('other')).toThrow('Expected full or failed')
  expect(() => run('failed')).toThrow('No failed Electron tests')
  manifest('passed', [])
  expect(() => run('failed')).toThrow('No failed Electron tests')
  for (const values of [[], ['--grep'], [id, id], null]) {
    manifest('failed', values)
    expect(() => run('failed')).toThrow('Invalid or incomplete')
  }
  manifest('interrupted', [id])
  expect(() => run('failed')).toThrow('Invalid or incomplete')
  rmSync(root, { recursive: true })
  expect(() => run('failed')).toThrow('No test-results directory')
})
