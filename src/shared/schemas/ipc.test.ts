import { describe, expect, it } from 'vitest'
import {
  appSettingsPatchSchema,
  backupRetentionSchema,
  clipboardImageSchema,
  clipboardTextSchema,
  externalUrlSchema,
  modelCompositeIdSchema,
  noArgsSchema,
  pickKnownAppSettings,
  screenMotionActiveSchema,
  uiStateSchema
} from './ipc'
import { backupIdSchema } from './domain'
import { MAX_ATTACHED_IMAGE_BASE64_LENGTH } from '../workspace/image-attachments'
import { piMaintenanceTargetSchema } from '../runtime/schema'

describe('IPC schemas', () => {
  it('only accepts bundled or terminal Pi maintenance targets, defaulting to bundled', () => {
    expect(piMaintenanceTargetSchema.parse(undefined)).toBe('bundled')
    expect(piMaintenanceTargetSchema.parse('bundled')).toBe('bundled')
    expect(piMaintenanceTargetSchema.parse('terminal')).toBe('terminal')
    expect(piMaintenanceTargetSchema.safeParse({ cliPath: '/tmp/pi' }).success).toBe(false)
    expect(piMaintenanceTargetSchema.safeParse('both').success).toBe(false)
  })
  it('only allows http(s) and mailto external URLs', () => {
    expect(externalUrlSchema.safeParse('https://github.com/actions').success).toBe(true)
    expect(externalUrlSchema.safeParse('http://example.com/a?b=1').success).toBe(true)
    expect(externalUrlSchema.safeParse('mailto:a@b.com').success).toBe(true)
    expect(externalUrlSchema.safeParse('file:///etc/passwd').success).toBe(false)
    expect(externalUrlSchema.safeParse('javascript:alert(1)').success).toBe(false)
    expect(externalUrlSchema.safeParse('not a url').success).toBe(false)
  })

  it('bounds clipboard text', () => {
    expect(clipboardTextSchema.safeParse('普通文本').success).toBe(true)
    expect(clipboardTextSchema.safeParse('x'.repeat(5 * 1024 * 1024 + 1)).success).toBe(false)
  })

  it('only accepts bounded base64 PNG or JPEG data for clipboard images', () => {
    const image = { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' }
    expect(clipboardImageSchema.safeParse(image).success).toBe(true)
    expect(clipboardImageSchema.safeParse({ ...image, mimeType: 'image/jpeg' }).success).toBe(true)
    expect(clipboardImageSchema.safeParse({ ...image, mimeType: 'image/svg+xml' }).success).toBe(
      false
    )
    expect(
      clipboardImageSchema.safeParse({ ...image, data: 'file:///tmp/image.png' }).success
    ).toBe(false)
    expect(
      clipboardImageSchema.safeParse({
        ...image,
        data: 'A'.repeat(MAX_ATTACHED_IMAGE_BASE64_LENGTH + 4)
      }).success
    ).toBe(false)
  })
  it('rejects arbitrary URLs and options for argument-free actions', () => {
    expect(noArgsSchema.safeParse([]).success).toBe(true)
    expect(noArgsSchema.safeParse(['https://example.com']).success).toBe(false)
    expect(noArgsSchema.safeParse([{ url: 'file:///tmp/untrusted' }]).success).toBe(false)
  })

  it('rejects path traversal backup ids', () => {
    expect(backupIdSchema.safeParse('../settings.json').success).toBe(false)
    expect(backupIdSchema.safeParse('1720000000000-deadbeef').success).toBe(true)
  })

  it('validates bounded model ids and backup retention', () => {
    expect(modelCompositeIdSchema.safeParse('openai::gpt-5').success).toBe(true)
    expect(modelCompositeIdSchema.safeParse('missing-separator').success).toBe(false)
    expect(backupRetentionSchema.safeParse(20).success).toBe(true)
    expect(backupRetentionSchema.safeParse(0).success).toBe(false)
  })

  it('accepts known settings only', () => {
    expect(appSettingsPatchSchema.safeParse({ theme: 'dark' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ theme: 'pink' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ theme: 'purple' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ theme: 'green' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ theme: 'macos27-light' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ theme: 'macos27' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ macos27Background: 'liquid-ether' }).success).toBe(
      true
    )
    expect(appSettingsPatchSchema.safeParse({ macos27Background: 'lightfall' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ macos27Background: 'lightning' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ macos27Background: 'web-threads' }).success).toBe(
      true
    )
    expect(appSettingsPatchSchema.safeParse({ macos27Background: 'local-image' }).success).toBe(
      true
    )
    expect(
      appSettingsPatchSchema.safeParse({
        macos27BackgroundImage: 'data:image/webp;base64,d2VicA=='
      }).success
    ).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ macos27BackgroundImage: null }).success).toBe(true)
    expect(
      appSettingsPatchSchema.safeParse({ macos27BackgroundImage: 'file:///tmp/background.png' })
        .success
    ).toBe(false)
    expect(
      appSettingsPatchSchema.safeParse({
        macos27BackgroundImage: 'data:image/svg+xml;base64,PHN2Zz4='
      }).success
    ).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ macos27Background: 'aurora' }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ theme: 'system' }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ theme: 'neon' }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ userName: '我' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ userName: '阿明' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ userName: 'x'.repeat(33) }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ assistantName: '小策' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ assistantName: '' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ assistantName: 'x'.repeat(33) }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ appIcon: 'quantum' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ appIcon: 'other' }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ unexpected: true }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ petEnabled: true }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ customSkinId: 'my-skin' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ customSkinId: null }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ customSkinId: '../escape' }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ windowMotionEnabled: false }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ screenMotionEnabled: true }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ composerFireEnabled: false }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ composerFireEnabled: 'off' }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ language: 'auto' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ language: 'ja-JP' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ language: 'zh-TW' }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ language: 'es-ES' }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ navOrder: ['settings'] }).success).toBe(true)
    expect(appSettingsPatchSchema.parse({ navOrder: ['settings'] }).navOrder?.[0]).toBe('settings')
    expect(appSettingsPatchSchema.parse({ navOrder: ['settings'] }).navOrder).toHaveLength(6)
    expect(appSettingsPatchSchema.safeParse({ density: 'compact' }).success).toBe(false)
    expect(pickKnownAppSettings({ theme: 'dark', density: 'compact' })).toEqual({ theme: 'dark' })
  })

  it('accepts and normalises the no-progress timeout setting', () => {
    expect(appSettingsPatchSchema.parse({ noProgressTimeoutMs: 300_000 }).noProgressTimeoutMs).toBe(
      300_000
    )
    expect(appSettingsPatchSchema.parse({ noProgressTimeoutMs: 59_999 }).noProgressTimeoutMs).toBe(
      1_800_000
    )
    expect(appSettingsPatchSchema.parse({ noProgressTimeoutMs: 12.5 }).noProgressTimeoutMs).toBe(
      1_800_000
    )
    expect(appSettingsPatchSchema.safeParse({ noProgressTimeoutMinutes: 30 }).success).toBe(false)
  })

  it('rejects oversized UI state', () => {
    expect(uiStateSchema.safeParse({ selected: 'overview' }).success).toBe(true)
    expect(uiStateSchema.safeParse({ payload: 'x'.repeat(2 * 1024 * 1024 + 1) }).success).toBe(
      false
    )
  })

  it.each([
    'noirScholar',
    'moonlitMaid',
    'mingSnow',
    'zhangJuzhengSnow',
    'mingMoon',
    'ropeDeepseek',
    'ropeWhale',
    'christmasSnowman'
  ])('accepts the %s skin without changing color preference', (mascotStyle) => {
    expect(appSettingsPatchSchema.parse({ mascotStyle })).toEqual({ mascotStyle })
  })

  it('maps the previous wallpaper theme onto DeepSeek', () => {
    expect(appSettingsPatchSchema.parse({ mascotStyle: 'wallpaperEngine' })).toEqual({
      mascotStyle: 'ropeDeepseek'
    })
  })

  it('accepts only the screen-motion active payload', () => {
    expect(screenMotionActiveSchema.safeParse({ active: true, theme: 'dark' }).success).toBe(true)
    expect(
      screenMotionActiveSchema.safeParse({ active: true, theme: 'dark', kind: 'burning' }).success
    ).toBe(true)
    expect(screenMotionActiveSchema.safeParse({ active: false, theme: 'light' }).success).toBe(true)
    expect(screenMotionActiveSchema.safeParse({ active: true }).success).toBe(false)
    expect(
      screenMotionActiveSchema.safeParse({ active: true, theme: 'dark', kind: 'fire' }).success
    ).toBe(false)
    expect(screenMotionActiveSchema.safeParse({ active: true, theme: 'system' }).success).toBe(
      false
    )
    expect(
      screenMotionActiveSchema.safeParse({ active: true, theme: 'dark', extra: true }).success
    ).toBe(false)
  })
})
