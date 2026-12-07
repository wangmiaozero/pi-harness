import type { PromptModelSpec } from './types'

/**
 * Built-in prompt-spec library.
 *
 * Each entry documents one model family's native prompt syntax in the form the
 * writer model can follow directly (structure, what is supported, what is not).
 * Nothing here is executed; it is reference text for the model call.
 *
 * Add a model by appending an entry: the picker, the alias lookup and the
 * system prompt all read this array.
 */
export const PROMPT_STUDIO_SPECS: PromptModelSpec[] = [
  {
    slug: 'generic',
    name: 'Generic',
    aliases: ['general', 'caption', '通用'],
    kind: 'any',
    style: 'Plain natural-language caption, one idea per sentence',
    guidance: `Structure: subject -> action -> appearance/clothing -> setting -> composition/camera -> light -> colour -> medium/style -> on-image text.
Length: 40-80 words for a still image, 60-140 words for video (actions in time order).

Use these rules only when the target model has no dedicated entry.

- Write only what is visible. Replace "8K ultra detailed" with the actual look (light direction, material, depth of field).
- Replace vague adjectives with concrete nouns: "beautiful" -> "white lace, shallow depth of field, soft side light".
- One subject per sentence; with several people, name them ("Two girls: A ..., B ...") instead of using pronouns.
- On-image text goes in double quotes with its position and size.
- Video: state the camera move ("static shot", "slow push in", "handheld tracking") and keep actions sequential.

Fallback negative prompt when the model has no official one: lowres, bad anatomy, extra fingers, watermark, text.`
  },
  {
    slug: 'midjourney',
    name: 'Midjourney',
    aliases: ['mj', 'midjourney-v6', 'midjourney-v7', 'mj7'],
    kind: 'image',
    style: 'Short descriptive phrases plus trailing --parameters',
    guidance: `Structure: comma-separated descriptive phrases (medium, subject, action, setting, light, mood, colour), then the parameters at the end.

- Front-load the medium and the main subject; detail order matters more than grammar.
- Parameters that are safe to use: --ar W:H, --stylize N, --chaos N, --style raw, --no <items>.
- Keep the parameter count small; do not stack conflicting flags.
- On-image text in double quotes.
- Do not invent weights (--iw, --sref, --cref) unless the user gives a reference image.

Example: cinematic still of a lone cyclist on a rain-slick street at dawn, cold blue light, wet asphalt reflections, 35mm look --ar 16:9 --style raw`
  },
  {
    slug: 'flux',
    name: 'FLUX',
    aliases: ['flux-1', 'flux-dev', 'flux-schnell', 'flux-kontext', 'kontext'],
    kind: 'image',
    style: 'One flowing natural-language paragraph, no tag soup',
    guidance: `Structure: one or two complete sentences in plain English, subject first, then appearance, action, setting, light and lens.

- Natural language only: keyword stacks and trailing "masterpiece, 8k" boilerplate make FLUX worse.
- Be specific about materials, surface texture, and light direction instead of adding quality words.
- On-image text in double quotes works well; keep it short and say where it sits.
- Base/dev models have no negative-prompt field: fold "no people, no logo" into the sentence ("an empty street with no people").
- Edit models (kontext): phrase the sentence as an instruction ("keep the pose, change the jacket to black leather").

Example: A weathered fisherman in a wool sweater mending a net on a small wooden dock, harsh morning side light, salt haze, medium shot, 50mm lens.`
  },
  {
    slug: 'sdxl',
    name: 'Stable Diffusion XL',
    aliases: ['sd-xl', 'sd1-5', 'sd15', 'stable-diffusion-xl'],
    kind: 'image',
    style: 'Front-loaded tag list, short and comma separated',
    guidance: `Structure: subject tags first (count, character, clothing, action), then setting, framing, style and light, then a small number of quality tags.

- Short comma-separated phrases, not sentences; SDXL drops long clauses.
- Supported: negative prompt, LoRA/embedding hints, "bokeh", "depth of field", lens and film-stock words.
- Use a negative prompt for anything the user explicitly rejects plus the usual artefacts (extra fingers, watermark, jpeg artifacts).
- Cannot render reliable long text; if the user needs in-image text, say so in the note and keep it short.

Example prompt: portrait photo of a young woman in a linen shirt, window light, 85mm, shallow depth of field, muted tones
Example negative: blurry, extra fingers, watermark, jpeg artifacts`
  },
  {
    slug: 'sd3-5',
    name: 'Stable Diffusion 3.5',
    aliases: ['sd3', 'sd35', 'stable-diffusion-3', 'stable-diffusion-3-5'],
    kind: 'image',
    style: 'Natural-language captions, official negative prompt is empty',
    guidance: `Structure: one descriptive paragraph, the way a caption of the finished image would read.

- Full sentences, no tag lists and no quality-word padding; SD3.5 reads captions, not keywords.
- Composition, subjects, materials, light and style all belong in the prompt.
- Negative prompt is officially empty: only add one when the user explicitly asks to avoid something, and keep it short.
- Style and palette words are cheap to use: name the medium ("matte painting", "35mm photograph", "ink wash") instead of "high quality".
- In-image text is possible in short runs; keep it inside double quotes.`
  },
  {
    slug: 'seedream',
    name: 'Seedream',
    aliases: ['seedream-4', 'seedream-4-5', 'doubao', '即梦'],
    kind: 'image',
    style: 'Natural-language sentences; Chinese and English both work',
    guidance: `Structure: main subject and action, then environment, then composition and light, then style.

- Write sentences; the official guidance rejects stacked tags and empty hype words.
- Chinese prompts work natively - use Chinese when the user's description is Chinese and the look depends on a Chinese-specific scene or outfit.
- On-image text in quotes, keep it short and give the position.
- Strong at photoreal people, product shots and poster layouts: state the framing (close-up / full body / top-down flat lay) explicitly.
- No negative-prompt field: express exclusions inside the sentence.`
  },
  {
    slug: 'qwen-image',
    name: 'Qwen-Image',
    aliases: ['qwen', 'qwen-image-edit', '通义万相'],
    kind: 'image',
    style: 'Natural language; unusually strong Chinese and English text rendering',
    guidance: `Structure: scene description, then subject details, then light and medium; the on-image text goes last with its wording and placement.

- Full sentences; a trailing short quality phrase is acceptable but not required.
- This model renders both Chinese and English text well: when the user wants a poster, sign or label, quote the exact text and say where it sits and how large it is.
- For edits, describe the change as an instruction and restate the parts that must stay ("keep the person, replace the background with ...").
- Do not stack Danbooru-style tags; describe instead.`
  },
  {
    slug: 'nano-banana',
    name: 'Nano Banana',
    aliases: ['nanobanana', 'gemini-image', 'gemini-3-pro-image', 'banana'],
    kind: 'image',
    style: 'Conversational instruction the model follows literally',
    guidance: `Structure: one clear instruction that names the subject, the setting and the look, followed by any constraint sentences.

- Talk to the model: "Create a ...", "Place ..., keep ...". It follows instructions rather than tag statistics.
- Supports multi-turn editing: each follow-up should restate what must not change.
- No negative-prompt field: write exclusions as ordinary sentences ("no text, no logos").
- Strong at composition, text rendering and reference-image edits; say which element is the reference when one is implied.
- Keep it to a few sentences; long keyword dumps degrade the result.`
  },
  {
    slug: 'gpt-image',
    name: 'GPT Image',
    aliases: ['gpt-image-1', 'openai-image', 'dall-e'],
    kind: 'image',
    style: 'Prose or four labelled sections; follows long instructions',
    guidance: `Structure: use labelled sections for a complicated brief, plain prose for a simple one:
Scene: ...
Subject: ...
Details: ...
Constraints: ...

- The model reads instructions, so phrasing matters more than keywords; grammar and consistency are rewarded.
- Text rendering is reliable: put the exact string in double quotes and give its placement.
- Constraints go in normal language ("no text above the title", "flat white background").
- No negative-prompt field.
- Do not over-specify camera hardware; describe the visual result instead.`
  },
  {
    slug: 'imagen',
    name: 'Imagen',
    aliases: ['imagen-3', 'imagen-4'],
    kind: 'image',
    style: 'Subject, context, style; short in-image text only',
    guidance: `Structure: subject -> context/background -> style or medium -> light and mood.

- Descriptive sentences work; photography vocabulary (lens, lighting setup) is understood.
- Keep on-image text at or below about 25 characters; longer strings degrade. Quote the text and say where it goes.
- Styles are strong: name the medium and the reference era precisely.
- Avoid negation-only prompts; phrase what should be there.
- Aspect-ratio and quality are request parameters, not prompt text - put them in params instead of the prompt.`
  },
  {
    slug: 'veo',
    name: 'Veo',
    aliases: ['veo-3', 'veo-3-1', 'veo3'],
    kind: 'video',
    style: 'Structured film prompt: shot, subject, action, camera, audio',
    guidance: `Structure, in this order:
1. Shot and camera: framing (wide / medium / close-up), movement (static, slow push in, tracking, handheld).
2. Subject: who or what, appearance, clothing.
3. Action: what happens, in the order it happens.
4. Setting and light: place, time of day, light source, weather.
5. Style: film look, palette, grain.
6. Audio (the model generates sound): ambient sound, diegetic sounds, dialogue in double quotes, music mood.

- One continuous shot per prompt; if the user needs a cut, say where the cut happens.
- Dialogue must be short and quoted; name the speaker.
- Do not describe text overlays that the model cannot render reliably; say so in the note instead.
- Keep it to roughly 60-140 words.`
  },
  {
    slug: 'sora-2',
    name: 'Sora',
    aliases: ['sora', 'openai-video'],
    kind: 'video',
    style: 'Cinematic prose with quoted dialogue and a sound cue',
    guidance: `Structure: one flowing paragraph that reads like a shot description, then the dialogue and the sound design.

- Describe: shot size, subject, single clear action, environment, light, look, and how the shot ends.
- Dialogue in double quotes with the speaker named; keep lines to one short sentence and place them at the moment they are spoken.
- Audio is part of the prompt: say what is heard (ambient noise, footsteps, music) rather than leaving it implicit.
- Keep one main action per shot; multi-beat sequences are better split into separate prompts.
- Physical consistency matters: state materials and how they react (fabric in wind, water spray) instead of abstract adjectives.`
  },
  {
    slug: 'kling',
    name: 'Kling',
    aliases: ['kling-2-6', 'kling-2.6', 'kling-pro', '可灵'],
    kind: 'video',
    style: 'Natural language plus explicit camera language; negative prompt supported',
    guidance: `Structure: subject and action first, then scene, then camera movement, then light and style.

- Camera language is understood and worth writing: "static shot", "slow dolly in", "pan left to right", "low angle".
- One action beat per prompt; describe how the motion starts and ends.
- Negative prompt is supported: use it for artefacts and unwanted elements, keep it short.
- For image-to-video, describe the motion that starts from the given first frame and do not re-describe the frame.
- Chinese prompts work natively; keep the prompt under roughly 2000 characters.`
  },
  {
    slug: 'seedance',
    name: 'Seedance',
    aliases: ['seedance-1-5', 'seedance-pro', 'doubao-video'],
    kind: 'video',
    style: 'Layered shot description; native audio; quoted dialogue',
    guidance: `Structure in layers:
1. Shot type and camera: close-up / medium / wide, movement.
2. Main subject and its action, in order.
3. Environment and time of day.
4. Lighting and colour.
5. Audio: ambient sound, effects, dialogue in double quotes with the speaker named.

- Actions must be sequential and physically plausible; avoid several simultaneous motions.
- Dialogue and sound should be short and explicit - the model generates audio.
- Style tags such as "documentary", "anime", "advertisement" change the look substantially; pick one.
- Chinese prompts work natively.`
  },
  {
    slug: 'wan',
    name: 'Wan',
    aliases: ['wan-2-2', 'wan2.2', '万相视频'],
    kind: 'video',
    style: 'Entity + scene + motion + aesthetic control',
    guidance: `Structure: entity description -> scene -> motion -> camera -> aesthetic control.

- Entity: who or what, with concrete appearance details.
- Scene: place, time, weather, light.
- Motion: the main action plus secondary motion (hair, cloth, water). Say what moves, not just "dynamic".
- Camera: static or one named movement; do not mix several moves in one shot.
- Aesthetic control: palette, film look, render style as a short trailing clause.
- Negative prompt is supported; use it for artefacts. Chinese prompts work natively; keep the prompt compact.`
  },
  {
    slug: 'hailuo',
    name: 'Hailuo',
    aliases: ['hailuo-02', 'minimax-hailuo', '海螺'],
    kind: 'video',
    style: 'Natural language with bracketed camera commands',
    guidance: `Structure: scene description in natural language, with camera directions written as bracketed commands such as [Push in], [Pan left], [Tracking shot], [Static shot].

- Put one bracketed command where the movement should happen, not several at the start.
- Describe the subject's action and the scene physically: what is visible, what moves, what the light does.
- Keep the whole prompt under roughly 2000 characters.
- One shot per prompt; for a new camera angle, write a new prompt.
- Chinese prompts work natively.`
  },
  {
    slug: 'runway',
    name: 'Runway',
    aliases: ['runway-gen-4', 'gen-4', 'gen-4-5'],
    kind: 'video',
    style: 'Plain complete sentences, one subject and one action per sentence',
    guidance: `Structure: complete sentences describing the shot, the subject, one action, the setting and the camera.

- No tag lists, no parameter strings; Runway reads prose.
- One subject and one action per sentence keeps motion coherent.
- Camera vocabulary is understood: "the camera slowly pushes in", "handheld tracking shot", "the camera holds still".
- For image-to-video, describe only the motion and the change; do not restate the still frame.
- No negative-prompt field: state what should be visible.`
  },
  {
    slug: 'minimax-h3',
    name: 'MiniMax H3',
    aliases: ['h3', 'h3-ref', 'h3-video', 'minimax-video'],
    kind: 'video',
    style: 'Integrated multimodal description plus separate sound layers',
    guidance: `Structure: one integrated audiovisual description, then the sound layers written separately:
- integrated_multimodal_description: the whole shot - framing, subject, action, setting, light - as one paragraph.
- overall_soundscape: the ambient bed in one line.
- non_diegetic_music: the score in one line, or "none".
- Dialogue stays inside the description, in double quotes, with the speaker named.

- Reference mode (two or more reference images): describe each reference role first, then the shot.
- Keep the soundscape and music consistent with what the description shows.
- Chinese prompts work natively.`
  }
]

/** The entry used when a request names no model or an unknown one. */
export const GENERIC_PROMPT_SPEC = PROMPT_STUDIO_SPECS[0]!

/** Resolve a slug or any alias (case-insensitive, full-width colon tolerated by callers). */
export function findPromptSpec(value: string): PromptModelSpec | undefined {
  const key = value.trim().toLowerCase()
  if (!key) return undefined
  return PROMPT_STUDIO_SPECS.find(
    (spec) => spec.slug === key || spec.aliases.some((alias) => alias.toLowerCase() === key)
  )
}

/** Spec for a request; unknown models fall back to the generic caption rules. */
export function resolvePromptSpec(value: string): PromptModelSpec {
  return findPromptSpec(value) ?? GENERIC_PROMPT_SPEC
}
