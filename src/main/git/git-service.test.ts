// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { FileAccessService } from '../files/file-access-service'
import { GitService, summarizeStagedDiff } from './git-service'

const execFileAsync = promisify(execFile)

async function git(cwd: string, args: string[], commitDate?: string): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    env:
      commitDate === undefined
        ? process.env
        : { ...process.env, GIT_AUTHOR_DATE: commitDate, GIT_COMMITTER_DATE: commitDate }
  })
  return stdout
}

describe('GitService', () => {
  let directory: string
  let remoteDirectory: string | null
  let cloneDirectory: string | null
  let service: GitService
  let pendingWorkflow: Promise<void> | undefined

  function trackWorkflow(run: () => Promise<void>): Promise<void> {
    pendingWorkflow = run()
    return pendingWorkflow
  }

  function integrationTest(name: string, run: () => Promise<void>, timeout?: number): void {
    it(name, () => trackWorkflow(run), timeout)
  }

  beforeEach(async () => {
    pendingWorkflow = undefined
    directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pi-harness-git-')))
    vi.stubEnv('GIT_CONFIG_GLOBAL', path.join(directory, 'test-global-config'))
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    remoteDirectory = null
    cloneDirectory = null
    const access = {
      assertAllowed: vi.fn(async (target: string) => target),
      assertWritable: vi.fn(async (target: string) => target),
      assertWritableForGit: vi.fn(async (target: string) => target)
    } as unknown as FileAccessService
    service = new GitService(access)
  })

  integrationTest(
    'amend keeps the full HEAD message even when another branch is newer',
    async () => {
      await git(directory, ['init', '-b', 'main'])
      await git(directory, ['config', 'user.name', 'Tester'])
      await git(directory, ['config', 'user.email', 'tester@example.com'])
      const message =
        'First line\nsecond line\n\n' + 'body'.repeat(150) + '\n\nSigned-off-by: Tester'
      await git(directory, ['commit', '--allow-empty', '-m', message], '2025-01-01T00:00:00Z')
      await git(directory, ['checkout', '-b', 'other'])
      await git(directory, ['commit', '--allow-empty', '-m', 'Other branch'], '2025-01-02T00:00:00Z')
      await git(directory, ['checkout', 'main'])
      const details = await service.commitDetails(directory, 'HEAD')
      expect(details.message).toBe(message)
      expect(details.hash).toBe((await git(directory, ['rev-parse', 'HEAD'])).trim())
      expect((await service.history(directory))[0]).toMatchObject({ subject: 'Other branch' })
      await writeFile(path.join(directory, 'a.txt'), 'change')
      await git(directory, ['add', 'a.txt'])
      await service.action({
        cwd: directory,
        action: 'amend-commit',
        expectedHead: details.hash,
        message
      })
      expect((await git(directory, ['log', '-1', '--format=%B'])).trim()).toBe(message)
      const current = (await git(directory, ['rev-parse', 'HEAD'])).trim()
      await writeFile(path.join(directory, 'a.txt'), 'change again')
      await git(directory, ['add', 'a.txt'])
      for (const invalid of [
        { expectedHead: details.hash, message: 'wrong target' },
        { expectedHead: 'bad', message },
        { expectedHead: current, message: '    ' },
        { expectedHead: current, message: 'a'.repeat(20_001) }
      ]) {
        await expect(
          service.action({ cwd: directory, action: 'amend-commit', ...invalid })
        ).rejects.toThrow()
      }
      await expect(
        // @ts-expect-error A request without a HEAD is also rejected at the service boundary.
        service.action({ cwd: directory, action: 'amend-commit', message })
      ).rejects.toThrow()
      expect((await git(directory, ['rev-parse', 'HEAD'])).trim()).toBe(current)
      expect((await git(directory, ['diff', '--cached', '--name-only'])).trim()).toBe('a.txt')
      const quoted = '"'.repeat(20_000)
      await service.action({
        cwd: directory,
        action: 'amend-commit',
        expectedHead: current,
        message: quoted
      })
      expect((await git(directory, ['log', '-1', '--format=%B'])).trim()).toBe(quoted)
    }
  )

  afterEach(async () => {
    // A Vitest timeout does not cancel the body. Drain its Git work before removing cwd.
    // The returned test promise already reports any rejection to Vitest.
    await pendingWorkflow?.catch(() => undefined)
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
    if (remoteDirectory) await rm(remoteDirectory, { recursive: true, force: true })
    if (cloneDirectory) await rm(cloneDirectory, { recursive: true, force: true })
  })

  // Windows cannot reliably create trailing spaces or names containing *, ? or :.
  const targets = ['[ab].ts', ' [ab].ts']
  if (process.platform !== 'win32') targets.push('a.ts ', '*.ts', '?.ts', ':(glob)*.ts', 'a:b.ts')
  const names = [...targets, 'a.ts', 'b.ts']

  async function writeFiles(files: string[], version: string): Promise<void> {
    for (const name of files) {
      await writeFile(path.join(directory, name), version + ':' + name + '\n')
    }
  }

  async function expectFiles(
    selectedStatus: string,
    otherStatus: string,
    selected = targets
  ): Promise<void> {
    const porcelain = await git(directory, ['status', '--porcelain=v1', '-z'])
    const expected: string[] = []
    for (const name of names) {
      const status = selected.includes(name) ? selectedStatus : otherStatus
      if (status) expected.push(status + ' ' + name)
      const version = status ? 'changed' : 'base'
      expect(await readFile(path.join(directory, name), 'utf8')).toBe(version + ':' + name + '\n')
    }
    expect(porcelain.split('\0').filter(Boolean).sort()).toEqual(expected.sort())
  }

  function expectOnlyFile(patch: string | undefined, name: string, version: string): void {
    const additions = patch
      ?.split(/\r?\n/)
      .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
    expect(additions).toEqual(['+' + version + ':' + name])
  }

  for (const hasHead of [false, true]) {
    integrationTest(
      'uses literal lists for stage, diff and unstage ' + (hasHead ? 'with HEAD' : 'without HEAD'),
      async () => {
        await git(directory, ['init'])
        if (hasHead) {
          await git(directory, ['config', 'user.name', 'Tester'])
          await git(directory, ['config', 'user.email', 'tester@example.com'])
          await writeFiles(names, 'base')
          await git(directory, ['add', '.'])
          await git(directory, ['commit', '-m', 'base'])
        }
        await writeFiles(names, 'changed')
        const paths = targets.map((name) => path.join(directory, name))
        const staged = hasHead ? 'M ' : 'A '
        const unstaged = hasHead ? ' M' : '??'
        await service.stage(directory, paths)
        await expectFiles(staged, unstaged)
        await git(directory, ['add', '.'])
        for (const name of targets) {
          const diff = await service.diff(directory, path.join(directory, name))
          expectOnlyFile(diff.patch, name, 'changed')
        }
        await expectFiles(staged, staged)
        await service.unstage(directory, paths)
        await expectFiles(unstaged, staged)
      },
      30_000
    )
  }

  for (const target of targets) {
    integrationTest(
      'limits commit diff, history and discard to ' + JSON.stringify(target),
      async () => {
        await git(directory, ['init'])
        await git(directory, ['config', 'user.name', 'Tester'])
        await git(directory, ['config', 'user.email', 'tester@example.com'])
        await writeFiles(names, 'base')
        await git(directory, ['add', '.'])
        await git(directory, ['commit', '-m', 'base'])
        const others = names.filter((name) => name !== target)
        await writeFiles(others, 'other')
        await git(directory, ['commit', '-am', 'other files'])
        await writeFiles(names, 'changed')
        const diff = await service.commitDiff(directory, 'HEAD~1', target)
        expectOnlyFile(diff.patch, target, 'base')
        const history = await service.fileHistory(directory, target)
        expect(history.map((commit) => commit.subject)).toEqual(['base'])
        await expectFiles(' M', ' M', [target])
        await service.action({ cwd: directory, action: 'discard-file', target })
        await expectFiles('', ' M', [target])
      },
      30_000
    )
  }

  integrationTest('rejects invalid file paths before invoking file commands', async () => {
    await git(directory, ['init'])
    await git(directory, ['config', 'user.name', 'Tester'])
    await git(directory, ['config', 'user.email', 'tester@example.com'])
    await writeFiles(['a.ts'], 'base')
    await git(directory, ['add', 'a.ts'])
    await git(directory, ['commit', '-m', 'base'])
    await writeFiles(['a.ts'], 'changed')
    for (const target of [
      '',
      '   ',
      '.',
      './',
      './   ',
      'a/..',
      '././-a',
      'dir/../-a',
      'x'.repeat(4097),
      'a\0b',
      'a\rb',
      'a\nb',
      '-a',
      '../a',
      directory
    ]) {
      const error = /File is required|Invalid git file path|outside the selected repository/
      await expect(service.fileHistory(directory, target)).rejects.toThrow(error)
      await expect(service.commitDiff(directory, 'HEAD', target)).rejects.toThrow(error)
      await expect(
        service.action({ cwd: directory, action: 'discard-file', target })
      ).rejects.toThrow(error)
    }
    expect(await readFile(path.join(directory, 'a.ts'), 'utf8')).toBe('changed:a.ts\n')
  })

  integrationTest('discards a file given as an absolute path inside the repository', async () => {
    await git(directory, ['init'])
    await git(directory, ['config', 'user.name', 'Tester'])
    await git(directory, ['config', 'user.email', 'tester@example.com'])
    await writeFiles(names, 'base')
    await git(directory, ['add', '.'])
    await git(directory, ['commit', '-m', 'base'])
    await writeFiles(names, 'changed')
    await service.action({
      cwd: directory,
      action: 'discard-file',
      target: path.join(directory, ' [ab].ts')
    })
    await expectFiles('', ' M', [' [ab].ts'])
  })

  integrationTest('rejects single-file stash before the initial commit', async () => {
    await git(directory, ['init'])
    const filePath = path.join(directory, 'first')
    await writeFile(filePath, 'new')
    await expect(
      service.action({ cwd: directory, action: 'stash-file', filePath })
    ).rejects.toThrow(/commit/)
    expect(await git(directory, ['stash', 'list'])).toBe('')
    expect(await readFile(filePath, 'utf8')).toBe('new')
  })

  integrationTest('returns a non-repository status instead of throwing', async () => {
    await expect(service.status(directory)).resolves.toEqual({
      isGitRepository: false,
      repositoryRoot: null,
      files: [],
      additions: 0,
      deletions: 0
    })
  })

  integrationTest('stages, unstages, commits, and returns graph history', async () => {
    await git(directory, ['init'])
    await git(directory, ['config', 'user.name', 'Test User'])
    await git(directory, ['config', 'user.email', 'test@example.com'])
    const filePath = path.join(directory, 'feature.ts')
    await writeFile(filePath, 'export const feature = true\n')

    await service.stage(directory, [filePath])
    expect((await service.diff(directory, filePath)).patch).toContain('export const feature')
    const context = await service.commitMessageContext(directory)
    expect(context.summary).toContain('feature.ts')
    expect(context.summary).toContain('export const feature')

    await service.unstage(directory, [filePath])
    expect((await git(directory, ['diff', '--cached', '--name-only'])).trim()).toBe('')

    await service.stage(directory, [filePath])
    const committed = await service.commit(directory, 'feat: add feature flag')
    expect(committed.hash).toHaveLength(40)
    await expect(service.history(directory)).resolves.toMatchObject([
      {
        hash: committed.hash,
        parents: [],
        author: 'Test User',
        email: 'test@example.com',
        subject: 'feat: add feature flag'
      }
    ])
  })

  it('omits generated files and truncates oversized staged diff input', () => {
    const summary = summarizeStagedDiff(
      '2 files changed',
      [
        'diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml\n+lock data',
        'diff --git a/src/app.ts b/src/app.ts\n+const ready = true'
      ].join('\n')
    )
    expect(summary).toContain('const ready = true')
    expect(summary).not.toContain('+lock data')
    expect(summary).toContain('pnpm-lock.yaml (generated or locked file)')
  })

  describe('repository workflows', () => {
    beforeEach(() =>
      trackWorkflow(async () => {
        await git(directory, ['init', '-b', 'main'])
        await git(directory, ['config', 'user.name', 'Test User'])
        await git(directory, ['config', 'user.email', 'test@example.com'])
        const readme = path.join(directory, 'README.md')
        await writeFile(readme, '# Repository\n')
        await service.stage(directory, [readme])
        await service.commit(directory, 'docs: initialize repository')
      })
    )

    integrationTest('round-trips a HEAD message containing only a title', async () => {
      const message = 'docs: initialize repository'
      const details = await service.commitDetails(directory, 'HEAD')
      expect(details.message).toBe(message)
      const filePath = path.join(directory, 'README.md')
      await writeFile(filePath, 'Updated\n')
      await service.stage(directory, [filePath])
      const amended = await service.action({
        cwd: directory,
        action: 'amend-commit',
        expectedHead: details.hash,
        message: details.message
      })
      expect((await git(directory, ['log', '-1', '--format=%B'])).trim()).toBe(message)
      expect(amended.hash).not.toBe(details.hash)
    })

    integrationTest('creates, switches and merges a branch', async () => {
      await service.action({ cwd: directory, action: 'create-branch', name: 'feature/review' })
      const feature = path.join(directory, 'feature.ts')
      await writeFile(feature, 'export const review = true\n')
      await service.stage(directory, [feature])
      const committed = await service.commit(directory, 'feat: add history review')
      await service.action({ cwd: directory, action: 'checkout-branch', target: 'main' })
      const merged = await service.action({
        cwd: directory,
        action: 'merge',
        target: 'feature/review'
      })
      expect(merged.hash).toBe(committed.hash)
      expect((await git(directory, ['symbolic-ref', '--short', 'HEAD'])).trim()).toBe('main')
      expect(await readFile(feature, 'utf8')).toContain('review = true')
    })

    integrationTest(
      'reports branches, authors, activity and pull-request availability',
      async () => {
        await git(directory, ['branch', 'feature/review'])
        const overview = await service.overview(directory)
        expect(overview.currentBranch).toBe('main')
        expect(overview.branches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ name: 'main', type: 'local', current: true }),
            expect.objectContaining({ name: 'feature/review', type: 'local', current: false })
          ])
        )
        expect(overview.pullRequests.provider).toBeNull()
        expect(overview.activity.some((day) => day.commits > 0)).toBe(true)
        expect(
          overview.activity.some((day) =>
            (day.authors ?? []).some((author) => author.email === 'test@example.com')
          )
        ).toBe(true)
      }
    )

    integrationTest('preserves commas in branch and tag decorations', async () => {
      await git(directory, ['branch', 'feature/a,b'])
      await git(directory, ['tag', 'release,12'])
      const [history, details, fileHistory] = await Promise.all([
        service.history(directory),
        service.commitDetails(directory, 'HEAD'),
        service.fileHistory(directory, 'README.md')
      ])
      for (const commit of [history[0], details, fileHistory[0]]) {
        expect.soft([...commit.refs].sort()).toEqual([
          'HEAD -> main',
          'feature/a,b',
          'tag: release,12'
        ])
      }
    })

    integrationTest('identifies HEAD when local and remote branches share a short name', async () => {
      await git(directory, ['checkout', '-b', 'origin/demo'])
      await git(directory, ['update-ref', 'refs/remotes/origin/demo', 'HEAD'])
      const overview = await service.overview(directory)
      const current = overview.branches.filter((branch) => branch.current)
      expect(current.map((branch) => branch.fullName)).toEqual(['refs/heads/origin/demo'])
    })

    integrationTest('reviews committed file metadata and patches', async () => {
      const feature = path.join(directory, 'feature.ts')
      await writeFile(feature, 'export const review = true\n')
      await service.stage(directory, [feature])
      const committed = await service.commit(directory, 'feat: add history review')
      const details = await service.commitDetails(directory, committed.hash)
      expect(details.subject).toBe('feat: add history review')
      expect(details.files).toContainEqual({ status: 'A', path: 'feature.ts', previousPath: null })
      await expect(
        service.commitDiff(directory, committed.hash, 'feature.ts')
      ).resolves.toMatchObject({
        truncated: false,
        patch: expect.stringContaining('export const review = true')
      })
    })

    integrationTest('stashes only the literal file and restores it on a clean tree', async () => {
      await git(directory, ['config', 'core.autocrlf', 'false'])
      const name = '-文 件[1].md'
      const selected = path.join(directory, name)
      const similar = path.join(directory, '-文 件1.md')
      const other = path.join(directory, 'other.txt')
      await writeFile(selected, 'original\n')
      await writeFile(similar, 'original\n')
      await git(directory, ['add', '.'])
      await service.commit(directory, 'add fixtures')
      await writeFile(selected, 'edited\n')
      await writeFile(similar, 'keep\n')
      await writeFile(other, 'untracked\n')
      await service.action({ cwd: directory, action: 'stash-file', filePath: selected })
      expect(await git(directory, ['diff', '--name-only', '-z', 'stash^1', 'stash'])).toBe(
        name + '\0'
      )
      expect(await git(directory, ['diff', '--cached', '--name-only'])).toBe('')
      expect(await readFile(selected, 'utf8')).toBe('original\n')
      expect(await readFile(similar, 'utf8')).toBe('keep\n')
      expect(await readFile(other, 'utf8')).toBe('untracked\n')
      await git(directory, ['restore', '.'])
      await rm(other)
      await service.action({ cwd: directory, action: 'stash-pop' })
      expect(await readFile(selected, 'utf8')).toBe('edited\n')
    })

    for (const mode of ['staged', 'mixed', 'deleted', 'staged deletion', 'untracked']) {
      integrationTest(`stashes only one ${mode} file`, async () => {
        const name = mode === 'untracked' ? '-[x] new' : 'README.md'
        const selected = path.join(directory, name)
        const other = path.join(directory, 'other.txt')
        await writeFile(other, 'keep\n')
        if (mode.includes('delet')) await rm(selected)
        else await writeFile(selected, 'changed\n')
        if (mode !== 'untracked' && mode !== 'deleted') await git(directory, ['add', '--', name])
        if (mode === 'mixed') await writeFile(selected, 'changed again\n')

        await service.action({ cwd: directory, action: 'stash-file', filePath: selected })
        const paths =
          mode === 'untracked'
            ? await git(directory, ['ls-tree', '-rz', '--name-only', 'stash^3'])
            : await git(directory, ['diff', '-z', '--name-only', 'stash^1', 'stash'])
        expect(paths).toBe(name + '\0')
        expect(await git(directory, ['status', '--porcelain=v1', '-z'])).toBe('?? other.txt\0')
        expect(await readFile(other, 'utf8')).toBe('keep\n')
        await rm(other)
        await service.action({ cwd: directory, action: 'stash-pop' })
        if (mode.includes('delet'))
          await expect(readFile(selected)).rejects.toMatchObject({ code: 'ENOENT' })
        else
          expect((await readFile(selected, 'utf8')).trim()).toBe(
            mode === 'mixed' ? 'changed again' : 'changed'
          )
      })
    }

    integrationTest('rejects a deleted gitlink even when the path is absent', async () => {
      const hash = (await git(directory, ['rev-parse', 'HEAD'])).trim()
      await git(directory, ['update-index', '--add', '--cacheinfo', '160000', hash, 'module'])
      await git(directory, ['commit', '-m', 'track submodule'])
      await git(directory, ['update-index', '--force-remove', '--', 'module'])
      const filePath = path.join(directory, 'module')
      await expect(
        service.action({ cwd: directory, action: 'stash-file', filePath })
      ).rejects.toThrow()
      expect(await git(directory, ['status', '--porcelain=v1', '-z'])).toBe('D  module\0')
      expect(await git(directory, ['stash', 'list'])).toBe('')
    })

    integrationTest('refuses to stash while a different file is conflicted', async () => {
      const readme = path.join(directory, 'README.md')
      await writeFile(readme, 'first\n')
      await git(directory, ['commit', '-am', 'first'])
      await git(directory, ['checkout', '-b', 'second', 'HEAD^'])
      await writeFile(readme, 'second\n')
      await git(directory, ['commit', '-am', 'second'])
      await expect(git(directory, ['merge', 'main'])).rejects.toThrow()
      const filePath = path.join(directory, 'other.txt')
      await writeFile(filePath, 'keep')
      await expect(
        service.action({ cwd: directory, action: 'stash-file', filePath })
      ).rejects.toThrow()
      expect(await git(directory, ['status', '--porcelain=v1', '-z'])).toBe(
        'UU README.md\0?? other.txt\0'
      )
      expect(await git(directory, ['stash', 'list'])).toBe('')
      expect(await readFile(filePath, 'utf8')).toBe('keep')
    })

    integrationTest('keeps a staged deletion if writing the stash fails', async () => {
      const filePath = path.join(directory, 'README.md')
      await git(directory, ['rm', 'README.md'])
      const index = path.join(directory, '.git', 'index')
      const before = await readFile(index)
      await writeFile(path.join(directory, '.git', 'refs', 'stash.lock'), '')
      await expect(
        service.action({ cwd: directory, action: 'stash-file', filePath })
      ).rejects.toThrow()
      expect(await readFile(index)).toEqual(before)
      expect(await git(directory, ['status', '--porcelain=v1', '-z'])).toBe('D  README.md\0')
      expect(await git(directory, ['stash', 'list'])).toBe('')
    })

    integrationTest('records a staged deletion before trying to update the index', async () => {
      const filePath = path.join(directory, 'README.md')
      await git(directory, ['rm', 'README.md'])
      await writeFile(path.join(directory, '.git', 'index.lock'), '')

      await expect(
        service.action({ cwd: directory, action: 'stash-file', filePath })
      ).rejects.toThrow('Check the stash and index before retrying.')

      expect(await git(directory, ['diff', '--cached', '--name-status'])).toBe('D\tREADME.md\n')
      expect(await git(directory, ['diff', '--name-status', 'stash^1', 'stash'])).toBe(
        'D\tREADME.md\n'
      )
    })

    integrationTest('refuses stale, ambiguous and cross-repository stash selections', async () => {
      const request = { cwd: directory, action: 'stash-file' as const }
      const readme = path.join(directory, 'README.md')
      const outside = path.join(path.dirname(directory), 'outside.txt')
      for (const filePath of [
        directory,
        readme,
        outside,
        path.join(directory, 'missing'),
        'README.md'
      ]) {
        await expect(service.action({ ...request, filePath })).rejects.toThrow()
      }
      await expect(
        // @ts-expect-error The service must still reject legacy callers passing a target.
        service.action({ cwd: directory, action: 'stash', target: readme })
      ).rejects.toThrow()
      await git(directory, ['mv', 'README.md', 'moved.md'])
      await expect(
        service.action({ ...request, filePath: path.join(directory, 'moved.md') })
      ).rejects.toThrow()
      expect(await git(directory, ['status', '--porcelain=v1', '-z'])).toBe(
        'R  moved.md\0README.md\0'
      )
      expect(await git(directory, ['stash', 'list'])).toBe('')
    })

    integrationTest(
      'rejects another staged file without changing its index, worktree or stash',
      async () => {
        const other = path.join(directory, 'README.md')
        const selected = path.join(directory, 'new.txt')
        await writeFile(other, 'staged\n')
        await git(directory, ['add', '.'])
        await writeFile(other, 'working\n')
        await writeFile(selected, 'new\n')
        await expect(
          service.action({ cwd: directory, action: 'stash-file', filePath: selected })
        ).rejects.toThrow(/other staged/i)
        expect(await git(directory, ['stash', 'list'])).toBe('')
        expect((await git(directory, ['show', ':README.md'])).trim()).toBe('staged')
        expect(await readFile(other, 'utf8')).toBe('working\n')
        expect(await readFile(selected, 'utf8')).toBe('new\n')
      }
    )

    for (const autocrlf of [false, true]) {
      integrationTest(
        `stashes and restores tracked edits with core.autocrlf=${autocrlf}`,
        async () => {
          await git(directory, ['config', 'core.autocrlf', String(autocrlf)])
          const eol = autocrlf ? '\r\n' : '\n'
          const readme = path.join(directory, 'README.md')
          const changed = `# Repository changed${eol}`
          await writeFile(readme, changed)
          await service.action({ cwd: directory, action: 'stash', message: 'review work' })
          expect((await service.overview(directory)).stashCount).toBe(1)
          expect(await readFile(readme, 'utf8')).toBe(`# Repository${eol}`)
          await service.action({ cwd: directory, action: 'stash-pop' })
          expect(await readFile(readme, 'utf8')).toBe(changed)
        }
      )
    }
  })

  integrationTest(
    'pushes a new upstream, fetches remote changes, and pulls fast-forward only',
    async () => {
      remoteDirectory = await mkdtemp(path.join(tmpdir(), 'pi-harness-remote-'))
      cloneDirectory = await mkdtemp(path.join(tmpdir(), 'pi-harness-clone-'))
      await git(remoteDirectory, ['init', '--bare'])
      await git(directory, ['init', '-b', 'main'])
      await git(directory, ['config', 'user.name', 'Test User'])
      await git(directory, ['config', 'user.email', 'test@example.com'])
      const readme = path.join(directory, 'README.md')
      await writeFile(readme, '# Push and pull\n')
      await service.stage(directory, [readme])
      await service.commit(directory, 'docs: initialize remote workflow')
      await git(directory, ['remote', 'add', 'origin', remoteDirectory])

      await service.action({ cwd: directory, action: 'push' })
      expect((await git(directory, ['rev-parse', '--abbrev-ref', '@{upstream}'])).trim()).toBe(
        'origin/main'
      )

      await git(remoteDirectory, ['symbolic-ref', 'HEAD', 'refs/heads/main'])
      await git(cloneDirectory, ['clone', remoteDirectory, '.'])
      await git(cloneDirectory, ['config', 'user.name', 'Remote User'])
      await git(cloneDirectory, ['config', 'user.email', 'remote@example.com'])
      const remoteFile = path.join(cloneDirectory, 'remote.ts')
      await writeFile(remoteFile, 'export const remote = true\n')
      await git(cloneDirectory, ['add', 'remote.ts'])
      await git(cloneDirectory, ['commit', '-m', 'feat: add remote change'])
      await git(cloneDirectory, ['push'])

      await service.action({ cwd: directory, action: 'fetch' })
      expect(
        (await service.overview(directory)).branches.find((branch) => branch.name === 'main')
          ?.behind
      ).toBe(1)
      await service.action({ cwd: directory, action: 'pull' })
      expect(await readFile(path.join(directory, 'remote.ts'), 'utf8')).toContain('remote = true')
      // This integration executes init/commit/clone/fetch/pull subprocesses on real disks.
    },
    30_000
  )
})
