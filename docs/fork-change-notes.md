# Fork 变更总说明（相对上游 `wangmiaozero/pi-harness`）

用于与上游作者沟通本 fork 的完整改动范围。

- **Fork**: `origin` = `HarryG83/pi-harness`
- **上游**: `upstream` = `wangmiaozero/pi-harness`
- **基线**: `upstream/main` @ `2d3b411d`（本 fork 已包含 `2d3b411d` 全部历史，可 fast-forward 式审阅）
- **HEAD**: `4470458f`
- **领先量**: 11 个功能/修复提交 + 3 个 `Merge remote-tracking branch 'upstream/main'`
- **总差异**: **190 files changed, 22262 insertions(+), 1474 deletions(-)**
- **测试投入**: 新增 29 个单测文件（+5375 行测试），新增 7 个 E2E spec；非测试源码 +14852 行
- **提交作者**: 全部为 `wangmiao <tuziling84@gmail.com>`

---

## 0. 一句话定位

上游是一个 **Pi Coding Agent 的桌面控制台**。本 fork 在不替换 Pi Runtime、不破坏 Pi 的 Session / JSONL / Skills / Provider / Model 兼容性的前提下，补了三块上游尚未覆盖的能力：

1. **内容生产工作区**（媒体 / 视频 / 提示词工作室）—— 当前最大的一块。
2. **对话输入体验**（`@` 引用、斜杠技能、会话搜索、侧栏折叠）。
3. **桌面常驻能力**（托盘、系统通知、退出可靠性）与一批媒体正确性修复。

---

## 1. 提交清单（按时间顺序）

| # | SHA | 类型 | 标题 | 规模 |
|---|---|---|---|---|
| 1 | `044d5596` | feat | browse project files without a conversation | 20 files, +241/−71 |
| 2 | `324792a0` | feat | **add media, video and prompt studios** | 111 files, +12950/−786 |
| 3 | `ae5c8654` | feat | edit model capabilities in bulk and keep media folders separate | 61 files |
| 4 | `1de356a2` | chore | pin Node 24.22.1 and widen the pnpm virtual store paths | 2 files, +4 |
| 5 | `6a00c90c` | fix | keep a deleted media session's files out of other sessions | 6 files, +56/−13 |
| 6 | `e8bbfff0` | fix | save generated images with the type their bytes name | 7 files, +193/−32 |
| 7 | `cc4fe8ba` | fix | drop the duplicate reference shortcut on generated images | 4 files, +7/−27 |
| 8 | `95238b87` | feat | point the agent at files and earlier chats with @ | 23 files, +1197/−386 |
| 9 | `a16cef62` | feat | verified prompt specs and steadier chat prompts | 45 files, +3042/−416 |
| 10 | `39222039` | feat | search sessions and collapse project chats from the sidebar | 14 files, +462/−25 |
| 11 | `4470458f` | feat | keep video references between turns and notify when tasks finish | 43 files, +2770/−64 |

3 个 merge 提交（`862a6438`、`a19ceccc`、`71368782`）只用于同步上游，不含自有改动。

---

## 2. 主题一：媒体 / 视频 / 提示词工作区（提交 2、3、5、6、7、11）

这是本 fork 的主体，约占总 diff 的 70%。

### 2.1 导航与信息架构

- 新增一级导航项 `media`（`src/shared/constants/navigation.ts`），替换原先的 `images` 入口。为保证**已保存的用户导航顺序不丢失**，加了 `LEGACY_NAV_ITEM_IDS = { images: 'media' }` 与 `normalizeNavItemId()`，旧配置里的 `images` 会被自动归一到 `media`，而不是被丢弃。
- `MediaView.vue` 作为容器，内部切换图片 / 视频 / 提示词三个工作室，路由见 `src/renderer/src/router/index.ts`。
- `MediaSidebar.vue`（645 行）是媒体侧的会话列表，与 Home 的 workspace 侧栏**逻辑独立**。

### 2.2 视频工作室

按复杂度排序，这块是整个 fork 最重的部分。

**协议层** `src/main/services/video/video-protocols.ts`（706 行 → 提交 3 后约 1100 行）
- 支持 **12 种上游异步任务 API 家族**：`openai-videos`、`dashscope`、`volcengine`、`google`、`minimax`、`vidu`、`runway`、`luma`、`zhipu`、`siliconflow`、`stability`、`custom-json`。
- 核心设计：**protocol 就是请求形状**，没有第二层「请求格式」配置。协议解析顺序为：模型显式 `media.protocol` → 按 `provider.baseUrl` 推断 → 回退 `openai-videos`。
- 每个协议自己处理创建 / 状态查询 / 认证 / 图生视频的图片传递方式（有的走 multipart、有的走 `input.media[]`、有的走 `instances[].image`、有的走 `keyframes.frame0`）。
- 有完整文档 **`docs/VIDEO-API.md`（356 行）**，逐协议列出端点、请求体 JSON、认证头、状态归一化 —— 这块上游完全没有对应文档。

**服务层** `src/main/services/video/video-service.ts`（833 行）
- 异步任务生命周期：创建 → 轮询 → 下载 → 落盘；**创建请求绝不重试**（会重复计费），只对查询重试。
- 状态归一化：把 12 种上游的 `succeeded / SUCCESS / state: done / status: 3` 等映射到统一状态。
- 付费去重、任务恢复（重启后继续轮询已付费但未完成的任务）。

**持久化** `video-task-store.ts`（215 行）
- **刻意只存「重启后继续轮询和下载」所需的字段**，不存 prompt、不存图片字节。

**参数校验** `src/main/services/video/video-parameters.ts`
- 每个模型声明自己支持的参数（分辨率 / 时长 / 比例 / 音频等），不支持的参数显式报错而不是静默丢弃。

**Renderer** `VideoStudioView.vue`（711 行）+ `features/video-studio/*`
- 对话式轮次界面；显式操作回落到媒体会话。

**提交 11 的续轮能力**
- Renderer 侧 IndexedDB 存 prompt / mode / sessionId / `hasReferenceImage` 标记。
- Main 侧 `VideoTurnCache` 存参考图缩略图文件 + `index.json`，路径 `<userData>/video-turn-images`。
- `pi-media://turn/<operationId>` 只读协议回读；**索引是唯一可信文件名来源，请求只能给 operation id，不能给路径**。
- 限制：≤1MB、仅 png/jpeg/webp、最多 200 条 LRU；索引临时文件 + rename 原子替换；索引损坏只丢缩略图。

### 2.3 图片（媒体输出）

- `ImageOutputService` + `MediaProjectService`：生成图落的目录与聊天导入的 projects **分离**（提交 3 明确拆开，见 2.5）。
- `MediaSidebar` 的会话与 `media-sessions/store.ts` 独立持久化。
- **提交 6 修复**：新增 `image-mime.ts`（74 行 + 55 行测试），按**字节魔数**判定 MIME 而不是信任响应头 / 声称的类型，避免把 JPEG 存成 `.png`；同时清理了 `provider-service.ts` 里重复的 MIME 推断逻辑（−27 行）。
- **提交 7 修复**：图片库卡片上「设为参考图」的按钮与参考图槽位功能重复，删掉按钮及对应 i18n（−27 行）。
- **提交 5 修复**：删除一个媒体会话时，其文件曾残留在其他会话的列表里；修复点落在 `media-sessions/store.ts` + 两个工作室的 store。

### 2.4 提示词工作室

- `PromptStudioService`（295 行）：一次请求 = 一次付费 chat completion。
- `src/shared/prompt-studio/specs.ts`（提交 2 的 309 行 → 提交 9 扩到 726 行）：结构化的「提示词规格」，按类别组织规则。
- 提交 9 的关键设计变更：**每条规则标注来源（sourced），未被验证的事实不进入最终 prompt**；新增 `shared/prompt-studio/final-output.ts` 让工作室和媒体侧栏用同一套最终 prompt 组装逻辑，消除两处漂移。
- 生成历史可一键清空。

### 2.5 模型管理（提交 3）

- 模型页支持**多选批量修改能力**：vision / tools / reasoning / streaming / image / video 一次应用；新增 `models:set-capabilities` IPC。
- 每个模型可选视频协议，请求随协议形状变化。
- 媒体页保持自己的项目文件夹，不继承 Home 导入的 projects。
- **`src/main/pi/adapter.ts` 只做加法**（+12/−1）：把 `image`、`video.t2v/i2v`、`media` 元数据从 Pi 侧透传到 domain 模型。视频路由只存在于 Pi-Harness 元数据，**不写入 Pi 的 `models.json`**，因此 Pi 的 agent loop 不可能被指向视频端点 —— 这是刻意维持的兼容边界。

---

## 3. 主题二：对话输入体验（提交 8、9、10）

### 3.1 `@` 引用（提交 8，+1197/−386）

`composer-references.ts`（231 行 + 191 行测试）：

- 在输入框输入 `@`：逐层浏览 workspace 文件树，可展开目录，选中后插入路径。
- **历史会话也出现在同一列表里**，以 chip 形式插入：prompt 中会带上该会话的 session log，让 Agent 自己读那份对话。字段定义在 `src/shared/workspace/chat-reference.ts`。
- 技能从 `@` 菜单移到 `/` 斜杠菜单，`/skill:name` 和 `/name` 两种写法都能命中（`skill-invocation.ts` 因此从 85 行瘦到更小，逻辑集中到 `composer-commands.ts`）。

### 3.2 输入框稳定性（提交 9）

- 回复过程中如果读到一个过期的会话快照，输入框会用最新 prompt 覆盖而不是被旧快照冲掉。
- `composer-newline.spec.ts`（69 行 E2E）覆盖换行行为。

### 3.3 侧栏（提交 10，+462/−25）

- 会话搜索框。
- 单个开关折叠 / 展开**所有**项目会话。
- 请求新会话时立即清空上一份 transcript，避免切换 workspace 期间旧内容残留。

### 3.4 文件面板（提交 1）

- 未选会话时，文件面板直接列出当前打开的 workspace（此前必须有会话）。
- 悬停 / 聚焦文件或文件夹即可复制其绝对路径。

---

## 4. 主题三：桌面常驻（提交 11）

### 4.1 关闭窗口 = 隐藏到托盘

- `close-to-tray.ts`：`close` 事件若非真正退出则 `preventDefault()` + `hide()`，Agent 继续在 Main 进程运行。
- `app-tray.ts`：托盘菜单中英文、平台像素尺寸（darwin 18 / win32 16 / linux 22）、双击打开窗口、非 macOS 单击延迟 180ms 弹菜单（双击会取消这次菜单）。无 status-notifier host 的桌面不会导致启动失败。

### 4.2 任务完成通知

- `task-notifier.ts`：在 Main 进程创建原生 `Notification`，**窗口藏在托盘时依然到达**；点击回到窗口。
- 监听 `run.completed` / `run.failed` / `run.aborted` / `runtime.error`。
  - `aborted` 不通知（用户主动中止）。
  - `runtime.error` 要通知：存在 session 在 run 结算前挂掉、没有任何 verdict 事件的路径。
  - 一次失败的 turn 会同时产生 `run.failed` 和同消息的 `runtime.error`，10 秒同消息窗口去重。
- prompt 与错误文本**都过 `redactSecretText()`**，压单行，截断 120 / 200 字符。

### 4.3 Windows 身份

- `app.setAppUserModelId(APP_ID)`（与 `electron-builder.yml` 的 `appId` 一致）。
- `windows-toast.ts`：写 `HKCU\Software\Classes\AppUserModelId\<AUMID>` 的 `DisplayName` / `IconUri`。参数以**数组**传给 `execFile`，不拼 shell 字符串。
- `window-icon.ts`：由 1024px PNG 现场生成多尺寸 `.ico`（16/24/32/48/64/128/256），因为 Windows shell 对 PNG 的自行缩放有时会回退成运行时的图标。缓存写在 `<userData>/window-icons/`，不写安装目录。

### 4.4 退出可靠性

- `settleWithinLimit(promises, 5000)`：一个 provider 请求挂起的 session 可以永不 settle，原来 `before-quit` 里无条件 `await Promise.allSettled(startLocks)` 会让应用永久退不掉。
- `QUIT_CLEANUP_TIMEOUT_MS = 8000` 看门狗：清理超时记录并 `app.exit(0)`。
- `will-quit` 销毁残留主窗口 —— 卡在原生代码里的 renderer 可能存活并继续持有 userData 锁，导致下次启动失败。

### 4.5 语音设置可「重新配置」

- `boundary()`：把 keyring / 安全存储 / 设置文件 / session store 的底层异常重新抛成带用户指引的 `ConfigError`。
- 新增 `reset()`：清空**所有**历史 credential slot（`slot`、`slot-gemini`、`slot-doubao`）再写回默认，避免遗留旧 key 在下次切换 adapter 时被错误附着。
- UI 两段式确认按钮「重新配置语音 / Reconfigure voice」。

---

## 5. 对上游既有行为的改动（需要重点 review）

这些不是纯新增，会改变上游现有行为，是审阅的重点：

| 位置 | 改动 | 理由 |
|---|---|---|
| `src/main/index.ts` | 关闭窗口不再退出应用 | 长任务需要窗口隐藏后继续；真退出走托盘菜单 / 应用菜单，`isQuitting` 放行 |
| `src/main/index.ts` | `before-quit` 增加 8s 看门狗、`will-quit` 销毁窗口 | 上游存在退不掉 / userData 锁泄漏的路径 |
| `src/main/agent/agent-runtime-service.ts` | `await Promise.allSettled(startLocks)` → `settleWithinLimit(..., 5000)` | 同上；只是给等待加了上界，正常路径不变 |
| `resources/desktop-extension/tool-selection.mjs` | `mcp__*` 前缀的工具直接判为 `mcp` 来源 | MCP 扩展包提供的 server 保留自己的 source path，名字是更稳定的信号 |
| `src/main/services/video/video-parameters.ts` | 不支持的模型上 `generateAudio === false` 不再报错 | 省略参数本来就等于要静音；否则「总是发送开关」的 composer 会误报 |
| `renderer` 视频 store / view | `generateAudio` 布尔值原样透传（原来 `true` 才发送） | 旧逻辑等于「用户关掉音频 = 什么都不发」，provider 用自己的默认值（通常有声音） |
| `src/shared/constants/navigation.ts` | `images` → `media`，含旧 id 归一化 | 导航项重命名要兼容已保存的顺序 |
| `src/main/pi/adapter.ts` | 透传 `image` / `video` / `media` 能力元数据 | 纯加法；视频路由不进 Pi 的 `models.json` |
| `package.json` / `.npmrc` | 加 `volta.node = 24.22.1`、`virtual-store-dir-max-length=100` | Node 版本锁定 + Windows 长路径下 pnpm 虚拟目录超出限制 |
| `CHANGELOG.md` | 新增 `#### Files` 段落 | 用户可见变更 |

### 有意保持不动的边界

- **唯一 Agent Runtime**：没有引入第二套 Runtime 或 Agent Loop。所有 Agent 交互仍走 Pi SDK。
- **Pi 配置兼容**：读写 Pi 配置时保留不认识的字段；视频/媒体路由只存在于 Pi-Harness 自己的元数据里。
- **Electron 安全边界**：`contextIsolation: true`、`nodeIntegration: false` 未改；Renderer 不直接使用 Node / fs / 子进程 / Pi SDK。
- **新增 IPC 全走既有管线**：`channels.ts` + `api-types.ts` + preload + Main handler 运行时校验（zod `.strict()`）+ 正负向测试。新增 channel 清单见附录 B。
- **CSP 只加了必要项**：`img-src` / `media-src` 加 `pi-market:` 与 `pi-media:`，没有放宽 `script-src`。

---

## 6. 测试覆盖

**新增单测文件 29 个，+5375 行。** 主要覆盖：

- 视频协议族（`video-protocols` / `video-service` / `video-parameters` / `video-task-store` / `video-turn-cache`）
- 媒体输出与项目隔离（`image-output-service` / `media-project-service` / `image-mime`）
- 提示词规格与最终输出（`prompt-studio-service` / `final-output` / `specs`）
- 输入框引用与命令（`composer-references` / `composer-commands` / `skill-invocation`）
- 桌面常驻（`task-notifier` / `windows-toast` / `app-tray` / `close-to-tray` / `window-icon` / `app-icon`）
- 退出与错误处理（`agent-runtime-service` / `voice-settings-errors`）

**新增 E2E spec 7 个**（Playwright + Electron）：`chat-session-switch`、`composer-newline`、`media-output`、`media-prompt`、`media-video`、`system-tray`、`task-notification`；另有约 20 个既有 spec 因行为变更同步更新断言。

测试全部使用隔离目录和 mock，不发真实模型请求、不使用真实凭证。

**E2E 交互验收方式**：按本仓库约定，交互流程用正常点击和操作结果验收，不用 sleep / retry / 调超时；通知和托盘相关的用例通过主进程事件（`__taskNotificationInstances?.[0]?.emit('click')`）等待真实完成信号。

---

## 7. 建议的 review 策略

考虑到总 diff 有两万两千行，逐个文件看完不现实。建议按能独立判断的粒度切：

### 第一批 —— 行为变更与安全边界（约 1 小时）
1. `src/main/window/close-to-tray.ts` + `app-tray.ts` —— 关闭行为的变更最小、最容易判断。
2. `src/main/notifications/task-notifier.ts` —— 事件去重与脱敏。
3. `src/main/services/video/video-turn-cache.ts` + `src/main/media/protocol.ts` —— 「索引即唯一路径来源」这条安全边界。
4. `src/main/index.ts` —— 生命周期接线（托盘、通知、退出看门狗、AUMID）。
5. `src/main/agent/agent-runtime-service.ts` 的 `settleWithinLimit` —— 只加等待上界。

### 第二批 —— 媒体工作区（可分多次）
6. `docs/VIDEO-API.md` —— 读文档代替读 706 行 `video-protocols.ts`，能最快判断协议设计是否可接受。
7. `src/shared/video/types.ts` + `src/shared/schemas/video.ts` —— 类型契约。
8. `src/main/services/video/video-service.ts` —— 付费去重与任务恢复。
9. `src/main/services/media/media-project-service.ts` —— 媒体项目与 Home projects 的隔离。

### 第三批 —— 对话体验
10. `src/renderer/src/components/chat/composer-references.ts` —— `@` 引用的数据来源与边界。
11. `src/shared/prompt-studio/specs.ts` + `final-output.ts` —— 「未验证事实不进 prompt」的规则来源标注。
12. `WorkspaceSidebar.vue` 的搜索与折叠。

### 拆分建议
如果上游希望分 PR 合入，天然可以切成 4 组：
- **A. 媒体/视频/提示词工作区**（提交 2、3，可再拆成 image / video / prompt 三块）
- **B. 媒体正确性修复**（提交 5、6、7，各自独立、体量小）
- **C. 对话输入体验**（提交 1、8、9、10）
- **D. 桌面常驻**（提交 11，涉及关闭行为变更，建议单独 PR 以利讨论）

---

## 8. 验证状态（如实声明）

按本仓库 `AGENTS.md` 的约定分级验证：

- **类型检查 / Lint / 单测 / 编译**：各提交在推送前按改动等级执行过 `pnpm typecheck`、`pnpm lint`、相关单测、`pnpm compile`。
- **E2E**：涉及 Main / Preload / IPC / UI 流程的提交执行了受影响的 Electron E2E。
- **平台相关**：

| 能力 | 已验证平台 | 未验证 |
|---|---|---|
| 系统托盘 | 开发宿主 | Linux 无 status-notifier host 桌面、目标发行版 |
| Windows toast 身份注册 | win32 | — |
| 任务栏多尺寸 `.ico` | win32 | — |
| macOS dock 图标 / 托盘图标 | 逻辑与单测 | 实机 |
| 视频 12 种协议 | 构造的请求体 / 响应夹具 | **各真实 provider 的端到端调用**（避免真实付费请求） |

> 上表是据实声明。若上游评委要求，可以在上游 CI 环境复跑全量检查。

---

## 9. 希望上游反馈的问题

1. **关闭窗口改隐藏是否可接受？** 这是唯一一处对既有交互语义的改动。如果不接受，可以退化为「仅在有运行中任务时隐藏，否则退出」。
2. **媒体/视频要不要进主线？** 它引入了 12 种第三方视频协议和大量 provider 特定逻辑，维护成本高。可以接受作为独立的可选模块 / 不在上游维护。
3. **`docs/VIDEO-API.md` 的语言**：目前是中文。如果上游更希望英文，我可以重写。
4. **提交粒度**：现在 11 个提交里有 3 个大 feat（#2 是 111 文件）。如果上游要 PR，我可以按第 7 节拆成 4 组重新组织。
5. **`agent-runtime-service` 的 5 秒上界**：如果上游认为启动期本来就应该无限等待，这条可以撤掉，只保留 `index.ts` 的退出看门狗。

---

## 附录 A：完整提交信息

```
044d5596 feat: browse project files without a conversation
324792a0 feat: add media, video and prompt studios
ae5c8654 feat: edit model capabilities in bulk and keep media folders separate
1de356a2 chore: pin Node 24.22.1 and widen the pnpm virtual store paths
6a00c90c fix: keep a deleted media session's files out of other sessions
e8bbfff0 fix: save generated images with the type their bytes name
cc4fe8ba fix: drop the duplicate reference shortcut on generated images
95238b87 feat: point the agent at files and earlier chats with @
a16cef62 feat: verified prompt specs and steadier chat prompts
39222039 feat: search sessions and collapse project chats from the sidebar
4470458f feat: keep video references between turns and notify when tasks finish
```

## 附录 B：新增 IPC channel 清单

```
models:set-capabilities
media:save-image
media:list-projects
media:add-project
media:remove-project
video:generate
video:query
video:list
video:cancel
video:save-turn-image
prompt-studio:generate
prompt-studio:adjust
voice:settings:reset
```

全部同时更新了 `src/shared/ipc/channels.ts`、`src/shared/ipc/api-types.ts`、`src/preload/index.ts`、Main handler 运行时校验，并配了正负向测试。

## 附录 C：新增文件分布

```
src/main/services/video/        9
src/main/ipc/                   7
e2e/                            7
src/main/services/media/        6
src/shared/schemas/             5
src/renderer/src/i18n/          5
src/main/window/                5
src/shared/prompt-studio/       4
src/renderer/src/views/         4
src/renderer/src/features/video-studio/  4
src/main/notifications/         4
src/shared/video/               3
src/renderer/src/features/prompt-studio/ 3
...
```
