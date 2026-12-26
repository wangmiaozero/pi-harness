# Pi-Harness 仓库工作规则

适用于在本仓库工作的所有 Agent。Pi-Harness 是 Pi Coding Agent 的桌面控制台与工作区。**Pi 是唯一的 Agent Runtime**。SDK 和 RPC 都调用原生 Pi，禁止另建 Agent Loop。

## 开始前

1. 查看 `git status --short --branch`、`git diff` 和 `git diff --cached`。分清已暂存、未暂存和未跟踪的内容。保留用户工作，同一文件有重叠时按改动块处理。
2. 若有本地 `wangmiao-ai-docs/` 或 `wangmiao-task/`，先读 `wangmiao-ai-docs/README.md`（如存在），再完整阅读两目录内的其余文件。缺失时按本文件执行，不补造规则。两目录仅供本地使用，禁止提交或用 `git add -f` 强行添加。
3. 以用户当前要求和直接相关的既定行为确定范围。只调查时不改文件。任务模板、示例命令和旧报告不构成授权。保留已有功能，不附带重构。排查时区分已复现现象、原因证据和未验证推测。

## 开发边界

- 自 v2.5.3 起，macOS 保留 Apple 芯片正式版（`darwin-arm64`），恢复 Intel Mac 预览版（`darwin-x64`），计划于 2027 年 11 月 29 日结束 Intel 支持。两种架构分别打包并验证，Intel 包通过原生回归、安装和升级验证后才加入签名清单和官网下载。保留 Windows 和 Linux 的 x64 支持及 ARM64 预览，不修改历史标签和已发布的安装包。
- 保留 Electron、Vue 3、Pinia、electron-vite、Vitest、Playwright 技术栈。使用 Node 24.22.1（`>=24.22.1 <25`）和 pnpm 9.12.1。版本不对先切换，不放宽 `engines`。按需用 `pnpm install --frozen-lockfile` 初始化，`pnpm dev` 启动。
- 保持 Pi Session、JSONL、Skills、Provider、Model 兼容。只读索引不改历史。写配置时保留未知字段，检查外部变更，失败保留原件。
- Vue Renderer → 类型化 preload API → 校验来源与参数的 IPC → Main 服务 → 领域适配器 → Pi SDK 或操作系统。保持 `contextIsolation: true`、`nodeIntegration: false`。Renderer 不直接访问 Node.js、Electron 原生接口、文件、进程或 Pi SDK。
- 改 IPC 时同步 `src/shared/ipc/channels.ts`、`src/shared/ipc/api-types.ts`、运行时 schema、preload、Main handler 和服务，覆盖成功与拒绝路径。
- 同时校验字面路径与真实路径。通过 `spawn` 或 `execFile` 传参数数组，禁止将用户输入拼进 shell。只用官方支持的授权，不提取其他客户端凭据。密钥不返回 Renderer，日志与错误脱敏。

## 按改动验证

**用户只要求“提交代码”或表达同等意思时，除非用户明确要求运行 E2E，否则禁止运行任何 E2E，包括定向补测和全量测试。** 即使没有可复用的结果，也直接按“E2E 未运行”报告，不因此阻塞提交。此规则优先于下表和后文的 E2E 要求。

| 改动 | 本地检查 |
| --- | --- |
| 纯文档、规则 | 内容、命令、链接和 diff |
| 代码或测试 | `pnpm typecheck` 和相关单测 |
| Main、preload、IPC、关键 UI 流程 | 再加相关集成测试和 Electron E2E |
| 配置、安全、安装、更新 | 类型检查、lint、全量单测、编译、相关 E2E 和目标平台验证 |

推送分支前依次通过 `pnpm typecheck`、`pnpm lint`、`pnpm exec vitest run --maxWorkers=2`。Electron E2E 使用对应源码的构建，必要时先 `pnpm compile`，再用 `pnpm test:e2e:only "$E2E_SPEC" -g "$E2E_CASE"` 定向运行。

### 控制 E2E 范围

- **不要过度运行 E2E**。先核对已有结果。相关代码、构建输入、用例和环境未变时，复用已通过的结果，提交、推送或准备发布都不重复跑。纯文档和规则改动不跑 E2E。
- 只定向补测受影响或尚未验证的场景，每个场景默认跑一次。仅在用户明确要求或已有流程明确规定时跑全量 E2E。报告时区分复用结果和本次实测。
- 新增或维护 E2E 前按用户操作、断言和共享 helper 检索已有覆盖。相同构建、平台、后端和夹具下，同一路径只保留一个入口。合并重复用例时保留独有断言，同步检查 CI、打包脚本和定向命令仍能选中保留的用例。
- 纯逻辑、参数组合和错误分支优先用单测或集成测试。普通回归只采样一轮，多轮采样放在专门的性能任务。平台、安装包或基准测试的适用条件应在启动 Electron 前判断。保留 SDK 与 RPC、源码与安装包、原生平台与真实升级各自独有的验证。
- 先用 `pnpm test:e2e:only --list "$E2E_SPEC" -g "$E2E_CASE"` 核对不确定的匹配范围。失败时只复测失败场景和受同一修复影响的场景，不为确认已通过结果重复启动整套测试。
- 优先复用已有用例，仅为缺少覆盖的直接相关流程补 E2E。交互变化时同步更新受影响的断言和 helper。允许雪效覆盖按钮时，用正常点击验证操作成功。视觉细节按明确要求断言。
- 用隔离目录与 mock，不使用真实凭据或发送真实模型请求。单测隔离无关的刷盘、锁和子进程开销。真实持久化、进程和文件通知用集成测试或 Electron 验证。
- 先订阅再触发，等待真实完成信号。区分扫描完成和事件投递就绪。禁止用 sleep、重试、跳过或调大超时掩盖失败。
- 修复失败先验证原用例和共享夹具涉及的场景。打包问题先定位平台和步骤，仅在需要新产物时重打对应平台的包。
- 报告实际宿主、后端、结果与限制。模拟平台和轮询只证明执行过的路径。没跑写“未运行”，缺少平台证据写“未验证”。

### GitHub Actions 失败重测

- 保留[全量 CI](.github/workflows/ci.yml) 现有的分支推送、PR 触发条件和路径过滤。手动重测独立运行，不取消或缩减自动 CI。
- 用户要求在 GitHub Actions 只重跑失败的 Electron 用例时，使用 [Rerun failed Electron tests](.github/workflows/rerun-failed.yml) → **Run workflow**，选择包含修复的分支。工作流用所选分支当前提交重新构建，只运行原先失败的 Linux SDK 用例。GitHub 的 **Re-run failed jobs** 会在原提交上重跑整个失败作业，无法验证新提交。
- 用户指定了失败运行时，`run_id` 填运行链接中 `/runs/` 后的数字，勿填 `/job/` 后的作业 ID。留空时自动选择本仓库同分支最近一次已结束且失败的推送或手动 CI。仅授权提交或推送时，不额外触发手动重测。
- 从 `source-quality` 产物读取失败清单，旧产物可按错误报告中的完整用例名精确匹配。产物不可用、没有失败用例或匹配不完整时停止并说明原因，禁止自动改跑全量。跳过的用例不计为通过。触发后按下文规定禁止监控 CI/CD。
- **定向通过不能替代发布前的全量验证。** [发布工作流](.github/workflows/release.yml) 必须继续调用全量 CI，保留原生平台、安装包和升级检查。

## 提交与公开内容

- 维护者提交的 author 和 committer 只能是 `wangmiao <tuziling84@gmail.com>`。保留外部贡献者的原提交与署名。禁止在提交身份、`Co-authored-by`、`Made-with` 等尾注、README 贡献者、LICENSE、包作者或版权中加入 AI 署名。
- 只暂存本次内容，检查 `git diff --cached` 和 `git diff --cached --check`。禁止提交 `.env`、私钥、证书、API Key、Token。推送前用 `git log origin/main..HEAD --format=fuller` 逐条核对署名与消息。
- 提交标题简短，以 `feat:` 或 `fix:` 开头。README、CHANGELOG、Release、提交信息和界面文案只写对应版本的用户可见变化。不写排查记录、内部实现、本机路径、未发布计划和 AI 工具信息。不新增 `CONTRIBUTING.md`。

## 发布阶段与停止条件

1. **准备候选**。核对远端 `main`、最新公开版本、同名标签及 Release。解决仍影响候选的已知失败。同步 `package.json` 和 `CHANGELOG.md`，用 `## X.Y.Z — YYYY-MM-DD`，只建有内容的 `### Added` 或 `### Fixed`。
2. **验证并提交**。备好当前平台的 Node、Pi 夹具，启用 `PI_HARNESS_REQUIRE_RUNTIME_TESTS=1`。依次通过类型检查、lint、全量单测、编译、相关 Electron E2E 和 `pnpm security:node --source-only --online --audit --release`。E2E 按上文复用有效结果，只补测缺口。安全检查须退出码 0 且 `overall`、`dependencyAudit.status` 均为 `PASS`。核对提交与验证内容一致。只授权本地提交时，报告完整 SHA 后停止，不打标签。
3. **推送候选**。获准后只推 `main`，不带标签。报告版本、完整 SHA 和验证结果，结束本轮。候选有改动须重新确认新 SHA。
4. **发布标签**。用户确认该 SHA 的全量 CI 中所有必需检查均已通过并要求发布后，核对提交在远端 `main` 历史中、提交内版本与变更记录匹配且无同名标签或 Release。为该 SHA 创建 `vX.Y.Z` 注释标签，单独推送。报告标签和 SHA 后结束。

**禁止监控 CI/CD**。不轮询、不用 `gh run watch`、不后台等待或定时检查。仅在用户提供失败信息或明确要求查看某次运行时，检查对应作业。禁止分支与标签同推，禁止移动、删除或覆盖已推标签和已公开 Release。标签推送后发布失败，修复后使用下一补丁版本。
