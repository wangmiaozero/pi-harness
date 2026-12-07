/**
 * Media project folders — the folders images and videos may be written into.
 *
 * This list is separate from Home's imported projects: chat models and media
 * generation have different folder needs, so a folder imported for chat never
 * becomes a media destination and removing a row here never touches Home.
 * The renderer keeps only a display cache; Main owns the allowlist.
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
   * Picks up a folder added on another media page since the last refresh: Main
   * reports a new revision, so the panel re-reads once instead of polling.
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
