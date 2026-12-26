import { constants } from 'node:fs'
import { access, lstat, opendir, open, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import ignore, { type Ignore } from 'ignore'
import {
  formatProjectReferencePrompt,
  isProjectReferencePath,
  projectReferenceId,
  type FileMentionResult,
  type ProjectMentionSearch,
  type PromptProjectReference,
  type ProjectReference
} from '@shared/workspace/project-reference'
import { isIgnoredWorkspaceDirectoryName } from '@shared/workspace/search-ignore'
import { samePath } from '@shared/workspace/paths'
import { isPathWithinRoots } from '@shared/workspace/path-security'
import type { FileAccessService } from '../files/file-access-service'
import type { GitService } from '../git/git-service'
import { ValidationError } from '../services/errors'

const INDEX_LIMIT = 30_000
const INDEX_TTL_MS = 20_000
const RESULT_LIMIT = 12

type IgnoreLayer = { base: string; rules: Ignore }
type Index = { entries: ProjectReference[]; changed: Set<string> }

export class ProjectMentionService {
  private readonly indexes = new Map<string, { ready: Promise<Index>; expires: number }>()

  constructor(
    private readonly files: Pick<FileAccessService, 'assertAllowed'>,
    private readonly git: Pick<GitService, 'status'>
  ) {}

  async projectRoot(cwd: string): Promise<string> {
    if (!path.isAbsolute(cwd)) throw new ValidationError('Expected an absolute project root.')
    const root = await this.files.assertAllowed(cwd, { mustExist: true })
    if (!(await stat(root)).isDirectory())
      throw new ValidationError('Project folder is unavailable.')
    return root
  }

  private getIndex(root: string): Promise<Index> {
    const existing = this.indexes.get(root)
    if (existing && existing.expires > Date.now()) return existing.ready
    this.indexes.delete(root)
    if (this.indexes.size >= 4) this.indexes.delete(this.indexes.keys().next().value!)
    const index = {
      ready: Promise.all([
        indexPaths(root),
        this.git.status(root, { pathsOnly: true }).catch(() => null)
      ]).then(([entries, status]) => ({
        entries,
        changed: new Set(
          (status?.files ?? [])
            .filter((file) => file.status !== 'deleted')
            .map((file) => path.relative(root, file.filePath).split(path.sep).join('/'))
        )
      })),
      expires: Number.POSITIVE_INFINITY
    }
    this.indexes.set(root, index)
    void index.ready.then(
      () => {
        index.expires = Date.now() + INDEX_TTL_MS
      },
      () => {
        if (this.indexes.get(root) === index) this.indexes.delete(root)
      }
    )
    return index.ready
  }

  async search(input: ProjectMentionSearch, root: string): Promise<FileMentionResult[]> {
    const query = input.query.replaceAll('\\', '/').toLowerCase()
    const { entries, changed } = await this.getIndex(root)
    const recent = new Map(
      (input.recent ?? []).map((entry, index) => [projectReferenceId(entry), index])
    )
    const ranked = entries
      .filter((entry) => !input.kind || entry.kind === input.kind)
      .map((entry) => ({
        entry,
        recent: recent.get(projectReferenceId(entry)) ?? Infinity,
        score: rankProjectReference(entry, query)
      }))
      .filter((item) => Number.isFinite(item.score))
      .sort(
        (a, b) =>
          a.score - b.score ||
          a.recent - b.recent ||
          a.entry.path.length - b.entry.path.length ||
          a.entry.path.localeCompare(b.entry.path)
      )
    const results: FileMentionResult[] = []
    const seen = new Set<string>()
    const collect = async (
      group: FileMentionResult['group'],
      limit: number,
      candidates: typeof ranked
    ) => {
      let count = 0
      for (const { entry } of candidates.slice(0, limit * 3)) {
        if (count === limit) break
        const id = projectReferenceId(entry)
        if (seen.has(id) || !(await isReadableReference(root, entry))) continue
        seen.add(id)
        results.push({ ...entry, group })
        count++
      }
    }
    if (!query) {
      await collect(
        'recent',
        4,
        ranked.filter((item) => Number.isFinite(item.recent))
      )
      await collect(
        'git',
        5,
        ranked.filter(({ entry }) => entry.kind === 'file' && changed.has(entry.path))
      )
    }
    if (!query && !input.kind) {
      await collect(
        'project',
        8,
        ranked.filter(({ entry }) => entry.kind === 'file')
      )
      await collect(
        'project',
        4,
        ranked.filter(({ entry }) => entry.kind === 'directory')
      )
    } else {
      await collect('project', RESULT_LIMIT, ranked)
    }
    return results
  }

  async prompt(
    cwd: string,
    expectedRoot: string,
    message: string,
    references: PromptProjectReference[]
  ): Promise<string> {
    const root = await this.projectRoot(cwd)
    if (!samePath(root, await this.projectRoot(expectedRoot))) {
      throw new ValidationError('Project references belong to another working directory.')
    }
    const unique = [
      ...new Map(references.map((entry) => [projectReferenceId(entry), entry])).values()
    ]
    for (const entry of unique) {
      if (entry.kind === 'session') continue
      if (!(await isReadableReference(root, entry))) {
        throw new ValidationError(`Project reference is unavailable: ${JSON.stringify(entry.path)}`)
      }
    }
    const prompt = formatProjectReferencePrompt(message, unique)
    if (prompt.length > 200_000)
      throw new ValidationError('Message with project references is too long.')
    return prompt
  }
}

export function rankProjectReference(entry: ProjectReference, query: string): number {
  if (!query) return 0
  const full = entry.path.toLowerCase()
  const name = full.slice(full.lastIndexOf('/') + 1)
  if (query.endsWith('/')) {
    const directory = query.slice(0, -1)
    if (entry.kind === 'directory' && (full === directory || name === directory)) return 0
    const prefix = full.indexOf(query)
    if (prefix >= 0 && (prefix === 0 || full[prefix - 1] === '/'))
      return 1 + full.slice(prefix + query.length).split('/').length
    return Infinity
  }
  if (name === query || full === query) return 0
  if (name.startsWith(query)) return 1
  if (full.includes(query)) return 2
  let cursor = 0
  for (const character of name) if (character === query[cursor]) cursor++
  return cursor === query.length ? 3 : Infinity
}

async function isReadableReference(root: string, entry: ProjectReference): Promise<boolean> {
  if (!isProjectReferencePath(entry.path)) return false
  const target = path.resolve(root, entry.path)
  if (!isPathWithinRoots(target, [root])) return false
  try {
    const canonical = await realpath(target)
    if (!samePath(target, canonical) || !isPathWithinRoots(canonical, [root])) return false
    const info = await stat(canonical)
    if (!(entry.kind === 'directory' ? info.isDirectory() : info.isFile())) return false
    await access(canonical, constants.R_OK)
    return true
  } catch {
    return false
  }
}

async function readIgnoreRules(directory: string): Promise<Ignore | null> {
  try {
    const file = path.join(directory, '.gitignore')
    const info = await lstat(file)
    if (!info.isFile() || info.size > 64_000) return null
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const bytes = Buffer.alloc(64_001)
      const { bytesRead } = await handle.read(bytes)
      return bytesRead <= 64_000
        ? ignore().add(bytes.subarray(0, bytesRead).toString('utf8'))
        : null
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}

async function indexPaths(root: string): Promise<ProjectReference[]> {
  const entries: ProjectReference[] = []
  const folders: { base: string; layers: IgnoreLayer[] }[] = [{ base: '', layers: [] }]
  let scanned = 0
  for (let index = 0; index < folders.length && scanned < INDEX_LIMIT; index++) {
    const { base, layers } = folders[index]
    const directory = path.join(root, base)
    try {
      if (!samePath(directory, await realpath(directory))) continue
      const rules = await readIgnoreRules(directory)
      const applicable = rules ? [...layers, { base, rules }] : layers
      for await (const entry of await opendir(directory)) {
        if (++scanned > INDEX_LIMIT) break
        if (!entry.isDirectory() && !entry.isFile()) continue
        if (isIgnoredWorkspaceDirectoryName(entry.name)) continue
        const relative = base ? `${base}/${entry.name}` : entry.name
        if (!isProjectReferencePath(relative)) continue
        const kind = entry.isDirectory() ? 'directory' : 'file'
        const ignored = applicable.reduce((excluded, layer) => {
          const local = relative.slice(layer.base.length ? layer.base.length + 1 : 0)
          const match = layer.rules.test(local + (kind === 'directory' ? '/' : ''))
          return match.ignored || (excluded && !match.unignored)
        }, false)
        if (ignored) continue
        entries.push({ kind, path: relative })
        if (kind === 'directory') folders.push({ base: relative, layers: applicable })
      }
    } catch {
      // The directory may be unreadable or have disappeared during the scan.
    }
  }
  return entries
}
