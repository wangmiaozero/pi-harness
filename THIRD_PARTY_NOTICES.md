# Third-party notices

Pi-Harness original code is licensed under the terms in [LICENSE](./LICENSE) and [NOTICE](./NOTICE). Third-party projects and dependencies remain subject to their own licenses.

## SkyDive

- [Opensky](https://github.com/saadkamal/opensky/tree/4c1b65e199a25457c8016cfb10d27100ceb5aba6), commit `4c1b65e199a25457c8016cfb10d27100ceb5aba6`. Copyright (c) 2026 Saad Kamal and Opensky contributors. MIT. Adapted local command recognition, multilingual phrases, shortcuts, app and folder launchers, window positioning, visibility, input drivers and guards, accessibility, overlay code and styles. See [the retained license](./resources/skydive/LICENSE).
- [Koffi](https://koffi.dev/) and platform bindings 3.5.0. Copyright (C) 2026 Niels Martignène. MIT. See [the retained license](./resources/skydive/KOFFI-LICENSE.txt).
- [tesseract-wasm](https://github.com/robertknight/tesseract-wasm) 0.11.0, Copyright (c) 2022 Robert Knight and tesseract-wasm contributors, [BSD-2-Clause](./resources/skydive/TESSERACT-WASM-LICENSE.md). The bundled OCR engine uses [Tesseract](https://github.com/tesseract-ocr/tesseract). [Comlink](https://github.com/GoogleChromeLabs/comlink) 4.4.2, Copyright 2019 Google LLC, and Tesseract are distributed under [Apache-2.0](./resources/skydive/Apache-2.0.txt).
- [@tesseract.js-data/eng](https://github.com/naptha/tessdata) 1.0.0 by Balearica and contributors, [MIT](./resources/skydive/ENG-MIT.txt), supplies the English best_int data for local label detection.

The licenses are also included under `app.asar.unpacked/resources/skydive/` in packaged applications.

## Archify

- Project: [tt-a1i/archify](https://github.com/tt-a1i/archify)
- Version: 3.0.1; commit `58ab0b98d2d0def8e49dced705c7b566936723ec`.
- Copyright: Copyright (c) 2026 tt-a1i (Archify); Copyright (c) 2025 Cocoon AI.
- License: MIT; the full license is distributed at `archify/LICENSE` in packaged applications.
- Used as: the local architecture renderer and interactive HTML viewer. The optional brand icon catalog is omitted; no brand icons are distributed.
- The embedded JetBrains Mono font is licensed under SIL Open Font License 1.1. Its notice is preserved in the template and at `archify/assets/JetBrainsMono-OFL.txt`.

Project analysis also uses `ignore`, `typebox`, Vue's SFC compiler, Babel's parser and types under MIT, and `jsonc-parser` under MIT. Their license files are retained with the packaged dependencies.

TOML metadata parsing uses [smol-toml](https://github.com/squirrelchat/smol-toml) 1.9.1 under BSD-3-Clause. Its full license is retained with the packaged dependency.

Pi-Harness is inspired by the following MIT-licensed project:

## Pi Web

- Project: [agegr/pi-web](https://github.com/agegr/pi-web)
- License: MIT
- Used as: reference implementation for Agent Workspace session lifecycle, streaming events, tool-call normalization, path security, git worktrees, and session JSONL compatibility.

Pi-Harness does not embed the Pi Web Next.js/React application. Agent execution uses the official Pi Coding Agent.

## Matt Pocock Skills

- Project: [mattpocock/skills](https://github.com/mattpocock/skills)
- Copyright: Copyright (c) 2026 Matt Pocock
- License: MIT
- Used as: the read-only "Skills For Real Engineers" collection bundled with Pi-Harness. Each Skill is installed into Pi only after an explicit user action.

The original license text is distributed with the collection at `builtin-skills/mattpocock/LICENSE` in packaged applications.

## Emil Kowalski Skills

- Project: [emilkowalski/skills](https://github.com/emilkowalski/skills)
- Copyright: Copyright (c) 2026 Emil Kowalski
- License: MIT
- Used as: bundled Skill content, installed into Pi only after an explicit user action.

The original license text is distributed with the collection at `builtin-skills/emilkowalski/LICENSE` in packaged applications.

## Agent Aura

- Project: [wangmiaozero/agent-aura](https://github.com/wangmiaozero/agent-aura)
- Copyright: Copyright (c) 2026 wangmiao
- License: MIT
- Used as: WebGL2 animated glow effect for active Agent states.
- Attribution: Agent Aura's Glow engine is adapted from
  [gaomeng1900/ai-motion](https://github.com/gaomeng1900/ai-motion),
  Copyright (c) 2025 Simon <gaomeng1900@gmail.com>.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Claude Code History Viewer

- Project: [jhlee0409/claude-code-history-viewer](https://github.com/jhlee0409/claude-code-history-viewer)
- Version: 1.31.0; commit `acdfaea9b05f3c4393086494a9e8e00716ad438a`.
- Used as: the reference and adaptation source for local conversation format parsing and discovery algorithms.
- License: MIT. No Tauri or React application is embedded.

MIT License

Copyright (c) 2025 JaeHyeok Lee

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## SnowTale

- Project: [zeyu-snowtale/SnowTale](https://github.com/zeyu-snowtale/SnowTale), commit `55524ebb2b6dee7c82551109753477957b56e139`; itself inspired by [yike-shi/WINTER_IS_COMING](https://github.com/yike-shi/WINTER_IS_COMING).
- Used as: the reference and adaptation source for the Christmas skin snow scene (snowfall, snow accumulation, snowballs and snowmen, shaking snow off, Santa's sleigh and gifts, string lights, growing trees, and snowplows). The macOS application and its music files are not embedded.
- License: MIT.

MIT License

Copyright (c) 2026 Shi Yike
Copyright (c) 2026 SnowTale Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Pi and Node.js distributions

- Pi Coding Agent 1.3.0: [earendil-works/pi](https://github.com/earendil-works/pi), MIT, Copyright (c) 2025 Mario Zechner. The complete license is retained with the distributed Pi files.
- Node.js 24.22.0 (npm and npx 11.19.1): [nodejs/node](https://github.com/nodejs/node), Node.js license and its bundled third-party notices. The complete upstream LICENSE, including npm and other bundled components, is retained with the distributed Node.js files.
- ZIP extraction uses [unzipper](https://github.com/ZJONSSON/node-unzipper) under MIT; the dependency license is retained in packaged applications.

## BigFish startup sequence

- Project: [6shenhonghong9/dsh-startup-screen](https://github.com/6shenhonghong9/dsh-startup-screen)
- Version: 1.3.0
- Copyright: Copyright (c) 2026 沈宏宏
- License: MIT. The full license text follows.
- Used as: the boot sequence shown when the 大肥鱼 desktop pet is turned on, and when a rope portrait other than Phoebe is selected.
- The Claude, Gemini, GPT, GLM, Grok, Kimi, and Qwen marks on that sequence are the monochrome icons from [lobehub/lobe-icons](https://github.com/lobehub/lobe-icons) (MIT, Copyright (c) 2023 lobehub). DeepSeek and DeepSeek Pro keep the whale from this sequence.
- This community integration is not an official DeepSeek product.

MIT License

Copyright (c) 2026 沈宏宏

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Video skin boot

- Project: [Something11235/dsh-video-skin](https://github.com/Something11235/dsh-video-skin)
- Version: 0.1.6
- Copyright: Copyright (c) 2026 Something11235
- License: MIT
- Used as: the video boot that follows, or randomly replaces, the current startup on the DeepSeek and DeepSeek Pro themes, and the looping chat background behind those two themes.

## Whale girl scan boot

- Project: [NativeDog1/dsh-boot-animation](https://github.com/NativeDog1/dsh-boot-animation), packaged by [LeeRolling/dsh-boot-suite](https://github.com/LeeRolling/dsh-boot-suite) template `whale-girl-scan` 1.0.3
- License: BSD-3-Clause, as declared by the upstream clip library. The original animation author is not named upstream.
- Used as: one of the two mutually exclusive boot videos on the DeepSeek and DeepSeek Pro themes. It either follows the current startup or plays alone.

## DeepSeek work-mode wallpaper

- Project: [LeeRolling/dsh-boot-suite](https://github.com/LeeRolling/dsh-boot-suite)
- Version: 2.16.11
- Copyright: Copyright (c) 2026 沈宏宏
- License: MIT
- Used as: the DeepSeek Work Mode theme background (`lib/assets/default-background.jpg`).

## Wallpaper Engine theme

- Project: [elysia395/dsh-wallpaper-engine](https://github.com/elysia395/dsh-wallpaper-engine)
- Version: 1.4.0
- Copyright: Copyright (c) 2026 elysia395
- License: MIT. The full license text follows.
- Used as: ten rope-portrait themes (DeepSeek Pro, Phoebe, Claude, DeepSeek, Gemini, GPT, GLM, Grok, Kimi, and Qwen). The drifting light background is adapted from the bundled default wallpaper, without its clock or title, so it sits behind this app’s existing layout. Each theme uses one factory rope portrait.
- This community integration is not an official DeepSeek product.

MIT License

Copyright (c) 2026 elysia395

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## BigFish desktop companion

- Projects: [QCYTSN/dsh-dafeiyu](https://github.com/QCYTSN/dsh-dafeiyu), [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet), and [gosomea/dsh-bigfish](https://github.com/gosomea/dsh-bigfish).
- Used as: desktop pet animation resources and motion references.
- The upstream MIT license texts and asset notices are retained with the bundled pet pack. Code licenses do not grant rights to underlying third-party character artwork or trademarks.
- This community integration is not an official DeepSeek product.

### Additional character animations

- Source collection: [MerZlin/dsh-pet-indesktop](https://github.com/MerZlin/dsh-pet-indesktop), with animation sources credited to [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet).
- Character OC “溟月”: 上善无形. The source collection's asset notice restricts these additional animations to personal, non-commercial use with attribution and source retained; it describes the terms as CC BY-NC-SA-like. Its MIT code license does not replace those asset-specific terms.
- The original asset notice and project license are retained in the pet pack as `dsh-pet-indesktop-NOTICE.txt` and `dsh-pet-indesktop-LICENSE.txt`.

## Our Free Model

- Source: https://github.com/Ebony-Vinyl/dsh-our-free-model
- Commit: edfdaf2cb64bb39c7c682b90c96ef9e3fef3be15
- Used as: the anonymous Kilo request path. The Kilo sections of upstream `src/kilo.js`, `src/http.js`, `src/catalog.js`, and `src/effort.js` were adapted under `src/main/services/free-models/ofm/`.
- Copyright (c) 2026 Ebony-Vinyl. MIT License.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## warcraftcn

The forged dark theme adapts focus styling and scalable frame rules from [warcraftcn-ui](https://github.com/TheOrcDev/warcraftcn-ui/tree/67dfa8e30442ae042b3d63030c17cb00590542ff/components/ui/warcraftcn). Its third-party game artwork and fonts are excluded.

MIT License

Copyright (c) 2025 warcraftcn

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## EasyUI

The usage receipt printer adapts the [Payment Receipt Printer](https://github.com/Surajmaurya1/easyui/blob/4a416bf32ea7f128736d3d7190bb198d74da2988/src/components/ui/PaymentReceiptPrinter.tsx) from EasyUI.

MIT License

Copyright (c) 2026 Suraj Maurya

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
