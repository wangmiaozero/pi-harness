import { ref } from 'vue'
import type { MediaOutputScope } from '@shared/media/output'

// The video destination persists when switching tabs or leaving Media.
const scope = ref<MediaOutputScope>('session')
const projectRoot = ref<string | null>(null)

export function useMediaOutput() {
  return { scope, projectRoot }
}
