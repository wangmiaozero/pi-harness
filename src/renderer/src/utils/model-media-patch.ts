import type { ModelForm } from '@shared/schemas/domain'
import type { VideoModelMedia, VideoParameterFormat, VideoProtocolId } from '@shared/video/types'

type MediaForm = NonNullable<ModelForm['media']>

/**
 * Plain snapshot of the model form media block. The form is reactive, so its
 * nested `video` capability is a Proxy — Electron's structured clone rejects
 * those with "An object could not be cloned". Copy every field explicitly so
 * the payload crossing the preload boundary only holds plain values.
 */
export function toIpcModelMedia(
  media: MediaForm,
  routing: {
    protocol: VideoProtocolId | null
    parameterFormat: VideoParameterFormat | null
    customJson: VideoModelMedia['customJson'] | null
    generationDefaults: VideoModelMedia['generationDefaults'] | null
    overrides: VideoModelMedia['overrides'] | null
  }
): MediaForm {
  return {
    image: media.image,
    video: media.video
      ? { t2v: media.video.t2v === true, i2v: media.video.i2v === true }
      : null,
    protocol: routing.protocol,
    parameterFormat: routing.parameterFormat,
    generationDefaults: routing.generationDefaults ?? null,
    overrides: routing.overrides ?? null,
    customJson: routing.customJson
  }
}
