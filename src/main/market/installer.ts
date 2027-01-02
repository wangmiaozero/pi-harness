import { createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { randomBytes } from 'node:crypto'
import semver from 'semver'
import { parseMarketPackageName } from '@shared/market/package-name'
import { declaredThemeAssets, validateThemePackManifest, type ThemePackManifest } from '@shared/market/theme-manifest'
import type { MarketInstallResult, MarketProgress } from '@shared/market/types'
import type { CatalogPackage } from '@shared/market/catalog'
import { extractMarketZip, MarketPackageError, readPackageRoot } from './extract'
import { sha256File } from './hash'
import { MARKET_LIMITS } from './limits'
import { atomicWriteJson, readTextFile } from '../services/storage'
import { MarketCatalogClient } from './catalog-client'

/** Catalog packages are already capped; the pet importer's zip budget is for local imports. */
const OFFICIAL_PET_BUDGET = {
  maxEntries: MARKET_LIMITS.maxEntries,
  maxTotalBytes: MARKET_LIMITS.maxUnpackedBytes
} as const

export interface PetDirectoryInstaller {
  install(source: {
    kind: 'directory'
    path: string
    budget?: { maxEntries: number; maxTotalBytes: number }
  }): Promise<{ id: string; version: string; updated: boolean }>
}

export interface MarketInstallerOptions {
  root: string
  petRoot?: string
  appVersion: string
  client: MarketCatalogClient
  fetcher?: typeof fetch
  pets: PetDirectoryInstaller
  onProgress?: (progress: MarketProgress) => void
}

interface IndexRecord {
  name: string
  version: string
  sha256: string
  packId: string
  license: string
}

interface AddonRecord extends IndexRecord {
  clips: string[]
}

interface MarketIndex {
  themes: Record<string, IndexRecord>
  pets: Record<string, IndexRecord>
  addons: Record<string, AddonRecord>
}

// Keep backups beside their originals until the index replacement succeeds.
class DirectoryChanges {
  private readonly changes: Array<{ target: string; backup?: string; replaced: boolean }> = []

  async moveAside(target: string): Promise<void> {
    const backup = `${target}.backup-${randomBytes(8).toString('hex')}`
    try {
      await fs.rename(target, backup)
      this.changes.push({ target, backup, replaced: false })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }

  async replace(target: string, install: () => Promise<void>): Promise<void> {
    await this.moveAside(target)
    await install()
    this.changes.push({ target, replaced: true })
  }

  // The pet registry needs the original in place to validate removals and detect updates.
  async changePet<T>(root: string | undefined, id: string, apply: () => Promise<T>): Promise<T> {
    if (!root) return apply()
    const target = petDirectory(root, id)
    const backup = path.join(root, `.backup-${id}-${randomBytes(8).toString('hex')}`)
    try {
      if (!(await fs.lstat(target)).isDirectory()) throw new MarketPackageError('Invalid pet directory')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      this.changes.push({ target, replaced: true })
      return apply()
    }
    try {
      await fs.cp(target, backup, { recursive: true, verbatimSymlinks: true })
    } catch (error) {
      await fs.rm(backup, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
    this.changes.push({ target, backup, replaced: true })
    return apply()
  }

  async rollback(error: unknown): Promise<never> {
    const failures: string[] = []
    for (const { target, backup, replaced } of [...this.changes].reverse()) {
      try {
        if (replaced) await fs.rm(target, { recursive: true, force: true })
        if (backup) await fs.rename(backup, target)
      } catch (reason) {
        failures.push(`${backup ?? target}: ${String(reason)}`)
      }
    }
    if (failures.length) {
      throw new MarketPackageError(`${String(error)}. Failed to restore directories: ${failures.join(', ')}`)
    }
    throw error
  }

  async finish(): Promise<void> {
    for (const { backup } of this.changes) {
      if (backup) await fs.rm(backup, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

export class MarketInstaller {
  private readonly jobs = new Map<string, AbortController>()
  private indexWrites: Promise<unknown> = Promise.resolve()
  private active = 0
  private readonly waiters: Array<() => void> = []

  constructor(private readonly options: MarketInstallerOptions) {}

  async install(name: string, version?: string): Promise<MarketInstallResult> {
    if (!parseMarketPackageName(name)) throw new MarketPackageError(`Refusing unofficial package: ${name}`)
    await this.acquire()
    try {
      return await this.installHeld(name, version)
    } finally {
      this.release()
    }
  }

  private async installHeld(
    name: string,
    version?: string,
    parent?: AbortSignal
  ): Promise<MarketInstallResult> {
    const parsed = parseMarketPackageName(name)
    if (!parsed) throw new MarketPackageError(`Refusing unofficial package: ${name}`)
    if (this.jobs.has(name)) throw new MarketPackageError(`Package is already installing: ${name}`)
    const controller = new AbortController()
    const abort = () => controller.abort()
    parent?.addEventListener('abort', abort)
    if (parent?.aborted) controller.abort()
    this.jobs.set(name, controller)
    const staging = path.join(this.options.root, 'staging', randomBytes(8).toString('hex'))
    try {
      this.progress(name, 'metadata', 0, null)
      const selected = await this.options.client.package(name)
      if (version && version !== selected.version) throw new MarketPackageError(`Package version is not published: ${version}`)
      const archive = path.join(staging, 'download.zip')
      await fs.mkdir(staging, { recursive: true })
      await this.download(name, selected, archive, controller.signal)
      this.progress(name, 'verify', 0, null)
      const digest = await sha256File(archive, controller.signal)
      if (digest !== selected.sha256) throw new MarketPackageError('Package SHA-256 does not match the catalog')
      this.progress(name, 'extract', 0, null)
      const extracted = path.join(staging, 'extracted')
      await extractMarketZip(archive, extracted, selected.unpackedSize, controller.signal, parsed.kind === 'theme')
      const packageRoot = await readPackageRoot(extracted)
      await assertPackedMetadata(packageRoot, selected)
      if (selected.partOf) {
        if (parsed.kind !== 'pet') throw new MarketPackageError('Only a pet action pack can be installed on its own')
        const result = await this.commitPetAddon(name, selected, packageRoot, staging, controller.signal)
        this.progress(name, 'done', 1, 1)
        return result
      }
      if (parsed.kind === 'pet' && !selected.partOf) await this.reapplyAddons(parsed.name, packageRoot)
      if (parsed.kind === 'pet' && selected.parts.length) {
        await this.mergePetParts(parsed.name, selected, packageRoot, staging, controller.signal)
      }
      this.progress(name, 'install', 0, null)
      const result =
        parsed.kind === 'theme'
          ? await this.commitTheme(parsed.name, selected, packageRoot)
          : await this.commitPet(parsed.name, selected, packageRoot)
      this.progress(name, 'done', 1, 1)
      return result
    } catch (error) {
      if (controller.signal.aborted) {
        this.progress(name, 'cancelled', 0, null)
        throw new MarketPackageError('Download cancelled')
      }
      this.progress(name, 'error', 0, null, error instanceof Error ? error.message : String(error))
      throw error
    } finally {
      parent?.removeEventListener('abort', abort)
      this.jobs.delete(name)
      await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  cancel(name: string): void {
    this.jobs.get(name)?.abort()
  }

  private async commitTheme(
    name: string,
    selected: CatalogPackage,
    packageRoot: string
  ): Promise<MarketInstallResult> {
    const manifest = validateThemePackManifest(
      JSON.parse(await fs.readFile(path.join(packageRoot, 'theme-pack.json'), 'utf8'))
    )
    await assertDeclaredAssets(packageRoot, manifest)
    if (!semver.satisfies(semver.coerce(this.options.appVersion)!, manifest.compatiblePiHarness)) {
      throw new MarketPackageError('Theme pack is not compatible with this Pi-Harness version')
    }
    const destination = path.join(this.options.root, 'themes', manifest.id)
    const staged = `${destination}.next-${randomBytes(4).toString('hex')}`
    try {
      await fs.cp(packageRoot, staged, { recursive: true, verbatimSymlinks: false })
      return await this.withIndexTransaction(async (index, dirs) => {
        const previous = index.themes[manifest.id]
        await dirs.replace(destination, () => fs.rename(staged, destination))
        index.themes[manifest.id] = record(name, selected, manifest.id, manifest.license)
        return { name, version: selected.version, packId: manifest.id, updated: Boolean(previous) }
      })
    } finally {
      await fs.rm(staged, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  private async mergePetParts(
    name: string,
    selected: CatalogPackage,
    packageRoot: string,
    staging: string,
    signal: AbortSignal
  ): Promise<void> {
    for (const [index, partName] of selected.parts.entries()) {
      const part = await this.options.client.package(partName)
      if (part.partOf !== name) throw new MarketPackageError(`${partName} is not a part of ${name}`)
      if (part.version !== selected.version) throw new MarketPackageError(`${partName} version does not match ${name}`)
      const archive = path.join(staging, `part-${index}.zip`)
      await this.download(name, part, archive, signal)
      this.progress(name, 'verify', 0, null)
      const digest = await sha256File(archive, signal)
      if (digest !== part.sha256) throw new MarketPackageError('Package SHA-256 does not match the catalog')
      this.progress(name, 'extract', 0, null)
      const extracted = path.join(staging, `part-${index}`)
      await extractMarketZip(archive, extracted, part.unpackedSize, signal)
      const partRoot = await readPackageRoot(extracted)
      await assertPackedMetadata(partRoot, part)
      await mergeClipDirectory(partRoot, packageRoot)
    }
  }

  private async commitPetAddon(
    name: string,
    selected: CatalogPackage,
    packageRoot: string,
    staging: string,
    signal: AbortSignal
  ): Promise<MarketInstallResult> {
    if (!selected.partOf) throw new MarketPackageError('Action pack has no main package')
    if (!this.options.petRoot) throw new MarketPackageError('Pet directory is unavailable')
    const clips = await readClipPack(packageRoot)
    const petRoot = this.options.petRoot
    const current = await this.readIndex()
    if (!Object.values(current.pets).some((item) => item.name === selected.partOf)) {
      await this.installHeld(selected.partOf, undefined, signal)
    }
    return this.withIndexTransaction(async (index, dirs) => {
      const main = Object.values(index.pets).find((item) => item.name === selected.partOf)
      if (!main) throw new MarketPackageError(`Install ${selected.partOf} before this action pack`)
      let sourcePet: string
      try {
        sourcePet = await assertContainedPetDirectory(petRoot, main.packId)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          throw new MarketPackageError(`Install ${selected.partOf} before this action pack`)
        }
        throw error
      }
      const work = path.join(staging, 'merged-pet')
      await fs.cp(sourcePet, work, { recursive: true, verbatimSymlinks: true })
      const previous = index.addons[name]
      if (previous?.packId === main.packId) await removeClipDefinitions(work, previous.clips)
      await mergeClipDefinitions(work, clips)
      await mergeClipDirectory(packageRoot, work)
      const installed = await dirs.changePet(petRoot, main.packId, () =>
        this.options.pets.install({ kind: 'directory', path: work, budget: OFFICIAL_PET_BUDGET })
      )
      if (installed.id !== main.packId) throw new MarketPackageError('Action pack changed the pet id')
      const destination = this.addonPath(name)
      await fs.mkdir(path.dirname(destination), { recursive: true })
      await dirs.replace(destination, () => fs.rename(packageRoot, destination))
      index.addons[name] = {
        ...record(name, selected, installed.id, selected.license || 'MIT'),
        clips: Object.keys(clips)
      }
      return { name, version: selected.version, packId: installed.id, updated: Boolean(previous) }
    })
  }

  private async reapplyAddons(name: string, packageRoot: string): Promise<void> {
    const index = await this.readIndex()
    const previous = Object.values(index.pets).find((item) => item.name === name)
    if (!previous) return
    for (const addon of Object.values(index.addons)) {
      if (addon.packId !== previous.packId) continue
      const stored = this.addonPath(addon.name)
      const clips = await readClipPack(stored)
      await mergeClipDefinitions(packageRoot, clips)
      await mergeClipDirectory(stored, packageRoot)
    }
  }

  private async commitPet(
    name: string,
    selected: CatalogPackage,
    packageRoot: string
  ): Promise<MarketInstallResult> {
    const manifest = JSON.parse(await fs.readFile(path.join(packageRoot, 'pet-pack.json'), 'utf8')) as {
      id: string
      license?: string
    }
    if (typeof manifest?.id !== 'string') throw new MarketPackageError('Invalid pet pack id')
    return this.withIndexTransaction(async (index, dirs) => {
      const installed = await dirs.changePet(this.options.petRoot, manifest.id, () =>
        this.options.pets.install({ kind: 'directory', path: packageRoot, budget: OFFICIAL_PET_BUDGET })
      )
      if (installed.id !== manifest.id) throw new MarketPackageError('Pet installer changed the pet id')
      index.pets[installed.id] = record(name, selected, installed.id, manifest.license ?? selected.license)
      return { name, version: selected.version, packId: installed.id, updated: installed.updated }
    })
  }

  async readIndex(): Promise<MarketIndex> {
    const file = this.indexPath()
    try {
      const text = await readTextFile(file)
      if (text === null || !text.trim()) return { themes: {}, pets: {}, addons: {} }
      const raw: unknown = JSON.parse(text)
      if (!isObject(raw) || raw.schemaVersion !== 1) throw new Error('Expected schemaVersion 1')
      for (const key of ['themes', 'pets', 'addons']) {
        if (key in raw && !isObject(raw[key])) throw new Error(`Expected an object for ${key}`)
      }
      return {
        themes: normalizeRecords(raw.themes),
        pets: normalizeRecords(raw.pets),
        addons: normalizeAddons(raw.addons)
      }
    } catch (error) {
      throw new MarketPackageError(`Cannot read market index ${file}: ${String(error)}`)
    }
  }

  // Never enqueue another transaction or install a dependency inside change.
  private withIndexTransaction<T>(change: (index: MarketIndex, dirs: DirectoryChanges) => Promise<T>): Promise<T> {
    const task = this.indexWrites.then(async (): Promise<T> => {
      const index = await this.readIndex()
      const dirs = new DirectoryChanges()
      try {
        const result = await change(index, dirs)
        await this.writeIndex(index)
        await dirs.finish()
        return result
      } catch (error) {
        return dirs.rollback(error)
      }
    })
    this.indexWrites = task.catch(() => undefined)
    return task
  }

  private async writeIndex(index: MarketIndex): Promise<void> {
    await atomicWriteJson(this.indexPath(), { schemaVersion: 1, ...index })
  }

  async removeTheme(packId: string): Promise<void> {
    await this.withIndexTransaction((index, dirs) => this.stageThemeRemoval(index, dirs, packId))
  }

  private async stageThemeRemoval(index: MarketIndex, dirs: DirectoryChanges, packId: string): Promise<void> {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(packId)) throw new MarketPackageError('Invalid theme id')
    await dirs.moveAside(path.join(this.options.root, 'themes', packId))
    delete index.themes[packId]
  }

  async removeByPackageName(name: string, removePet?: (id: string) => Promise<void>): Promise<void> {
    await this.withIndexTransaction(async (index, dirs) => {
      const theme = Object.entries(index.themes).find(([, record]) => record.name === name)
      if (theme) return this.stageThemeRemoval(index, dirs, theme[0])
      if (index.addons[name]) return this.stageAddonRemoval(index, dirs, name)
      const pet = Object.entries(index.pets).find(([, record]) => record.name === name)
      if (!pet) throw new MarketPackageError(`Package is not installed: ${name}`)
      for (const [addonName, addon] of Object.entries(index.addons)) {
        if (addon.packId !== pet[0]) continue
        await dirs.moveAside(this.addonPath(addonName))
        delete index.addons[addonName]
      }
      if (removePet) {
        const id = pet[1].packId
        await dirs.changePet(this.options.petRoot, id, () => removePet(id))
      }
      delete index.pets[pet[0]]
    })
  }

  async removeAddon(name: string): Promise<void> {
    await this.withIndexTransaction((index, dirs) => this.stageAddonRemoval(index, dirs, name))
  }

  private async stageAddonRemoval(index: MarketIndex, dirs: DirectoryChanges, name: string): Promise<void> {
    if (!this.options.petRoot) throw new MarketPackageError('Pet directory is unavailable')
    const addon = index.addons[name]
    if (!addon) throw new MarketPackageError(`Package is not installed: ${name}`)
    const staging = path.join(this.options.root, 'staging', randomBytes(8).toString('hex'))
    const work = path.join(staging, 'merged-pet')
    try {
      const sourcePet = await assertContainedPetDirectory(this.options.petRoot, addon.packId)
      await fs.cp(sourcePet, work, { recursive: true, verbatimSymlinks: true })
      await removeClipDefinitions(work, addon.clips)
      await dirs.moveAside(this.addonPath(name))
      await dirs.changePet(this.options.petRoot, addon.packId, () =>
        this.options.pets.install({ kind: 'directory', path: work, budget: OFFICIAL_PET_BUDGET })
      )
      delete index.addons[name]
    } finally {
      await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  private indexPath(): string {
    return path.join(this.options.root, 'index.json')
  }

  private addonPath(name: string): string {
    if (!parseMarketPackageName(name)) throw new MarketPackageError(`Invalid addon package name: ${name}`)
    const addonsRoot = path.resolve(this.options.root, 'addons')
    const destination = path.resolve(addonsRoot, encodeURIComponent(name))
    if (!destination.startsWith(addonsRoot + path.sep)) {
      throw new MarketPackageError(`Invalid addon package path: ${name}`)
    }
    return destination
  }

  private async download(name: string, selected: CatalogPackage, file: string, signal: AbortSignal): Promise<void> {
    const fetcher = this.options.fetcher ?? fetch
    this.options.client.assertAssetUrl(selected.downloadUrl)
    let current = selected.downloadUrl
    let response: Response | null = null
    for (let hop = 0; hop < 5; hop += 1) {
      this.options.client.assertRedirect(current)
      response = await fetcher(current, { signal, redirect: 'manual' })
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        if (!location) throw new MarketPackageError('Download redirect is invalid')
        current = new URL(location, current).href
        continue
      }
      break
    }
    if (!response || response.status >= 300 || !response.ok || !response.body) {
      throw new MarketPackageError(`Download failed: HTTP ${response?.status ?? 0}`)
    }
    const total = Number(response.headers.get('content-length'))
    const limit = Number.isFinite(total) && total > 0 ? total : MARKET_LIMITS.maxTarballBytes
    if (limit > MARKET_LIMITS.maxTarballBytes) throw new MarketPackageError('Package archive exceeds the size limit')
    let received = 0
    const reader = response.body.getReader()
    const stream = new Readable({
      async read() {
        const chunk = await reader.read()
        if (chunk.done) {
          this.push(null)
          return
        }
        received += chunk.value.byteLength
        if (received > MARKET_LIMITS.maxTarballBytes) {
          this.destroy(new MarketPackageError('Package archive exceeds the size limit'))
          return
        }
        this.push(Buffer.from(chunk.value))
      }
    })
    const timer = setInterval(() => this.progress(name, 'download', received, Number.isFinite(total) ? total : null), 200)
    try {
      await pipeline(stream, createWriteStream(file, { mode: 0o600 }), { signal })
    } finally {
      clearInterval(timer)
    }
    const stat = await fs.stat(file)
    if (stat.size !== selected.compressedSize) throw new MarketPackageError('Package archive size does not match the catalog')
    this.progress(name, 'download', received, Number.isFinite(total) ? total : received)
  }

  private progress(
    name: string,
    phase: MarketProgress['phase'],
    received: number,
    total: number | null,
    message?: string
  ): void {
    this.options.onProgress?.({ name, phase, received, total, message })
  }

  private async acquire(): Promise<void> {
    if (this.active < MARKET_LIMITS.maxConcurrentInstalls) {
      this.active += 1
      return
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve))
    this.active += 1
  }

  private release(): void {
    this.active -= 1
    this.waiters.shift()?.()
  }
}

function record(name: string, selected: CatalogPackage, packId: string, license: string): IndexRecord {
  return { name, version: selected.version, sha256: selected.sha256, packId, license }
}

function petDirectory(root: string, id: string): string {
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) throw new MarketPackageError('Invalid pet pack id')
  return path.join(root, id)
}

async function assertContainedPetDirectory(petRoot: string, id: string): Promise<string> {
  const target = petDirectory(petRoot, id)
  const stat = await fs.lstat(target)
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new MarketPackageError('Invalid pet directory')
  }
  const [realRoot, realTarget] = await Promise.all([fs.realpath(petRoot), fs.realpath(target)])
  if (!realTarget.startsWith(realRoot + path.sep)) {
    throw new MarketPackageError('Invalid pet directory')
  }
  return target
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalizeRecords(value: unknown): Record<string, IndexRecord> {
  if (!value || typeof value !== 'object') return {}
  const records: Record<string, IndexRecord> = {}
  for (const [id, item] of Object.entries(value)) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Partial<IndexRecord>
    if (typeof entry.name !== 'string' || typeof entry.version !== 'string' || typeof entry.sha256 !== 'string') continue
    if (typeof entry.packId !== 'string') continue
    records[id] = {
      name: entry.name,
      version: entry.version,
      sha256: entry.sha256,
      packId: entry.packId,
      license: entry.license ?? ''
    }
  }
  return records
}

function normalizeAddons(value: unknown): Record<string, AddonRecord> {
  if (!value || typeof value !== 'object') return {}
  const addons: Record<string, AddonRecord> = {}
  for (const [name, item] of Object.entries(value)) {
    if (!parseMarketPackageName(name)) continue
    if (!item || typeof item !== 'object') continue
    const entry = item as Partial<AddonRecord>
    if (typeof entry.name !== 'string' || typeof entry.packId !== 'string' || typeof entry.sha256 !== 'string' || !Array.isArray(entry.clips)) {
      continue
    }
    addons[name] = {
      name: entry.name,
      version: entry.version ?? '',
      sha256: entry.sha256,
      packId: entry.packId,
      license: entry.license ?? '',
      clips: entry.clips.filter((clip) => typeof clip === 'string')
    }
  }
  return addons
}

export async function readClipPack(packageRoot: string): Promise<Record<string, unknown>> {
  let raw: { formatVersion?: unknown; clips?: unknown }
  try {
    raw = JSON.parse(await fs.readFile(path.join(packageRoot, 'clip-pack.json'), 'utf8')) as {
      formatVersion?: unknown
      clips?: unknown
    }
  } catch {
    throw new MarketPackageError('Action pack is missing clip-pack.json')
  }
  if (raw.formatVersion !== 1 || !raw.clips || typeof raw.clips !== 'object' || Array.isArray(raw.clips)) {
    throw new MarketPackageError('Action pack is missing clip-pack.json')
  }
  const clips: Record<string, unknown> = {}
  for (const [name, clip] of Object.entries(raw.clips)) {
    if (!/^[\w][\w.-]*$/.test(name) || !clip || typeof clip !== 'object' || Array.isArray(clip)) {
      throw new MarketPackageError(`Invalid action clip: ${name}`)
    }
    const body = clip as { dir?: unknown; frames?: unknown }
    if (body.dir !== `clips/${name}` || !Number.isInteger(body.frames) || Number(body.frames) < 1) {
      throw new MarketPackageError(`Invalid action clip: ${name}`)
    }
    clips[name] = clip
  }
  const onDisk = (await fs.readdir(path.join(packageRoot, 'clips'), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  if (onDisk.length !== Object.keys(clips).length || onDisk.some((name) => clips[name] === undefined)) {
    throw new MarketPackageError('Action pack clips do not match clip-pack.json')
  }
  return clips
}

export async function mergeClipDefinitions(petDirectory: string, clips: Record<string, unknown>): Promise<void> {
  const file = path.join(petDirectory, 'pet-pack.json')
  const manifest = JSON.parse(await fs.readFile(file, 'utf8')) as { clips?: Record<string, unknown> }
  if (!manifest.clips || typeof manifest.clips !== 'object') throw new MarketPackageError('Pet pack has no clips')
  for (const [name, clip] of Object.entries(clips)) {
    if (manifest.clips[name]) throw new MarketPackageError(`Pet clip already exists: ${name}`)
    manifest.clips[name] = clip
  }
  await fs.writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`)
}

async function removeClipDefinitions(petDirectory: string, names: string[]): Promise<void> {
  const file = path.join(petDirectory, 'pet-pack.json')
  const manifest = JSON.parse(await fs.readFile(file, 'utf8')) as {
    clips?: Record<string, unknown>
    agentStateMapping?: Record<string, unknown>
    defaultAnimation?: string
  }
  if (!manifest.clips || typeof manifest.clips !== 'object') throw new MarketPackageError('Pet pack has no clips')
  for (const name of names) {
    delete manifest.clips[name]
    await fs.rm(path.join(petDirectory, 'clips', name), { recursive: true, force: true })
  }
  if (manifest.agentStateMapping && typeof manifest.agentStateMapping === 'object') {
    for (const [state, clip] of Object.entries(manifest.agentStateMapping)) {
      if (typeof clip === 'string' && names.includes(clip)) delete manifest.agentStateMapping[state]
    }
  }
  if (manifest.defaultAnimation && names.includes(manifest.defaultAnimation)) manifest.defaultAnimation = 'idle'
  await fs.writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`)
}

export async function mergeClipDirectory(fromRoot: string, intoRoot: string): Promise<void> {
  const source = path.join(fromRoot, 'clips')
  const destination = path.join(intoRoot, 'clips')
  await fs.mkdir(destination, { recursive: true })
  const entries = await fs.readdir(source, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^[\w][\w.-]*$/.test(entry.name)) {
      throw new MarketPackageError(`Pet part clip "${entry.name}" is not a directory`)
    }
    const target = path.join(destination, entry.name)
    try {
      await fs.access(target)
      throw new MarketPackageError(`Pet clip already exists: ${entry.name}`)
    } catch (error) {
      if (error instanceof MarketPackageError || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    await fs.cp(path.join(source, entry.name), target, { recursive: true, verbatimSymlinks: false })
  }
}

async function assertPackedMetadata(packageRoot: string, selected: CatalogPackage): Promise<void> {
  const raw = JSON.parse(await fs.readFile(path.join(packageRoot, 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>
    name?: string
    version?: string
  }
  if (raw.name !== selected.name || raw.version !== selected.version || !parseMarketPackageName(raw.name ?? '')) {
    throw new MarketPackageError('Packed name does not match the catalog')
  }
  const scripts = Object.values(raw.scripts ?? {}).filter((command) => command.trim())
  if (scripts.length) throw new MarketPackageError('Package install scripts are not allowed')
}

async function assertDeclaredAssets(root: string, manifest: ThemePackManifest): Promise<void> {
  for (const file of declaredThemeAssets(manifest)) {
    const resolved = path.resolve(root, file)
    if (!resolved.startsWith(path.resolve(root) + path.sep)) {
      throw new MarketPackageError(`Theme asset escapes the package: ${file}`)
    }
    const stat = await fs.stat(resolved)
    if (!stat.isFile()) throw new MarketPackageError(`Theme asset is missing: ${file}`)
  }
}

export async function themeManifestAt(root: string, packId: string): Promise<ThemePackManifest | null> {
  try {
    return validateThemePackManifest(
      JSON.parse(await fs.readFile(path.join(root, 'themes', packId, 'theme-pack.json'), 'utf8'))
    )
  } catch {
    return null
  }
}
