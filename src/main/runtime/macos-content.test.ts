// @vitest-environment node
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { describe, expect, it, onTestFinished } from 'vitest'
import { verifyDistribution } from './distribution.mjs'

const addon = `native/darwin/prebuilds/darwin-${process.arch}/darwin-platform.node`
const run = promisify(execFile)

async function copyPi() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-signature-'))
  onTestFinished(() => fs.rm(directory, { recursive: true, force: true }))
  await fs.cp(path.resolve(`resources/runtimes/darwin-${process.arch}/pi`), directory, {
    recursive: true,
    mode: fs.constants.COPYFILE_FICLONE
  })
  return directory
}

function sign(file: string) {
  return run('/usr/bin/codesign', ['--force', '--sign', '-', file])
}

describe.skipIf(process.platform !== 'darwin')('macOS Pi runtime signatures', () => {
  // Verify the complete distribution once per case, including both re-signed files on success.
  it('accepts controlled re-signing of Pi and its nested native module', async () => {
    const directory = await copyPi()
    await sign(path.join(directory, addon))
    await sign(path.join(directory, 'pi'))
    await expect(verifyDistribution(directory, 'pi', 'darwin', process.arch)).resolves.toBeTruthy()
  }, 30_000)

  it.each(['pi', addon])(
    'rejects changed content in %s even with a valid ad-hoc signature',
    async (relative) => {
      const directory = await copyPi()
      const target = path.join(directory, relative)
      const file = await fs.open(target, 'r+')
      try {
        const byte = Buffer.alloc(1)
        const offset = 10_000
        expect((await file.read(byte, 0, 1, offset)).bytesRead).toBe(1)
        byte[0] ^= 1
        expect((await file.write(byte, 0, 1, offset)).bytesWritten).toBe(1)
      } finally {
        await file.close()
      }
      await sign(target)
      await expect(verifyDistribution(directory, 'pi', 'darwin', process.arch)).rejects.toThrow(
        'Signed runtime content does not match the pinned upstream executable'
      )
    },
    30_000
  )
})
