export type StartupScheme = 'legacy' | 'flow'
export type WindowStartup = StartupScheme | '0'

/** One default startup animation. Cold launches never alternate between two flows. */
export const DEFAULT_STARTUP_SCHEME: StartupScheme = 'legacy'

export function createStartupSelector() {
  let opened = false
  return (override?: StartupScheme): WindowStartup => {
    if (opened) return '0'
    opened = true
    return override ?? DEFAULT_STARTUP_SCHEME
  }
}

export function startupOverride(
  value: string | undefined,
  development: boolean,
  isolatedTest: boolean
): StartupScheme | undefined {
  if (!development && !isolatedTest) return undefined
  if (value === 'flow' || value === 'legacy') return value
  return isolatedTest ? 'legacy' : undefined
}
