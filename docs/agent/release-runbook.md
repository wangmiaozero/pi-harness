# 发布阶段与停止条件

配合根目录 [AGENTS.md](../../AGENTS.md) 使用；全流程遵守根目录的“禁止监控 CI/CD”硬性红线。

## 发布阶段

1. **准备候选**。核对远端 `main`、最新公开版本、同名标签及 Release。解决仍影响候选的已知失败。同步 `package.json` 和 `CHANGELOG.md`，用 `## X.Y.Z — YYYY-MM-DD`，只建有内容的 `### Added` 或 `### Fixed`。
2. **验证并提交**。备好当前平台的 Node、Pi 夹具，启用 `PI_HARNESS_REQUIRE_RUNTIME_TESTS=1`。依次通过类型检查、lint、全量单测、编译、相关 Electron E2E 和 `pnpm security:node --source-only --online --audit --release`。E2E 按 [e2e-and-ci-rerun.md](e2e-and-ci-rerun.md) 复用有效结果，只补测缺口。安全检查须退出码 0 且 `overall`、`dependencyAudit.status` 均为 `PASS`。核对提交与验证内容一致。只授权本地提交时，报告完整 SHA 后停止，不打标签。
3. **推送候选**。获准后只推 `main`，不带标签。报告版本、完整 SHA 和验证结果，结束本轮。候选有改动须重新确认新 SHA。
4. **发布标签**。用户确认该 SHA 的全量 CI 中所有必需检查均已通过并要求发布后，核对提交在远端 `main` 历史中、提交内版本与变更记录匹配且无同名标签或 Release。为该 SHA 创建 `vX.Y.Z` 注释标签，单独推送。报告标签和 SHA 后结束。

## 标签与失败约束

禁止分支与标签同推，禁止移动、删除或覆盖已推标签和已公开 Release。标签推送后发布失败，修复后使用下一补丁版本。
