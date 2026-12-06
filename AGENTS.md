# AGENTS.md

本文件适用于所有在本仓库工作的 AI / Agent（Cursor、Claude、Codex、Copilot 等）。

维护者本地另有 `wangmiao-ai-docs/`（详细规则）和 `wangmiao-task/`（任务计划），两者都不提交到仓库。存在时必须在开始工作前完整阅读，从 `wangmiao-ai-docs/README.md` 开始；不存在时按本文件执行，不要自己编造内容。禁止 `git add -f` 这两个目录。

## 1. 项目
- Pi-Harness 是 Electron + Vue 3 桌面应用，是 Pi Coding Agent 的控制台和工作区。**Pi Coding Agent 是唯一的 Agent Runtime**，不实现第二套 Runtime 或 Agent Loop。
- 工具链：Node 24.22.1（`>=24.22.1 <25`）、pnpm 9.12.1。版本不对先换版本，不改代码、不放宽 `engines`。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

## 2. 工作范围
- 只做当前要求的事，不扩大范围，不顺手重构无关代码。
- 验收以用户当前要求和直接相关的既定产品行为为准。截图、日志和旧断言用于定位问题，不自行追加验收项。
- 开始前看 `git status`，保留与本次无关的未提交修改。
- 不删除已有功能，不破坏 Pi 的 Session、JSONL、Skills、Provider、Model 和现有配置兼容性；读写 Pi 配置时保留不认识的字段。
- 不替换技术栈：Electron、Vue、Pinia、Vitest、Playwright、electron-vite。

## 3. 架构
```text
Vue Renderer → typed preload API → validated IPC → Main service → Domain/Adapter → Pi SDK 或操作系统
```
- Renderer 不能直接使用 Node.js、文件系统、进程执行或 Pi SDK。
- 保持 `contextIsolation: true`、`nodeIntegration: false`。
- 新增 IPC 同时更新 `src/shared/ipc/channels.ts`、`src/shared/ipc/api-types.ts`、preload、Main handler 的运行时校验，并写正向和负向测试。
- 执行命令用 `spawn` / `execFile` 加参数数组，禁止把用户输入拼进 shell 命令。
- 密钥不返回 Renderer，日志要脱敏。禁止提交 `.env`、私钥、证书、API Key、Token。

## 4. 验证
只做与改动相称的验证：

| 改动 | 验证 |
|------|------|
| 纯文档 | 内容和链接正确即可 |
| 普通代码 | `pnpm typecheck` + 相关单元测试 |
| Main / Preload / IPC / UI 流程 | 再加相关 Electron E2E |
| 配置、安全、安装、更新 | `pnpm lint` + 全量单测 + `pnpm compile` + 相关 E2E |

E2E 按受影响的 spec 路径和用例名筛选。先复用已有用例，只补明确要求或确需 Electron 验证的直接受影响流程。

```bash
pnpm typecheck
pnpm lint
pnpm exec vitest run --maxWorkers=2
pnpm compile
pnpm test:e2e:only "$E2E_SPEC" -g "$E2E_CASE"
```

- 改了已有 UI 行为，同步更新直接受影响的旧断言和共用 helper。旧断言与已确认行为冲突时，修正断言。
- 交互 E2E 用正常点击和操作结果验收。允许雪效盖住按钮时，只验证按钮仍可点击且操作成功。视觉细节只在明确要求时断言。
- 禁止用 sleep、retry、skip 或调大超时让测试通过。先注册事件或回调，再触发操作，等待真实的完成信号。
- 单测隔离与断言无关的磁盘刷盘、文件锁和子进程开销。持久化、原生进程和文件通知由对应集成测试或 Electron E2E 验证。
- 文件监听测试要区分扫描完成和事件投递就绪。以实际宿主系统和监听后端报告结果，模拟平台或轮询只验证其实际执行的路径。
- 修复 CI 失败时先验证原失败用例和共用夹具的相关用例，再运行推送要求的本地检查。
- 排查打包失败时，按日志定位失败平台和步骤，先做能确认修复的最小验证。需要新安装包才能验证时，再打受影响平台的包。发布按第 7 节执行。
- 测试用隔离目录和 mock，不用真实凭证，不发真实模型请求。
- 没跑的检查写“未运行”，没验证的平台写“未验证”。

## 5. 作者与提交（不可违反）
- 作者只有 wangmiao `<tuziling84@gmail.com>`。
- 禁止任何 AI 出现在 Git author、committer、`Co-authored-by`、`Made-with`、README 贡献者、LICENSE、`package.json` 的 `author` 中。
- 推送前检查每个待推送提交：`git log origin/main..HEAD --format=fuller`。
- 外部贡献者的原始提交和署名必须保留。
- 提交标题简短，用 `feat:` / `fix:`，只写用户可见的变化。

## 6. 公开内容
README、CHANGELOG、GitHub Release、提交信息、界面文案只写已发布、用户能看到的新增和修复。不写内部实现、排查过程、未发布计划、本机路径或 AI/工具信息。不新建 `CONTRIBUTING.md`。

## 7. 发布
1. 先处理已知且仍影响发布候选的失败，再准备版本。更新 `package.json` 和 `CHANGELOG.md`（`## X.Y.Z — YYYY-MM-DD`，只用 `### Added` / `### Fixed`）。
2. 对待提交的内容依次通过 `pnpm typecheck`、`pnpm lint`、`pnpm exec vitest run --maxWorkers=2`、`pnpm compile` 和受影响的 Electron E2E。发布安全检查 `pnpm security:node --source-only --online --audit --release` 须退出码 0，`overall` 和 `dependencyAudit.status` 均为 `PASS`。
3. **只推 main**，报告版本和完整提交 SHA 后结束本轮。候选有新提交时，以新 SHA 的 CI 结果为准。
4. 用户确认该 SHA 的 CI 全部通过并要求发布后，核对该 SHA 位于远端 `main` 的历史中，且其中的版本和变更记录与 `vX.Y.Z` 对应。给该 SHA 打注释标签并单独推送。报告标签后结束本轮。

**禁止盯 CI/CD。** 推送分支或标签后，不轮询、不运行 `gh run watch`、不安排后台或定时监控。用户提供失败信息或明确要求查看某次运行时，只检查该次运行。

禁止 main 和标签同时推送，禁止给 CI 未通过的提交打标签，禁止移动或覆盖已推送的标签和已公开的 Release；标签推送后发布失败，修复后发下一个补丁版本。
