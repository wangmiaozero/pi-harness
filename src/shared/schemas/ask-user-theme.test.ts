import { expect, it } from 'vitest'
import { customSkinManifestSchema } from './custom-skin'
import { validateThemePackManifest } from '../market/theme-manifest'

const manifest = {
  schemaVersion: 1,
  id: 'sample',
  name: 'Sample',
  version: '1.0.0',
  appearance: 'dark',
  assets: { preview: 'preview.webp' },
  tokens: {}
}
it('accepts legacy skins, requires opaque question colors and rejects image overrides', () => {
  expect(customSkinManifestSchema.safeParse(manifest).success).toBe(true)
  for (const key of ['askUserBackground', 'askUserBorder', 'askUserSelected']) {
    for (const color of ['#ffffff00', 'rgba(0,0,0,0)', 'url(image)', 'invalid']) {
      expect(
        customSkinManifestSchema.safeParse({ ...manifest, tokens: { [key]: color } }).success
      ).toBe(false)
    }
    expect(
      customSkinManifestSchema.safeParse({ ...manifest, tokens: { [key]: '#334455' } }).success
    ).toBe(true)
  }
  expect(() =>
    validateThemePackManifest({
      formatVersion: 1,
      id: 'sample',
      name: 'Sample',
      version: '1.0.0',
      author: 'test',
      description: 'test',
      license: 'MIT',
      compatiblePiHarness: '>=2.4.0',
      preview: 'preview.webp',
      variants: [
        {
          id: 'office',
          skinId: 'sample',
          name: 'Sample',
          appearance: 'dark',
          portrait: false,
          accent: '#123456',
          frameWidth: 1,
          frameHeight: 1,
          cssImages: { '--ask-user-background': 'test.png' }
        }
      ]
    })
  ).toThrow('Invalid theme CSS variable')
})
