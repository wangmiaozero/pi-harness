# 视频生成协议与请求体

> 本文档描述 Pi-Harness 视频生成的**实际**实现：12 种协议、请求体形状、状态归一化、付费去重与任务恢复。
> 源码依据：`src/shared/video/types.ts`、`src/main/services/video/video-protocols.ts`、`video-parameters.ts`、`video-service.ts`、`video-task-store.ts`。

---

## 1. 分层

```text
provider   → 端点 + 凭据 + 固定请求头
model      → model id + 媒体能力（t2v / i2v）
protocol   → 这条 model 的上游异步任务 API 家族（显式选择，可从端点推断）
```

协议是**独立的显式选择**，因为同一个 provider 可能同时托管聊天模型和说不同异步任务 API 的视频模型。视频路由只存在于 Pi-Harness 元数据中，**不会写入 Pi 的 `models.json`**，因此 Pi 的 agent loop 不可能被指向视频端点。

**协议就是请求形状**：没有第二层「请求格式」需要配置，协议自身决定发什么字段。唯一的例外是 `custom-json`，它需要用户自己声明映射。

协议解析顺序：模型显式设置 `media.protocol` → 按 `provider.baseUrl` 推断 → 回退 `openai-videos`。

---

## 2. 协议一览

| protocol | 创建请求 | 状态查询 | 认证 | 图生视频 |
|---|---|---|---|---|
| `openai-videos` | `POST /videos` | `GET /videos/{taskId}` | `Authorization: Bearer` | ✅ 源图走 multipart 文件字段 |
| `dashscope` | `POST /services/aigc/video-generation/video-synthesis` | `GET /tasks/{taskId}` | Bearer + `X-DashScope-Async: enable` | ✅ `input.media[]` |
| `volcengine` | `POST /contents/generations/tasks` | `GET /contents/generations/tasks/{taskId}` | Bearer | ✅ `content[]` 图片项 |
| `google` | `POST /models/{model}:predictLongRunning` | `GET /operations/{taskId}` | `x-goog-api-key` | ✅ `instances[].image` |
| `minimax` | `POST /video_generation` | `GET /query/video_generation/{taskId}` | Bearer | ✅ `content[]` + `role: first_frame` |
| `vidu` | `POST /ent/v2/text2video`（图生走 `/ent/v2/img2video`） | `GET /ent/v2/tasks/{taskId}/creations` | `Authorization: Token` | ✅ `images[]` |
| `runway` | `POST /text_to_video`（图生走 `/image_to_video`） | `GET /tasks/{taskId}` | Bearer + `X-Runway-Version` | ✅ `promptImage` |
| `luma` | `POST /generations` | `GET /generations/{taskId}` | Bearer | ✅ `keyframes.frame0` |
| `zhipu` | `POST /video/generations` | `GET /async-result/{taskId}` | Bearer | ✅ `image_url` |
| `siliconflow` | `POST /video/submit` | **`POST /video/status`**（body 带 `requestId`） | Bearer | ✅ `image` |
| `stability` | `POST /image-to-video`（multipart 上传首帧） | `GET /image-to-video/result/{taskId}`（`Accept: video/*`） | Bearer | ✅ 只支持图生视频 |
| `custom-json` | 用户声明 `createPath` | 用户声明 `queryPath`（必须含 `{taskId}`，固定 GET） | bearer / header / query | 需显式声明 `sourceImage` 字段 |

所有路径都拼在 provider 的 `baseUrl` 之后，`baseUrl` 尾部斜杠会被裁掉。

---

## 3. 各协议的请求体形状

只有 DashScope 会附加 `X-DashScope-Async: enable`；其余协议按需补 `Content-Type: application/json` 与 `Accept: application/json`。

### 3.1 `openai-videos`（Sora 2 等）

文生视频是 JSON：

```json
{ "model": "sora-2", "prompt": "…", "seconds": "8", "size": "1280x720", "seed": 42 }
```

图生视频**改为 `multipart/form-data`**。`/v1/videos` 的 `input_reference` 是上传的文件分片（而非 JSON 里的字符串），因此整个 body 变成 multipart，并且必须**删除** `Content-Type`，让运行时自己写入带 boundary 的值：

```text
model=sora-2
prompt=…
seconds=8
input_reference=<二进制文件，文件名 reference.png，类型 image/png>
```

`seconds` / `size` / `seed` 在 multipart 里都是字符串字段。`size` 由 `size` 参数直出，或从 `resolution` + `aspectRatio` 查表得到（720p / 1080p × 16:9 / 9:16 / 1:1）。

### 3.2 `dashscope`（万相 / 可灵 / Vidu）

统一异步规范，Header 带 `X-DashScope-Async: enable`：

```json
{
  "model": "wan3.0-i2v",
  "input": { "prompt": "…", "media": [{ "type": "first_frame", "url": "data:image/png;base64,…" }] },
  "parameters": { "size": "1280x720", "duration": 5, "seed": 42 }
}
```

图生视频的图片位置**按模型区分**：

| model id 特征 | 图片字段 |
|---|---|
| `wanx` / `wan2` 系列（旧） | `input.img_url` |
| 其余（万相 3.0、可灵、Vidu） | `input.media[]`，`type` 为 `first_frame` |

`parameters` 里只出现调用方（或模型配置）真正设置过的字段：`size`、`resolution`、`ratio`（来自 `aspectRatio`）、`duration`、`audio`、`seed`。协议不做「格式门禁」，模型接不接受这些参数由上游决定；需要抑制某个参数时用 `overrides.<param>.omit`。

### 3.3 `volcengine`（Seedance）

参数被折进 prompt 的 CLI 风格 flag 中，`content` 是数组：

```json
{
  "model": "doubao-seedance-…",
  "content": [
    { "type": "text", "text": "…\n--ratio 16:9 --resolution 1080p --dur 8 --audio true" },
    { "type": "image_url", "image_url": { "url": "data:image/png;base64,…" } }
  ]
}
```

支持的 flag：`--ratio`（来自 `aspectRatio`）、`--rs <像素尺寸>`（来自 `1280x720` 形式的 `size`）、`--resolution`、`--dur`、`--seed`、`--audio`。像素尺寸**不会**被折进 `--ratio`——那正是上游会拒绝的写法。

### 3.4 `google`（Veo）

```json
{
  "instances": [{ "prompt": "…", "image": { "mimeType": "image/png", "bytesBase64Encoded": "…" } }],
  "parameters": { "durationSeconds": 8, "aspectRatio": "16:9", "resolution": "1080p" }
}
```

返回 operation，`done: true` 即完成；结果 URL 取自 `response.generateVideoResponse.generatedSamples.0.video.uri` 或 `response.generatedVideos.0.video.uri`。

### 3.5 `minimax`（H3 系列）

`content[]` 多模态数组，恰好一个文本项；源图以 `first_frame` 角色加入：

```json
{
  "model": "…",
  "content": [
    { "type": "text", "text": "…" },
    { "type": "image_url", "image_url": { "url": "data:image/png;base64,…" }, "role": "first_frame" }
  ],
  "resolution": "768P",
  "duration": 6,
  "ratio": "16:9"
}
```

`resolution` / `duration` / `ratio` 是必填项，模型未声明时路由器填入 `768P` / `6` / `16:9`（最小可用档位）。图生视频的 `ratio` 一律为 `adaptive`（比例取自首帧）。有 `generate_audio` 布尔开关。

### 3.6 `vidu`

```json
{ "model": "viduq1", "prompt": "…" }
```

图生视频换成 `POST /ent/v2/img2video`，源图进 `images[]`；`duration` 与 `seed` 按 Vidu 要求以**字符串**发送，文本模式额外带 `aspect_ratio` 与 `resolution`。认证头是 `Authorization: Token <key>`（不是 Bearer）。

状态查询 `GET /ent/v2/tasks/{taskId}/creations`：`state` 为 `created` / `queueing` / `processing` / `success` / `failed`，结果取 `creations[0].url`。

### 3.7 `runway`

```json
{ "model": "gen4_turbo", "promptText": "…", "ratio": "1280:720", "duration": 10 }
```

图生视频走 `/image_to_video`，源图进 `promptImage`（data URI）。所有请求都带固定版本头 `X-Runway-Version: 2024-11-06`（provider 自己配了同名头则以 provider 为准）。

Runway 的 `ratio` 是**像素比例**，所以路由会把宽高比翻译成像素比：`16:9→1280:720`、`9:16→720:1280`、`1:1→960:960`、`4:3→1104:832`、`3:4→832:1104`、`21:9→1584:672`；`size` 本身是 `1280x720` 形式时直接用 `1280:720`，否则默认 `1280:720`。

状态查询 `GET /tasks/{taskId}`：`status` 为 `PENDING` / `RUNNING` / `SUCCEEDED` / `FAILED`，结果取 `output[0]`。

### 3.8 `luma`

```json
{ "model": "ray-2", "prompt": "…", "resolution": "720p", "duration": "5s", "aspect_ratio": "16:9" }
```

`duration` 是带 `s` 后缀的字符串。图生视频用 `keyframes.frame0 = { "type": "image", "url": "data:…" }`。

状态查询 `GET /generations/{taskId}`：`state` 为 `pending` / `dreaming`（按 running 处理）/ `completed` / `failed` / `deleted`（按 cancelled 处理），结果取 `assets.video`，错误取 `failure_reason`。

### 3.9 `zhipu`（CogVideoX）

```json
{ "model": "cogvideox", "prompt": "…", "image_url": "data:…", "with_audio": false, "size": "1280x720" }
```

`size` 只在能推出像素尺寸时发送（`size` 本身是像素尺寸，或 `resolution` 已是像素写法）。

状态查询 `GET /async-result/{taskId}`：`task_status` 为 `PROCESSING` / `SUCCESS` / `FAIL`，结果取 `video_result[0].url`。

### 3.10 `siliconflow`

```json
{ "model": "Wan-AI/Wan2.1-I2V-14B-720P", "prompt": "…", "image_size": "1280x720", "seed": 42, "image": "data:…" }
```

图生视频靠 `image` 字段触发，与文生视频共用一个 `/video/submit`。

状态查询是 **POST**：`POST /video/status`，body `{ "requestId": "…" }`；`status` 为 `Pending` / `Processing` / `Succeed` / `Failed`，结果取 `results.videos[0].url`，原因取 `reason`。

### 3.11 `stability`

只支持图生视频。创建请求是 multipart：`image` 是首帧文件分片，可选 `seed`；`Content-Type` 必须留空由运行时写入 boundary。

状态查询 `GET /image-to-video/result/{taskId}` 且 `Accept: video/*`：

| HTTP | 含义 |
|---|---|
| `202` | 仍在渲染，body 是 `{ "status": "IN_PROGRESS" }` |
| `200` | 渲染完成，**body 就是视频字节** |

因为 200 返回的是产物而不是状态文档，这条查询标记为 `binaryResult`，路由器只读 HTTP 状态、不解析 body；结果为 `completed` 时把该 URL 当作需要凭据的结果地址，下载时再带 `Authorization` 与 `Accept: video/*` 取回字节。

### 3.12 `custom-json`

声明式映射，**不执行 JS**，只有路径和字面量：

```json
{
  "createPath": "/v1/videos/generations",
  "queryPath": "/v1/videos/generations/{taskId}",
  "auth": "bearer",
  "fixedHeaders": { "X-Foo": "bar" },
  "fixedBody": { "seed_mode": "fixed" },
  "fields": { "prompt": "prompt", "model": "model", "sourceImage": "image.url" },
  "response": { "taskId": "request_id", "status": "status", "resultUrl": "data.0.url" },
  "states": { "completed": ["SUCCESS"], "failed": ["FAILURE"] }
}
```

`fields` 可写的键：`model`、`prompt`、`duration`、`resolution`、`aspectRatio`、`generateAudio`、`seed`、`size`、`sourceImage`。

校验要点：

- `createPath` / `queryPath` 必须是**同源相对路径**（以 `/` 开头），禁止 `#`、反斜杠、协议前缀、`..`、编码分隔符（`%2e` `%2f` `%5c`）；query 段走白名单正则。
- `fixedHeaders` / `fixedBody` 禁止任何形如 `apiKey` / `authorization` / `token` / `secret` 的键。
- `fixedBody` 不得固化路由器负责的输入（`model`、`prompt`、`duration`、`resolution`、`ratio`、`seed`、`image` 等），否则报"不得冻结参数"。
- `fields` 的路径不可互相前缀；`response.taskId` 必填。
- `response` / `progress` / `error` 路径可含数组下标（`data.results.videos.0.url`）；`fields` 的写路径不可含下标。

---

## 4. 参数与优先级

路由器只认 6 个参数：`size`、`resolution`、`aspectRatio`、`duration`、`generateAudio`、`seed`。

```text
model media.generationDefaults  ←  model media.overrides  ←  调用参数
```

- `overrides.<param>.mode`：`inherit` / `override`（必须带 `value`）/ `omit`。
- 调用参数的优先级最高，但**不能推翻 `omit`**：命中即报 `<param> is disabled for this model`，而不是静默发出一个会被上游拒绝的参数。
- `size` 与 `resolution` / `aspectRatio` 互斥。
- 生成结果里的 `resolved.sources` 记录每个参数来源（`default` / `model` / `call`），`resolved.omitted` 记录被关闭的参数——用于预览和排错。

协议级硬约束（能力开关无法绕过）：

| protocol | 约束 |
|---|---|
| `stability` | 只接受图生视频；文生视频直接报错 |

其余参数约束由两处统一处理：`resolveVideoParameters` 负责值形状与 `size` / `resolution` 互斥，`overrides.<param>.omit` 负责「这个模型永远不发这个参数」。能力解析（`resolveVideoCapabilities`）：显式 `capabilities.video` 优先；未声明时按 model id 模式（`sora` / `veo` / `kling` / `seedance` / `wanx` / `vidu` / `runway` 等）判定；都不命中即"不是视频模型"。

---

## 5. 状态归一化

内部统一 6 态：`queued` / `running` / `completed` / `failed` / `cancelled` / `unknown`。匹配大小写不敏感。

| 协议 | 补充映射 |
|---|---|
| 通用 | queued←`queued,pending,submitted,created,queueing`；running←`running,in_progress,processing,in-progress,generating`；completed←`completed,succeeded,success,succeed,done,finished`；failed←`failed,failure,fail,error,rejected`；cancelled←`cancelled,canceled,cancelled_by_user` |
| `dashscope` | 读 `output.task_status`（`PENDING`/`RUNNING`/`SUCCEEDED`/`FAILED`） |
| `google` | 以 `done` 布尔为准；有 `error.message` 即 `failed` |
| `minimax` | 字段在 `task` 下（`response_format=flat` 时在顶层） |
| `luma` | `dreaming` 视为 running；`deleted` 视为 cancelled |
| `zhipu` | 读 `task_status`：`PROCESSING` / `SUCCESS` / `FAIL` |
| `stability` | 不看 body：`202` 为 running，`200` 为 completed |

`progress` 仅在 0–100 的有限数时保留（容忍 `"45%"`）。结果 URL 必须是 `http(s)` 且**不含用户名/密码**。永不由未知响应推断"已完成"。

---

## 6. 付费纪律与任务恢复

### 6.1 指纹与去重

```text
fingerprint = SHA256(providerKey, baseUrl, protocol, modelId,
                     mode, 实际参数, prompt, 源图哈希, resubmit)
```

- `createIfAbsent(fingerprint)` 原子占位；**只有 `created: true` 的那一次才允许发出唯一一次付费 POST**。
- 同指纹再次调用直接查询旧任务，不新建。
- 只有 `resubmit: true` 才绕过指纹（用户明确要求再付一次）。`sessionId` 不参与指纹。
- 协议从「协议 + 请求格式」简化为「协议」后，指纹不再包含格式字段，旧版本记录的指纹与新记录不会匹配。已提交的任务仍能按记录里的 protocol 查询 / 重试下载（不会重复付费），但用同样的参数重新点一次生成会视为新任务。

### 6.2 重试纪律

| 请求 | 策略 |
|---|---|
| 创建 POST | **从不重试**。失败 / 无 taskId / 响应非法一律记 `submission_unknown` + `nextAction: check_usage_logs`，绝不自动重提 |
| 状态查询 | 只读，可重试 |
| 下载 | 手动跟随重定向 ≤5 次；重定向跨域不转发凭据 |

### 6.3 任务状态

| 状态 | 含义 | nextAction |
|---|---|---|
| `pending` | 已提交、未到终态 | `query_video_task` |
| `submission_unknown` | 提交结果不明 | `check_usage_logs` |
| `download_pending` | 上游已完成但落盘失败 | `retry_download` |
| `failed` / `cancelled` | 上游明确终态 | `none` |
| `completed` | 已交付 | `none` |

`download_pending` 的恢复**只重新查询 + 重新下载，永不重新生成**（签名 URL 可能已过期，所以先重读上游拿新 URL）。

轮询间隔默认 12s（下限 10s），等待窗口默认 600s。

### 6.4 连接测试

`video.test()` 只发一次**只读**状态查询，task id 固定为账号不可能拥有的 `pi-harness-connection-probe`，因此测试永远不会产生费用。可接受答案只有两种：

- `rejected`：401 / 403 / 404（MiniMax 额外认 400 / 422），或 200 但 body 级 code 表示“无此任务”。
- `unreadable`：其他一切。

请求未携带凭据（且不是本地免鉴权端点）时，404 不证明密钥有效，直接判 `unreadable`。

---

## 7. 产物落盘

- 项目会话：`{projectRoot}/generate/video`。只允许写入媒体页**已登记**的项目目录，且 App 配置目录不能当项目目录用——构造出来的 IPC 载荷无法把生成变成任意写文件。
- 临时会话：`{userData}/generate/video`（Windows 即 `%APPDATA%\Pi-Harness\generate\video`）。
- `settings.media.videoFolder` 可覆盖：绝对路径原样使用，`~` 展开到 home，相对路径基于 userData。
- 先写 `.tmp` 再 `rename`，避免半截文件。保存失败不算生成失败，状态退回 `download_pending`。
- 渲染进程通过 `pi-media://video/<operationId>` 回放；Main 只按 operation id 查记录，从不接受调用方给的路径。

上限：prompt 8000 字符、源图 200MB（PNG / JPEG / WebP / GIF）、下载 512MB、duration 2–30 秒。

---

## 8. 常见厂商对照

| 模型 / 平台 | 建议协议 | 说明 |
|---|---|---|
| Sora 2 | `openai-videos` | 文生 JSON；图生 multipart 上传 `input_reference` |
| Veo 3.1 | `google` | `instances[].image` 传 base64 + mimeType；轮询 `done` |
| 万相 3.0 / 可灵 | `dashscope` | 一套 `X-DashScope-Async` + `task_id` 轮询即可切换 |
| 万相 2.x（wanx/wan2） | `dashscope` | 按 model id 自动用 `input.img_url` 传首帧 |
| Seedance | `volcengine` | 参数折进 prompt flag |
| Vidu | `vidu` | `Authorization: Token`；结果在 `creations[0]` |
| Runway Gen-4 | `runway` | `promptText` / `promptImage`，像素比例 + 版本头 |
| Luma Ray | `luma` | `duration` 带 `s`；结果在 `assets.video` |
| 智谱 CogVideoX | `zhipu` | `video_result[0].url` |
| SiliconFlow | `siliconflow` | 状态查询是 POST + `requestId` |
| Stability | `stability` | 只有图生视频；结果就是视频字节 |
| Grok Imagine | `custom-json` | 返回 `request_id`，用 `response.taskId = "request_id"` 映射 |
| MiniMax H3 | `minimax` | `content[]` + 必填 `resolution`/`duration`/`ratio` |
| PixVerse | — | 上游暂无可用接口文档，本版未接入；需要时用 `custom-json` |

---

## 9. 已知边界

- `custom-json` 不支持自定义 HMAC / OAuth、多步骤素材上传、WebSocket，也不支持非 GET 的状态查询和值模板（例如 `"5s"` 这类需要单位后缀的字段、`Token ` 这类需要值前缀的认证）——这些情形需要专用协议。
- 只接受**本地文件 / 对话附件**作为参考图；不能直接使用仅接受公网 URL 的参考素材接口（`openai-videos` 的 data URL 会被转成上传文件，其他协议直接把 data URL 传给上游）。
- 一次生成只支持**一张**参考图，因此 DashScope 的 `last_frame` / `reference_image` 与 Veo 的 `referenceImages[]`（最多 3 张）暂未开放。
- `stability` 只支持图生视频；`custom-json` 的状态查询固定 GET。
- 能力勾选不能绕过接口限制：勾了 i2v 但协议不支持时仍然报错（例如 `stability` + t2v）。
