import fs from 'node:fs/promises'
import path from 'node:path'
import { MASCOT_STYLES, type MascotStyle } from '@shared/constants/mascot'
import type { AppSettings } from '@shared/ipc/api-types'
import { themePackForStyle } from '@shared/market/style-packs'
import { declaredThemeAssets, validateThemePackManifest } from '@shared/market/theme-manifest'
import type { PetService } from '../pet/service'
import { atomicWriteJson } from '../services/storage'
import type { CustomSkinService } from '../skins/custom-skin-service'
import { mergeClipDefinitions, mergeClipDirectory, readClipPack } from './installer'
import {
  isThemeVectorFile,
  MARKET_BARE_FILES,
  MARKET_FILE_EXTENSIONS,
  MARKET_LIMITS
} from './limits'

const manifests = [
  'theme-pack.json',
  'pet-pack.json',
  'clip-pack.json',
  'pi-harness-skin.json'
] as const
type ManifestFile = (typeof manifests)[number]

interface DevPack {
  directory: string
  manifest: ManifestFile
  name: string
  partOf?: string
  parts?: string[]
}

interface DevPackRecord {
  name: string
  version: string
  sha256: string
  packId: string
  license: string
}

async function discover(directory: string, scanChildren: boolean): Promise<DevPack[]> {
  const root = await fs.realpath(directory)
  const entries = await fs.readdir(root, { withFileTypes: true })
  const files = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name))
  const manifest = manifests.find((file) => files.has(file))
  if (manifest) {
    const metadata = files.has('package.json')
      ? (JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as {
          name?: string
          piHarness?: { partOf?: string; parts?: string[] }
        })
      : {}
    return [
      {
        directory: root,
        manifest,
        name: metadata.name ?? path.basename(root),
        partOf: metadata.piHarness?.partOf,
        parts: metadata.piHarness?.parts
      }
    ]
  }
  if (!scanChildren) return []
  const children = entries.filter(
    (entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules'
  )
  return (
    await Promise.all(children.map((entry) => discover(path.join(root, entry.name), false)))
  ).flat()
}

async function copyResources(source: string, target: string, theme = false): Promise<void> {
  let files = 0
  let bytes = 0
  await fs.cp(source, target, {
    recursive: true,
    filter: async (file) => {
      const base = path.basename(file).toLowerCase()
      if (['.git', '.ds_store', 'node_modules', 'thumbs.db'].includes(base)) return false
      const stat = await fs.lstat(file)
      if (stat.isDirectory()) return true
      if (!stat.isFile()) throw new Error(`Pack contains a symlink or special file: ${file}`)
      const extension = path.extname(base)
      const relative = path.relative(source, file).split(path.sep).join('/')
      if (
        !MARKET_BARE_FILES.has(base) &&
        !MARKET_FILE_EXTENSIONS.has(extension) &&
        !(theme && isThemeVectorFile(relative))
      ) {
        return false
      }
      files += 1
      bytes += stat.size
      if (
        files > MARKET_LIMITS.maxEntries ||
        bytes > MARKET_LIMITS.maxUnpackedBytes ||
        stat.size > MARKET_LIMITS.maxFileBytes
      ) {
        throw new Error(`Pack exceeds the resource limits: ${source}`)
      }
      return true
    }
  })
}

function record(name: string, packId: string, version: string, license: string): DevPackRecord {
  return { name, packId, version, license, sha256: 'local' }
}

export async function loadDevelopmentPacks(
  pathsJson: string,
  options: { userData: string; pets: PetService | null; skins: CustomSkinService }
): Promise<Pick<AppSettings, 'mascotUnlocked' | 'mascotStyle' | 'customSkinId'>> {
  const paths: unknown = JSON.parse(pathsJson)
  if (
    !Array.isArray(paths) ||
    !paths.length ||
    paths.some((entry) => typeof entry !== 'string' || !path.isAbsolute(entry))
  ) {
    throw new Error('Development packs require absolute directory paths')
  }
  const packEntries = (
    await Promise.all(paths.map((directory: string) => discover(directory, true)))
  ).flat()
  const packs = [...new Map(packEntries.map((pack) => [pack.directory, pack])).values()]
  if (!packs.length) throw new Error('No theme, desktop pet, action pack or custom skin found')
  const market = path.join(options.userData, 'market')
  await fs.mkdir(market, { recursive: true })
  const staging = await fs.mkdtemp(path.join(market, '.preview-'))
  const themes: Record<string, DevPackRecord> = Object.create(null)
  const pets: Record<string, DevPackRecord> = Object.create(null)
  const selection: {
    mascotUnlocked: boolean
    mascotStyle: MascotStyle
    customSkinId: string | null
  } = {
    mascotUnlocked: true,
    mascotStyle: 'none',
    customSkinId: null
  }
  try {
    const addons = packs.filter((pack) => pack.manifest === 'clip-pack.json')
    const petPacks = packs.filter((pack) => pack.manifest === 'pet-pack.json')
    for (const addon of addons) {
      if (!addon.partOf || !petPacks.some((pet) => pet.name === addon.partOf)) {
        const siblings = await discover(path.dirname(addon.directory), true)
        const base = siblings.find(
          (pack) => pack.manifest === 'pet-pack.json' && pack.name === addon.partOf
        )
        if (!base) throw new Error(`Pass the main desktop pet directory for ${addon.name}`)
        petPacks.push(base)
      }
    }
    for (const pack of petPacks) {
      const missing = (pack.parts ?? []).filter(
        (name) => !addons.some((part) => part.name === name && part.partOf === pack.name)
      )
      if (missing.length === 0) continue
      const siblings = await discover(path.dirname(pack.directory), true)
      for (const name of missing) {
        const part = siblings.find(
          (candidate) =>
            candidate.manifest === 'clip-pack.json' &&
            candidate.name === name &&
            candidate.partOf === pack.name
        )
        if (!part) throw new Error(`Pass the local action pack directory for ${name}`)
        addons.push(part)
      }
    }
    for (const [index, pack] of [
      ...packs.filter(
        (item) => item.manifest !== 'pet-pack.json' && item.manifest !== 'clip-pack.json'
      ),
      ...petPacks
    ].entries()) {
      if (pack.manifest === 'pi-harness-skin.json') {
        const installed = await options.skins.importProject(pack.directory)
        if (selection.mascotStyle === 'none') selection.customSkinId ??= installed.id
        continue
      }
      const work = path.join(staging, String(index))
      await copyResources(pack.directory, work, pack.manifest === 'theme-pack.json')
      if (pack.manifest === 'theme-pack.json') {
        const manifest = validateThemePackManifest(
          JSON.parse(await fs.readFile(path.join(work, pack.manifest), 'utf8'))
        )
        for (const file of declaredThemeAssets(manifest)) {
          if (!(await fs.stat(path.join(work, file))).isFile())
            throw new Error(`Missing theme asset: ${file}`)
        }
        if (themes[manifest.id]) throw new Error(`Duplicate theme id: ${manifest.id}`)
        const destination = path.join(market, 'themes', manifest.id)
        await fs.mkdir(path.dirname(destination), { recursive: true })
        await fs.rm(destination, { recursive: true, force: true })
        await fs.rename(work, destination)
        themes[manifest.id] = record(pack.name, manifest.id, manifest.version, manifest.license)
        if (selection.mascotStyle === 'none' && !selection.customSkinId) {
          selection.mascotStyle =
            MASCOT_STYLES.find(
              (style) =>
                manifest.variants.some((variant) => variant.id === style || variant.skinId === style) ||
                themePackForStyle(style) === manifest.id
            ) ?? 'none'
        }
        continue
      }
      if (!options.pets) throw new Error('Desktop pets are not available in this build')
      for (const [partIndex, addon] of addons
        .filter((item) => item.partOf === pack.name)
        .entries()) {
        const part = path.join(staging, `${index}-part-${partIndex}`)
        await copyResources(addon.directory, part)
        const clips = await readClipPack(part)
        const mainManifest = JSON.parse(
          await fs.readFile(path.join(work, 'pet-pack.json'), 'utf8')
        ) as { clips?: Record<string, unknown> }
        const definitions = Object.fromEntries(
          Object.entries(clips).filter(([name]) => !Object.hasOwn(mainManifest.clips ?? {}, name))
        )
        if (Object.keys(definitions).length) await mergeClipDefinitions(work, definitions)
        await mergeClipDirectory(part, work)
      }
      const installed = await options.pets.importPack({
        kind: 'directory',
        path: work,
        budget: {
          maxEntries: MARKET_LIMITS.maxEntries,
          maxTotalBytes: MARKET_LIMITS.maxUnpackedBytes
        }
      })
      if (pets[installed.id]) throw new Error(`Duplicate desktop pet id: ${installed.id}`)
      const manifest = JSON.parse(await fs.readFile(path.join(work, 'pet-pack.json'), 'utf8')) as {
        license: string
      }
      pets[installed.id] = record(pack.name, installed.id, installed.version, manifest.license)
    }
    await atomicWriteJson(path.join(market, 'index.json'), {
      schemaVersion: 1,
      themes,
      pets,
      addons: {}
    })
    return selection
  } finally {
    await fs.rm(staging, { recursive: true, force: true })
  }
}
