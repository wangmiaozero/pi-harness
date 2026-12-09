/**
 * Windows toast identity.
 *
 * Windows only renders a standard toast for an Application User Model ID it can
 * resolve to a name and an icon. The process AUMID alone is not enough: without
 * a Start Menu shortcut or a registration key, the notification is anonymous or
 * silently dropped. Registering the per-user `AppUserModelId` key gives Windows
 * the same identity an installer shortcut would have written, which is what
 * makes the toast appear as Pi-Harness' own system notification.
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

export interface WindowsToastIdentity {
  /** Must match `app.setAppUserModelId()` and the installer `appId`. */
  aumid: string
  displayName: string
  /** Absolute path of the icon Windows shows next to the notification. */
  iconPath: string
}

export interface ToastRegistration {
  key: string
  values: Array<{ name: 'DisplayName' | 'IconUri'; data: string }>
}

export function toastRegistration(identity: WindowsToastIdentity): ToastRegistration {
  return {
    key: `HKCU\\Software\\Classes\\AppUserModelId\\${identity.aumid}`,
    values: [
      { name: 'DisplayName', data: identity.displayName },
      { name: 'IconUri', data: identity.iconPath }
    ]
  }
}

/** `reg add` argument vector — never a shell string. */
export function registrationArgs(registration: ToastRegistration): string[][] {
  return registration.values.map((value) => [
    'add',
    registration.key,
    '/v',
    value.name,
    '/t',
    'REG_SZ',
    '/d',
    value.data,
    '/f'
  ])
}

export async function ensureWindowsToastIdentity(
  identity: WindowsToastIdentity,
  run: (args: string[]) => Promise<unknown> = (args) => exec('reg', args)
): Promise<void> {
  for (const args of registrationArgs(toastRegistration(identity))) await run(args)
}
