# Pi-Harness 仓库工作规则

适用于在本仓库工作的所有 Agent。Pi-Harness 是 Pi Coding Agent 的桌面控制台与工作区。

## 硬性红线

- **Pi 是唯一的 Agent Runtime**。SDK 和 RPC 都调用原生 Pi，禁止另建 Agent Loop。
- **用户只要求“提交代码”或表达同等意思时，除非用户明确要求运行 E2E，否则禁止运行任何 E2E，包括定向补测和全量测试。** 即使没有可复用的结果，也直接按“E2E 未运行”报告，不因此阻塞提交。此规则优先于下表及所有 E2E 要求。
- **推送前门禁**：推送分支前依次通过 `pnpm typecheck`、`pnpm lint`、`pnpm exec vitest run --maxWorkers=2`。
- **署名与零 AI 归属**：维护者提交的 author 和 committer 只能是 `wangmiao <tuziling84@gmail.com>`。保留外部贡献者的原提交与署名。禁止在提交身份、`Co-authored-by`、`Made-with` 等尾注、README 贡献者、LICENSE、包作者或版权中加入 AI 署名。
- **禁止监控 CI/CD**。不轮询、不用 `gh run watch`、不后台等待或定时检查。仅在用户提供失败信息或明确要求查看某次运行时，检查对应作业。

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

| 改动 | 本地检查 |
| --- | --- |
| 纯文档、规则 | 内容、命令、链接和 diff |
| 代码或测试 | `pnpm typecheck` 和相关单测 |
| Main、preload、IPC、关键 UI 流程 | 再加相关集成测试和 Electron E2E |
| 配置、安全、安装、更新 | 类型检查、lint、全量单测、编译、相关 E2E 和目标平台验证 |

Electron E2E 使用对应源码的构建，必要时先 `pnpm compile`，再用 `pnpm test:e2e:only "$E2E_SPEC" -g "$E2E_CASE"` 定向运行。

测试编写与隔离底线：
- 用隔离目录与 mock，不使用真实凭据或发送真实模型请求。单测隔离无关的刷盘、锁和子进程开销。真实持久化、进程和文件通知用集成测试或 Electron 验证。
- 先订阅再触发，等待真实完成信号。区分扫描完成和事件投递就绪。禁止用 sleep、重试、跳过或调大超时掩盖失败。

## 提交与公开内容

- 只暂存本次内容，检查 `git diff --cached` 和 `git diff --cached --check`。禁止提交 `.env`、私钥、证书、API Key、Token。推送前用 `git log origin/main..HEAD --format=fuller` 逐条核对署名与消息。
- 提交标题简短，以 `feat:` 或 `fix:` 开头。README、CHANGELOG、Release、提交信息和界面文案只写对应版本的用户可见变化。不写排查记录、内部实现、本机路径、未发布计划和 AI 工具信息。不新增 `CONTRIBUTING.md`。

## 按需查阅

- **Electron E2E 与 GitHub Actions CI**（运行、新增、维护或排查 E2E，修改 CI/发布工作流触发与路径过滤，或手动重跑失败用例）→ 先读 [docs/agent/e2e-and-ci-rerun.md](docs/agent/e2e-and-ci-rerun.md)。
- **发布候选、标签与失败恢复**（准备发布候选、验证/推送候选分支、创建/推送 `vX.Y.Z` 标签，或处理已发布标签/Release 失败）→ 先读 [docs/agent/release-runbook.md](docs/agent/release-runbook.md)。
