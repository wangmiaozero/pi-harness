import { build } from 'vite'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'

export default defineConfig(({ command, mode }) => {
  const updateFixture = mode === 'update-e2e'
  if (updateFixture && process.env.PI_HARNESS_NATIVE_UPDATE_TEST !== '1')
    throw new Error('Update fixtures require an explicit local/native test build')
  const trustFile = updateFixture
    ? process.env.PI_HARNESS_UPDATE_TEST_TRUST
    : resolve(import.meta.dirname, 'resources/release-public-keys.json')
  if (!trustFile) throw new Error('An ephemeral public test trust store is required')
  if (updateFixture) {
    const trust = JSON.parse(readFileSync(trustFile, 'utf8'))
    if (
      trust.schemaVersion !== 1 ||
      !Array.isArray(trust.keys) ||
      !trust.keys.length ||
      trust.keys.some(
        (key: { publicKey?: string }) => !key.publicKey?.startsWith('-----BEGIN PUBLIC KEY-----')
      )
    )
      throw new Error('The test identity must contain public keys only')
  }
  const featureDefines = { __MASCOT_ENABLED__: 'true' }
  const packPreviewPort = command === 'serve' && process.env.PI_HARNESS_DEV_PACK_PATHS
    ? Number(process.env.PI_HARNESS_DEV_PACKS_PORT)
    : null

  return {
    main: {
      define: { ...featureDefines, __PI_HARNESS_DEV_PACKS__: JSON.stringify(command === 'serve') },
      plugins: updateFixture
        ? [
            {
              name: 'reject-published-update-fixtures',
              generateBundle() {
                this.emitFile({
                  type: 'asset',
                  fileName: 'update-test-identity.json',
                  source: '{"testOnly":true}\n'
                })
              }
            }
          ]
        : [],
      build: {
        rollupOptions: {
          input: {
            index: resolve(import.meta.dirname, 'src/main/index.ts'),
            'plugin-worker': resolve(
              import.meta.dirname,
              'src/main/harness/plugins/plugin-worker.ts'
            ),
            'universal-worker': resolve(import.meta.dirname, 'src/main/universal/worker.ts'),
            'session-index-worker': resolve(
              import.meta.dirname,
              'src/main/sessions/session-index-worker.ts'
            )
          },
          external: [
            'electron',
            'chokidar',
            '@earendil-works/pi-coding-agent',
            '@earendil-works/pi-agent-core',
            '@earendil-works/pi-ai',
            '@earendil-works/pi-mcp',
            '@earendil-works/pi-tui'
          ]
        }
      },
      resolve: {
        alias: {
          '@shared': resolve(import.meta.dirname, 'src/shared'),
          '@release-trust': trustFile
        }
      }
    },
    preload: {
      define: featureDefines,
      // The sandboxed floating panel cannot import the other preloads' ESM chunks.
      plugins: [
        {
          name: 'skydive-sandbox-preload',
          async buildStart() {
            const entry = resolve(import.meta.dirname, 'src/preload/skydive.ts')
            this.addWatchFile(entry)
            const result = await build({
              configFile: false,
              publicDir: false,
              logLevel: 'silent',
              build: {
                write: false,
                minify: false,
                lib: { entry, formats: ['cjs'], fileName: 'skydive' },
                rolldownOptions: { external: ['electron'] }
              }
            })
            const chunk = Array.isArray(result) && result[0]?.output[0]
            if (!chunk || chunk.type !== 'chunk' || chunk.imports.some((id: string) => id !== 'electron'))
              throw Error('SkyDive requires a self-contained preload')
            this.emitFile({ type: 'asset', fileName: 'skydive.cjs', source: chunk.code })
          }
        }
      ],
      build: {
        rollupOptions: {
          input: {
            index: resolve(import.meta.dirname, 'src/preload/index.ts'),
            overlay: resolve(import.meta.dirname, 'src/preload/overlay.ts'),
            pet: resolve(import.meta.dirname, 'src/preload/pet.ts')
          }
        }
      },
      resolve: {
        alias: { '@shared': resolve(import.meta.dirname, 'src/shared') }
      }
    },
    renderer: {
      define: featureDefines,
      root: 'src/renderer',
      resolve: {
        alias: {
          '@renderer': resolve(import.meta.dirname, 'src/renderer/src'),
          '@shared': resolve(import.meta.dirname, 'src/shared')
        }
      },
      plugins: [vue(), tailwindcss()],
      server: {
        // Desktop-only: never auto-open a system/IDE browser. Electron loads this URL.
        // 31415 ≈ π (3.1415); fail if occupied so Electron does not follow a fallback port.
        open: false,
        strictPort: true,
        host: packPreviewPort ? '127.0.0.1' : undefined,
        port: packPreviewPort || 31415
      },
      build: {
        rollupOptions: {
          input: {
            index: resolve(import.meta.dirname, 'src/renderer/index.html'),
            overlay: resolve(import.meta.dirname, 'src/renderer/overlay.html'),
            skydive: resolve(import.meta.dirname, 'src/renderer/skydive.html'),
            pet: resolve(import.meta.dirname, 'src/renderer/pet.html')
          }
        }
      }
    }
  }
})
