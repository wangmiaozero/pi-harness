import { useRouter } from 'vue-router'
import { getApi } from './useApi'

/**
 * Opens the settings instructions editor with a project already selected.
 * The project has to be an allowed root first, because the editor reads that
 * folder's AGENTS.md.
 */
export function useProjectInstructions(): {
  openProjectInstructions: (root: string) => Promise<void>
} {
  const router = useRouter()
  async function openProjectInstructions(root: string): Promise<void> {
    await getApi()
      .workspace.allowRoot(root)
      .catch(() => undefined)
    await router.push({ name: 'settings-instructions', query: { root } })
  }
  return { openProjectInstructions }
}
