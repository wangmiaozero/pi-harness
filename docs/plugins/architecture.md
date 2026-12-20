# Harness Plugin architecture

Harness Plugins extend Pi-Harness operations. They are separate from Pi Extensions (native runtime extensions), Skills (instructions/resources), and MCP servers (tools). Native Pi remains the only Agent Runtime. Plugins do not get an Agent Loop, a model client, a Pi configuration writer, or a second scheduler.

```mermaid
flowchart TD
    UI[Harness plugin management] --> IPC[Validated Main IPC]
    IPC --> Host[Plugin lifecycle and permissions]
    Registry[Local registry and content digest] --> Host
    Runtime[HarnessRuntime.onEvent] --> Bridge[Bounded asynchronous event bridge]
    Bridge --> Host
    Host --> Process[Trusted code in a separate utility process]
    Host --> Templates[Validated declarative team templates]
    Templates --> Scheduler[Existing orchestrator and review gates]
    Runtime --> Evidence[Minimized run and trace projections]
    Evidence --> Process
    Process --> Results[Separate plugin evaluations and JSON output]
```

The process boundary isolates normal plugin exceptions, hangs, and exits. It is **not a security sandbox**. See [security](security.md) before enabling code.

## Modules

- `packages/harness-plugin-sdk/`: independent, versioned public TypeScript contract and a build-free ESM `definePlugin` identity helper. The exported manifest schema is also the host’s schema. No Pi SDK or Electron imports. No workspace/package-manager migration is needed.
- `src/shared/harness-plugins/`: strict schemas and management DTOs. Supported event literals are checked against the real Harness event union.
- `src/main/harness/plugins/plugin-registry.ts`: discovery/validation, bounded local file reads, duplicate detection, managed copies, content digests, grants and removal.
- `plugin-host.ts`: lifecycle coordination, event bridge, minimized capability inputs, evaluator results and team materialization.
- `process-host.ts`: bounded request/reply protocol, deadlines, termination and failure isolation.
- `plugin-worker.ts`: separate process entry, SDK registration, subscriptions, disposal and callback dispatch. Never imported into Main or Renderer.
- `electron-process.ts`: Electron utility-process transport. No ambient credential environment is forwarded.
- `src/main/ipc/register-harness-plugins.ts`: native pickers and approval dialog behind the existing trusted-main-frame IPC gate.
- `HarnessPluginsPanel.vue`: management inside Harness, using existing theme tokens and eight locale dictionaries. No sidebar redesign or third-party renderer code.

## Data flow

The bridge subscribes to `HarnessRuntime.onEvent()` only while an active plugin declares events. The synchronous listener validates/project scalars and appends bounded queue entries. `setImmediate` starts asynchronous delivery; no plugin callback runs on the Agent execution stack. Each plugin has its own process and queue. An event callback exception, invalid protocol reply, timeout, or exit marks the plugin failed, detaches its registrations, and disables it durably. Manual evaluator/exporter errors fail the requested operation; an otherwise healthy plugin remains active. Other plugins and Pi execution continue.

A custom evaluator is explicitly invoked against a settled run from the management panel. Its score is supplementary: it cannot alter the core run, built-in evaluation, policy decisions or review verdict. Results are stored separately from native Pi and core Harness data, with at most 200 rows and a one-MiB serialized retention cap.

Exporters receive only authorized, minimized trace spans. The host owns the native save picker and JSON file write. Team contributions create a **pending** orchestration through existing services, in dependency order; users inspect/start it in Agents. Applying a template never dispatches a task automatically.

## Lifecycle

1. **Discover**: a user chooses a local directory; only `plugin.json` and its optional single `.mjs` entry are inspected.
2. **Validate**: strict schema, identifiers, SemVer/API compatibility, contribution permissions, graph validity, regular files and content digest.
3. **Install**: make a managed local copy; initial state is disabled. Installation executes no code.
4. **Enable**: check compatibility and unchanged content. Ask for native permission approval and, for code, explicit unrestricted-code trust.
5. **Activate**: launch/register in the separate process; publish contributions only after a valid handshake. Declarative templates require no code process.
6. **Deactivate**: detach the bridge/queue; attempt bounded disposal and then terminate the process.
7. **Disable**: persist disabled state. Existing digest-scoped approvals are retained for the same bytes.
8. **Uninstall**: disable, remove files, grants and supplementary results. A reinstall needs new approval.

Startup restores enabled plugins only if their digest, compatibility and approvals still match. No network discovery, updates, remote store, account login, hot replacement, native add-on loading API, or automatic restart after failures is provided.

## 赞助商

<table>
  <tr>
    <td width="580" align="center" valign="middle">
      <a href="https://infistar.cc/register?aff=S26RFM4B&ref_source=link" style="color:transparent;background-color:transparent;text-decoration:none;border:none;"><img src="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/assets/infistar-banner.png" width="560" alt="Pi-Harness × Infistar.cc 无限星河" style="color:transparent;background-color:transparent;text-decoration:none;border:none;" /></a>
    </td>
    <td valign="middle">
      Pi-Harness × Infistar.cc 无限星河｜Claude、GPT、Gemini、Grok、DeepSeek 等，一个 Key，只花官方价的零头，省 99%；低至官方 0.1 折，100% 官方纯血，每个模型都能验真；上千线路安全冗余自动切换，200+ 模型、16 个品牌，一个 Key 搞定。<br>
      Pi-Harness 用户通过<a href="https://infistar.cc/register?aff=S26RFM4B&ref_source=link">专属链接</a>注册直接送人民币 5 元：<a href="https://infistar.cc/register?aff=S26RFM4B&ref_source=link">https://infistar.cc/register?aff=S26RFM4B&ref_source=link</a>
    </td>
  </tr>
  <tr>
    <td width="580" align="center" valign="middle">
      <a href="https://cloud.tencent.com/act/cps/redirect?redirect=6871&amp;cps_key=ece2099a1da90c2f7a4a4c437ad623f8&amp;from=console" style="color:transparent;background-color:transparent;text-decoration:none;border:none;"><img src="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/assets/workbuddy-banner.jpg" width="560" alt="腾讯云 WorkBuddy" style="color:transparent;background-color:transparent;text-decoration:none;border:none;" /></a>
    </td>
    <td valign="middle">
      【腾讯云】WorkBuddy 全场景 AI 办公工作台，团队旗舰版低至198元/月<br>
      <a href="https://cloud.tencent.com/act/cps/redirect?redirect=6871&amp;cps_key=ece2099a1da90c2f7a4a4c437ad623f8&amp;from=console">https://cloud.tencent.com/act/cps/redirect?redirect=6871&amp;cps_key=ece2099a1da90c2f7a4a4c437ad623f8&amp;from=console</a>
    </td>
  </tr>
</table>

