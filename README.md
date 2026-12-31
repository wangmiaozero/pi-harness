<div align="center">

<img src="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/assets/pi-harness-logo.gif" width="520" alt="Pi-Harness">

### The Operational Superset of Pi Coding Agent

**Observe, control, and orchestrate native Pi agents in one desktop workspace.**<br>
Pi still runs every agent. Pi-Harness adds the workspace, run history, recovery and agent teams around it,<br>
and your Pi sessions, configuration, Skills and extensions keep working inside and outside the app.

`Pi Coding Agent ⊂ Pi-Harness`

[![Release](https://img.shields.io/github/v/release/wangmiaozero/pi-harness?label=release&color=111111)](https://github.com/wangmiaozero/pi-harness/releases) [![Stars](https://img.shields.io/github/stars/wangmiaozero/pi-harness?style=flat&color=111111)](https://github.com/wangmiaozero/pi-harness/stargazers) [![CI](https://github.com/wangmiaozero/pi-harness/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/wangmiaozero/pi-harness/actions/workflows/ci.yml) [![License](https://img.shields.io/badge/license-AGPL--3.0--only-111111)](LICENSE)<br>
![macOS](https://img.shields.io/badge/macOS-000000?logo=apple&logoColor=white) ![Windows](https://img.shields.io/badge/Windows-0078D4?logo=windows&logoColor=white) ![Linux](https://img.shields.io/badge/Linux-FCC624?logo=linux&logoColor=black)

**[Download](https://github.com/wangmiaozero/pi-harness/releases)** &nbsp;·&nbsp; **[Watch](#watch)** &nbsp;·&nbsp; **[Features](#features)** &nbsp;·&nbsp; **[Harness Plugins](#harness-plugins)** &nbsp;·&nbsp; **[Docs](#documentation)** &nbsp;·&nbsp; **[Changelog](CHANGELOG.md)**

**English** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja-JP.md) · [한국어](README.ko-KR.md) · [Русский](README.ru-RU.md) · [Français](README.fr-FR.md) · [Deutsch](README.de-DE.md) · [Español](README.es-ES.md)

<br>

<img src=".github/assets/pi-harness-hero.png" width="900" alt="Pi-Harness workspace showing the project sidebar and a conversation about keyboard shortcuts">

</div>

<br>

## Sponsors

<table>
  <tr>
    <td width="580" align="center" valign="middle">
        <a href="https://infistar.cc/register?aff=S26RFM4B&amp;ref_source=link" style="color:transparent;background-color:transparent;text-decoration:none;border:none;"><img src="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/assets/infistar-banner-en.png" width="560" alt="Pi-Harness × Infistar.cc" style="color:transparent;background-color:transparent;text-decoration:none;border:none;" /></a>
    </td>
    <td valign="middle">
      <strong>Pi-Harness × Infistar.cc | Claude, GPT, Gemini, Grok, DeepSeek &amp; more, one key, a fraction of official prices</strong><br>
      💥 Up to 99% off: from 0.1x official pricing<br>
      ✅ Official upstreams, 100% genuine models: no downgrades, no dilution, every model verifiable<br>
      ⚡ 1,000+ redundant routes with automatic failover: one route stumbles, the next takes over<br>
      🧩 200+ models from 16 brands: text, image and video with one key<br>
      🏆 Recommended by 100+ top open-source projects, the largest with 100k+ stars<br>
      🎯 Run Pi-Harness coding agents across Claude, GPT and Gemini with one key, at a fraction of official prices<br>
      🎁 Pi-Harness users: sign up through the exclusive link and get CNY 5 free<br>
      <a href="https://infistar.cc/register?aff=S26RFM4B&amp;ref_source=link">https://infistar.cc/register?aff=S26RFM4B&amp;ref_source=link</a>
    </td>
  </tr>
  <tr>
    <td width="580" align="center" valign="middle">
        <a href="https://tokenarmy.shop/r/TA-7FBJU-NUSUC" style="color:transparent;background-color:transparent;text-decoration:none;border:none;"><img src="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/assets/tokenarmy-banner.png" width="560" alt="Pi-Harness × TokenArmy" style="color:transparent;background-color:transparent;text-decoration:none;border:none;" /></a>
    </td>
    <td valign="middle">
      <strong>Pi-Harness × TokenArmy</strong><br>
      <strong>Claude Pro 日租</strong> · 独享账号，低至 $1.34/天，不封号<br>
      <strong>Claude API 按量计费</strong> · 低至官方价格 1.25 折，失败不扣费<br>
      <a href="https://tokenarmy.shop/r/TA-7FBJU-NUSUC">Pi-Harness 用户专属注册链接</a><br>
      <em>价格与服务以 TokenArmy 平台规则为准。</em>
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

## Is Pi-Harness for you?

[Pi Coding Agent](https://github.com/earendil-works/pi) works well in a terminal. On real projects you soon want more: to see what each run actually did, to get back to a good state when a run goes wrong, and to split a bigger job across several agents. Pi-Harness puts all of that in one desktop app, on top of the same Pi:

- Open [SkyDive](./docs/skydive.md) from the bottom of the sidebar to talk, share a screen or request desktop actions. Sharing starts in observation mode.
- **See every run**: Runs, Trace, Replay and Evaluation show tool activity, compare outcomes, and let you investigate failures from recorded evidence.
- **Keep work recoverable**: Policy, Budget, Checkpoints and Recovery set tool permissions and spending limits, keep recovery points, and let you resume, fork or retry.
- **Coordinate a team**: Agent Teams, Task DAG and Worktrees assign dependent tasks, pass results between Pi agents, and keep each agent's changes separate.
- **Stay on native Pi**: Pi runs the agent loop, sessions, context, tools, models and thinking. Pi-Harness manages them visually, and you can keep using Pi outside the app.

It's for you if you use Pi on real projects and want to see, steer and coordinate its work from one window. If one chat in a terminal is all you need, Pi on its own is enough.

Runs on macOS, Windows and Linux. Community installers bundle Pi and Node.js, so there is nothing else to install first.

<a id="watch"></a>

## Watch

<video controls preload="metadata" width="900" poster="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/public/videos/pi-harness-demo.webp">
  <source src="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/promo/pi-harness-demo.mp4" type="video/mp4">
  Your browser does not support embedded video.
</video>

[▶ Watch the Pi-Harness demo](https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/promo/pi-harness-demo.mp4)
<a id="download"></a>
<a id="get-started"></a>

## Quick start

**1 · Install.** Download the installer for your system from **[GitHub Releases](https://github.com/wangmiaozero/pi-harness/releases)**:

| | |
| :-- | :-- |
| **macOS** | The `.dmg` for Apple Silicon (`arm64`). Open it and drag Pi-Harness to Applications |
| **Intel Mac** (x86_64) | Preview from v2.5.3. Download and reinstall the `-x64.dmg` package. Support is scheduled to end on November 29, 2027. |
| **Windows** | The x64 `.exe` installer. Run it and choose an installation directory |
| **Linux** | The x64 `.AppImage`. Make it executable, then open it |

```sh
chmod +x "./Pi-Harness-VERSION.AppImage"   # replace VERSION with the downloaded version
./Pi-Harness-VERSION.AppImage
```

<sub>Installers include Pi, Node.js, npm and npx: you don't need to install Pi or Node.js, clone this repository or install pnpm. Release validation covers macOS Apple Silicon, Windows x64 and Linux x64, and each release's verified results decide which platforms it ships for. Linux validation targets Ubuntu 24.04; other distributions and FUSE or desktop integration need their own checks. Windows and Linux ARM64 are preview targets. Older packages may have different requirements, so follow the notes for the version you download. macOS builds are ad-hoc signed and Windows installers are unsigned: see <a href="#verify-your-download">Verify your download</a>.</sub>

**2 · Check the environment.** Launch Pi-Harness and check the environment in Overview.

**3 · Choose a model.** Open **Free Models** in the chat model picker to try Kilo. To use your ChatGPT subscription, open **Models → New provider → ChatGPT** and sign in through your browser. You can also configure a provider with an API key.

**4 · Start working.** Start a standalone chat or open a project, then start or resume a Pi session and work with conversations, files and Git in one window. Open **Workspace → Tools → Harness / Agents** to inspect runs or coordinate a team.

<a id="verify-your-download"></a>

### Verify your download

Community releases are free. macOS packages use **ad-hoc signing without Apple Developer ID or notarization**. Windows installers are **unsigned** and may show SmartScreen warnings. Verify the official download source and checksum before allowing the app to open. If macOS blocks the first launch, use **System Settings → Privacy & Security → Open Anyway** for that app. Keep system security protections enabled.

Download `SHA256SUMS` alongside the installer, calculate the hash of your file and compare it with the same filename in the list (replace `VERSION` and the architecture with your download's values):

```sh
shasum -a 256 "Pi-Harness-VERSION-arm64.dmg"   # Apple Silicon
shasum -a 256 "Pi-Harness-VERSION-x64.dmg"     # Intel Mac
sha256sum "Pi-Harness-VERSION.AppImage"        # Linux
```

```powershell
Get-FileHash ".\Pi-Harness-Setup-VERSION.exe" -Algorithm SHA256   # Windows
```

<sub>SHA256 checks consistency with the checksum list; it does not independently prove publisher identity. Use the official <a href="https://github.com/wangmiaozero/pi-harness/releases">GitHub Releases</a> page, and report suspected vulnerabilities privately to <a href="mailto:tuziling84@gmail.com">tuziling84@gmail.com</a>. Community builds check for new versions in the app. The reminder downloads the signed package and shows progress. On macOS it replaces the installed app and restarts. Windows and Linux still install that package by hand. Unattended automatic installation stays disabled until cross-version installation is verified, and existing installations keep their previous update behavior. See <a href="docs/release/community-release.md">Community Release</a> and <a href="docs/release/update-strategy.md">update details</a>.</sub>

<a id="architecture"></a>

## How it fits together

Pi owns execution and native sessions. Harness observes each run and applies policies, budgets, checkpoints, recovery and evaluation around it. Agent teams use the same Pi execution engine. Conversation history and project architecture are workspace tools, and themes customize the look. The diagram shows module relationships, not class inheritance.

```mermaid
flowchart TD
    subgraph Desktop["Pi-Harness Desktop"]
        W["Visual Workspace"] --> H["Harness Control Plane"]
        A["Agent Teams / Task DAG"] --> H
        W --> G["Files / Git / Worktrees"]
        A --> G
        C["Providers / Models / Skills / MCP"]
    end
    H --> P["Native Pi Coding Agent"]
    C --> P
    P --> M["Model Providers"]
```

<a id="pi-vs-pi-harness"></a>

<details open>
<summary><b>Native Pi and Pi-Harness</b>, capability by capability</summary>

<br>

| Capability               | Native Pi | Pi-Harness                 |
| ------------------------ | --------- | -------------------------- |
| Agent Runtime            | Yes       | Native Pi                  |
| Agent Loop               | Yes       | Native Pi                  |
| Sessions                 | Yes       | Yes + visual management    |
| Context                  | Yes       | Yes + inspection           |
| Compaction               | Yes       | Yes + visual control       |
| Steering                 | Yes       | Yes                        |
| Follow-up                | Yes       | Yes                        |
| Models                   | Yes       | Yes + manager              |
| Thinking                 | Yes       | Yes + visual control       |
| Tools                    | Yes       | Yes + selection and policy |
| Skills                   | Yes       | Yes + manager              |
| Extensions               | Yes       | Yes + manager              |
| Packages                 | Yes       | Yes + manager              |
| MCP / Codemode           | Yes       | Yes + selection and policy |
| Runs                     | —         | Yes                        |
| Trace                    | —         | Yes                        |
| Replay                   | —         | Yes                        |
| Run Compare              | —         | Yes                        |
| Evaluation               | —         | Yes                        |
| Policy                   | —         | Yes                        |
| Budget                   | —         | Yes                        |
| Checkpoints              | —         | Yes                        |
| Recovery                 | —         | Yes                        |
| Diagnostics              | —         | Yes                        |
| Regression               | —         | Yes                        |
| Artifacts                | —         | Yes                        |
| Multi-Agent              | —         | Yes                        |
| Task DAG                 | —         | Yes                        |
| Handoff                  | —         | Yes                        |
| Review Gates             | —         | Yes                        |
| Worktree isolation       | —         | Yes                        |
| Project architecture map | —         | Yes                        |

</details>

<a id="features"></a>

## What it does

### Workspace, files and Git

Start a standalone chat, or open a project and resume a Pi session. Follow streaming replies, thinking, tool calls, images and changed files; choose the model, thinking level and tools, or compact the conversation. Opening Harness or Agents from Workspace Tools keeps your conversation and draft. Each conversation remembers its tool selection.

Browse and search files, preview media and documents, and edit readable text with syntax highlighting, line numbers, find, undo/redo, explicit save and external-change conflict protection. Git gives you diffs, history, activity graphs, commits, optional AI commit messages and worktrees.



<a id="harness"></a>

### Harness control plane

Every Pi run leaves a record you can inspect, compare and recover from.

| | |
| :-- | :-- |
| **Observe** | Runs, Trace, Replay, timelines and tool activity. Compare runs and follow forks and retries in the Run Tree |
| **Measure** | Tokens, cost and duration for each run, plus artifacts and project statistics |
| **Control** | Tool policies and per-run budgets. Create checkpoints, then resume, fork or retry work |
| **Check** | Evaluation, Diagnostics and regression baselines check results and investigate failures from recorded run evidence |



<a id="multi-agent"></a>

### Multi-agent orchestration

Open **Workspace → Tools → Agents** to coordinate Pi agents with reusable teams and templates. Assign tasks with dependencies and priorities, schedule them manually, sequentially or in parallel, pass results and artifacts to the next task, and add review gates. Worktrees keep each agent's changes separate. Budgets, conflict hints, and pause, resume, abort, retry, skip and reassign controls help you manage the work.



<a id="conversation-history"></a>

### Universal conversation history

Browse Claude Code, Codex (including desktop and archived conversations), Cursor, Cursor Agent, Gemini CLI, OpenCode and Pi history together. Search, filter by source, project or date range, and add custom history folders.

Open the original conversation read-only, preview a handoff, and edit the next instruction before continuing in a new Pi chat under the same project. Browsing, local previews and scan retries use no model tokens; optional AI summaries use your configured model only when you ask for them.



<a id="project-architecture"></a>

### Project architecture map

Open Architecture in Workspace to explore modules, dependencies, entrypoints and source references. Filter by package, focus on a module, page through the map, zoom or go fullscreen. Save analysis snapshots, see when source changes make them stale, and export JSON, offline HTML or the current view as PNG.

| | |
| :-- | :-- |
| **Local first** | Analysis runs locally and uses no model tokens; AI descriptions are optional |
| **Coverage** | JavaScript, TypeScript and Vue imports are analyzed locally; other supported languages get a file-level index. Each analysis shows its coverage and limits |
| **Scope** | Maps describe supported static dependencies; they are not a complete function-call graph |


<a id="providers-and-models"></a>
<a id="skills-extensions-packages-and-mcp"></a>

### Providers, models and Skills

| | |
| :-- | :-- |
| **Providers** | Configure Pi-compatible providers with presets or custom endpoints, manage credentials, discover models where supported, test connections and choose your chat model. The Providers tab has shortcuts for ChatGPT, Claude, Gemini and the local gateway. Turn on **Gateway** in the provider list when a provider cannot use tools and reasoning together. Failed connection tests explain the cause and what to try, and the automatic proxy also uses the proxy set in your shell. |
| **Sign in with ChatGPT** | Connect your ChatGPT subscription in the browser and choose its models in chat. Manage each connected Codex account alongside API providers, see its remaining allowance and use a reset card when available. Turn on **⚡ Fast** in the thinking row of the model picker for faster replies on supported GPT models. |
| **Models, usage and quota** | Filter configured models by provider, choose the default model and review recorded requests and token usage. The usage page also shows available API balances and subscription quotas. Choose which models appear in the chat model picker with **Shown**, or use **Show latest models** to keep only each provider's newest models. |
| **Free Models** | Choose a Kilo model directly in the chat model picker. No account or API key is required. Availability and limits depend on Kilo. The first selection shows a privacy notice. |
| **Images** | Use supported image models for text-to-image or image editing, then download the results |
| **Skills** | Browse built-in and local Skills and edit them. Type `@` in the composer to search and invoke an installed Skill |
| **Packages and extensions** | Manage Pi packages and extensions from Capabilities. Optional add-ons such as [Superpowers](https://github.com/obra/superpowers) install, update or uninstall only when you choose |



<a id="mcp-marketplace"></a>

### MCP servers and marketplace

Open **Settings → MCP** to add local-command or HTTP servers, filter by **All / Global / Project**, choose a project, and edit or enable each server in its own scope. Scan configurations from other tools and review them before importing.

The marketplace has **15 built-in server templates**, including Memory, Context7, Playwright, Filesystem and GitHub, plus search and pagination for the official MCP registry. Preview the configuration and destination before saving. Templates are there to install; they are not all enabled by default. Imported and registry entries are saved disabled, so you can finish configuring them first.

Pi-Harness supports user-defined MCP servers through its built-in MCP configuration interface. Third-party services do not need to be hardcoded into the official catalog.

The built-in MCP catalog is a curated collection maintained by the Pi-Harness project. Pull requests that only add third-party service endpoints for promotional or distribution purposes are generally not accepted.

Users are encouraged to configure third-party MCP servers through the custom MCP interface or the existing MCP marketplace.

Choose **+ Custom MCP → JSON** and preview the local Stdio and remote HTTP examples below. Replace the sample package and address with trusted values. Imported servers stay disabled until you enable them.

```json
{
  "mcpServers": {
    "my-local-mcp": {
      "command": "npx",
      "args": ["-y", "example-mcp-server"],
      "env": { "API_KEY": "${MY_API_KEY}" },
      "enabled": false
    },
    "my-remote-mcp": {
      "type": "http",
      "url": "https://example.com/mcp",
      "headers": { "Authorization": "Bearer ${MCP_API_KEY}" },
      "enabled": false
    }
  }
}
```


<a id="agent-settings"></a>

### Agent settings

**Available in v2.2.10 and later.** Check the release notes for availability in downloaded installers.


<a id="realtime-voice"></a>

### Realtime voice

Talk to your workspace with **OpenAI Realtime, Gemini Live or Codex Live**. Use a supported provider account or a separate API key; Codex Live uses your existing Codex sign-in in Pi. Service availability and charges depend on your account.

1. Open **Settings → Realtime voice**, enable voice, choose the service and account, and save.
2. In a workspace conversation, click the waveform button beside the composer.
3. Review the target conversation and optional context sharing, select **Start realtime voice** and allow microphone access.
4. Mute, view transcripts or end the call from the floating controls, even after you move to another page.

Sharing recent context is off by default. When you turn it on, it includes only the last six plain-text messages, without attachments or tool results. Work requests from a call are sent to the work conversation only after you review them.


<a id="remote-hosts"></a>

### Remote hosts

Pair a host running **pi-host** from **Settings → Remote hosts** with its address and pairing token. Connect or disconnect hosts, browse their projects and sessions, view conversations, send prompts and respond to approval requests. The remote host must already be running and reachable.

<a id="desktop-companion"></a>

### Desktop companion

Enable an installed desktop pet in **Settings → Desktop Pet** to see thinking, tool activity, waiting and completion feedback on your desktop. It is off by default and stays available when the main window is minimized.

While idle, choose from 193 actions in a searchable right-click menu. During tasks, manual interactions pause, and dragging keeps the task animation going. Import local pet packs and adjust size, opacity and bubbles with sliders.



<a id="themes-and-custom-skins"></a>
<a id="screenshots"></a>

### Themes and custom skins

Choose classic palettes, Ming themes, Starship Cockpit, macOS 27 backgrounds or an imported custom skin. New installations start in **Soft Light**. Customize chat display names, app icons, local background images, window and screen glow, and the input flame effect. A startup animation accompanies the environment check.

Character themes and desktop pets are optional packs. Open **Settings → Resource Market** to install one `@piharness` pack at a time from the GitHub catalog. The app starts without a network connection. A previously selected theme or pet is kept while its files are not installed yet, and the workspace uses the base appearance until you install that pack. See [docs/market/MARKET.md](docs/market/MARKET.md).

**Create your own skin** with the [Pi-Harness Custom Skin Starter](https://github.com/wangmiaozero/pi-harness-skin-starter):

1. Use the starter repository as a template, or download it.
2. Open it with your coding agent and describe the style you want with the included prompt.
3. Import the finished project from **Settings → Theme → Import Skin**.

The multilingual starter includes guidance for colors, previews, wallpapers and optional character artwork. Keep your skin in its own repository to update and share it on its own.



<a id="harness-plugins"></a>

### Harness plugins

**Plugin SDK v1.0.0 · Included starting with Pi-Harness v2.2.6.** Plugins extend the operations around the agent, next to the ways Pi itself is extended:

| Extension | Purpose |
| :-- | :-- |
| **Pi Extensions** | Extend the Pi agent itself |
| **Skills** | Give the agent instructions and workflow knowledge |
| **MCP** | Connect the agent to tools and external services |
| **Harness Plugins** | Extend Pi-Harness operations around the agent |

Contribute **Harness Event Subscribers, Custom Evaluators, Trace Exporters and Agent Team Templates**. Evaluations are supplementary, exports use authorized JSON data, and team templates create pending workflows for you to inspect and start. Try the maintained SDK examples: [Run Metrics](examples/harness-plugins/run-metrics/plugin.json), [Quality Evaluator](examples/harness-plugins/quality-evaluator/plugin.json) and [Team Template](examples/harness-plugins/team-template/plugin.json).

In a source build, open **Workspace → Tools → Harness → Harness Plugins → Install local plugin**, choose its folder, review permissions and enable it. Installation executes no code. Executable plugins require explicit native trust approval: **the separate process is not a security sandbox; approved Node code can access your computer**. Use declarative templates for untrusted content.

[Develop and install](docs/plugins/getting-started.md) · [Architecture](docs/plugins/architecture.md) · [SDK API](docs/plugins/api-reference.md) · [Security boundary](docs/plugins/security.md)

### Also

- **Environment checks**: check Node.js, npm, PATH, Pi Coding Agent and the active configuration; install, update or repair Pi where supported, inspect diagnostics and manage configuration backups.
- **Runtimes**: the bundled Pi and Node runtimes work out of the box, with System and Custom runtime choices in settings.
- **App updates**: check for new versions from inside the app.
- **Eight languages**: English, 简体中文, 繁體中文, 日本語, 한국어, Русский, Français and Deutsch.

<a id="documentation"></a>

## Documentation

| | |
| :-- | :-- |
| **[Agent settings guide](docs/agent-settings.md)** | AI, realtime voice, shortcuts, instructions, MCP, subagents and remote hosts |
| **[Resource Market](docs/market/MARKET.md)** | Install theme and desktop pet packs |
| **[Harness plugins](docs/plugins/getting-started.md)** | Develop and install plugins; see also [architecture](docs/plugins/architecture.md), [SDK API](docs/plugins/api-reference.md) and [security boundary](docs/plugins/security.md) |
| **[Community Release](docs/release/community-release.md)** | How community builds are signed, verified and [updated](docs/release/update-strategy.md) |
| **[Troubleshooting](docs/release/troubleshooting.md)** | Checksum, security warning, launch and update problems |
| **[Screenshot index](https://wangmiaozero.github.io/pi-harness-website/#gallery)** | Every interface and theme, by category |
| **[Changelog](CHANGELOG.md)** | What changed in each release |

## Development

Install **Node.js 24 LTS (≥ 24.22.1)** and **pnpm 9.12.1**, then run:

```sh
git clone https://github.com/wangmiaozero/pi-harness.git
cd pi-harness
pnpm install --frozen-lockfile
pnpm dev
```

<sub>To develop without a separate Pi installation, use the sample configuration in <a href="fixtures/README.md">fixtures</a>: in Settings, point the manual configuration directory at the absolute path to <code>fixtures/mock-pi</code>. Sample configuration does not provide live model access; configure your own provider when needed.</sub>

Before sending a change, run the checks. For changes to key desktop flows, also run `pnpm test:e2e`.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm compile
```

## Community

- **[Issues](https://github.com/wangmiaozero/pi-harness/issues)**: report a bug or suggest an improvement. Include your app version, operating system and steps to reproduce, and remove credentials and private conversation content.
- **[Pull requests](https://github.com/wangmiaozero/pi-harness/pulls)**: describe the problem, the user-visible change and your validation results. Documentation, translations, themes and focused fixes are welcome.
- **[Custom skins](https://github.com/wangmiaozero/pi-harness-skin-starter)**: create a skin and share it.
- **QQ group**: pi-harness · **1109717308**

If Pi-Harness makes your work with Pi easier, **a ⭐ helps others find it.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=wangmiaozero/pi-harness&type=Date&theme=dark">
  <img src="https://api.star-history.com/svg?repos=wangmiaozero/pi-harness&type=Date" width="600" alt="Star history">
</picture>

## Credits

Pi-Harness is built around the official [Pi Coding Agent and Pi Agent Harness](https://github.com/earendil-works/pi). Created and maintained by [wangmiao](https://github.com/wangmiaozero) · [tuziling84@gmail.com](mailto:tuziling84@gmail.com).

**PR contributors**

<p>
  <a href="https://github.com/wangmiaozero/pi-harness/pull/8" title="HenryArch · PR #8"><img src="https://wsrv.nl/?url=avatars.githubusercontent.com/u/244436357&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle" width="56" height="56" alt="HenryArch" /></a>
  <a href="https://github.com/wangmiaozero/pi-harness/pull/27" title="geycha · PR #27"><img src="https://wsrv.nl/?url=avatars.githubusercontent.com/u/74646460&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle" width="56" height="56" alt="geycha" /></a>
  <a href="https://github.com/wangmiaozero/pi-harness/pull/38" title="LilRind · PR #38"><img src="https://wsrv.nl/?url=avatars.githubusercontent.com/u/66501637&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle" width="56" height="56" alt="LilRind" /></a>
</p>

We welcome pull requests that improve Pi-Harness. Thank you to every contributor for helping make the project better!

## Contributors

<a href="https://github.com/wangmiaozero/pi-harness/graphs/contributors"><img src="https://contrib.rocks/image?repo=wangmiaozero/pi-harness&amp;max=100&amp;columns=12" alt="Contributors" /></a>

## License

[GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`).

Copyright © 2026 [wangmiao](https://github.com/wangmiaozero).

> **使用与分发**
>
> [AGPL-3.0-only](LICENSE) 允许合规收费分发。改名、换标、重新打包或收取会员费、服务费，均不免除许可义务。如需超出许可范围的授权，须事先取得相关权利人的书面许可。本声明不改变许可条款。
>
> 分发时必须随附许可证，保留规定的版权、许可和无担保声明。分发修改版时，必须显著注明已作修改及修改日期，并按同一许可向接收者授权使用整个受许可作品。不得以保密协议或购买条款限制接收者依许可修改或再分发。
>
> **对应源代码**
>
> 分发安装包或可执行文件时，必须按第 1、6 条提供该版本的完整对应源代码，包括必要的构建、安装脚本。仅提供残缺代码、失效链接或不含所作修改的原仓库链接，均不符合要求。
>
> 如果你修改了程序且该版本支持远程网络交互，必须按第 13 条在显著位置提供下载方式，让所有与该版本远程交互的用户都能通过网络免费取得该版本的对应源代码。
>
> **严禁伪造授权、冒用作者身份或将第三方版本冒充官方发行版。** 本许可不授予官方代理资格，也不代表作者为第三方产品背书。
>
> 不得利用本项目从事任何违法犯罪活动，包括但不限于诈骗、盗取账号或数据、未经授权访问、传播恶意程序、侵犯他人权益，以及其他违反法律法规的行为。
>
> **许可终止与追责**
>
> 若你违反许可传播或修改受许可作品，你在本许可下的权利将依第 8 条自动终止。停止违规后，权利可依该条恢复。下游接收者已取得的许可不受影响。
>
> **我将依法追究侵权者的法律责任。** 对侵害本人权益的行为，我将保全证据，要求停止侵权，向平台投诉并要求下架侵权产品，必要时提起诉讼，要求赔偿损失及合理维权开支。对故意侵权且情节严重的行为，我将在法律允许的范围内主张惩罚性赔偿。
>
> 如需另行授权或洽谈项目收购，请联系 [wangmiao](mailto:tuziling84@gmail.com)。
>
> **免责声明**
>
> 本项目按现状提供。使用者须自行判断用途是否合法、是否适合自身环境，并对自己的使用、修改和分发行为负责。因违法使用、误用、篡改或使用第三方内容而产生的责任，由使用者依法承担。除适用法律另有规定或另有书面约定外，作者不提供任何明示或默示担保，也不对使用或无法使用本项目造成的直接或间接损失（包括数据丢失）承担责任。

> **Use and distribution**
>
> [AGPL-3.0-only](LICENSE) allows you to charge for copies if you comply with the license. Renaming, rebranding, repackaging or charging membership or service fees does not waive any obligation. For rights beyond the license, obtain prior written permission from the relevant rights holders. This notice does not change the license terms.
>
> When distributing copies, include the license and retain the required copyright, licensing and warranty disclaimer notices. If you distribute a modified version, prominently state that you modified it, give the date and license the entire covered work to recipients under the same license. You may not use confidentiality agreements or terms of sale to restrict recipients’ rights to modify or redistribute the work.
>
> **Corresponding Source**
>
> When distributing installers or executables, provide the complete Corresponding Source for that version under sections 1 and 6, including the required build and installation scripts. Providing only incomplete code, a broken link or a link to an upstream repository without your changes does not meet this requirement.
>
> If you modify the program and your version supports remote network interaction, section 13 requires a prominent offer of the Corresponding Source for that version. All users who interact with it remotely must be able to obtain that source online at no charge.
>
> **Do not forge authorizations, impersonate the author or pass off a third-party version as an official release.** The license does not make you an official representative or imply that the author endorses a third-party product.
>
> The project may not be used for any illegal or criminal activity, including but not limited to fraud, theft of accounts or data, unauthorized access, distribution of malware, infringement of others' rights, or any other conduct that violates applicable laws.
>
> **Termination and enforcement**
>
> Under section 8, your rights terminate automatically if you propagate or modify a covered work in violation of the license. That section provides for reinstatement once violations cease. Downstream recipients retain their licenses.
>
> **I will take legal action to protect my rights.** I will preserve evidence, demand that the infringement stop and ask platforms to remove infringing listings. If necessary, I will sue for damages and reasonable enforcement costs. For serious, intentional infringement, I will seek punitive damages where the law permits.
>
> For separate licensing or inquiries about purchasing the project, contact [wangmiao](mailto:tuziling84@gmail.com).
>
> **Disclaimer**
>
> This project is provided as is. You must assess whether your use is lawful and suitable for your environment. You are responsible under applicable law for how you use, modify and distribute the project, including any unlawful use, misuse, tampering or use of third-party content. Except as required by law or agreed in writing, the author provides no express or implied warranty and accepts no liability for direct or indirect losses, including data loss, arising from use of the project or inability to use it.
