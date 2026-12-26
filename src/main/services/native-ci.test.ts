// @vitest-environment node
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { parse } from 'yaml'

const { jobs } = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))
const mac = jobs['macos-install-upgrade']
const targets = (id: string) => jobs[id].strategy.matrix.include
type Step = { id?: string; if?: string; run?: string; uses?: string }
const steps: Step[] = mac.steps

function pnpmCommands(steps: Step[]) {
  return steps.flatMap(
    (step) => step.run?.split('\n').filter((line) => line.startsWith('pnpm ')) ?? []
  )
}

it('keeps one install and one upgrade check for every native runner', () => {
  const native = targets('native-regressions')
  const shared = mac.strategy.matrix.include
  expect(shared).toEqual([
    { os: 'macos-15', platform: 'darwin', arch: 'arm64', experimental: false },
    { os: 'macos-15-intel', platform: 'darwin', arch: 'x64', experimental: true }
  ])
  for (const runner of shared) expect(native).not.toContainEqual(runner)
  expect(mac['runs-on']).toBe('${{ matrix.os }}')
  const platforms = [...native, ...shared]
  const commands = []
  for (const id of ['package-smoke', 'update-upgrade']) {
    const combined = [...targets(id), ...shared]
    expect(combined).toHaveLength(platforms.length)
    expect(combined).toEqual(expect.arrayContaining(platforms))
    commands.push(...pnpmCommands(jobs[id].steps))
  }
  expect(pnpmCommands(steps).filter((command) => command.startsWith('pnpm release:'))).toEqual(
    commands.filter((command) => command.startsWith('pnpm release:'))
  )
})

it('requires Apple silicon and only uploads validated Mac packages after the clean upgrade', () => {
  expect(mac.needs).toBeUndefined()
  expect(mac.if).toBe('${{ !cancelled() }}')
  expect(mac['continue-on-error']).toBe('${{ matrix.experimental }}')
  expect(mac.strategy['fail-fast']).toBe(false)
  expect(mac.steps).not.toContainEqual(
    expect.objectContaining({ 'continue-on-error': expect.anything() })
  )

  const native = steps.findIndex((step) => step.id === 'native_tests')
  const gate = steps.findIndex((step) => step.if === "steps.native_tests.outcome != 'success'")
  const install = steps.findIndex((step) => step.run?.includes('pnpm release:package'))
  const clean = steps.findIndex((step) => step.id === 'upgrade_checkout')
  const upgrade = steps.findIndex((step) => step.run?.includes('pnpm release:test-upgrade'))
  expect(native).toBeGreaterThan(-1)
  expect(steps[gate]?.run).toContain('exit 1')
  expect(gate).toBeGreaterThan(native)
  expect(install).toBeGreaterThan(gate)
  expect(steps[install].if).toBeUndefined()
  const [upload, evidence] = jobs['package-smoke'].steps.filter(
    (step: Step) => step.uses === './.github/actions/upload-artifact-retry'
  )
  expect(steps.slice(install + 1, clean)).toContainEqual(evidence)
  expect(steps.slice(0, upgrade)).not.toContainEqual(upload)
  expect(steps[clean - 1].run).toContain('mv out/community-packages')
  expect(steps[clean]).toMatchObject({
    uses: expect.stringMatching(/^actions\/checkout@/),
    if: "${{ !cancelled() && steps.toolchain.outcome == 'success' }}",
    with: { clean: true, 'persist-credentials': false }
  })
  expect(upgrade).toBeGreaterThan(clean)
  for (const phase of [steps[install], steps[upgrade]]) {
    expect(phase.run).toContain('TMPDIR=$(mktemp -d /private/tmp/')
    expect(phase.run).toContain('export TMPDIR')
  }
  expect(steps[upgrade]).toMatchObject({
    if: "${{ !cancelled() && steps.upgrade_checkout.outcome == 'success' }}"
  })
  expect(steps[upgrade + 1]).toEqual(jobs['update-upgrade'].steps.at(-1))
  expect(steps.at(-2)?.if).toBe('success()')
  expect(steps.at(-1)).toEqual(upload)
  expect(upload.if).toBe('success()')
})
