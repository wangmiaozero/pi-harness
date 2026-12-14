// @vitest-environment node
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { FileAccessService } from '../files/file-access-service'
import type { GitStatusResponse } from '@shared/types/workspace'
import { ProjectMentionService } from './project-mention-service'

it('ranks paths, includes recently used and changed files, and skips ignored and escaped paths', async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'pi-mentions-')))
  const root = path.join(base, 'project')
  const outside = path.join(base, 'also-allowed')
  try {
    await mkdir(path.join(root, 'src', 'renderer'), { recursive: true })
    await mkdir(path.join(root, 'node_modules'))
    await mkdir(outside)
    await Promise.all([
      writeFile(path.join(root, '.gitignore'), 'hidden.txt\n'),
      writeFile(path.join(root, 'hidden.txt'), 'ignored'),
      writeFile(path.join(root, 'node_modules', 'random.txt'), 'ignored'),
      writeFile(path.join(root, 'package.json'), '{}'),
      writeFile(path.join(root, 'src', 'package.json-extra'), 'prefix'),
      writeFile(path.join(root, 'src', 'renderer', '中文 空格.vue'), 'not sent'),
      writeFile(path.join(outside, 'secret.txt'), 'not sent')
    ])
    await symlink(outside, path.join(root, 'escape'), 'junction')
    const access = new FileAccessService()
    access.allowRoot(root)
    access.allowRoot(outside)
    const status = vi.fn(async (cwd: string): Promise<GitStatusResponse> => ({
      isGitRepository: true,
      repositoryRoot: cwd,
      additions: 0,
      deletions: 0,
      files: [
        {
          filePath: path.join(cwd, 'src', 'renderer', '中文 空格.vue'),
          status: 'added',
          code: 'A',
          indexStatus: 'A',
          worktreeStatus: ' '
        }
      ]
    }))
    const service = new ProjectMentionService(access, { status })
    const search = async (query: string) =>
      service.search(
        {
          cwd: root,
          query,
          recent: [{ kind: 'file', path: 'package.json' }]
        },
        await service.projectRoot(root)
      )
    expect((await search('PACKAGE.JSON')).map(({ path }) => path)).toEqual([
      'package.json',
      'src/package.json-extra'
    ])
    expect(await search('src\\renderer\\')).toEqual([
      { kind: 'directory', path: 'src/renderer', group: 'project' },
      { kind: 'file', path: 'src/renderer/中文 空格.vue', group: 'project' }
    ])
    expect(await search('')).toEqual(
      expect.arrayContaining([
        { kind: 'file', path: 'package.json', group: 'recent' },
        { kind: 'file', path: 'src/renderer/中文 空格.vue', group: 'git' }
      ])
    )
    for (const query of ['secret.txt', 'hidden.txt', 'random.txt']) {
      expect(await search(query)).toHaveLength(0)
    }
    expect(status).toHaveBeenCalledOnce()

    for (const reference of [
      '../also-allowed/secret.txt',
      path.join(outside, 'secret.txt'),
      'escape/secret.txt',
      'src/package.json',
      'C:/secret.txt'
    ]) {
      await expect(
        service.prompt(root, root, 'Check', [{ kind: 'file', path: reference }])
      ).rejects.toThrow('Project reference is unavailable')
    }
    await expect(
      service.prompt(root, outside, 'Check', [{ kind: 'file', path: 'package.json' }])
    ).rejects.toThrow('another working directory')
    const prompt = await service.prompt(root, root, '/skill:review argument', [
      { kind: 'file', path: 'src/renderer/中文 空格.vue' },
      { kind: 'file', path: 'src/renderer/中文 空格.vue' },
      { kind: 'directory', path: 'src/renderer' }
    ])
    expect(prompt).toBe(
      '/skill:review argument\n\nProject references (relative to the working directory):\n' +
        '- File: "src/renderer/中文 空格.vue"\n- Directory: "src/renderer/"'
    )
    await rm(path.join(root, 'package.json'))
    expect(await search('package.json')).not.toContainEqual(
      expect.objectContaining({ path: 'package.json' })
    )
    await expect(
      service.prompt(root, root, 'Check', [{ kind: 'file', path: 'package.json' }])
    ).rejects.toThrow()
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
