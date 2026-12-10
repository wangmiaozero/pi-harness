# Change notes: `feat: keep video references between turns and notify when tasks finish`

- **Commit**: `4470458f61cfa8a2cfd2ed2d7fdadcdaeaf15948`
- **Author**: wangmiao `<tuziling84@gmail.com>`
- **Date**: 2026-12-09 14:06:29 +0800
- **Base**: `upstream/main` (`2d3b411d`), 领先 upstream 的 14 个提交中的最新一个
- **规模**: 43 files changed, 2770 insertions(+), 64 deletions(-)
- **Fork**: `origin` = HarryG83/pi-harness，`upstream` = wangmiaozero/pi-harness

提交信息：

```
feat: keep video references between turns and notify when tasks finish

Generate follow-up videos from the previous turn's image, and close the
window to the tray with a notification when a long task completes.
```

---

## 摘要

这个提交做三件事，都是「离开窗口之后应用还能继续工作」这一条主线：

1. **视频轮次可续** — 视频工作室刷新/重启后，能还原「用户当时问了什么 + 用了哪张参考图」，从而基于上一轮结果继续生成。
2. **任务完成通知与托盘** — 关闭窗口不再退出应用；长任务结束/失败时弹出原生系统通知，点击通知回到窗口。
3. **一系列让离开/退出真正可用的可靠性修复** — 退出不再卡死、Windows 任务栏与 toast 属于 Pi-Harness 自己的身份、语音设置可以「重新配置」、`generateAudio=false` 能正确传到 provider。

所有新增逻辑都在 Main 进程或遵守现有 preload/IPC 边界，没有引入第二套 Agent Runtime，也没有改动 Pi 的 Session / JSONL / Skills / Provider 兼容性。

---

## 1. 视频轮次跨轮保留（turn cache）

### 问题

`VideoTaskStore` 只保存「重启后还需要继续轮询和下载付费任务」所需的信息，因此**有意不保存 prompt，也不保存图片字节**。结果是重新打开页面时只能重建助手侧的结果（视频任务），用户侧的提问和参考图丢失，i2v（图生视频）的后续轮次无法发起。

### 方案：两端各存一半

| 位置 | 存什么 | 文件 |
| --- | --- | --- |
| Renderer（IndexedDB） | prompt、mode、sessionId、`hasReferenceImage` 标记 | `src/renderer/src/features/video-studio/turn-store.ts` |
| Main（userData） | 参考图缩略图的**文件** + `index.json` 索引 | `src/main/services/video/video-turn-cache.ts` |

关键点是**图片字节不进 renderer 的存储**，也不进 task record：
renderer 先把附件等比缩到最长边 192px 的 JPEG(0.75)，通过 IPC 交给 Main 落盘，自己只记一个布尔标记。

### `VideoTurnCache`（Main）

- 目录：`<userData>/video-turn-images`，`index.json` + 每个 operation 一个文件；`mkdir 0o700`、写文件 `0o600`。
- **索引是唯一可信的文件名来源**：请求只能给 `operationId`（严格 UUID 正则校验），不能给路径，因此该缓存无法被用来读取或覆盖别的文件。
- 限制：单图 ≤ 1MB，仅允许 `image/png`、`image/jpeg`、`image/webp`；默认最多保留 200 条，超出按 `createdAt` 淘汰最旧的（只丢缩略图，不影响视频本身）。
- 写入串行化（`serialize`）避免两次保存交错；`lastCreatedAt` 严格递增，避免时钟相同导致「最新优先」不稳定。
- `index.json` 用临时文件 + `rename` 原子替换；解析失败时按空索引处理 —— **索引损坏只损失缩略图，绝不影响视频**。
- `get()` 遇到文件不存在按「没有图片」返回，不抛错。

### `pi-media://` 协议扩展

`src/main/media/protocol.ts` 增加第二个 host：

- `pi-media://video/<operationId>` — 原有行为，Range 请求、可拖动进度。
- `pi-media://turn/<operationId>` — 新增，只读返回缓存图片，`Cache-Control: no-store`。
- 两个 host 共用同一套 operation-id 校验；`parseMediaUrl` 的返回类型从 `string | null` 改为 `{ host, operationId } | null`，调用点相应调整。
- CSP（`src/renderer/index.html`）在 `img-src` 中加入 `pi-media:`，图片才能通过自定义协议显示。

### IPC 与校验

新增 `IPC_INVOKE.videoSaveTurnImage`（`video:save-turn-image`）：

- `src/shared/ipc/channels.ts` — 新增 channel。
- `src/shared/ipc/api-types.ts` — `video.saveTurnImage({ operationId, mimeType, base64 })`。
- `src/shared/schemas/video.ts` — 新增 `videoTurnImageSchema`（`.strict()`，`mimeType` 枚举，`base64` 上限 1_400_000）。
- `src/main/ipc/register-video-requests.ts` — `safeParse` 失败抛 `ValidationError`，`turnImages` 缺失时也明确报错，不静默通过。
- 服务注入：`Services.videoTurnImages`，`src/main/index.ts` 构造并在 `registerIpc` 中传入；初始化失败只 warn，不影响启动。

### Renderer 侧

`turn-store.ts`
- IndexedDB `pi-harness-video-turns` / store `turns`，keyPath `operationId`。
- `thumbnailOf()` 任何失败都返回 `undefined`（浏览器拒绝解码、canvas 不可用），**缩略图失败不阻断视频生成**。
- `writeVideoTurn()` 先写图片再写索引记录。

`store.ts`
- 生成成功后 `await writeVideoTurn(...)` —— 等待写入完成，避免「结果刚出来就刷新」丢失用户侧数据。
- 新增 `attachSavedTurns()`：`loadTasks()` 拉回任务列表后，把 IndexedDB 里的 prompt 与 `pi-media://turn/<id>` 图片 URL 合并回 timeline entry（只补空缺，不覆盖已有值）。
- 顺带修了一个语义 bug（见下节第 5 条）。

---

## 2. 任务完成通知 + 关闭到托盘

### 关闭窗口 = 隐藏

`src/main/window/close-to-tray.ts`：`installCloseToTray(window, { isQuitting })`
- `close` 事件里若非真正退出，`preventDefault()` + `hide()`。Agent 继续在 Main 进程运行。
- 真正的退出（托盘菜单 / 应用菜单 / 系统关机）通过 `isQuitting()` 放行，不会被拦。

### 系统托盘

`src/main/window/app-tray.ts` — `AppTrayController`
- 图标按平台像素尺寸缩放：`darwin 18 / win32 16 / linux 22`，**不会**把 1024px 应用图标直接塞进托盘。
- 菜单由纯函数 `buildTrayMenuTemplate()` 生成（可单测、无需运行 Electron），中英文按现有 `isChineseLocale(resolveAppLocale(...))` 判定：打开 Pi-Harness / 关闭 Pi-Harness。
- 双击直接打开窗口；非 macOS 上单击延迟 `TRAY_MENU_DELAY_MS = 180ms` 再弹菜单，双击会取消这次菜单（否则双击会同时弹出菜单）。
- 图标加载失败只 warn；`new Tray()` 抛错也不会让启动失败（无 status-notifier host 的桌面）。
- 应用图标/语言改变时通过 `updateIcon()` / `updateLanguage()` 热更新。

### 通知

`src/main/notifications/task-notifier.ts`
- 在 Main 进程创建原生 `Notification`，所以**窗口藏在托盘里时依然会到达**；点击通知走 `reveal()` 回到窗口。
- 监听 `HarnessEvent`：
  - `prompt.started` 记住本轮 prompt（`run.started` 由 prompt 派生，两者顺序不固定，所以先抓 prompt）。
  - `run.started` 建立 runId → prompt 映射，最多跟踪 64 个 run，超出丢最旧的。
  - `run.completed` → 「任务完成 / Task completed」。
  - `run.failed` → 「会话报错 / Session error」，带失败原因。
  - `run.aborted` → 只清理，不打扰用户（用户主动中止）。
  - `runtime.error` → 会话在 run 结算前就死掉时，这是用户能拿到的唯一信号，同样通知。
- **去重**：一次失败的 turn 会同时产生 `run.failed` 和携带相同消息的 `runtime.error`，10 秒内同一消息只通知一次。
- **脱敏**：prompt 与错误文本都过 `redactSecretText()`，压成单行，分别截断到 120 / 200 字符。
- `liveNotifications` 这个 Set 持有引用直到通知被关闭/点击/失败，否则可能被 GC 提前回收导致通知消失。
- 不支持通知的系统只 warn，结果仍留在应用内。
- 保留 `showTaskCompletionNotification` / `TaskCompletionContent` 等兼容别名。

### Windows toast identity

`src/main/notifications/windows-toast.ts`
- Windows 只对能解析出名称和图标（或已注册 AUMID）的应用弹标准 toast；仅 `setAppUserModelId()` 不够。
- 通过 `reg add` 写 `HKCU\Software\Classes\AppUserModelId\<AUMID>` 的 `DisplayName` / `IconUri`，等价于安装器快捷方式会写入的身份。
- **参数以数组传给 `execFile`，不拼 shell 字符串**；`registrationArgs()` 是纯函数，可单测。
- 每次应用图标变更时重新注册（同一图标不重复执行）。

同时：
- `src/main/index.ts` 新增 `app.setAppUserModelId(APP_ID)`（仅 win32），与 `electron-builder.yml` 的 `appId` 一致。

### Windows 任务栏图标用 `.ico`

`src/main/window/window-icon.ts`（新增）
- 由选中的 1024px PNG 现场生成多尺寸 `.ico`（16/24/32/48/64/128/256，PNG payload），单图上限 256（ICO 目录项是单字节，256 存为 0）。
- `buildIco()` 是纯函数可单测；`isIcoBuffer()` 用于拒绝空载荷。
- 缓存写到 `<userData>/window-icons/<id>.ico`，**不写安装目录**；源图更新（mtime 更新）才重建，`writtenWindowIcons` 做进程内缓存。

`src/main/window/app-icon.ts`
- 新增 `windowIconPath(settings)`：win32 返回生成的 `.ico`，失败回退 PNG 路径；其他平台直接返回源图。窗口创建和 `setIcon` 都改用它。
- macOS 仍走 `dock.setIcon(nativeImage)`；整体包了 try/catch，失败只 warn、不再中断调用方。
- 新增 `resetWindowIconCache()` 仅作测试入口。

---

## 3. 可靠性修复

### 3.1 退出不再被卡住（`src/main/agent/agent-runtime-service.ts`）

原来 `before-quit` 无条件 `await Promise.allSettled(startLocks)`。一个 provider 请求挂起的 session 可以永远不 settle，`before-quit` 就永久阻塞，应用退不掉。

- 新增 `START_DRAIN_TIMEOUT_MS = 5000` 与 `settleWithinLimit(promises, timeoutMs)`：超时后把仍未完成的项按 rejected 返回，调用方记录后继续。
- `timer.unref()`，定时器本身不会拖住进程。

### 3.2 退出兜底（`src/main/index.ts`）

- `QUIT_CLEANUP_TIMEOUT_MS = 8000` 看门狗：`before-quit` 清理超时则记录并 `app.exit(0)`，避免插件宿主/子进程把应用钉住。
- 清理完成清除看门狗，再 `app.quit()`。
- `quitting = true` 标记，让关闭动作在真退出时销毁窗口而非隐藏。
- 新增 `will-quit`：销毁残留主窗口。Chromium 通常会回收 utility/renderer 子进程，但卡在原生代码里的 renderer 可能存活并继续持有 userData 锁，导致下次启动失败。
- 新增 `revealMainWindow()`：窗口存在则激活，已被销毁则重新创建（托盘/通知点击共用）。
- `before-quit` 中依次 `unsubscribeTaskNotifier()`、`appTray.destroy()`、`screenMotion.stop()`、`stopAutomaticUpdates()` 等，保证监听器解绑。

### 3.3 语音设置可以「重新配置」（`src/main/agent-settings/voice-service.ts`）

- 底层 IO（keyring、安全存储、设置文件、session store）抛出的错误对用户没有可执行信息。新增 `boundary()`：把非 `ConfigError` 的异常重新抛成带指引的 `ConfigError`（读设置失败 / 保存失败 / 密钥不可用 / 选中的工作会话不可读）。
- 新增 `reset()`：清空**所有**历史 credential slot（`slot`、`slot-gemini`、`slot-doubao`）再写回默认设置。理由写在代码注释里：残留的旧 key 可能在用户下次切换 adapter 时被错误附着。
- `save()` 现在返回 `this.settings()`，与 `reset()` 一致。
- 调用中的语音通话期间禁止 reset（与 save 同样处理）。
- IPC：`voiceSettingsReset` → `handle(IPC_INVOKE.voiceSettingsReset, none, () => voice.reset())`；preload 与 `AgentSettingsAPI.voice.reset()` 同步更新。
- UI：`VoiceSettings.vue` 加「重新配置语音 / Reconfigure voice」按钮，危险色、两段式确认（再点一次「确认清除」），带说明文案；`i18n/live-voice.ts` 补齐中英文 `reset / resetConfirm / resetHint / resetDone`。

### 3.4 `generateAudio` 语义修正

两处旧代码用 `...(input.generateAudio ? { generateAudio: true } : {})`，等于**用户关掉音频时什么都不发**，provider 会用自己的默认值（通常是有声音）。现在布尔值原样透传：

- `src/renderer/src/features/video-studio/store.ts`
- `src/renderer/src/views/VideoStudioView.vue`（`generateAudio: studio.generateAudio`）
- `src/main/services/video/video-parameters.ts`：对「不支持音频」的模型，`generateAudio === false` 视为合法（省略参数本来就等于要静音），不再报 `generateAudio is disabled for this model`。

---

## 4. 测试

新增/更新，全部使用隔离目录和 mock，不发真实模型请求：

| 文件 | 覆盖 |
| --- | --- |
| `src/main/services/video/video-turn-cache.test.ts` | 保存/读取、索引是唯一路径来源、大小与类型限制、淘汰、原子写、损坏索引降级 |
| `src/main/notifications/task-notifier.test.ts` | 中英文文案、prompt/错误预览与脱敏、runId 映射与上限、失败去重、`run.aborted` 不通知、无 prompt 的 `runtime.error` |
| `src/main/notifications/windows-toast.test.ts` | 注册表 key/值、参数数组形状（无 shell 拼接） |
| `src/main/window/app-tray.test.ts` | 菜单模板与文案、图标尺寸、双击取消单击菜单、起停与图标/语言热更新 |
| `src/main/window/close-to-tray.test.ts` | 非退出时隐藏、退出时放行 |
| `src/main/window/window-icon.test.ts`（并入 `app-icon.test.ts`） | ICO 容器结构、多尺寸渲染、缓存与回退 |
| `src/main/agent-settings/voice-settings-errors.test.ts` | 各界面的错误文案、`reset()` 清全部 slot、通话中拒绝 reset |
| `src/main/agent/agent-runtime-service.test.ts` | `settleWithinLimit` 超时与正常路径 |
| `src/renderer/src/features/video-studio/store.test.ts` | 恢复轮次的 prompt/图片回填、`generateAudio` 透传 |
| `e2e/task-notification.spec.ts` | 任务完成通知 + 点击回到应用；会话失败通知 |
| `e2e/system-tray.spec.ts` | 关闭窗口只隐藏不退出 |
| `e2e/media-video.spec.ts` | 参考图落到 `<userData>/video-turn-images`、音频开关正确发送 |

---

## 5. 审查者可能关心的取舍

1. **为什么图片不存 IndexedDB 而存 Main 的文件？** Renderer 存储容易被清、被配额限制，而且字节一旦进了 renderer，回读就需要绕过 preload 边界。放 Main 后，`pi-media://turn/` 只接受 operation id，等于没有给 renderer 任何文件系统能力。
2. **为什么 `run.aborted` 不通知？** 中止是用户主动行为，通知只会变成噪音。
3. **为什么 `runtime.error` 也通知？** 存在「session 在 run 结算前挂掉」的路径，此时没有任何 verdict 事件，若不通知用户就完全感知不到失败。两份重复通知用 10 秒同消息窗口消掉。
4. **关闭窗口改行为会不会影响已有用户？** 关闭不再退出是行为变更。已按项目约定通过托盘菜单「关闭 Pi-Harness」和应用菜单提供真退出路径，`isQuitting` 保证真退出不被拦截。
5. **`reset()` 清三个 credential slot 是否过激？** 是刻意的：reset 的语义是「从这个已连不上的配置里彻底退出」，残留 key 反而会在切换 adapter 时被错误复用。
6. **多尺寸 `.ico` 生成而非直接用 PNG**：Windows shell 会自行缩放 PNG，部分环境下会回退成运行时自己的图标；`.ico` 直接携带 16/24/32/48 的精确像素。
7. **`close-to-tray` / 托盘 / 通知都是新增能力，未修改任何 Pi SDK 调用路径。**

---

## 6. 建议的审阅顺序

1. `src/main/window/close-to-tray.ts` + `src/main/window/app-tray.ts` — 行为变更最小、最容易判断。
2. `src/main/notifications/task-notifier.ts` — 事件去重与脱敏逻辑。
3. `src/main/services/video/video-turn-cache.ts` + `src/main/media/protocol.ts` — 「索引即唯一路径来源」这条安全边界。
4. `src/main/index.ts` — 生命周期接线（托盘、通知、退出看门狗、AUMID）。
5. `src/main/agent/agent-runtime-service.ts` + `voice-service.ts` — 两处退出/错误处理修复。
6. `src/renderer/src/features/video-studio/*` — 恢复轮次与 `generateAudio` 透传。

---

## 7. 验证状态

- 该提交包含单元测试与 Electron E2E（见第 4 节），按本仓库 `AGENTS.md` 的要求，Main/Preload/IPC/UI 流程改动需要 `pnpm typecheck` + 相关单测 + 相关 E2E。
- 未在本文件中声明「全平台已验证」：托盘、toast 身份、任务栏 `.ico` 相关的系统行为**仅在相应宿主系统上验证**，其他平台未验证。
- 如需在 upstream 环境复跑，建议命令：

```bash
pnpm typecheck
pnpm exec vitest run --maxWorkers=2 src/main/notifications src/main/window src/main/services/video src/main/agent-settings
pnpm test:e2e:only "e2e/task-notification.spec.ts"
pnpm test:e2e:only "e2e/system-tray.spec.ts"
```

---

## 附：该提交的完整文件清单

```
.gitignore                                                  |   3 +
e2e/media-video.spec.ts                                     | 177 ++++++++
e2e/system-tray.spec.ts                                     |  42 +++
e2e/task-notification.spec.ts                               | 191 ++++++++++
src/main/agent-settings/voice-service.ts                    |  69 ++++-
src/main/agent-settings/voice-settings-errors.test.ts       | 164 +++++++++
src/main/agent/agent-runtime-service.test.ts                |  28 +-
src/main/agent/agent-runtime-service.ts                     |  38 ++-
src/main/index.ts                                           | 105 ++++++-
src/main/ipc/register-agent-settings.test.ts                |  13 +-
src/main/ipc/register-agent-settings.ts                     |   1 +
src/main/ipc/register-video-requests.test.ts                |  14 +-
src/main/ipc/register-video-requests.ts                     |  17 +-
src/main/ipc/register.ts                                    |   6 +-
src/main/media/protocol.ts                                  |  47 +++-
src/main/notifications/task-notifier.test.ts                | 244 +++++++++++++
src/main/notifications/task-notifier.ts                     | 209 ++++++++++++
src/main/notifications/windows-toast.test.ts                |  60 ++++
src/main/notifications/windows-toast.ts                     |  60 ++++
src/main/services/video/video-parameters.test.ts            |  10 +
src/main/services/video/video-parameters.ts                 |   3 +
src/main/services/video/video-turn-cache.test.ts            |  88 ++++++
src/main/services/video/video-turn-cache.ts                 | 166 ++++++++++
src/main/window/app-icon.test.ts                            | 111 ++++++--
src/main/window/app-icon.ts                                 |  63 ++++-
src/main/window/app-tray.test.ts                            | 215 +++++++++++++
src/main/window/app-tray.ts                                 | 158 +++++++++
src/main/window/close-to-tray.test.ts                       |  51 +++
src/main/window/close-to-tray.ts                            |  27 +++
src/main/window/window-icon.ts                              | 101 ++++++++
src/preload/index.ts                                        |   4 +-
src/renderer/index.html                                     |   2 +-
src/renderer/src/features/agent-settings/VoiceSettings.vue  |  28 ++-
src/renderer/src/features/agent-settings/useVoiceCall.ts    |   4 +
src/renderer/src/features/video-studio/store.test.ts        |  92 +++++-
src/renderer/src/features/video-studio/store.ts             |  50 ++++-
src/renderer/src/features/video-studio/turn-store.ts        | 134 ++++++++++
src/renderer/src/i18n/live-voice.ts                         |  13 +-
src/renderer/src/views/VideoStudioView.vue                  |   4 +-
src/shared/agent-settings/schema.ts                         |   1 +
src/shared/ipc/api-types.ts                                 |   9 +
src/shared/ipc/channels.ts                                  |   3 +
src/shared/schemas/video.ts                                 |   9 +
43 files changed, 2770 insertions(+), 64 deletions(-)
```
