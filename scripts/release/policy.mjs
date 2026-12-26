import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(import.meta.url)
const builder = createRequire(require.resolve('electron-builder'))
export const yaml = builder('js-yaml')
import {
  assetNames,
  previewPlatforms,
  releasePlatforms,
  releaseVariants
} from '../../src/main/updater/security/manifest.mjs'
export { assetNames }
export const platforms = releasePlatforms
export const experimentalPlatforms = previewPlatforms
// Only native previews approved for distribution can enter a signed release.
export const optionalReleasePlatforms = ['darwin-x64']
export const variants = releaseVariants
export const channel = process.env.PI_HARNESS_RELEASE_CHANNEL ?? 'community'
if (!['community', 'verified'].includes(channel)) throw new Error('Unknown release channel')
export async function digest(file, algorithm = 'sha256', encoding = 'hex') {
  const hash = createHash(algorithm)
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest(encoding)
}
export function metadataName(platform, variant) {
  if (!platforms.includes(platform) && !experimentalPlatforms.includes(platform))
    throw new Error('Unsupported release platform')
  if (variant !== 'standard') throw new Error('Unknown release variant')
  const prefix = 'latest'
  return (
    prefix +
    (platform.startsWith('darwin')
      ? '-mac'
      : platform.startsWith('linux')
        ? `-linux${platform.endsWith('-arm64') ? '-arm64' : ''}`
        : '') +
    '.yml'
  )
}
export function changelogSection(text, version) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((line) => line.startsWith(`## ${version} — `))
  if (start < 0 || !/^## \d+\.\d+\.\d+ — \d{4}-\d{2}-\d{2}$/.test(lines[start]))
    throw new Error(`Missing dated changelog for ${version}`)
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  const section = lines
    .slice(start, next < 0 ? undefined : next)
    .join('\n')
    .trim()
  const headings = [...section.matchAll(/^### (.+)$/gm)].map((match) => match[1])
  if (
    !headings.length ||
    headings.some((name) => !['Added', 'Fixed'].includes(name)) ||
    !/^- \S/m.test(section)
  )
    throw new Error('Release notes require real Added/Fixed entries')
  return section
}
export function validateVersion(version, tag) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) || tag !== `v${version}`)
    throw new Error('A stable SemVer tag must exactly match package.json')
  if (tag === 'v2.0.0') throw new Error('The historical manual v2.0.0 release is protected')
}
export async function validateMetadata(directory, name, version, expected) {
  const data = yaml.load(await fs.readFile(path.join(directory, name), 'utf8'))
  if (data?.version !== version || !Array.isArray(data.files) || !data.files.length)
    throw new Error(`Invalid update metadata: ${name}`)
  const seen = new Set()
  for (const file of data.files) {
    if (!expected.includes(file.url) || seen.has(file.url))
      throw new Error(`Unexpected update payload: ${file.url}`)
    seen.add(file.url)
    const target = path.join(directory, file.url)
    if (
      (await fs.stat(target)).size !== file.size ||
      (await digest(target, 'sha512', 'base64')) !== file.sha512
    )
      throw new Error(`Update integrity mismatch: ${file.url}`)
  }
  const automatic = expected.filter((file) => !file.endsWith('.dmg'))
  if (automatic.some((file) => !seen.has(file)))
    throw new Error(`Missing architecture/variant payload in ${name}`)
  if (
    data.path &&
    (!seen.has(data.path) ||
      data.sha512 !== data.files.find((file) => file.url === data.path)?.sha512)
  )
    throw new Error(`Legacy update fields do not match: ${name}`)
  return data
}

export async function validateBuiltMetadata(directory, platform, variant, version) {
  const name = metadataName(platform, variant)
  const expected = assetNames(version, platform, variant)
  if (platform.startsWith('darwin-')) {
    const metadataFile = path.join(directory, name)
    try {
      await fs.access(metadataFile)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      // The caller removed these artifacts before the build. Recover only the
      // missing CI metadata, using both installers produced by that build.
      const [dmg, zip] = expected
      const zipPath = path.join(directory, zip)
      const dmgInfo = await fs.lstat(path.join(directory, dmg))
      const zipInfo = await fs.lstat(zipPath)
      if (!dmgInfo.isFile() || !dmgInfo.size || !zipInfo.isFile() || !zipInfo.size)
        throw new Error('macOS packaging did not produce a usable DMG and ZIP', { cause: error })
      const sha512 = await digest(zipPath, 'sha512', 'base64')
      const metadata = {
        version,
        files: [{ url: zip, sha512, size: zipInfo.size }],
        path: zip,
        sha512,
        releaseDate: new Date().toISOString()
      }
      await fs.writeFile(metadataFile, yaml.dump(metadata), { flag: 'wx' })
      process.stdout.write(`Rebuilt ${name} from ${zip}\n`)
    }
  }
  return validateMetadata(directory, name, version, expected)
}
