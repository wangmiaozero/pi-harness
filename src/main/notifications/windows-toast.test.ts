import { describe, expect, it } from 'vitest'
import { ensureWindowsToastIdentity, registrationArgs, toastRegistration } from './windows-toast'

const identity = {
  aumid: 'dev.pi-harness.app',
  displayName: 'Pi-Harness',
  iconPath: 'C:\\apps\\Pi-Harness\\app-icons\\classic.png'
}

describe('windows toast identity', () => {
  it('registers the app name and icon for the AUMID', () => {
    expect(toastRegistration(identity)).toEqual({
      key: 'HKCU\\Software\\Classes\\AppUserModelId\\dev.pi-harness.app',
      values: [
        { name: 'DisplayName', data: 'Pi-Harness' },
        {
          name: 'IconUri',
          data: 'C:\\apps\\Pi-Harness\\app-icons\\classic.png'
        }
      ]
    })
  })

  it('passes every value as its own reg.exe argument', () => {
    expect(registrationArgs(toastRegistration(identity))).toEqual([
      [
        'add',
        'HKCU\\Software\\Classes\\AppUserModelId\\dev.pi-harness.app',
        '/v',
        'DisplayName',
        '/t',
        'REG_SZ',
        '/d',
        'Pi-Harness',
        '/f'
      ],
      [
        'add',
        'HKCU\\Software\\Classes\\AppUserModelId\\dev.pi-harness.app',
        '/v',
        'IconUri',
        '/t',
        'REG_SZ',
        '/d',
        'C:\\apps\\Pi-Harness\\app-icons\\classic.png',
        '/f'
      ]
    ])
  })

  it('writes both values through the runner', async () => {
    const calls: string[][] = []
    await ensureWindowsToastIdentity(identity, async (args) => {
      calls.push(args)
    })
    expect(calls).toHaveLength(2)
    expect(calls[0][0]).toBe('add')
    expect(calls[1]).toContain('IconUri')
  })
})
