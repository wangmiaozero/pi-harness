import type { Router } from 'vue-router'
import type { StudioImage } from './library'

/** Follow this request only while the user stays on the editor they opened for it. */
export async function followImageGeneration(
  router: Router,
  result: Promise<StudioImage | null>,
  parentId?: string | null
): Promise<StudioImage | null> {
  if (router.currentRoute.value.name === 'images') {
    const failure = await router.push({ name: 'image-editor', params: { id: parentId ?? '' } })
    if (failure) return result
  }
  const editor = router.currentRoute.value
  const work = await result
  if (work && editor.name === 'image-editor' && router.currentRoute.value === editor) {
    await router.replace({ name: 'image-editor', params: { id: work.id } })
  }
  return work
}
