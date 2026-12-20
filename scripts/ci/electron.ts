import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import type { JSONReport, JSONReportSuite } from '@playwright/test/reporter'

const nativeViews = 'renders an interactive architecture map|explores all map pages'
const groups = ['native-views', 'desktop'] as const
type Group = (typeof groups)[number]
type Failures = { by: 'id' | 'name'; values: string[] }

function readReport(file: string): string {
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw Error('Invalid Playwright report')
  return readFileSync(file, 'utf8')
}

export function previousFailures(root: string, group: Group): Failures {
  if (!existsSync(root) || !lstatSync(root).isDirectory())
    throw Error('No test-results directory. Select a CI run that reached Electron regression.')
  const file = join(root, group + '-last-run.json')
  if (existsSync(file)) {
    const { status, failedTests } = JSON.parse(readReport(file))
    if (
      !Array.isArray(failedTests) ||
      !failedTests.every(
        (id) => typeof id === 'string' && /^[a-f0-9]{20}-[a-f0-9]{20}$/.test(id)
      ) ||
      new Set(failedTests).size !== failedTests.length ||
      status !== (failedTests.length ? 'failed' : 'passed')
    ) {
      throw Error('Invalid or incomplete Playwright failure list for ' + group)
    }
    return { by: 'id', values: failedTests }
  }

  // Earlier source-quality artifacts omitted Playwright's hidden .last-run.json.
  // Match the exact suite and title, since line numbers can change in a fix.
  const dir = join(root, group)
  const values: string[] = []
  if (existsSync(dir)) {
    if (!lstatSync(dir).isDirectory()) throw Error('Invalid Playwright output directory')
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const context = join(dir, entry.name, 'error-context.md')
      if (!existsSync(context)) continue
      const name = readReport(context).match(
        /^# Test info\r?\n\r?\n- Name: (.+)\r?\n- Location: /m
      )?.[1]
      if (!name || values.includes(name))
        throw Error('Invalid Playwright error context for ' + group)
      values.push(name)
    }
  }
  return { by: 'name', values }
}

function cases(suites: JSONReportSuite[], parents: string[] = []): { id: string; name: string }[] {
  return suites.flatMap((suite) => {
    const path = [...parents, suite.title]
    return [
      ...suite.specs.map((spec) => ({ id: spec.id, name: [...path, spec.title].join(' >> ') })),
      ...cases(suite.suites ?? [], path)
    ]
  })
}

export function selectFailures(failures: Failures, suites: JSONReportSuite[]) {
  const available = cases(suites)
  return failures.values.map((value) => {
    const matches = available.filter((test) => test[failures.by] === value)
    if (matches.length !== 1)
      throw Error('A failing test was removed, renamed or is ambiguous. Run full CI.')
    return matches[0]
  })
}

export function run(mode: string) {
  if (mode !== 'full' && mode !== 'failed') throw Error('Expected full or failed')
  const temp = process.env.RUNNER_TEMP
  if (!temp) throw Error('RUNNER_TEMP is required')
  const plans = groups.flatMap((group) => {
    const output = 'test-results/' + group
    const lastRun = output + '-last-run.json'
    const args = [
      group === 'native-views' ? '--grep' : '--grep-invert',
      nativeViews,
      '--output',
      output,
      '--last-failed-file',
      lastRun
    ]
    if (mode === 'full') return [{ args, group, count: 0 }]

    const previous = previousFailures(join(temp, 'previous-quality/test-results'), group)
    if (!previous.values.length) return []
    const list: JSONReport = JSON.parse(
      execFileSync('pnpm', ['exec', 'playwright', 'test', ...args, '--list', '--reporter=json'], {
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024
      })
    )
    const selected = selectFailures(previous, list.suites)
    // Never pass a missing or malformed --last-failed-file: Playwright can fall back to all tests.
    mkdirSync('test-results', { recursive: true })
    writeFileSync(
      lastRun,
      JSON.stringify({ status: 'failed', failedTests: selected.map((t) => t.id) })
    )
    args.push('--last-failed')
    const summary = selected.map((t) => '- ' + t.name).join('\n') + '\n'
    process.stdout.write(summary)
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
    return [{ args, group, count: selected.length }]
  })
  if (!plans.length)
    throw Error('No failed Electron tests in this run. Select a CI run with Electron failures.')

  for (const { args, group, count } of plans) {
    const report = join(temp, group + '-results.json')
    execFileSync(
      'pnpm',
      ['test:e2e:only', ...args, '--reporter', mode === 'full' ? 'line' : 'line,json'],
      {
        stdio: 'inherit',
        env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: report }
      }
    )
    if (mode === 'failed') {
      const { stats }: JSONReport = JSON.parse(readFileSync(report, 'utf8'))
      if (stats.expected !== count || stats.skipped || stats.flaky || stats.unexpected) {
        throw Error('Not all selected Electron tests passed.')
      }
    }
  }
}

if (import.meta.main) run(process.argv[2])
