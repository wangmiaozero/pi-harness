import type { PromptModelSpec, PromptSpecVerification } from './types'

/**
 * Built-in prompt-spec library.
 *
 * Every entry is derived from one file of the upstream spec library
 * (`dsh-prompt-assistant/specs/models/<slug>.md` + `generic.md`): the routing
 * table supplies the slug, the aliases and the `style` line, the model file
 * supplies the rules. Nothing is invented here, and nothing that the source
 * marks as unverified is stated as a rule:
 *
 * - `style` is the routing table's wording, unchanged (it is the canonical
 *   one-liner; the renderer shows a localized version of it).
 * - `guidance` follows the model file: the official formula and the official
 *   vocabulary are kept verbatim, the rest is short English rule text, because
 *   the writer model reads it.
 * - `verification` is the file's own source level, and `unverified` lists what
 *   the file says the documents do not establish. Both reach the writer model,
 *   so it cannot promote a guess to a rule.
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
    style: '通用自然语言 caption 兜底（没指定模型或查不到规范时）',
    verification: 'official',
    unverified: [],
    guidance: `Structure: subject -> action -> appearance/clothing -> setting -> composition/camera -> light -> colour -> medium/style -> on-image text.
Length: 40-80 words is the floor for a still image, 60-140 words for video (actions in time order). When the model has no hard cap, keep going past the floor until the frame is fully described instead of stopping there.

Use these rules only when the target model has no dedicated entry.

- Write only what is visible. Replace "8K ultra detailed" / "用 Blender 渲染" with the actual look (light direction, material, depth of field).
- Replace vague adjectives with concrete nouns: "漂亮" -> "white lace, shallow depth of field, soft side light".
- One subject per sentence; with several people, name them ("Two girls: A ..., B ...") instead of using pronouns she/he.
- On-image text goes in double quotes, with its position, its size and the feel of the lettering.
- Video: state the camera move ("static shot", "slow push in", "handheld tracking", "camera pans left"), keep actions sequential, and write the sound when it matters ("ambient street noise", 'she says "..."').

Negative prompt: only when the target model has none of its own — lowres, bad anatomy, extra fingers, watermark, text. If the model's own spec gives official negative words, those win.`
  },
  {
    slug: 'moss',
    name: 'MOSS-Image',
    aliases: ['moss-image', 'moss-image-base', 'openmoss'],
    kind: 'image',
    style: '自然语言 caption 为主，也吃 tag 串 / Layout JSON',
    verification: 'official',
    unverified: ['训练数据构成与 caption 长度区间官方没有给数字，别写成硬指标'],
    guidance: `Structure: three input modes — natural-language caption (the main one), tag string, experimental Layout JSON; they can be mixed.

Caption order (official captioning guide asks for composition, key subjects, actions, setting, colors, lighting, artistic style, and only what is visible):
subject -> action -> clothing/appearance -> setting -> composition -> colour -> light -> art style -> on-image text (last).

- English is recommended (the most training data); Chinese and other languages also work.
- Write the visible result only: no camera model, software name or render engine.
- On-image text stays verbatim (Chinese stays Chinese) inside double quotes. The model breaks lines on its own but not reliably; insert "\\n" when a break has to be exact.

Tag order (official): Quality -> Score -> Meta -> Year -> Character -> Series -> Artist -> General, e.g.
best quality, highres, hatsune miku, vocaloid, @foo bar, 1girl, blue hair
- Keep the section order; general tags (clothing, scene, action, camera) go last.
- Artist tags start with "@".
- A style word such as lolita survives better in prose than in tags: "Victorian-inspired lolita dress with layered lace ruffles and a petticoat".

Negative prompt (official): nsfw, worst quality, bad anatomy, watermark, jpeg artifact.

Layout JSON (experimental, only when exact placement is the point): items carry label ("text" / "object"), caption, text and bbox, with bbox_format "yxyx" and bbox_coord_space "abs_centralized" (origin at the canvas centre, so 1024x1024 spans -512..+512).

Parameters (official recommendation): total pixels 1M / 1.5M / 2M (0.25M-4M extrapolable), width and height multiples of 16, steps >= 50, CFG 3.0 (range 3.0-6.0, lower for long prompts), shift 5.0, Euler sampler.`
  },
  {
    slug: 'anima',
    name: 'Anima',
    aliases: ['anima-2.9b', 'anima-preview', 'circlestone-anima'],
    kind: 'image',
    style: 'Danbooru tag 串（可混自然语言）',
    verification: 'official',
    unverified: [
      'Anima 2B/2.9B 的官方页面没有完整参数表：CFG 7-8、28-50 步、res_multistep+Beta 来自 3.8B 的官方推荐与社区用法',
      '画内文字能否出准确文字：官方未说明'
    ],
    guidance: `Structure: Danbooru tag string by default (natural-language captions and mixes also work).
Tag order (official): [quality/meta/year/safety] [1girl/1boy/1other] [character] [series] [artist] [general tags]; order inside a section is free.

- Quality, human-rated: masterpiece, best quality, good quality, normal quality, low quality, worst quality.
- Quality, aesthetic: score_9 ... score_1. Either list alone, both, or neither.
- Year: year 2025, year 2024 ...; era: newest, recent, mid, early, old.
- Meta: highres, absurdres, anime screenshot, jpeg artifacts, official art.
- Safety: safe, sensitive, nsfw, explicit.
- Artist tags must start with "@" (official example: @nnn yryr); without it they barely work.
- Training used random tag dropout: write the tags that matter, do not try to be exhaustive.
- Character and series names in Danbooru English form: 初音未来 -> hatsune miku, vocaloid; escape brackets: \\(kancolle\\).
- Several people: 2girls plus per-person features (girl with red hair, girl with black hair); never pronouns.
- Anime only; this model is not for photorealism.
- Dataset tags are optional and only for the two non-anime datasets: first line "ye-pop" or "deviantart", second line the alt-text or title, then the prose caption.

Negative prompt: the README gives no official list, so the generic fallback applies (lowres, worst quality, bad anatomy, extra fingers, watermark).`
  },
  {
    slug: 'anima-38b',
    name: 'Anima 3.8B',
    aliases: ['anima3.8b', 'anima-3.8b', 'anima-pro52'],
    kind: 'image',
    style: 'tag 前缀 + `Description:` 自然语言段',
    verification: 'official',
    unverified: [],
    guidance: `Structure: a fixed two-part prompt.
<meta/artist/quality tags>
Description:
<natural-language sentences>

- Both halves are required; writing only one of them weakens the result.
- Official prefix example: masterpiece, best quality, high quality, newest, year 2025, year 2024.
- Everything after "Description:" is prose, never more tags.
- One sentence per subject, name the subject, never use pronouns. Official contrast:
  wrong — "2girls, Miku is sitting near Teto, she is eating an ice-cream."
  right — "There are two girls in this illustration. / Miku from Vocaloid and Teto from Vocaloid. / Miku is sitting near Teto, Miku is eating an ice-cream."
- Positions are written as words: "Miku on top right.", "Teto on lower left.", "Apple on top left."
- State exact counts when the count matters: "Exactly three girls sit around a circular café table."
- Character and series names in Danbooru form with escaped brackets: Flandre scarlet from touhou, Shimakaze \\(kancolle\\) from kantai collection.
- Do not add artist weights such as (@chen bin:1.1) unless the user named that artist.
- On-image text is followed: quote the string and give its position, e.g. 'On her left hand she holds a sign with the text: "ANIMA 3.8B"'. Chinese works too (four corners: top-left "空", top-right "是", bottom-left "即", bottom-right "色").

Parameters (official): about 1MP (832x1216 is fine), adapter strength 1.0, CFG 7-8, 28-50 steps, res_multistep + Beta. If output turns stiff or characters converge, lower CFG before the adapter strength.
Negative prompt: not specified by the official README; use the generic fallback.`
  },
  {
    slug: 'kolors',
    name: 'Kolors',
    aliases: ['可图', 'kwai-kolors'],
    kind: 'image',
    style: '中英双语自然语言（中文原生强）',
    verification: 'official',
    unverified: ['要素顺序是从官方示例反推的（官方没有规定固定顺序），别当成硬规则'],
    guidance: `Structure (inferred from the official examples, which give no fixed order): subject + appearance/clothing -> setting/style -> quality words -> on-image text (last, quoted).

- Bilingual by design, 256-token context; official wording is "bilingual in both Chinese and English". Chinese prompts work natively, and Chinese on-image text is a strength.
- Official example: 一张瓢虫的照片，微距，变焦，高质量，电影，拿着一个牌子，写着"可图"
- Quality and style words are ordinary Chinese phrases in the official examples: 高品质，超清晰，色彩鲜艳，超高分辨率，最佳品质，8k，高清，4K；新海诚风格 (the model also reads "Makoto Shinkai style" / "shinkai style").
- Photography vocabulary works for realism: 微距，电影，景深，胶片拍摄，噪点，晕影，柯达胶卷，复古.
- Keep Chinese scene elements and Chinese signage in Chinese; do not translate the quoted text.
- 256 tokens is the whole context: spend all of it on concrete detail (subject, clothing, setting, light, quoted text) and drop padding rather than content.

Parameters (official): EulerDiscreteScheduler with guidance 5.0 / 50 steps, or EDMDPMSolverMultistepScheduler with guidance 5.0 / 25 steps.
Negative prompt: diffusers defaults to an empty string; there is no official word list.`
  },
  {
    slug: 'hunyuan-image',
    name: 'HunyuanImage 3.0',
    aliases: ['hunyuanimage', 'hunyuan', '混元'],
    kind: 'image',
    style: '自然语言，官方推荐先 recaption',
    verification: 'official',
    unverified: ['官方 PromptHandBook 在腾讯文档上，未能读取；本条的规则只来自官方 README'],
    guidance: `Structure (the README decomposes complex prompts as subject, composition, lighting, color palette, style): subject -> appearance/clothing -> action -> setting -> composition -> light -> colour -> style -> on-image text.

- Natural language. The model is officially positioned as "extremely strong instruction following" and rewrites sparse prompts into full descriptions by itself; recaptioning first is the recommended mode (--bot-task think_recaption, --use-system-prompt en_unified).
- The plain text-to-image checkpoint does not rewrite on its own; the official advice is to rewrite the prompt with another model (--rewrite 1).
- So write it detailed: material, clothing, props, background, palette, and the size and position of any lettering. Do not compress to keywords.
- Chinese works natively; the official showcases are Chinese.
- Exact counts are respected when stated ("exactly N subjects").
- On-image text is a strength: give the content, its size (超大号/粗体), its position, the palette and the feel of the type.
- Multi-image fusion uses up to 3 reference images; the edit mode also adds and removes elements.

Parameters (official): 50 steps (Distil 8), resolution auto (e.g. 1280x768, 16:9), max_new_tokens 2048.
Negative prompt: the README does not document a negative-prompt field.`
  },
  {
    slug: 'flux',
    name: 'FLUX.1',
    aliases: ['flux-1', 'flux1', 'flux-dev', 'flux-schnell', 'flux-kontext', 'kontext'],
    kind: 'image',
    style: '自然语言；官方明确不写空质量词；无负面词字段',
    verification: 'official',
    unverified: [
      '训练集语言构成、官方负面词表、caption 长度区间：官方未说明',
      '官方提示词指南挂在 FLUX 3 Image 名下，只自称覆盖早期 FLUX 模型'
    ],
    guidance: `Structure (official template): [Subject], [location], [style], [camera settings], [lighting], [colors], [effect], [additional elements].
Official caption order: medium/style first -> subject and where each one sits -> light, colour and background.

- Natural language only. Official rule: write "Only what's visible" — no beautiful / iconic / masterpiece.
- Be specific about materials, surface texture and light direction instead of adding quality words.
- Place things with words: "In the right foreground", "To the left"; with several inputs refer to "image 1" / "image 2".
- On-image text goes in quotes with its position and lettering style, e.g. The text reads "東京".
- No negative prompt field: turn the negation into a positive statement ("an empty promenade", not "no crowds").
- Kontext is the edit model; write the change as an instruction ("tilt her head towards the camera", 'change the "YOU HAD ME AT BEER" to "..."').

Parameters (official API): width/height default 1024x768, range 256-1440 and a multiple of 32; steps default 28 (1-50); guidance default 3 (1.5-5); prompt_upsampling default false (it expands the prompt automatically). Schnell runs 4 steps. Kontext CLI example: --num_steps 30 --aspect_ratio "16:9" --guidance 2.5.`
  },
  {
    slug: 'qwen-image',
    name: 'Qwen-Image',
    aliases: ['qwen', 'qwen-image-edit', '通义万相'],
    kind: 'image',
    style: '自然语言；官方推荐质量尾巴；中英文字渲染强',
    verification: 'official',
    unverified: ['官方没有负面词推荐表；某个示例里出现的负面词只是参考，不是推荐表'],
    guidance: `Structure: scene description -> subject details -> light and medium -> on-image text last (wording and placement). The official examples run age -> features -> hair -> garment material -> setting -> light -> framing.

- English and Chinese are both native (model card: language en, zh). Full sentences; no Danbooru-style tag stacks.
- The official quality tail is recommended, not optional: append ", Ultra HD, 4K, cinematic composition." (Chinese: ", 超清，4K，电影级构图.")
- Text rendering is a strength, especially Chinese, and the official form is quote + carrier + position:
  a chalkboard sign reading "Qwen Coffee 😊 $2 per cup," / neon light displaying "通义千问"
- Negative prompt only takes effect together with true_cfg_scale; the official default is an empty string ("no concept to remove -> empty string"), and there is no official word list.
- Edits (Qwen-Image-Edit): per the official docs an edit prompt is unstable without rewriting; phrase the change as an instruction and restate what must stay. Multi-image edits refer to Figure 1 / Figure 2; bind subjects by position: "The magician bear is on the left, the alchemist bear is on the right".

Parameters (official): 50 steps, true_cfg_scale 4.0 (enables CFG only together with a negative prompt), max_sequence_length 512, resolutions 1:1 1328², 16:9 1664x928, 9:16 928x1664, 4:3 1472x1140, 3:4 1140x1472, 3:2 1584x1056, 2:3 1056x1584.`
  },
  {
    slug: 'z-image',
    name: 'Z-Image',
    aliases: ['z-image-turbo', 'z-image-edit'],
    kind: 'image',
    style: '自然语言；Turbo 关 CFG，负面词无效',
    verification: 'official',
    unverified: [
      'Z-Image-Edit 的官方 model card 尚未发布（README 标 "To be released"）',
      '官方没有质量词结论（从示例反推：不要堆 masterpiece/8k）'
    ],
    guidance: `Structure: comma-separated prose caption: subject -> appearance -> props -> background. Chinese and English both work.

- Natural language, not tag strings.
- Official examples place things with ordinary direction words ("above extended left palm", "silhouetted tiered pagoda").
- On-image text renders accurately in Chinese and English (official showcase_rendering.png); quote the text.
- Negative prompt: officially "Strongly recommended" for the base Z-Image (no official word list); useless on Z-Image-Turbo, whose guidance_scale is 0.0, so leave the field empty there.

Parameters (official README): Turbo 8 NFEs (code num_inference_steps=9), guidance 0.0, 1024x1024. Base: 512x512-2048x2048 by total pixel area at any ratio, guidance 3.0-5.0, steps 28-50, cfg_normalization True for photorealism and False otherwise. Edit: 50 steps with CFG on.`
  },
  {
    slug: 'hidream-i1',
    name: 'HiDream-I1',
    aliases: ['hidream', 'hidream-ai'],
    kind: 'image',
    style: '自然语言；只有 Full 档能吃负面词',
    verification: 'official',
    unverified: [
      '训练数据构成官方未公开，英文 caption 属推断',
      '官方没有质量词结论，也没有负面词推荐表',
      '官方没有提示词级的多主体 / 空间规则'
    ],
    guidance: `Structure: a natural-language description of the finished image — subject first, then appearance, action, setting and light. The official example is a single sentence; a full paragraph is also accepted.

- English caption style (HF card metadata language: en). Official example: A cat holding a sign that says "HiDream.ai".
- No quality-word padding (the official examples use none).
- On-image text: quote the string; the official example is a sign that says something.
- Negative prompt only has an effect on the Full checkpoint — with guidance_scale <= 1 it is ignored, and Dev/Fast run at 0.0. There is no official word list.

Parameters (official): Full 50 steps / guidance 5.0, Dev 28 steps / 0.0, Fast 16 steps / 0.0; 1024x1024. The pipeline routes prompt_2/3/4 to CLIP-L, OpenCLIP bigG, T5-XXL and Llama-3.1-8B-Instruct, and T5 defaults to max_sequence_length=128, so long prompts get truncated unless it is raised.`
  },
  {
    slug: 'sd3-5',
    name: 'Stable Diffusion 3.5',
    aliases: ['sd3', 'sd3.5', 'sd35', 'stable-diffusion-3', 'stable-diffusion-3-5'],
    kind: 'image',
    style: '自然语言 caption；官方负面词是空串',
    verification: 'official',
    unverified: [
      'SD3.5 的 model card 是 gated，未读到全文',
      '训练使用重写 caption（论文 5.2.2），所以「按散文写」属推断',
      '质量词不推荐属推断',
      '多主体 / 空间规则官方未验证'
    ],
    guidance: `Structure: one descriptive paragraph, the way a caption of the finished image would read.

- Full sentences, no tag lists and no quality-word padding; SD3.5 reads captions, not keywords.
- Composition, subjects, materials, light and style all belong in the prompt. Name the medium ("matte painting", "35mm photograph", "ink wash") instead of "high quality".
- On-image text: MMDiT improved text comprehension and typography; keep the strings short and quoted.
- Negative prompt is officially empty — the reference implementation conditions on "" (neg_cond = self.get_cond("")). Add one only when the user explicitly asks to avoid something, keep it short, and prefer turning the negation into a positive statement.

Parameters (official CONFIGS): medium 50 steps / CFG 5.0 / dpmpp_2m with Skip-Layer Guidance layers [7,8,9], scale 2.5, start 0.01, end 0.20, cfg 4.0; large 40 steps / CFG 4.5 / shift 3.0; large_turbo 4 steps / CFG 1.0 / euler / shift 3.0. Default 1024x1024, and the official comment says most models prefer CFG 4-5.`
  },
  {
    slug: 'sdxl',
    name: 'Stable Diffusion XL',
    aliases: ['sd-xl', 'stable-diffusion-xl', 'sd1-5', 'sd15'],
    kind: 'image',
    style: '短句短语；官方明示「画不出准字」',
    verification: 'official',
    unverified: [
      '提示词格式官方没有规定：短句 + 逗号分隔、质量词堆是社区写法（community），不是硬规则',
      '官方没有推荐负面词表'
    ],
    guidance: `Structure (community convention — the official model card gives no prompt format): one line of comma-separated short phrases, subject + action + scene, then quality words, with the negative field kept separate.

- Official model card examples are short: "An astronaut riding a green horse", "A majestic lion jumping from a big stone at night".
- The list itself is not short: fill every slot (count, character, clothing, action, setting, framing, light, style) with concrete words; a single thin sentence under-describes the frame.
- Two text encoders (OpenCLIP-ViT/G + CLIP-ViT/L), so both short phrases and short sentences are read.
- Official capability limits, state them in the note when they matter: cannot render legible text (a sign or headline request belongs to MOSS / Qwen-Image / Z-Image), weak compositional binding ("A red cube on top of a blue sphere" style prompts break), faces and people break easily, and it is not photorealistic.
- Quality tags (masterpiece, best quality, highres) are community practice; the officials say nothing, so they are optional.
- Negative prompt: the pipeline supports negative_prompt and diffusers defaults to an empty string; there is no official list. Community set: lowres, bad anatomy, bad hands, extra fingers, worst quality, low quality, watermark, text. Always add whatever the user explicitly rejects.

Parameters (diffusers defaults, not official recommendations): 1024x1024, 50 steps, guidance_scale 5.0, empty negative_prompt; the base+refiner two-stage run uses 40 steps with high_noise_frac 0.8.`
  },
  {
    slug: 'seedream',
    name: 'Seedream',
    aliases: ['seedream-4', 'seedream-4-5', 'seedream-4.0', 'doubao', '即梦'],
    kind: 'image',
    style: '自然语言句子，官方明确反对 tag 堆',
    verification: 'official',
    unverified: ['4.x 的中文提示词支持官方未验证（只有 3.0 被第三方文档描述为双语模型）'],
    guidance: `Structure (official general guidelines): subject + action + environment in one flowing sentence; add style, colour, light and composition when the look matters; state the use case ("Design a logo for a gaming company ..."); for charts and diagrams use exact terminology plus an explicit format and layout.

- Sentences, never stacked tags. Official contrast: "A girl in a lavish dress walking under a parasol along a tree-lined path, in the style of a Monet oil painting" is right; "Girl, umbrella, tree-lined street, oil painting texture." is wrong.
- 4.x understands instructions better than 3.0; the official wording is that concise and precise beats a pile of decorative words.
- On-image text in double quotes: 'Generate a poster with the title "Seedream 4.5"'.
- No negative_prompt field in the v3/v4 schema: write exclusions as prose ("Do not include any text or hand-drawn edges from the original sketch").
- Aspect ratio is a request parameter, never part of the prompt.
- Reference images: describe what must be kept (character design, product material) and then the new scene; multi-image edits use the official phrasing ("Replace the subject in Image 1 with the subject from Image 2", "Apply the style of Image 2 to Image 1", "Dress the character in Image 1 with the outfit from Image 2") and say what stays unchanged ("keeping its pose unchanged").
- Language: the official guide is English-only and Chinese support for 4.x is unverified, so write English. Do not claim Chinese works; if the brief depends on a Chinese-specific scene or outfit, say in the note that Chinese support is unconfirmed.

Parameters (fal v4, not prompt text): image_size enum square_hd / square / portrait_4_3 / portrait_16_9 / landscape_4_3 / landscape_16_9 / auto / auto_2K / auto_4K, num_images 1-6, seed, enhance_prompt_mode standard|fast.`
  },
  {
    slug: 'nano-banana',
    name: 'Nano Banana',
    aliases: ['nanobanana', 'gemini-3-pro-image', 'gemini-image', 'banana'],
    kind: 'image',
    style: '对话式自然语言，多轮编辑',
    verification: 'official',
    unverified: ['中文提示词支持官方未验证（多语言的画内文字有文档）'],
    guidance: `Structure (the official seven tips): Subject, Composition, Action, Location, Style, Editing Instructions.

- Talk to the model: it follows instructions, not tag statistics. Multi-turn editing is its native mode, and every follow-up restates what must not change ("Do not change any other elements of the image.").
- Composition and ratio go in words: "A 9:16 vertical poster", "A cinematic 21:9 wide shot".
- Camera and light: "low-angle shot with shallow depth of field (f/1.8)", "golden hour backlighting creating long shadows", "cinematic color grading with muted teal tones".
- On-image text: quote the content and describe the look and position — The headline "URBAN EXPLORER" rendered in bold, white, sans-serif font at the top. Small text, fine detail and exact spelling "may not work perfectly".
- No negative_prompt field: write exclusions as sentences ("No text", "no other text").
- Reference images get assigned roles: "Use Image A for the character's pose, Image B for the art style, Image C for the background environment". Limits by model: Gemini 3 Pro Image up to 6 object / 5 character / 3 style references; 2.1 and 3.1 Flash Image 10 object / 4 character; Lite 14 object and no character reference.

Parameters: response_format {aspect_ratio, image_size, mime_type}. Ratios 1:1, 3:2, 2:3, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9. Sizes 1K / 2K / 4K (3.1 Flash Image also 512px / 0.5K, Lite 1K only). Multi-turn uses previous_interaction_id.`
  },
  {
    slug: 'imagen',
    name: 'Imagen',
    aliases: ['imagen-4', 'imagen-3'],
    kind: 'image',
    style: '主体+背景+风格；画内文字 ≤25 字符',
    verification: 'official',
    unverified: [
      'Imagen 4 是否支持 negativePrompt 未验证（负面词页面只列了 imagen-3.0 的模型 ID）',
      'promptLanguage 支持的语言列表未验证',
      '多主体规则这份指南没写'
    ],
    guidance: `Structure: subject -> context/background -> style or medium -> light and mood. Official wording: "Prompts don't need to be long or complex, but most good prompts are descriptive and clear."

- Descriptive sentences; photography vocabulary is understood — camera distance and angle, light (natural / dramatic / warm / cold), camera settings (motion blur, soft focus, bokeh, portrait), lenses (35mm, 50mm, fisheye, wide angle, macro), film (black and white, polaroid), material ("...made of..."), and quality terms (high-quality, 4K, HDR, Studio Photo, detailed). Use the word "portrait" for faces.
- On-image text: at most about 25 characters and 2-3 short phrases; quote the text, give an approximate size (small/medium/large) and its position, and expect to iterate. Longer strings degrade.
- Negative prompt is its own field and the official wording rule is unusual: write bare nouns (wall, frame), never "no" / "don't" forms — "no walls" and "don't show walls" are both wrong. Official example values: animals, blurry, text, cropped. Anything phrased "a rainy street with no people" inside the prompt is read as wanting people; move it into the negative field.
- Aspect ratio and quality are request parameters, not prompt text.

Parameters: parameters.aspectRatio 1:1 (default) / 3:4 / 4:3 / 16:9 / 9:16, sampleCount 1-4, enhancePrompt default true, seed, personGeneration, safetySetting, outputOptions.`
  },
  {
    slug: 'midjourney',
    name: 'Midjourney',
    aliases: ['mj', 'midjourney-v6', 'midjourney-v7', 'mj7'],
    kind: 'image',
    style: '描述画面 + `--参数` 结尾',
    verification: 'official',
    unverified: ['中文画内文字渲染未验证'],
    guidance: `Structure: comma-separated descriptive phrases (medium, subject, action, setting, light, mood, colour), then the parameters at the very end.

- Describe the picture; do not write instructions to the model.
- Parameter rules (hard): always last, one space before "--", no punctuation inside a parameter, and no prompt text after the last parameter.
- Safe parameters: --ar W:H (no decimals — use 139:100; default 1:1), --no <items>, --stylize/--s, --chaos/--c, --raw, --seed, --v.
- Keep the parameter count small; never stack conflicting flags; do not invent weights.
- Character consistency is V7 Omni Reference: --oref <url> (one image, V7 only) with --ow 1-1000 (default 100, keep it under 400 unless stylize is very high), plus a clear text prompt that restates the style at both the start and the end. --cref/--cw are Legacy features from the V6 era. --seed does not preserve character or style.
- Style reference: --sref (image or code), --sw 0-1000, --sv 4|6 on V7.
- Negative prompt: use --no, comma-separated, at the end ("still life gouache painting --no fruit, apple, pear"). Never "without any fruit" or "please don't add fruit". Each word after --no is read on its own, so "--no modern clothing" also removes "clothing".
- On-image text: double quotes only (single quotes and apostrophes do not work), short Latin words work best, and the sentence should say "with the words" / "text" / "written" — official example: a pastel watercolor landscape with "imagine" written in the clouds.

Example: cinematic still of a lone cyclist on a rain-slick street at dawn, cold blue light, wet asphalt reflections, 35mm look --ar 16:9 --raw`
  },
  {
    slug: 'recraft',
    name: 'Recraft V3',
    aliases: ['recraft-v3', 'recraftv3'],
    kind: 'image',
    style: '官方七段模块模板',
    verification: 'official',
    unverified: ['画内文字的引号与大小写规则：官方页面超时未抓到', '中文提示词支持未验证'],
    guidance: `Structure (official universal template, keep the order):
[SUBJECT + ACTION], [COMPOSITION], [CONTEXT], [MEDIUM], [STYLE], [VIBE], [ATTRIBUTES: lighting, color, texture, technical details]

- CONTEXT carries the place, style, mood and light. Keep the detail balanced — too little makes the result unpredictable, too much over-constrains it.
- The prompt limit is 1000 characters.
- On-image text: use text_layout (normalized bbox) when the position must be exact; it is the only way to place text precisely.
- Negative prompt is a real field: write bare concepts, never a double negation ("apples", not "no apples"). There is also a "no text in image" switch (controls.no_text).
- Character consistency has no dedicated tracker; the official path is a detailed defining prompt, a fixed or custom style, Frames for local edits, reference images, or an external model.

Parameters: model recraftv3 / recraftv3_vector, style (curated, default "Recraft V3 Raw", e.g. Photorealism / Illustration / Vector art), size (ratio or WxH, inferable from the prompt), n 1-6, style_id, style_reference_urls (<=10), controls.colors / background_color / artistic_level 0-5 / no_text, random_seed. Output is 1K.`
  },
  {
    slug: 'ideogram',
    name: 'Ideogram',
    aliases: ['ideogram-2', 'ideogram-2.0'],
    kind: 'image',
    style: '自然语言或 JSON 提示词',
    verification: 'official',
    unverified: ['Ideogram 2.0 的角色 / 参考图能力未验证（参考图和角色工具是 App / 3.0 的能力）'],
    guidance: `Structure. Short form: [image type] of [main subject], [action or placement], [setting], [lighting], [style]. Full form, in this order: summary -> subject details -> pose/action -> secondary elements -> setting/background -> lighting/atmosphere -> framing/composition -> finish.

- Length: 2.0 and 4.5 accept up to 10000 characters; the 3.0 guidance is about 150 words (~200 tokens). Use the larger budget unless the user names 3.0.
- Natural language, and a JSON prompt format is also supported.
- On-image text: quote the exact string, mention the text early, say where it sits, keep it short; describe stroke weight and shape rather than naming font files; give each text block its own words plus position, in reading order. JSON prompts carry text, desc, color_palette and bbox per text element. Latin script is the most accurate, and non-Latin letters and accents may fail.
- Several subjects: state position and order explicitly ("The first jar on the left, in the foreground ..."), and describe only what should appear — mentioning boots forces a full-body shot.
- Negative prompt exists as a field, but the prompt wins over it. Use aspect_ratio "auto" to let the model choose a ratio from the prompt.

Parameters: prompt 1-10000 chars, negative_prompt (<=10000), seed, aspect_ratio (16 values; auto; cannot be combined with resolution; omitting it means 1:1), rendering_speed turbo|default|quality, magic_prompt auto|on|off, num_images 1-8, style_type (6 values, auto), enable_copyright_detection, async.`
  },
  {
    slug: 'gpt-image',
    name: 'GPT Image',
    aliases: ['gpt-image-1', 'gpt-image-2.5', 'openai-image', 'dall-e'],
    kind: 'image',
    style: '自由格式；复杂需求按四段分标签',
    verification: 'official',
    unverified: [
      '官方现行指南写的是 GPT Image 2.5；gpt-image-1 时代的细节（如三档提示词长度）不在现行页面里',
      '中文提示词支持未验证'
    ],
    guidance: `Structure: free format — a short prompt, a prose paragraph, a JSON-like structure, instruction style or tags are all legal. Official wording: "choose the format that makes the requirements easiest to read and update rather than relying on special syntax". For a complicated brief use labelled sections:
Scene: ...
Subject: ...
Details: ...
Constraints: ...

- The model reads instructions, so phrasing matters more than keywords; grammar and consistency are rewarded.
- On-image text: quote the exact string, give placement and typography, spell uncommon words and brand names letter by letter, ask for no extra text and check the result. Official exact-string form: Billboard text (EXACT, verbatim, no extra characters): "..."
- No negative_prompt parameter: write exclusions as prose ("No extra text, no watermarks, no unrelated logos"). When editing, say "change only X" and list what must be kept (identity, geometry, layout, light, labels).
- Multiple inputs: number each image and assign a role (subject, style, clothing, background) — "Place the dog from the second image into the setting of image 1... Do not change anything else."
- Character consistency: build one reusable reference, repeat the traits in a "Character Consistency" section each turn and add "Do not redesign the character".
- Do not over-specify camera hardware; describe the visual result.

Parameters (separate from the prompt): quality auto|low|medium|high|xhigh|max, size (1024x1024, 1536x1024, 1024x1536, 2048x2048, 2048x1152, 3840x2160, 2160x3840), background auto|opaque|transparent, output_format / output_compression. Custom WIDTHxHEIGHT: each side <= 3840 and a multiple of 16, long-to-short side at most 3:1, total pixels 655,360-8,294,400.`
  },
  {
    slug: 'seedance',
    name: 'Seedance',
    aliases: ['seedance-1-5', 'seedance-1.5', 'seedance-1-5-pro', 'seedance-pro', 'doubao-video'],
    kind: 'video',
    style: '四层结构；对白加引号；原生音频',
    verification: 'platform',
    unverified: [
      '文档出自 fal 平台作者，不是字节一方文档，结构可信但需按平台文档核对',
      '中文提示词是否接受未验证',
      '官方镜头词表未验证',
      '画内文字官方未提，按不支持处理',
      '角色一致性机制未验证'
    ],
    guidance: `Structure: four official layers, in this order.
1. Main action or subject.
2. Dialogue or key sound event — always in double quotes (the quotes tell the model to match that audio).
3. Ambient sound cues — comma-separated sound sources.
4. Visual style and atmosphere.

- Natural-language prose. The official definition of prompt is "Scene, action, dialogue, camera, and sound"; camera is part of the prose and there is no official camera glossary (examples use "quick zoom in", "golden hour cinematography").
- Actions must be sequential and physically plausible; avoid several simultaneous motions.
- Audio is native (lip-synced dialogue, foley, ambience; 48 kHz AAC, MP4/H.264): dialogue quoted, ambience as one comma-separated layer.
- Do not treat in-image text as supported.
- Style words ("documentary", "anime", "advertisement") change the look substantially; pick one.
- Language: the source does not establish Chinese support, so write English and say in the note that Chinese support is unconfirmed.

Parameters (not in the prompt): aspect_ratio 21:9 / 16:9 / 4:3 / 1:1 / 3:4 / 9:16 (default 16:9), resolution 480p / 720p (default 720p), duration 4-12 s integer (default 5), seed, camera_fixed (bool, default false), generate_audio (bool, default true). There is no motion-strength parameter — write speed into the prompt.
Negative prompt: not documented for this model; leave the field empty.`
  },
  {
    slug: 'kling',
    name: 'Kling',
    aliases: ['kling-2-6', 'kling-2.6', 'kling-2-6-pro', 'kling-pro', '可灵'],
    kind: 'video',
    style: '自然语言 + 风格预设；Elements 参考图',
    verification: 'platform',
    unverified: [
      '文档出自 fal 平台作者，不是快手一方文档',
      '中文提示词支持与长度指南都未验证',
      '负面词字段未验证',
      '2.6 文本生视频的音频能力未验证',
      '画内文字官方未提'
    ],
    guidance: `Structure: subject and action first, then scene, then camera movement, then light and style — plus an explicit style preset (Cinematic / Animation / Realistic).

- Camera vocabulary the doc names: dolly shot, aerial view, tracking shot. Light: golden hour lighting, moody low-key lighting, bright studio lighting. References: "in the style of Wes Anderson", "like a scene from Blade Runner". Pacing: slow and contemplative / fast-paced and dynamic.
- Motion Control mode also recommends pans, tilts and tracking shots; for temporal consistency use "consistent lighting", "steady camera", "continuous motion"; style: "rendered in anime style", "photorealistic with film grain", "cinematic lighting, professional photography, 4K quality".
- One action beat per prompt; say how the motion starts and ends. Complex scenes are better split into several generations and composited.
- Character consistency is Elements: up to 4 reference images, each given a label, then referenced by name in the prompt.
- For image-to-video, describe the motion that starts from the given first frame and do not re-describe the frame.
- Do not promise audio: 2.6 text-to-video has no documented native dialogue or sound, and Motion Control only has keep_original_sound (default true, which keeps the reference video's track).
- Do not promise in-image text.
- Language: the source does not establish Chinese support, so write English and do not claim it.
- Do not promise a 2000-character limit or any other length rule; the source gives none.

Parameters: 1080p output, duration 10 s by default with scene extension up to 3 minutes (last frame -> continue), motion strength, aspect ratio, seed.
Negative prompt: not documented for this model; leave the field empty.`
  },
  {
    slug: 'wan',
    name: 'Wan',
    aliases: ['wan-2-2', 'wan2.2', '万相', '万相视频'],
    kind: 'video',
    style: '实体+场景+运动+美学控制；2.2 静音、800 字符上限',
    verification: 'official',
    unverified: [
      '多镜头公式和声音公式属于 Wan 3.0 / 2.7 / 2.6，不适用于 2.2',
      'Image n / Video n 标识法是 2.6 以后的能力，2.2 没有',
      '口型对白精确到词：官方自己说不可靠'
    ],
    guidance: `Structure (official formula): Entity + Scene + Motion. The advanced form is Entity(desc) + Scene(desc) + Motion(desc) + Aesthetic control + Stylization.
- Aesthetic control = light source + lighting environment + shot size + camera angle + lens + camera movement.
- Image-to-video: Motion + Camera movement, because entity and scene come from the input image.
- Motion states what moves, including secondary motion (hair, cloth, water) — not just "dynamic".
- Official camera lexicon: camera pushes in / camera moves left / fixed camera; close-up, close shot, medium shot, medium close-up, medium full shot, full shot, wide shot; eye-level, low-angle, top-down, over-the-shoulder; wide-angle / long-focus / tilt-shift / macro lens; daylight, firelight, overcast light, clear sky light, soft light, hard light, side light, rim light, backlight, top light, mixed light, practical light; center / symmetrical / left-heavy / balanced / short-side composition.
- Hard limit: 800 characters on wan2.2 / 2.1, longer prompts are truncated. Chinese or English both work per the officials; English saves characters.
- 2.2 generates silent video by default: do not write an audio layer, dialogue or music. Lip-sync to the word is officially unreliable.
- In-image text: the official warning is "Text renders approximately — specific words will not be precise." Put that in the note instead of promising a sign.
- Negative prompt is a separate field, <= 500 characters, official example: "low resolution, error, worst quality, low quality, deformed, extra fingers, bad proportions". Keep it out of the prompt.

Parameters: size W*H (e.g. 1920*1080, not a ratio string), 480P / 1080P, duration fixed 5 s on 2.2, prompt_extend default true (Qwen rewrites; the response returns actual_prompt). There is no motion-strength parameter — write speed into the prompt ("moving slowly", "swaying violently").`
  },
  {
    slug: 'veo',
    name: 'Veo',
    aliases: ['veo-3', 'veo-3-1', 'veo3', 'veo3.1'],
    kind: 'video',
    style: '摄影段在最前的五段公式；原生音频规则明确',
    verification: 'official',
    unverified: ['语言规则官方未写', '画内文字官方指南没提'],
    guidance: `Structure (official five-part formula — keep the order, cinematography comes first, which is the opposite of most models):
[Cinematography] + [Subject] + [Action] + [Context] + [Style & Ambiance]
Audio is its own layer after those five parts.

- Official camera vocabulary: dolly shot, tracking shot, crane shot, aerial view, slow pan, POV shot; wide shot, close-up, extreme close-up, low angle, two-shot; shallow depth of field, wide-angle lens, soft focus, macro lens, deep focus.
- Audio rules are explicit: dialogue in quotes (A woman says, "We have to leave now."), sound effects prefixed SFX:, ambience prefixed Ambient noise:, emotion as Emotion:.
- Do not write negations: describe what should be there ("a desolate landscape with no buildings or roads" beats "no man-made structures").
- Multi-shot in one generation uses timestamps, each segment carrying its own framing, camera and sound:
  [00:00-00:02] ... [00:02-00:04] ...
- Consistency: ingredients-to-video names the supplied images in the prompt ("Using the provided images for the detective, the woman, and the office setting, create ..."); first-and-last-frame transitions are supported.
- Do not promise in-image text: the official guide does not cover it.

Parameters (not in the prompt): 720p or 1080p, 16:9 or 9:16, length 4 / 6 / 8 s. Output carries SynthID.`
  },
  {
    slug: 'hailuo',
    name: 'Hailuo',
    aliases: ['hailuo-02', 'hailuo2', 'minimax-hailuo', '海螺'],
    kind: 'video',
    style: '方括号运镜命令；2000 字符上限',
    verification: 'official',
    unverified: [
      '语言规则官方未写：中文提示词支持未验证',
      'Hailuo-02 的音频字段没找到',
      'Hailuo-02 没有参考角色机制（H3 v2 的 Reference Generation 不适用）',
      '画内文字 02 未提'
    ],
    guidance: `Structure: a natural-language scene description with camera directions written as bracketed tokens.

Official 15 commands: [Truck left] [Truck right] [Pan left] [Pan right] [Push in] [Pull out] [Pedestal up] [Pedestal down] [Tilt up] [Tilt down] [Zoom in] [Zoom out] [Shake] [Tracking shot] [Static shot]

- Several commands inside one bracket execute simultaneously, at most 3 recommended: [Pan left,Pedestal up].
- Separate brackets execute in order: "...[Push in], then...[Push out]".
- Place a command where the movement happens, not several at the start. Official example: A man picks up a book [Pedestal up], then reads [Static shot].
- Prose camera wording also works, but the officials say explicit commands are more accurate.
- Hard limit: 2000 characters.
- One shot per prompt; for a new camera angle, write a new prompt.
- Do not add audio or dialogue: 02 has no documented audio field.
- Do not promise in-image text.
- Language: the source gives no rule, so write English and do not claim Chinese support.

Parameters: prompt_optimizer default true (it rewrites the prompt — turn it off for exact control), fast_pretreatment default false, duration 6 s default, 768P supports 6/10 s while 1080P only 6 s.`
  },
  {
    slug: 'runway',
    name: 'Runway Gen-4',
    aliases: ['runway-gen-4', 'runway-gen-4-5', 'gen4', 'gen-4', 'gen-4-5'],
    kind: 'video',
    style: '完整句子；18 词镜头术语表；末帧接续',
    verification: 'official',
    unverified: ['音频能力五篇官方文档都没写（第三方普遍说无声）', '画内文字官方没写'],
    guidance: `Structure: complete sentences built on who / what / when / where / how.
- Text-to-video shape: [Camera] shot of [a subject/object] [action] in [environment]. [Supporting component descriptions]
- Image-to-video shape: The camera [motion description] as the subject [action]. [Additional descriptions]
- Element order does not matter (official wording: "the order in which elements are introduced in a prompt do not matter"). There is no ideal length — clarity beats word count, and text-to-video prompts are usually longer than image-to-video ones.

- Stay positive: "sharp focus, high detail", never "not blurry". Avoid subjective words ("beautiful", "professional") and conflicting instructions. Over-detailed multi-paragraph prompts suppress creative freedom.
- Cover every element or hand over creative control: subject appearance, environment, light, framing, style; subject motion, environmental motion, camera motion, motion style and pace, direction and speed.
- Official camera glossary: pan, tilt up/down, dolly, push in, pull back, truck, tracking, pedestal, crane/jib, orbit, arc, zoom, crash zoom, whip pan, handheld, steadicam, gimbal, static. Framing: medium shot, close-up, POV, establishing shot, close shot.
- Timing: timestamps ([00:00 through 00:02] ...) or prose ("X occurs, then Y occurs. Finally, Z occurs."); give actions a realistic time budget.
- Locked-off camera phrasing: "The locked-off camera remains perfectly still.", "The camera must start and end on the exact same frame to create a perfect loop.", "Minimal subject motion only.", "Continuous, seamless shot".
- Continuity: there is no reference-tag mechanism; the official path is to feed the previous shot's last frame as the next input.
- Negative prompt: no such field; state what should be visible.

Parameters: duration 2-10 s; ratios 16:9 1280x720, 9:16 720x1280, 1:1 960x960, 4:3 1104x832, 3:4 832x1104, 21:9 1584x672; output 720p at 24 or 25 fps.`
  },
  {
    slug: 'sora-2',
    name: 'Sora',
    aliases: ['sora', 'openai-video'],
    kind: 'video',
    style: '外部写法：电影化散文 + 引号对白 + 声音提示（规范库未收录）',
    verification: 'external',
    unverified: [
      '这一条不在规范库里，没有可对照的官方文档：下面的规则是通用电影化视频写法，不是官方规范',
      '参数、时长、音频能力都未核对'
    ],
    guidance: `Structure: one flowing paragraph that reads like a shot description, then the dialogue and the sound design.

- Describe shot size, subject, one clear action, environment, light, look, and how the shot ends.
- Dialogue in double quotes with the speaker named; keep lines to one short sentence and place them at the moment they are spoken.
- Describe the sound explicitly (ambient noise, footsteps, music) rather than leaving it implicit.
- Keep one main action per shot; multi-beat sequences belong in separate prompts.
- Physical consistency: state materials and how they react (fabric in wind, water spray) instead of abstract adjectives.

Sourcing: there is no spec file for Sora in the spec library, so none of this is officially verified. Say so in the note when the user asks about supported features, parameters or limits.`
  },
  {
    slug: 'minimax-h3',
    name: 'MiniMax H3',
    aliases: ['h3', 'h3-ref', 'h3-video', 'minimax-video'],
    kind: 'video',
    style: '外部写法：三段式音画描述（规范库只在路由表提及）',
    verification: 'external',
    unverified: [
      '规范库只给了三个字段名（integrated_multimodal_description / overall_soundscape / non_diegetic_music），完整语法在独立的 h3-prompt-writing skill 里，未收录',
      'Reference 模式的段数、时长、参数都未核对'
    ],
    guidance: `Structure: one integrated audiovisual description, then the sound layers written separately:
- integrated_multimodal_description: the whole shot — framing, subject, action, setting, light — as one paragraph.
- overall_soundscape: the ambient bed in one line.
- non_diegetic_music: the score in one line, or "none".
- Dialogue stays inside the description, in double quotes, with the speaker named.

- Reference mode (two or more reference images): describe each reference's role first, then the shot.
- Keep the soundscape and music consistent with what the description shows.

Sourcing: the field names above are the only part the spec library records, and it points to a separate skill for the full syntax. Do not invent additional layers, and say in the note that the full official guide is not part of this library.`
  }
]

/** Human-readable source level, handed to the writer model with the rules. */
export const PROMPT_SPEC_VERIFICATION_LABELS: Record<PromptSpecVerification, string> = {
  official: 'official（官方文档原文）',
  platform: 'platform（第三方平台文档，结构可信）',
  inferred: 'inferred（从官方示例反推）',
  community: 'community（社区经验，不是硬规则）',
  external: 'external（没有对应规范，外部写法）'
}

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
