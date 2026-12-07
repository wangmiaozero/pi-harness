/**
 * Media project folders — the folders images and videos may be written into.
 *
 * Main resolves the list: the projects Home has open (importing a project there
 * is enough) plus folders added on the media pages. The renderer keeps only a
 * display cache, so removing a row here never removes a Home project.
 */

import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { callApi, getApi } from '@renderer/composables/useApi'
import { projectDisplayName } from '@shared/workspace/session-tree'
import { projectIdentityKey } from '@shared/workspace/project-identity'

export interface MediaProject {
  key: string
  root: string
  name: string
}

export const useMediaProjects = defineStore('media-projects', () => {
  const roots = ref<string[]>([])
  const missing = ref<string[]>([])
  const loading = ref(false)
  /** Bumped whenever the destination list changes, so selectors can keep up. */
  const revision = ref(0)
  let loaded: Promise<void> | undefined

  const projects = computed<MediaProject[]>(() =>
    roots.value
      .filter((root) => !missing.value.includes(root))
      .map((root) => ({
        key: projectIdentityKey(root),
        root,
        name: projectDisplayName(root)
      }))
  )

  async function refresh(): Promise<void> {
    loading.value = true
    try {
      const listed = await callApi(() => getApi().media.listProjects())
      roots.value = listed.roots
      revision.value = listed.revision
      missing.value = await callApi(() => getApi().workspace.missingRoots(roots.value)).catch(
        () => [] as string[]
      )
    } catch {
      /* an older Main build without media projects simply shows none */
    } finally {
      loading.value = false
    }
  }

  function ensureLoaded(): Promise<void> {
    if (!loaded) loaded = refresh()
    return loaded
  }

  async function add(root: string): Promise<void> {
    roots.value = await callApi(() => getApi().media.addProject(root))
    missing.value = missing.value.filter((entry) => entry !== root)
    loaded = Promise.resolve()
  }

  async function remove(root: string): Promise<void> {
    roots.value = await callApi(() => getApi().media.removeProject(root))
  }

  /**
   * Picks up a project Home imported since the last refresh: Main reports a new
   * revision, the panel re-reads the list once instead of polling.
   */
  async function sync(): Promise<void> {
    try {
      const listed = await callApi(() => getApi().media.listProjects())
      if (listed.revision === revision.value) return
    } catch {
      return
    }
    await refresh()
  }

  return { roots, projects, loading, revision, refresh, ensureLoaded, sync, add, remove }
})
