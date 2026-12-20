# SkyDive 工程与验收报告

[使用说明与权限设置](./skydive.md) · [第三方声明](../THIRD_PARTY_NOTICES.md)

本轮在 macOS Apple Silicon 上完成源码集成、隔离环境验证和本机目录打包。已验证从侧栏唤醒、编辑与预览 Markdown、收放和关闭浮窗。真实语音、外部应用操作、长期资源占用与跨平台验收仍有缺口，见下表。

## 来源和迁移范围

基于 Pi-Harness `c0d2a399`、[Opensky 4c1b65e](https://github.com/saadkamal/opensky/tree/4c1b65e199a25457c8016cfb10d27100ceb5aba6) 和 [DeskDive 4cff136](https://github.com/lymvista/DeskDive/tree/4cff13664fd46baa64ab74f3576700c4dee70ab7)。对三个仓库做了文件、依赖与符号清点，分别覆盖 1706、571、238 个受版本控制的文件，并重点阅读窗口、采集、输入、语音、授权和会话代码。清点不代表逐行审计。

下表中直接移植的模块位于 `resources/skydive/`。适配层位于 `src/main/skydive/`，浮窗界面位于 `src/renderer/src/skydive/`。

| Opensky 能力 | 复用或适配 | 当前边界 |
| --- | --- | --- |
| 全局悬浮条、置顶、跨桌面、让出焦点 | 移植 `bar-bounds.js`、`visibility.js`，由 `host.ts` 和 `runtime.ts` 管理快捷键、位置记忆、显示器变化与窗口生命周期 | 按参考图实现 Vue 胶囊，沿用 Pi-Harness 的 Dock 身份，未创建独立系统应用 |
| 语音与文本交互、状态、暂停和停止 | `Panel.vue`、宿主 `useVoiceCall` 和 `LiveVoiceService`，复用音频设备、流式播放、转写、静音和中断逻辑 | 通话全局互斥。转写需确认发送才进入桌面任务。未移植独立语音网关、Whisper 或 MiniCPM 常驻服务 |
| 屏幕、窗口、区域、画面变化 | `desktop.ts` 使用 Electron 捕获、裁剪、压缩、浮窗遮罩和摘要去重，`runtime.ts` 调度 | 仅选中内容传给模型。系统枚举可能生成其他缩略图。窗口模式仅观察，区域模式不能启动应用或切换窗口 |
| 屏幕与语音联合上下文 | 在现有 Gemini Live 连接加入共享帧，按画面变化自适应采样，间隔约 0.9 至 6 秒 | 其他实时语音后端仅接收音频。普通视觉请求按需取图 |
| 屏幕控件、控件名称、焦点和命中校验 | 移植 `controls/{map,platform,worker,mac,windows,linux}.js`，按共享范围提供控件提示，平台调用有超时 | 依赖系统辅助功能。画面、窗口名和标签都按不可信输入处理 |
| 本地文字定位 | 移植 `pointing.js`、`label-worker.js`，按需加载英文 OCR 和 WASM | 只用于明确的指示请求，匹配成功仅绘制标记。其他文字依赖控件标签或视觉模型 |
| 高亮、箭头、方框、文字与操作预览 | 移植 `overlay.html`、`overlay.js`、`label.js`、`label.css`、`tokens.css` | 在选定显示器按需创建，不抢焦点，鼠标穿透。四秒后清理，采集时避开标记。不同系统的防截屏效果未实测 |
| 移动、单双击、右键、拖动、滚动、键入、组合键 | 移植 `native.js`、`linux.js`、`input-guard.js` 和 `commands.js` 中的按键解析，补充拖动和接管检查 | 自动模式仅放行移动与滚动。其他写操作逐次确认，失败后重新观察，禁止盲目重放 |
| 应用与窗口管理 | 宿主按平台实现受限启动和按标识切换窗口 | 启动仅限浏览器、计算器和便笺类应用。窗口列表单独审批 |
| Linux 桌面适配 | 保留 `gnome.js`、`gnome-portal.py`、`wayland.js` 等源文件，接入 X11 路径 | Wayland 禁止桌面输入。保留源文件不代表已启用门户控制 |
| 模型、授权、网络和工具调度 | 使用宿主账户、代理、密钥与原生 Pi SDK，复用原有实时语音设置 | 未引入 Opensky 的账户、独立设置、安装引导、菜单、更新器或第二套 Agent Loop |
| 历史与辅助流程 | 当前窗口内展示对话及操作记录，可清空。仅持久化偏好和位置 | 关闭后不恢复会话。未迁移录制回放、剪贴板回放、独立工作流和外部服务管理 |

DeskDive 仅用于参考。结合 `src/desktop/driver.rs`、`geometry.rs` 的输入串行和坐标换算思路，将共享图像坐标归一到 0–1000，处理负屏幕原点、边缘与 Windows DIP 换算。参考 `control/gate.rs` 的重复操作限制、会话的平台判断及 MCP 工具边界，统一了授权、取消和步数控制。没有引入 Rust 进程或独立 MCP 服务。

## 接入路径及文件

- **入口和设置**　`components/workspace/WorkspaceSidebar.vue`、`components/layout/Sidebar.vue` 接入 `SkyButton.vue`。现有工作区侧栏没有常驻头像行，展开时固定在右下角，折叠时移到设置按钮上方。按钮单独订阅状态，保留现有项目、会话和输入区。`features/agent-settings/VoiceSettings.vue` 接入 `SkySettings.vue`，`i18n/index.ts` 和 `i18n/skydive.ts` 提供八种界面语言。
- **窗口和通信**　`src/main/index.ts`、`ipc/register.ts`、`ipc/register-agent-settings.ts`、`window/preload-path.ts`、`src/shared/skydive.ts`、`src/shared/ipc/{channels,api-types}.ts`、`src/preload/{index,skydive}.ts` 和 `electron.vite.config.ts` 串起类型、运行时校验与独立预加载。主进程校验发送窗口、帧和参数。浮窗与标注窗口开启沙箱及上下文隔离，禁用 Node 集成。
- **界面和文本**　`src/renderer/skydive.html` 和 `skydive/main.ts` 单独加载浮窗。胶囊初始宽高为 242 × 36，距工作区顶部 12 个逻辑像素，展开为 408 × 504。聊天区 `MessageView.vue` 的 Markdown 样式抽到 `markdown-content.css`，草稿预览与双方消息沿用现有渲染和清理逻辑。切回编辑保留原文。审批内容只显示纯文本。
- **资源生命周期**　初始只读取偏好并注册全局快捷键与 IPC。用户唤醒后才导入运行时和创建窗口。聚焦或悬停模型选择器、发送请求或启用编程会话访问时才加载模型目录。暂停、关闭、紧急停止会撤销共享、拒绝待审批请求并清理通话。收起保留通话，关闭销毁窗口。
- **模型和语音**　`brain.ts` 使用原生 Pi 内存会话，禁用项目文件、项目工具及无关扩展。沿用托管密钥、ChatGPT 账户、免费模型、自定义 Provider 和网络配置。按模型元数据筛选文字和图像。实时语音沿用 `agent-settings/voice-service.ts`，独立校验通话归属。尚无逐个端点的工具能力探测，也未实现任意识别、合成与视觉模型组合。订阅授权不能证明实时接口可用。
- **构建和声明**　`package.json`、`pnpm-lock.yaml`、`electron-builder.yml` 和 `build/entitlements.community.plist` 更新依赖、解包路径和 macOS 权限说明。九份 README 增加使用入口。Opensky 与 Koffi 3.5.0 的 MIT 声明、tesseract-wasm 0.11.0 的 BSD 声明、Tesseract 与 Comlink 的 Apache 2.0 文本、英文数据包的 MIT 说明随包保留。

## 桌面工具与安全

`tools.ts` 统一注册 14 个 `desktop_` 工具。状态和观察使用 `get_state`、`screenshot`、`list_windows`。应用和输入使用 `focus_window`、`launch`、`click`、`move`、`drag`、`scroll`、`type`、`keypress`。辅助操作使用 `annotate`、`wait`、`stop`。

编程会话必须在用户选择共享并允许访问后新建。SDK 和 RPC 通过宿主的自定义工具入口共用控制服务。除停止外，请求均需审批或被拒绝。读取画面时使用无工具的临时 Pi 会话生成文字描述，避免把原始截图写入编程记录。描述、窗口名或控件标签仍可能进入历史。已发给服务端的内容无法通过停止操作撤回。

默认仅观察。紧急快捷键失效时禁止控制。每轮上限 120 秒、32 步，操作至少相隔 300 毫秒，审批约 25 秒过期。每次输入前检查画面和目标，操作后比较画面变化。鼠标偏移等接管检测不能覆盖全部键盘或并发系统事件。高风险操作仍依赖用户核对，无法保证自动识别敏感字段、支付或不可撤销操作。画面发生变化不等于业务成功。

## 本地验证记录

宿主为 macOS 27.2.1 arm64，Node 24.22.1、pnpm 9.12.1、Electron 45.7.0。使用隔离目录和测试后端，无真实账户、模型请求、屏幕采集或外部输入。

| 检查 | 结果和范围 |
| --- | --- |
| `pnpm typecheck`、`pnpm lint` | 通过，lint 0 个错误、4 个既有警告 |
| `PI_HARNESS_REQUIRE_RUNTIME_TESTS=1 pnpm exec vitest run --maxWorkers=2` | 394 个文件通过，1 个跳过。2838 项通过，24 项跳过。此轮早于最后的沙箱、OCR 与 Markdown 调整 |
| 最终定向 Vitest | 10 个文件，48 项通过。含 SkyDive 主进程、原生 Pi 隔离集成、浮窗、聊天 Markdown 与国际化 |
| `pnpm compile` | 通过 |
| `pnpm test:e2e:only e2e/skydive.spec.ts -g 'SkyDive opens one idle capsule'` | 最终定向 1 项通过，用例耗时 8.6 秒。未运行整套 E2E |
| electron-builder macOS arm64 目录包 | 通过，未发布。临时签名通过 `codesign --verify --deep --strict`，从解包目录加载 Koffi、驱动和英文 OCR 引擎成功。未公证，未验证安装器或包内完整交互 |

| 专项 | 验证方式和缺口 |
| --- | --- |
| 截图、拒绝权限、多屏、缩放、标注 | `desktop.test.ts` 和 `tools.test.ts` 模拟缺失源、拒绝、取消、裁剪、去重与坐标。真实多屏、Retina、窗口切换和标注穿透未验证 |
| 输入、授权、并发、接管、紧急停止 | `runtime.test.ts`、`tools.test.ts`、`host.test.ts` 覆盖参数、拒绝、过期、审批匹配、并发、取消与快捷键失效。未向真实系统注入输入，未实测接管和系统级快捷键冲突 |
| 语音、模型、编程工具 | `voice-gemini.test.ts` 使用模拟连接，`brain.integration.test.ts` 使用原生 Pi 和隔离后端。真实设备、插话、断网重连、提供方切换与完整编程任务未验收 |
| 浮窗、状态、Markdown 和清理 | `Panel.test.ts` 覆盖原文发送、输入法、预览、双方消息、危险链接和纯文本审批。`e2e/skydive.spec.ts` 在真实 Electron 检查侧栏展开和折叠、单窗口、隔离、非法请求、预览返回、暂停恢复及关闭。未实测最小化后唤醒、异常退出与长期运行 |

### 空闲资源抽样

定向 Electron 用例通过 `getAppMetrics()` 读取 Browser 主进程。各阶段采样间隔按动画帧计。工作集以 KiB 记录。

| 阶段 | SkyDive 窗口 | 主进程工作集 | CPU 抽样 |
| --- | ---: | ---: | ---: |
| 首次唤醒前 | 0 | 601216 | 8.19% |
| 打开胶囊 | 1 | 605008 | 2.94% |
| 关闭后 | 0 | 606624 | 0.20% |

关闭后比首次打开前高 5408 KiB，约 5.28 MiB。启动阶段和测试动作影响采样，此处未统计全部渲染进程，也没有同条件旧版本基线。样本能证明该轮窗口已释放，无法证明长期内存稳定或空闲 CPU 无回归。

### 平台结论

- **macOS arm64** 已验证开发构建、浮窗定向流程、目录打包及本机模块加载。系统授权、真实控制和实时通话未验证。Intel 未实测。
- **Windows** 保留原生输入和 UI Automation 适配。未构建、未实测。高权限窗口、DPI 和设备权限仍有风险。
- **Linux** X11 依赖外部工具与系统辅助功能。Wayland 仅尝试系统允许的观察路径。未构建、未实测，PipeWire、门户及全局快捷键受桌面环境限制。
