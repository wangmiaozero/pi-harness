# 视频生成接口总结（dsh-media-gen v0.2.2）

> 本文档汇总插件对外暴露的**视频能力接口**：4 个工具、5 种供应商协议、参数解析规则、任务状态机与持久化。
> 源码依据：`lib/video-core.js`、`lib/video-protocol.js`、`lib/video-model-config.js`、`lib/video-task-engine.js`、`lib/video-task-store.js`、`lib/media-config.js`。

---

## 1. 接口总览

| 工具 | 作用 | 是否产生费用 | 超时 |
|---|---|---|---|
| `generate_video` | 文生视频（t2v）。提交 → 等待 → 下载 → 落盘 → 返回 | 是 | `waitTimeoutMs + 60000`（默认 660s） |
| `animate_image` | 图生视频（i2v），源图来自工作区或对话附件 | 是 | 同上 |
| `query_video_task` | 列出已登记任务 / 查询进度 / 恢复下载；**永不新建任务** | 否 | 300s |
| `manage_video_models` | 目录查询、无费用请求预览、模型增改删、设默认 | 否 | 默认 |

两个生成工具的差异仅在 `animate` 分支：`animate_image` 额外要求源图并额外接收 `source_path` / `source_attachment_id` 参数。

---

## 2. `generate_video` / `animate_image`

### 2.1 共享参数

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `prompt` | string | ✅ | t2v 为完整视觉描述；i2v 为期望运动、运镜、场景变化 |
| `provider` | string | | 供应商 ID；省略用默认供应商 |
| `model` | string | | 该供应商目录内的模型 ID；省略用其默认模型（可用 `manage_video_models action=list` 查询） |
| `size` | string | | 旧版尺寸或宽高比；省略则继承模型配置 |
| `duration` | integer | | 秒；省略则继承（协议层限制 **2–30**） |
| `resolution` | string | | 如 `720p` / `1080p`（大小写不敏感，统一转小写） |
| `aspect_ratio` | string | | 如 `16:9`，或 `adaptive` |
| `generate_audio` | boolean | | 是否生成音频；省略则继承 |
| `resubmit` | boolean | | 默认 `false`。**仅在用户明确要求重新付费生成时才置 true** |

### 2.2 `animate_image` 额外参数

| 参数 | 类型 | 说明 |
|---|---|---|
| `source_path` | string | 精确的工作区图片路径，必须位于会话工作区内 |
| `source_attachment_id` | string | 对话内图片附件 ID；与 `source_path` **互斥** |

两者都不给时，自动取**对话中最新一张图**。源图限制（`lib/video-reference-image.js`）：

- 允许格式：PNG / JPEG / WebP / GIF
- 大小上限：`DEFAULT_MAX_VIDEO_BYTES`（200 MB）
- 解析后做 realpath 校验，必须仍落在工作区内，否则报错

源图会被编码为 `data:<mime>;base64,...`，同时对字节做 SHA-256 生成 `sourceIdentity`，用于任务去重指纹。

### 2.3 执行流程（非 Google 协议）

```
resolveVideoEntry → 校验 t2v/i2v 能力 → resolveModelParameters → (i2v 解析源图)
  → engine.generate()（提交，最多一次付费 POST）
  → waitForVideo()（轮询同一 operationId）
  → 完成：下载 → 缓存 → 写工作区 → 记录 marker
  → 返回 { status:'completed', videoId, route, savedTo, attachment, ... }
```

超时 / 中止 / 等待到期时不新建任务，返回 `status: 'pending'` + `operationId` + `nextAction: 'query_video_task'`。

### 2.4 输出结构 `VIDEO_OUTPUT_SCHEMA`

| 字段 | 说明 |
|---|---|
| `provider` / `model` | 实际使用的供应商与模型 |
| `status` | `pending` / `submission_unknown` / `download_pending` / `failed` / `cancelled` / `completed` |
| `operationId` | 本地操作 ID（UUID v4），恢复的首选键 |
| `taskId` | 上游任务 ID |
| `lastKnownStatus` / `progress` / `observedAt` | 上游原始状态、0–100 进度、观测时间 |
| `failedStage` | `submit` / `poll` / `download` |
| `message` / `error` | 人读说明与脱敏错误 |
| `nextAction` | `query_video_task` / `check_usage_logs` / `none` / `query_from_original_workspace` |
| `videoId` / `mediaType` / `route` | 内存缓存键、MIME、`/plugins/dsh-video-gen/video?id=...` |
| `sourceUrl` | 结果源地址（如中转回退 URL） |
| `savedTo` / `bytes` / `attachment` / `saveError` | 落盘路径、字节数、附件描述、保存失败原因 |

结果渲染：`status === 'completed'` 且带 `route` 时输出一句话 + 卡片；否则输出 JSON 原文。

---

## 3. `query_video_task`

| 参数 | 枚举 / 类型 | 说明 |
|---|---|---|
| `action` | `list` \| `get` | 必填 |
| `operation_id` | string | `get` 首选；与 `task_id` 二者只取其一 |
| `task_id` | string | 上游任务 ID；必须唯一，否则报“歧义” |

- `list`：返回最近 50 条摘要（`operationId`、`status`、`taskId`、`progress`、`stage` 等）。
- `get`：读取记录 → 若已完成/失败/取消则直接返回 → 否则按需发起 GET 查询（**只读，不提交**）。
- 跨工作区保护：记录带 `originWorkspace`，在其他工作区查询时**不返回** `savedTo` / `attachment` / `videoId`，`nextAction: 'query_from_original_workspace'`。

---

## 4. `manage_video_models`

| 参数 | 说明 |
|---|---|
| `action` | `list` \| `preview` \| `upsert` \| `remove` \| `set_default` |
| `provider` | 供应商 ID（`preview` 时也接受完整 provider 对象） |
| `model` | `preview`：模型 ID；`upsert`：JSON 字符串，字段仅限 `id` `name` `protocol` `parameterFormat` `overrides` `capabilities` |
| `model_id` | `remove` / `set_default` 用 |
| `expected_revision` | 写操作必填，取自 `list` 返回值 |
| `make_provider_default` | `set_default` 时同时设为全局默认供应商 |

- `preview` 生成**脱敏请求预览**，不发网络请求、不产生费用。
- `upsert` 递归拒绝任何形如 `apiKey` / `authorization` / `token` / `secret` 的字段。
- revision 不匹配即报错：`Video configuration changed; read the catalog and retry with its revision`。

---

## 5. 供应商协议（`lib/video-protocol.js`）

### 5.1 五种 protocol

| protocol | 创建端点 | 查询端点 | 认证 | 图生视频 |
|---|---|---|---|---|
| `openai-compatible` | `POST /videos` | `GET /videos/{taskId}` | Bearer | 取决于 `parameterFormat` |
| `dashscope` | `POST /services/aigc/video-generation/video-synthesis` | `GET /tasks/{taskId}` | Bearer + `X-DashScope-Async: enable` | ✅ |
| `volcengine` | `POST /contents/generations/tasks` | `GET /contents/generations/tasks/{taskId}` | Bearer | ✅ |
| `google` | 同步 Interactions 接口（既有适配器） | — | `x-goog-api-key` | ✅ |
| `custom-json` | 用户自定义 `createPath` | `queryPath`（必须含 `{taskId}`） | bearer / header / query | 需显式声明 |

### 5.2 兼容格式 `parameterFormat`

| 格式 | 关键字段 | i2v |
|---|---|---|
| `standard` | `model`、`prompt`、`seconds`、`size`、`seed`、`input_reference` | ✅（`input_reference`） |
| `wan` | `model`、`prompt`、`seconds`、`size`（比率或分辨率，分辨率自动大写），**不支持音频** | ❌ 明确拒绝 |
| `seedance` | `model`、`prompt`、`duration`、`size`（必须是分辨率）、`metadata.ratio` / `metadata.generate_audio` | 不接收本地图片 |

其他协议约束：
- DashScope：非 `wan3` 模型只支持 `size` / `duration`，其余参数必须显式 omit，否则报错；`wan3` 支持 `resolution` / `ratio` / `audio` / `seed`。
- Volcengine：`size` 为比率写 `ratio`，为分辨率写 `resolution`；`seedance 2.5` 不支持 `4k`。
- `size` 与 `resolution` / `aspect_ratio` 互斥。

### 5.3 自定义 JSON 协议校验要点

- 路径必须是**同源相对路径**，禁止 `?` `#` 反斜杠、协议前缀、`..`、编码绕过
- 固定头禁止承载凭据（`authorization` / `cookie` / `x-api-key` 等）
- `fixedBody` 禁止密钥字段，且禁止固化标准输入参数（须走 `parameters` 默认值）
- `fields` 只允许 `model` `prompt` `duration` `resolution` `aspectRatio` `generateAudio` `seed` `size` `sourceUrl`
- 字段路径不可互相前缀冲突；`response` 的 `taskId` / `status` 必填
- `states` 中 `completed` / `failed` 必填，值不得重复

### 5.4 状态映射

内部统一 5 态：`queued` / `running→in_progress` / `completed` / `failed` / `cancelled`，`unknown` 表示未识别。

| 协议 | queued | running | completed | failed | cancelled |
|---|---|---|---|---|---|
| 通用 | queued, pending | running, in_progress, processing | completed, succeeded | failed, error | cancelled, canceled |
| dashscope | PENDING | RUNNING | SUCCEEDED | FAILED | CANCELED, CANCELLED |

`progress` 仅在 0–100 有限数时保留；结果 URL 必须是 http(s) 且不含凭据。

---

## 6. 参数解析优先级（`resolveModelParameters`）

```
provider.generationDefaults ← model.overrides ← 调用参数
```

- `overrides.<param>.mode`：`inherit` / `override`（必须带 `value`）/ `omit`
- 调参优先级最高，但**不能覆盖 `omit`**，否则报错
- 返回值附带 `sources`（每个参数来源）与 `omitted` 列表，便于预览与排错

能力解析：`{ t2v: true, i2v: 原生三家默认 true, ...provider.capabilityDefaults, ...model.capabilities }`。

---

## 7. 任务状态机与恢复

### 7.1 状态

| 状态 | 含义 | 后续动作 |
|---|---|---|
| `pending` | 已创建，未完成 | 查原操作 |
| `submission_unknown` | 提交结果不明（POST 失败/无 taskId/响应非法） | 核对使用日志，**禁止自动重提** |
| `download_pending` | 生成完成但未成功保存 | 查原操作恢复下载 |
| `failed` / `cancelled` | 上游明确终态 | `nextAction: none` |
| `completed` | 已交付 | — |

### 7.2 幂等与去重

- 指纹 = SHA256(provider, endpoint, protocol, model, operation, 实际参数, prompt 哈希, 源图哈希)
- `createIfAbsent(fingerprint)` **原子占位**：只有 `created: true` 才允许一次付费 POST
- 同指纹再次调用 → 直接 `query` 旧操作，不新建
- 进程内 `inflight` Map 合并并发相同请求
- `resubmit: true` 才会绕过指纹新建（用户明确要求时）

### 7.3 重试纪律

| 请求 | 重试策略 |
|---|---|
| 创建 POST | **从不重试**（可能已计费）；无论 HTTP 错误与否一律记 `submission_unknown` |
| 查询 GET | 网络错误与 429/5xx 指数退避 **60s → 120s**，最多 2 次 |
| 等待轮询 | 正常间隔 `pollIntervalMs`（默认 12s，下限 10s）；出错后 60s 起指数退避，封顶 240s |
| 下载 | 手动跟随重定向（≤5 次），跨域不转发凭据，query 型凭据在重定向时剥除 |

### 7.4 持久化（`VideoTaskStore`）

- 位置：`$DSH_PROFILE_DIR/data/dsh-media-gen/tasks`（默认 `~/.dsh/...`），目录权限 0700，文件 0600
- 每条 `{operationId}.json`，schemaVersion 1，写入走 `.write-lock` 目录锁 + 临时文件 + `rename` 原子替换
- 落盘前做敏感字段扫描：拒绝 `apiKey` / `Authorization` / `token` / `prompt` / `base64` / `data:` / `Bearer xxx` / `sk-xxx`，URL 不得含凭据/query/fragment
- 崩溃遗留的 `.write-lock` **需人工恢复**；损坏记录保留原文件并抛 `ERR_VIDEO_TASK_CORRUPT`

---

## 8. 产物与画廊

- 保存目录：临时会话 `{userData}/generate/video`（Windows 即 `%APPDATA%\Pi-Harness\generate\video`），项目会话 `{project}/generate/video`（`videoFolder` 可配，绝对路径按原样使用，相对路径基于 userData）
- 文件名随机，先写 `.tmp` 再 `rename`，防止半截文件
- 内存字节缓存 + 工作区 marker 索引，重启后仍可通过 `/plugins/dsh-video-gen/video?id=<videoId>` 回放
- 保存失败不视为生成失败：返回 `saveError` 且状态退回 `download_pending`，保留原任务以便重启后重新下载

---

## 9. 全局配置项（`lib/media-config.js`）

| 字段 | 默认 | 说明 |
|---|---|---|
| `videoEnabled` | `true` | 关掉后生成工具直接拒绝 |
| `videoConfigVersion` | `1` | v2 起支持空模型目录语义 |
| `videoProviders` | `[]` | 供应商目录（含 `models`、`protocolDefaults`、`generationDefaults`、`capabilityDefaults`、`apiKeyEnv`） |
| `videoProviderId` | `''` | 默认供应商 |
| `pollIntervalMs` | `12000` | 轮询间隔 |
| `waitTimeoutMs` | `600000` | 等待上限 |
| `saveToWorkspace` | `true` | 是否落盘 |
| `videoFolder` | `generate/video` | 落盘子目录 |

凭据只保存**引用名**（如 `DASHSCOPE_API_KEY`），真实密钥在 DSH 凭据服务；任务记录只存引用。

---

## 10. 快速示例

```
# 文生视频，用默认供应商默认模型
generate_video { prompt: "赛博朋克城市雨夜，镜头缓慢推进，霓虹反射在积水里" }

# 指定供应商与模型，1080p、8 秒、带音频
generate_video {
  prompt: "...", provider: "my-relay", model: "sora-2",
  resolution: "1080p", duration: 8, aspect_ratio: "16:9", generate_audio: true
}

# 图生视频（用对话里最新一张图）
animate_image { prompt: "镜头缓慢环绕，海浪拍打礁石" }

# 图生视频（指定工作区文件）
animate_image { prompt: "...", source_path: "generate/image/abc123.png" }

# 恢复被中断的任务
query_video_task { action: "get", operation_id: "<uuid>" }

# 看目录 revision 并预览请求（不花钱）
manage_video_models { action: "list" }
manage_video_models { action: "preview", provider: "my-relay", model: "sora-2" }
```

---

## 11. 已知边界

- `Google` 走同步 Interactions 接口，**没有可恢复任务 ID**；失败后仅记录 `submission_unknown` 并要求核对日志，不会假装可续查。
- 自定义 JSON 不执行 JS，不支持自定义 HMAC/OAuth、多步骤素材上传、WebSocket。
- 仅接受**本地文件 / 对话附件**作为参考图；不能直接使用仅接受公网 URL 的参考素材接口。
- `wan` 兼容格式无 i2v；`seedance` 兼容格式不接受本地图片/Base64。
- 能力开关不能绕过接口限制：勾选 i2v 但协议不支持时仍会报错。
