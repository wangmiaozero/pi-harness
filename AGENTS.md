# Pi-Harness 仓库工作规则

Pi-Harness 是 Pi Coding Agent 的桌面控制台与工作区。本规则适用于所有开发者和 Agent。路径和命令均以仓库根目录为准。团队共同遵守的规则写入本文件，专项流程可放在 `docs/agent/` 并从本文件链接。

## 硬性红线

- **Pi 是唯一的 Agent Runtime**。SDK 和 RPC 都调用原生 Pi，禁止另建 Agent Loop。
- **后台预下载**。所有主题、更新包及其他预下载均按资源独立计数，每个本地自然日最多尝试 3 次（含首次）。同一资源的并发请求合并，重启保留次数。失败 3 次后当天停止，次日仍需下载时自动继续，逐日执行。无论手动还是自动下载，完成后立即取消对应重试，跨日和重启均不得重复预下载。尊重用户卸载、取消和关闭自动下载的选择。后台失败静默处理，不得阻塞启动或干扰正常使用。手动下载、安装和重试不受该上限限制。
- **用户只要求“提交代码”或表达同等意思时，除非用户明确要求运行 E2E，否则禁止运行任何 E2E，包括定向补测和全量测试。** 即使没有可复用的结果，也直接按“E2E 未运行”报告，不因此阻塞提交。此规则优先于下表及所有 E2E 要求。
- **推送分支前**依次通过 `pnpm typecheck`、`pnpm lint`、`pnpm exec vitest run --maxWorkers=2`。
- **提交署名**。外部贡献者使用自己的 Git 身份，保留其原提交与署名。仅维护者本人的新提交要求 author 和 committer 均为 `wangmiao <tuziling84@gmail.com>`。禁止在提交身份、`Co-authored-by`、`Made-with` 等尾注、README 贡献者、LICENSE、包作者或版权中加入 AI 署名。
- **禁止监控 CI/CD**。不轮询、不用 `gh run watch`、不后台等待或定时检查。仅在用户提供失败信息或明确要求查看某次运行时，检查对应作业。

## 开始前

1. 查看 `git status --short --branch`、`git diff` 和 `git diff --cached`。分清已暂存、未暂存和未跟踪的内容。同一文件按改动块处理，无法安全拆分时说明冲突，不覆盖、丢弃或擅自 stash 用户改动。
2. **检查本地补充规则**。分别检查 `wangmiao-ai-docs/` 和 `wangmiao-task/` 是否存在。
   - **任一目录存在时**，必须先读 `wangmiao-ai-docs/README.md`（如存在），再完整阅读这两个目录内的其余文件。只有一个目录时就读完该目录。与本次任务相关的本地规则和任务清单必须与仓库规则一并执行，不得放宽上述红线。
   - **两个目录均不存在时**，直接按本文件和文中链接的仓库指南工作。无需索取、创建或补写本地资料，不因此阻塞开发。
   - 两个目录仅供本地使用。保持 Git 忽略，禁止提交或用 `git add -f` 强行添加。
3. 按当前请求确定范围。只调查时不改文件，修复时从用户操作追到实际调用点，保留无关功能与交互，不附带重构。区分修改、提交、推送、发版、回复和合并 PR 的授权。阅读任务模板不会启动任务，示例命令和旧报告不构成授权。
4. 需要运行项目时，用 `node --version` 和 `pnpm --version` 核对 [Node 24.22.1](.nvmrc) 与 [pnpm 9.12.1](package.json)。版本不对先切换，不放宽 `engines`（`>=24.22.1 <25`）。按需运行 `pnpm install --frozen-lockfile` 和 `pnpm dev`。调试时可将 `PI_HARNESS_PI_CONFIG_DIR` 指向[示例配置](fixtures/mock-pi/)的隔离副本绝对路径。

## 代码入口与 IPC

沿用 Electron、Vue 3、Pinia、electron-vite、Vitest 和 Playwright。按 Vue 组件或 Store → preload → IPC → Main 服务 → 领域适配器 → 原生 Pi 或操作系统追踪调用。

1. 在 [channels.ts](src/shared/ipc/channels.ts) 统一定义频道，同步 [API 类型](src/shared/ipc/api-types.ts) 和[运行时 schema](src/shared/schemas/)。请求用 `invoke('<领域>:<动作>')` 生成 `pi-harness:` 前缀。
2. [preload](src/preload/index.ts) 通过 `contextBridge` 暴露最少的方法。主窗口从 [useApi.ts](src/renderer/src/composables/useApi.ts) 访问 `window.piSwitch`。浮层、桌宠各自限制权限。保持 `contextIsolation: true`、`nodeIntegration: false`。Renderer 不直接访问 Node.js、Electron 原生接口、文件、进程或 Pi SDK。
3. 主窗口特权请求经 [createTrustedIpcMain](src/main/ipc/trusted-ipc.ts) 注册，只接受当前主窗口的主 frame。在 [register.ts](src/main/ipc/register.ts) 或对应领域的 handler 中使用 `wrap`，产生副作用前用 `parseInput` 或领域 schema 校验参数，服务再核对权限和目标范围。
4. 返回 `{ ok: true, data }` 或 `{ ok: false, error }`。沿用 [AppError](src/main/services/errors.ts) 和稳定错误码。测试正常调用、非法参数、未授权来源和错误脱敏，断言拒绝时没有写文件、执行命令或发送请求。

## 数据与安全

- 保持 Pi Session、JSONL、Skills、Provider、Model 兼容。应用自有状态放在[独立存储](src/main/services/metadata-store.ts)。更新 `models.json`、`settings.json` 时只改目标字段，保留未知字段和显式值。按现有协议核对基线与外部变更、备份、写入并验证临时文件、原子替换。冲突或失败保留原件。删除前确认级联范围，验证引用和无关数据。
- 将 Renderer 输入、配置、远端响应、包元数据和进程输出视为不可信，检查结构、大小、标识和权限。文件访问与解压同时校验字面路径和真实路径，防止绝对路径、`..` 和符号链接越界。
- 通过 `spawn` 或 `execFile` 传参数数组，限制超时和输出量。禁止将用户输入拼进 shell，禁止新增任意命令 IPC、`exec` 或 `shell: true`。
- 只用官方支持的授权。CLI 状态探测不授予调用权限，不提取或复用其他客户端凭据。托管密钥使用 Keychain 或 `safeStorage`，核对所属端点，迁移不新增明文备份。已保存的密钥不返回 Renderer。使用[统一日志](src/main/services/logger.ts)，日志和错误递归脱敏，错误响应去除堆栈和完整命令。

## 按功能检查回归

只检查本次改动涉及的行为。用户明确要求改变其中一项时，保留其余约定。

| 功能与入口 | 需要保留的行为 |
| --- | --- |
| [导航](src/renderer/src/components/layout/Sidebar.vue)与[工作区](src/renderer/src/stores/workspace.ts) | 52px 导航栏上方依次为 Home、Images、Models，More 只放 Git、AI Sessions、Capabilities，底部为 Settings。保留侧栏宽度和折叠记忆。顶部新会话在默认工作区持久化，项目草稿未选中持久会话时不显示文件树。 |
| [文件监听](src/main/workspace/workspace-watcher-service.ts)与编辑 | 返回首页避免全项目 Git 扫描，进入 Git 页仍要加载状态。更新可见的已展开节点，旧请求不得覆盖新目录或会话。文本编辑保留显式保存、未保存提示和外部冲突保护。超大、二进制和媒体文件只读预览。 |
| [会话索引](src/main/sessions/session-metadata.ts)与消息 | 只读索引不创建可写会话、不改历史。保留 Pi 的标识、父会话、名称、首条消息、计数和顺序。图片全程使用 `{ type: 'image', data: string, mimeType: string }`，仅在协议适配层转换。验证发送、JSONL 重载、缩略图、历史和导出。 |
| [工具预设](src/shared/workspace/tool-presets.ts)与[执行](src/main/agent/runtime.ts) | 未设置时用 `full`，保留用户默认值、会话选择和自定义工具。Main 强制执行权限。`none` 进入 Plan 仍关闭工具。`read-only` 或 Plan 禁止写入和任意命令，自动批准、扩展与 MCP 均不能绕过。退出时只恢复原已启用且仍注册的扩展。取消审批后不执行。 |
| [Provider](src/main/services/provider-service.ts) 与[账户](src/main/services/chatgpt-accounts.ts) | 多个 Provider 可并存，旧 `enabled` 不限制选择。区分配置、授权、可选、可见和默认状态。ChatGPT 默认路由只使用明确允许的同模型备用账户，恢复会话保留绑定。区分估算用量、可用额度和实际账单。 |
| [能力管理](src/main/capabilities/)与[桌宠](src/shared/pet/resolver.ts) | 推荐 Skill 复用已有安装、校验、启停、更新和卸载流程。目录安装只接受可信目录 ID，Renderer 不指定任意 URL、命令或路径。主题、看板娘和桌宠只读运行状态，动画结束后重新判定，缺资源时局部降级。 |
| [环境安装](src/main/environment/environment-manager.ts) | Main 统一探测 Node、npm、pnpm、Pi 和 PATH。Windows 安装须经确认，展示进度和日志，失败释放锁，支持取消。覆盖 `.exe`、`.cmd`、`.bat`，安装后刷新 PATH 和缓存，重新定位并验证 `pi --version`。 |

### 模型默认值

- 分开建模 Provider、协议和模型。更新默认值时按精确 ID、渠道、地区和协议核对官方原文，记录来源和日期。区分上下文、最大输入、输出上限和单次请求预算。逐项核实视觉、工具、流式及推理档位，缺少依据时保留未确认项。
- 最新型号维护在 [current-models.json](src/shared/constants/current-models.json)，兼容型号维护在 [common-models.json](src/shared/constants/common-models.json)。[模型表单](src/renderer/src/views/ModelsView.vue)与 [Main 服务](src/main/services/model-service.ts) 共用 [resolveModelDefaults](src/shared/constants/provider-presets.ts)。仅在新建或主动换型号时补缺省值，保留已有显式值、自定义档位和 `null` 限制。
- 发现模型优先采用端点报告的限额。手输未知 ID 时保留可编辑初值 128000 / 8192，最大输出不超过上下文，不默认开启视觉或推理。验证手输、选择、切换 Provider、保存回读及旧 ID 兼容。能力或限额变化时还要验证 SDK 与 RPC 下的[长对话恢复](e2e/long-conversation.spec.ts)。

### 国际化与 README

- 界面文案走 [i18n](src/renderer/src/i18n/index.ts)，以英文键和结构为基准。新增键同步覆盖 [APP_LANGUAGES](src/shared/constants/language.ts) 中除 `auto` 外的八种语言，保留插值、复数和转义。改名或删除时同步静态和动态引用。原生菜单沿用 `toNativeMenuLocale`。
- 改界面文案运行 `pnpm typecheck` 和 `pnpm exec vitest run src/renderer/src/i18n`。改语言解析时加测 [language.test.ts](src/shared/constants/language.test.ts)。
- 用 `git ls-files 'README*.md'` 确认根目录文档清单。功能介绍、安装步骤和贡献者信息同步所有译本，包括西班牙语。保留各语言的锚点、图片、头像和 PR 链接。

## 按改动验证

多类改动合并检查。纯提交遵守开头的 E2E 禁令，推送与发布另有门禁。

| 改动 | 本地检查 |
| --- | --- |
| 纯文档、规则 | 核对内容、命令、链接和 diff，运行 `git diff --check`，不跑应用测试 |
| 代码或测试 | `pnpm typecheck` 和 `pnpm exec vitest run "$TEST_FILE"`，将 `TEST_FILE` 设为相关测试路径 |
| 主题、看板娘 | 在代码检查基础上加 `pnpm compile` |
| Main、preload、IPC、关键 UI 流程 | 在代码检查基础上加相关集成测试和定向 Electron E2E |
| 配置、安全、安装、更新 | 依次通过推送前的三项检查、`pnpm compile`、相关 E2E 和目标平台验证 |

- 运行、编写或排查 E2E，修改 CI 或发布工作流的触发条件与路径过滤，或手动重跑失败用例前，先读 [Electron E2E 与 CI 重测指南](docs/agent/e2e-and-ci-rerun.md)。代码、构建输入、用例、夹具和环境未变时复用通过结果，只补测受影响或未覆盖的场景。
- `pnpm test:e2e:only "$E2E_SPEC" -g "$E2E_CASE"` 复用 `out/`。将两个变量分别设为 spec 路径和用例标题正则。源码或构建输入变化后先 `pnpm compile`。仅在用户明确要求或既有流程明确规定时运行全量 E2E。
- 验证原生运行时或准备发布候选时，先用 `pnpm runtime:verify` 核对当前平台的 Pi 和 Node 夹具，缺失或版本不符时按授权运行 `pnpm runtime:prepare`。此类任务在全量单测前设置 `PI_HARNESS_REQUIRE_RUNTIME_TESTS=1`。

### 测试隔离与结果

- 复用已有用例和夹具，使用隔离目录和模拟 Provider，不读取真实配置或凭据，不发送真实模型请求。单测隔离无关的刷盘、锁和子进程开销。真实持久化、进程和文件通知用集成测试或 Electron 验证，结束后关闭监听和进程再清理目录。
- 先订阅再触发，等待真实完成信号。区分扫描完成与事件投递就绪。桌面交互优先用角色和稳定的 test ID，正常点击并断言结果。禁止用强制点击、sleep、重试、跳过或调大超时掩盖失败。
- 先复验原失败用例和受影响的共享夹具。交付时复查 diff，说明改动、实际命令、通过与跳过数量、失败原因和未覆盖范围。区分本次实测、复用结果、未运行和未验证。排查时区分复现现象、因果证据和推测，注明实际宿主、架构与后端。模拟平台和打包成功不能证明实机安装或升级成功。

## 提交与公开内容

- 仅在获准提交时暂存本次改动，保留用户原有暂存内容。检查 `git diff --cached` 和 `git diff --cached --check`。禁止提交 `.env`、私钥、证书、API Key、Token 或本地笔记和任务模板。
- 提交前用 `git var GIT_AUTHOR_IDENT`、`git var GIT_COMMITTER_IDENT` 核对身份。推送前用 `git log origin/main..HEAD --format=fuller` 逐条核对署名、消息和自动尾注。发现已推送的问题先报告，不擅改历史。
- 提交标题采用“英文类型＋全角冒号＋简短中文摘要”的格式。新增功能用 `feat：`，修复问题用 `fix：`，冒号后不加空格。例如 `fix：在待处理的重新加载操作之后，对已完成的存档进行核对与整合`。
- README、CHANGELOG、Release、提交信息和界面文案只写对应版本的用户可见变化。不写排查记录、内部实现、本机路径、未发布计划和 AI 工具信息。不新增 `CONTRIBUTING.md`。
- PR 说明问题、用户可见变化和验证结果。获准合并外部 PR 后，先审查、验证并处理冲突，再正式合并并确认状态为 `Merged`。不得复制补丁后关闭原 PR。合并后同步各语言 README 的贡献者头像、PR 链接与致谢。

## 平台与发布

- 自 v2.5.3 起，macOS 保留 Apple 芯片正式版（`darwin-arm64`），恢复 Intel Mac 预览版（`darwin-x64`），计划于 2027 年 11 月 29 日结束 Intel 支持。两种架构分别打包并验证，Intel 包通过原生回归、安装和升级验证后才加入签名清单和官网下载。保留 Windows 和 Linux 的 x64 支持及 ARM64 预览，不修改历史标签和已发布的安装包。
- 准备、验证或推送发布候选，创建或推送 `vX.Y.Z` 标签，处理发布失败前，先读[发布指南](docs/agent/release-runbook.md)。推送候选时只推 `main`，报告完整 SHA 后结束。用户确认该 SHA 必需的 CI 检查全部通过并明确要求发布后，才单独推送注释标签。
