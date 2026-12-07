import { ref } from 'vue'
import type { MediaOutputScope } from '@shared/media/output'

// Module-scoped so the sidebar, the image studio and the video studio all read
// and write the same destination. A per-call ref would silently disconnect the
// sidebar selection from the save path.
const scope = ref<MediaOutputScope>('session')
const projectRoot = ref<string | null>(null)

/**
 * Where the next generated file is written, shared by the image and video
 * studios so switching tabs keeps the same destination.
 */
export function useMediaOutput() {
  return { scope, projectRoot }
}
