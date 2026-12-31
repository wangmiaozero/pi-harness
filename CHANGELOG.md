# Changelog

Release notes describe user-visible additions and fixes.

## 2.5.7 — 2026-12-31

### Added

#### Usage and receipts

- Explore token usage by date, provider and model. Switch between line and bar charts, see hourly trends for a single day and compare estimated costs with available balances or subscription quotas.
- Open a thermal-style usage receipt from the sidebar or print the current selection from the usage dashboard. Copy the text, save a PNG or print it through the system dialog.
- Preview five printer sounds, choose a favorite or mute playback. Pi-Harness remembers your choice for the next receipt.
- Check Kimi API balances for both the Chinese and international services.

#### Chat

- Answer several questions in one panel and continue the task without leaving the conversation. Review your answers in the chat history.

### Fixed

#### Chat and models

- Long conversations open and scroll more smoothly. Activity rows stay in place and finishing a streamed reply preserves your reading position.
- Switching conversations keeps attachments and sending progress with the correct chat.
- Usage reports distinguish missing token counts from zero usage and show reasoning tokens within output where available. Cache reads and writes count only once.
- Renaming a provider preserves model edits and filters. Keyboard focus stays in the model picker until you close it.

#### Files and Git

- Switching tabs or reloading a file during a save preserves newer edits and undo history. Files that cannot be safely saved as UTF-8 open read-only.
- File searches show the latest results for the active workspace. Git actions respect the selected file even when its name contains spaces or wildcard characters.
- Each worktree keeps its own commit draft. Amending preserves the full commit message, and refreshing history keeps the selected branch or reference.

#### Downloads and packages

- Background downloads for themes and updates stop after three attempts per item each day. Completed downloads are reused after restarting.
- Searching extension packages and opening their details is faster.

## 2.5.6 — 2026-12-30

### Fixed

#### Git

- Each worktree keeps its own commit draft. Switching repositories clears pending confirmations so an action cannot affect the wrong repository.
- The **Stash file** command now stashes only the selected file, even if you staged its deletion. If other files are staged, the Git panel asks you to commit or unstage them first.
- Amending a commit preserves the full message, including line breaks and quotation marks. If the latest commit changes while you edit, you can review it before trying again.

#### Files

- Switching tabs during a save conflict can no longer overwrite a different file. Edits made while a save is in progress stay marked as unsaved.
- File search shows only results from the latest search in the current session and workspace.

#### Models and packages

- Tab and Shift+Tab now cycle through the model picker. Pressing Escape returns focus to the model button.
- Fixed a delay when matching complex wildcard patterns in model filters and package rules.

## 2.5.5 — 2026-12-29

### Fixed

#### Git

- Each worktree keeps its own commit draft. Switching repositories clears pending confirmations so an action cannot affect the wrong repository.
- The **Stash file** command now stashes only the selected file, even if you staged its deletion. If other files are staged, the Git panel asks you to commit or unstage them first.
- Amending a commit preserves the full message, including line breaks and quotation marks. If the latest commit changes while you edit, you can review it before trying again.

#### Files

- Switching tabs during a save conflict can no longer overwrite a different file. Edits made while a save is in progress stay marked as unsaved.
- File search shows only results from the latest search in the current session and workspace.

## 2.5.4 — 2026-12-26

### Fixed

- Fixed an issue that could leave the Intel Mac preview installer (`-x64.dmg`) out of a release.

## 2.5.3 — 2026-12-26

### Added

- Intel Mac support returns as a preview on releases that include the `-x64.dmg` installer. Intel Mac users get a one-time reminder about the planned end of support on November 29, 2027.
- To move to v2.5.3, download the installer for your hardware from GitHub Releases and reinstall Pi-Harness. Choose `-arm64.dmg` for Apple silicon.

## 2.5.2 — 2026-12-26

### Added

#### Spring Festival themes

- Zodiac Spring and Snowy Spring Festival now cycle through all twelve zodiac animals. Update either theme once in the Resource Market to see the animal, door knockers and greeting change each January 1.
- Choose a Spring Festival theme at launch every February. When Lunar New Year falls in January, the invitation starts that day.

#### MCP servers

- Configure custom MCP servers with guided JSON editing, validation and connection checks.
- Review discovered MCP tools and server details before saving a configuration.

### Fixed

#### MCP servers

- A globally configured MCP server stays available at startup when a project override is invalid.
- On Windows, a missing MCP command is reported as a command failure.

#### Images

- Image Studio downloads keep the original format, including WebP and AVIF.

#### Files and pets

- File explorer upload and search errors, and pet pack errors, now show readable messages.

## 2.5.1 — 2026-12-24

### Added

#### MCP servers

- Configure custom MCP servers with guided JSON editing, validation and connection checks.
- Review discovered MCP tools and server details before saving a configuration.

### Fixed

#### MCP servers

- A globally configured MCP server stays available at startup when a project override is invalid.
- On Windows, a missing MCP command is reported as a command failure.

#### Images

- Image Studio downloads keep the original format, including WebP and AVIF.

#### Files and pets

- File explorer upload and search errors, and pet pack errors, now show readable messages.

## 2.5.0 — 2026-12-20

Pi-Harness for macOS now requires Apple silicon. If your current version cannot verify the update, download the installer from [GitHub Releases](https://github.com/wangmiaozero/pi-harness/releases), verify it and install it manually.

### Added

#### SkyDive

- Ask questions by text or voice in a floating window. Share a window, display or selected area to get help with what you see.
- Choose whether SkyDive can only observe, needs approval for each action or can move the pointer and scroll automatically. Clicks and typing still require approval.

#### Workspace themes

- See full workspace screenshots of themes, desktop pets and action packs in the market before you install them.
- Customize scenery, motion and poetry in supported themes. Try the dark panels of Azeroth Expedition or use a classic desktop with shortcuts and a Start menu in XP Classic.
- Mix offline sounds such as rain, birdsong and flowing water in Misty Jiangnan and Rainy Retreat. Set a sleep timer or add a local MP3 for the current session.
- Choose from twelve origami birds in Paper Birds. Write your own couplets and adjust snow, lanterns and fireworks in Snowy Spring Festival.
- Choose a New Year theme at launch in February 2027. The app offers to switch to the Christmas theme from December 18 to 31 each year.

### Fixed

- Image requests now use the proxy configured for the provider. Chat and Image Studio show image errors in your selected language.
- The message box shows the selected model and reasoning level only once.

## 2.4.41 — 2026-12-19

Pi-Harness for macOS requires Apple silicon. If your current version cannot verify the update, download the installer from [GitHub Releases](https://github.com/wangmiaozero/pi-harness/releases), verify it and install it manually.

### Added

- Ask SkyDive questions from a floating desktop window, use voice input and read replies without switching back to the workspace. Share a window for visual context and choose when SkyDive asks for approval before opening apps or searching.
- Customize the twelve origami birds in Paper Birds. Add your own couplets to Snowy Spring Festival and adjust the snow, lanterns and fireworks independently.
- Choose a New Year theme at launch in February 2027. The Christmas theme is available each year from December 18 through 31.

### Fixed

- Image requests use the proxy configured for the provider. Chat and Image Studio show image errors in your selected language.
- The message box displays the model and reasoning level only once.

## 2.4.40 — 2026-12-19

Starting with v2.4.40, Pi-Harness for macOS requires Apple silicon. Intel Macs are no longer supported.

If your current version cannot verify the update, download the installer for your platform from [GitHub Releases](https://github.com/wangmiaozero/pi-harness/releases), verify the download and install it manually.

### Added

#### Themes

- Pick from twelve origami birds in Paper Birds and customize their size, paper texture and surroundings.
- Spring of the Goat and Snowy Spring Festival welcome you with a New Year greeting as the doors open. In Snowy Spring Festival, write your own couplets, preview the lettering and adjust the snow, lanterns and fireworks separately.
- Choose a New Year theme at launch in February 2027. Both themes download in the background starting in January. The Christmas theme is offered each year from December 18 through 31 unless it is already active.

### Fixed

#### Conversations

- The message box shows the model and reasoning level only once, leaving the shortcut hints and usage counts below it.

#### Images

- Image requests now use the proxy configured for the provider. Chat and Image Studio display image errors in your selected language.

#### macOS

- When the required downloads are cached, you can build the DMG and ZIP on Apple silicon even if GitHub is unreachable.

## 2.4.39 — 2026-12-19

### Added

#### Themes

- Choose from twelve origami birds in Paper Birds and adjust the bird size, paper texture and scenery.
- Spring of the Goat and Snowy Spring Festival open with a New Year greeting and a pair of doors that swing inward. In Snowy Spring Festival, write your own couplets, preview lettering colors on the banner, or choose black brush calligraphy. Adjust the snowfall, lanterns and fireworks independently.
- Both New Year themes download in the background starting January 1, 2027. Each launch in February offers a choice of the two themes. Installed themes are reused, and switching is optional.
- Each year, the Christmas theme downloads from December 1 if needed. From December 18 through 31, each launch offers to switch unless the Christmas theme is already active.

### Fixed

#### Conversations

- The area below the message box keeps the shortcut hints and usage counts without repeating the model and reasoning level shown in the picker.

#### Images

- Chat and Image Studio now show image errors in your selected language. Image requests respect the provider's proxy settings.

## 2.4.38 — 2026-12-15

### Fixed

#### Workspace

- Reduced CPU and memory use when opening or returning to Home with large projects or long conversation histories.
- Expanded folders now show files added or removed outside the app without a manual refresh.
- On macOS, large projects now refresh more reliably during bursts of file changes.

#### Conversations

- Older conversations with missing or invalid dates now appear in the conversation list.
- Conversations with matching timestamps keep their order when the list refreshes.

## 2.4.37 — 2026-12-15

### Fixed

#### Desktop pets

- Fixed a missing frame error that prevented Circle, Ghost, Jelly, Rounded, Star, and Triangle from installing through the Resource Market.

## 2.4.36 — 2026-12-14

### Fixed

#### Desktop pets

- Circle, Ghost, Jelly, Rounded, Star, and Triangle now install from the Resource Market without a missing animation frame error.

## 2.4.35 — 2026-12-12

### Added

#### Images

- Choose a creation mode for phone or desktop wallpapers, profile pictures, posters, or product photos. Save your own instructions and aspect ratio as a reusable custom mode.
- Choose a style and adjust the aspect ratio, resolution, and quality on supported models. You can also select a chat model to enhance a text prompt before generation.
- See which models can understand, generate, or edit images on the Models page.

### Fixed

#### Images

- Image generation no longer switches to SVG drawing automatically. Choose SVG drawing explicitly to create vector illustrations with a compatible chat model.
- SVG drawings saved as PNG now keep the selected portrait or landscape orientation.
- Image errors now explain when a drawing was cut off, a model cannot edit an image, or a provider rejected the request.

## 2.4.34 — 2026-12-12

### Added

#### Images

- Open a dedicated editor when generating a new image or editing an existing one. Mark areas with an adjustable brush, rectangle, ellipse, or numbered note, then switch between saved versions.
- Find new images from the editor and chat alongside your other creations in My images.
- Generate and edit images with more providers, including Gemini, Seedream, Grok, DashScope, and OpenRouter. Choose which configured models appear in Images from the Models page.
- Browse eight new featured images and try rewritten prompts for the eight existing templates.

#### Models

- Choose GPT-6.3 Astra, MiniMax M4 on Volcengine Ark Agent Plan, and more models with defaults tailored to each provider and plan.
- Import context windows, output limits, image input support, and reasoning levels when a provider includes them in its model list.

### Fixed

#### Models

- Saving a provider now preserves custom names, token limits, and image input settings on existing models.

#### Chat

- Long conversations now use the active model's context window to size summaries without changing the output limit for regular replies.

## 2.4.33 — 2026-12-11

### Added

#### Chat

- Type @ in the composer to reference project files and folders, recently used items, and Git changes alongside Skills.
- Slash commands show the rest of the best match as you type. Press Tab to accept it, and see a hint for commands that take an argument.

## 2.4.32 — 2026-12-10

### Fixed

#### Chat

- Switch between project conversations without waiting for file lists or Git status to refresh.
- An unrelated error no longer pauses the queue when you use Send now. If sending fails, the message returns to the front of the queue.

#### Voice calls

- Fixed skipped reply openings and dropped calls when audio arrives in bursts. A single unreadable audio chunk no longer ends the call.

#### Settings

- Clearing the pet sleep timer and typing a new value now saves the minutes you enter.
- Out-of-range no-progress timeouts now revert to 30 minutes in Workspace settings.

## 2.4.31 — 2026-12-07

### Fixed

#### Themes

- The Christmas tree star stays whole.

## 2.4.30 — 2026-12-06

### Fixed

#### Themes

- The Christmas tree star stays whole.

## 2.4.29 — 2026-12-06

### Added

#### Themes

- Try the Christmas Night theme with falling snow, lights, snowmen, snowplows, and clickable gifts with festive wishes.
- The Christmas theme downloads in the background on Pi-Harness 2.4.26 and later. From December 18 through 25, choose whether to switch when invited.

#### Chat

- Hover over the conversation minimap to preview prompts and replies.
- Open birthday and Christmas gift boxes with a fireworks celebration.
- Queue messages with Cmd/Ctrl+Enter and press Enter to steer the agent during an active run.
- Browse queued messages page by page in a panel above the composer.

#### Models

- Browse current model choices for more provider plans.

#### Workspace

- Drag `.code-workspace` files and folders onto the project sidebar to open them together.
- Import projects from the empty Workspace page. On macOS, select folders and workspace files in one picker.

### Fixed

#### Themes

- Snow, snowplows, and Santa stay in front of the sidebar controls.

#### Workspace

- See how to restore or remove a missing project folder when starting a chat, switching models, or sending a message.

#### Installation

- The Windows installer continues if closing the running application stalls.

#### Security

- Fixed a security issue in project file matching.

## 2.4.25 — 2026-12-04

### Added

#### Chat

- Type `/` to find chat commands, including conversation actions and available Pi commands and Skills.
- Press Up and Down to recall your inputs from the current conversation branch. Moving past the newest input restores your draft.

#### Runtime

- The app ships with Pi Coding Agent 1.8.0.
- Set how long a reply can go without progress in Workspace settings.

### Fixed

#### Chat

- When a reply stops making progress, the session times out and becomes available for new messages again.

#### Security

- Updated the desktop runtime with security fixes.

## 2.4.24 — 2026-12-03

### Added

#### Chat

- Read inline and display math in assistant replies, including while they stream.
- View Mermaid flowcharts, sequence diagrams, bar charts, and line charts directly in replies.
- See a placeholder while an image is generating in chat, then click the finished image to preview it.
- Code blocks longer than 20 lines start collapsed and can be expanded or copied in full.

## 2.4.23 — 2026-12-02

### Added

#### Voice

- Choose Doubao Realtime in voice settings to make calls with live transcripts, interrupt spoken replies, and send tasks to the workspace from a call.

### Fixed

#### Workspace

- Opening or restoring a large workspace on Windows keeps the app responsive and files continue to update as they change.

#### Chat

- Full History stays at the top after you use the jump-to-top button.

#### Images

- Image template cards show the template name and prompt preview together below the thumbnail.

#### Security

- Fixed security issues in runtime archive extraction and voice connections.

## 2.4.22 — 2026-11-28

### Added

#### Chat

- Copy an individual code block in chat using the button in its bottom-right corner.

### Fixed

#### Chat

- Expand reasoning in one step, including when it appears alongside tool calls. Consecutive reasoning fragments open together in Full History and AI Sessions.
- The message editor keeps focus after the image picker closes.

#### Images

- The image studio model picker uses the same borderless style as the quality selector.
- The strength control appears only for models that support it and never shows an unclickable state.
- Template details no longer offer a strength option.

#### Startup

- The workspace opens even when the theme catalog is slow to load.
- Every launch plays the same default startup animation instead of alternating between a long and a short sequence.
- The short startup sequence keeps the full ring in view instead of cutting it off at the top and bottom.

## 2.4.21 — 2026-11-28

### Added

#### Images

- Open Images from the sidebar to generate or edit pictures with configured image models. Models are grouped by provider, the same way as the home composer.
- A placeholder shows the prompt and model while an image is generating. Stop the request from the button beside send.
- Browse featured prompts and templates, then keep results in My images to download, reuse as a reference, or delete.

#### Startup

- The first window may open with a new startup animation.

### Fixed

- The startup cover closes if the animation cannot keep drawing.

## 2.4.20 — 2026-11-27

### Added

#### Providers

- Select a preset API URL to set the matching protocol, or enter a custom URL with any supported protocol.
- Configure Volcengine Ark Agent Plan with OpenAI or Anthropic endpoints and choose from its supported models.

#### Runtime

- Choose whether to update or reinstall the bundled Pi or the Pi used by your terminal. When only the bundled Pi is present, the action starts directly.
- The app ships with Pi Coding Agent 1.6.1.

### Fixed

#### Runtime

- Refreshing runtime settings keeps the chosen source and custom executable path.

## 2.4.19 — 2026-11-26

### Added

#### Chat

- Zoom in or out, copy, and download images from the chat preview.
- Use the + menu in the composer to attach images, select a Skill, switch to Goal or Plan mode, or compact the conversation.
- See queued follow-up messages above the composer while a task is running.

#### File changes

- Review changes in a side-by-side diff and navigate them from a searchable file tree.

### Fixed

#### Chat

- Images stay in the draft while a task is running. Send them together with your text or on their own.
- Chat links open local files directly and ask for confirmation before opening external addresses.
- The context indicator appears when a usage percentage is available.

#### File changes

- Selecting a changed file scrolls to it in the right panel, even when the change list is long.

## 2.4.18 — 2026-11-25

### Added

#### Chat

- Compact the current conversation directly from the composer toolbar.
- Open full history and context details from the composer toolbar. The context icon turns red above 80%, and details open above the composer while the conversation stays in place.

#### Providers

- Configure and select multiple OpenAI, Anthropic, and Google API accounts independently.

#### Runtime

- The app ships with Pi Coding Agent 1.6.0.

### Fixed

#### Providers

- Adding a provider always opens a fresh form, including when the same provider already has a saved configuration.

#### Chat

- Temporary OpenAI token rate limits trigger automatic retries. If throttling persists, the conversation shows the provider's suggested wait time when available.

#### About

- Removed the three sponsor listings from About.

## 2.4.17 — 2026-11-22

### Added

#### Updates

- The update reminder downloads the full installer and shows progress. On macOS, the app installs that update and restarts.

## 2.4.16 — 2026-11-22

### Fixed

#### Local models

- Stopping a reply also stops a local model that keeps running, including Ollama and other models on this computer. The gateway proxy stays running.
- Stopping that reply no longer leaves a red abort or timeout error in the conversation.

## 2.4.15 — 2026-11-20

### Added

#### Long conversations

- Compact a long conversation automatically before the next message, using the current model's context window, then continue the same work.
- Turn smart compaction on or off, and choose the trigger ratio and token cap, in workspace settings.
- See when a conversation is compacting, and the size before and after.

#### Model list

- Keep only the newest model visible. At least one model stays shown, and the others can be turned back on.

#### Updates

- A newer version opens a reminder. Closing it does not skip the reminder; the next launch asks again until you update.

### Fixed

#### Chat

- A tokens-per-minute limit is shown as a rate limit. The conversation stays intact.

#### Workspace

- Vertical lines separate the navigation rail, the session list, and the conversation.

## 2.4.14 — 2026-11-20

### Added

#### Model thinking

- Imported models that support reasoning get thinking levels, including current GPT models, Pro models and dated snapshots.

### Fixed

#### Provider list

- The gateway switch sits with the other actions on the right.

#### Model list

- The show switch sits with the other actions on the right.

## 2.4.13 — 2026-11-19

### Added

#### Provider gateway

- Turn on Gateway for a provider in the provider list so models that cannot combine tools with reasoning keep working in chat.

#### Fast mode

- Turn on Fast in the model picker's thinking row for faster replies on supported GPT models.

#### Model list

- Choose which models appear in the chat model picker.
- Show only each provider's latest models in one click.

#### Local gateway

- See the models the local gateway serves and whether each one is available.

### Fixed

#### Provider connections

- Failed connection tests explain the cause and what to try next.
- The automatic proxy also uses the proxy set in your shell.

#### Chat

- A message sent right after a reply finishes stays in the conversation with its loading indicator.

#### Model list

- The actions column stays readable when the list scrolls sideways on a selected or hovered row.

## 2.4.12 — 2026-11-18

### Added

#### Session tools

- Search and manage the tools available in the current Pi session from the chat composer.
- Save a custom tool selection for each conversation and restore it when reopening the app.
- See progress and the result when refreshing the tool list.

## 2.4.10 — 2026-11-17

### Added

#### Provider list

- Manage each connected Codex account from its own row alongside API providers.
- Open ChatGPT, Claude, Gemini, and the local gateway from redesigned shortcuts.

### Fixed

#### ChatGPT usage

- The provider list and account details show remaining ChatGPT allowance.
- Using a reset card reports the result and refreshes the account’s allowance and card count.

#### File editor

- Selected text stays readable in light and dark themes.

#### Windows installer

- Prevented the installer from hanging while checking whether Pi-Harness is running.

## 2.4.8 — 2026-11-14

### Added

#### Free Models

- Choose a free Kilo model directly from the chat model picker without signing in or entering an API key.

## 2.4.7 — 2026-11-14

### Added

- A signed-in ChatGPT account shows its email, plan, usage, and when each reset card expires.
- Signed-in accounts appear on the provider list.
- One reset card can be used from the account. The app can also use a card when the weekly allowance is used up, or shortly before a card expires.
- Sponsor Pi-Harness from the provider list and from Settings.

## 2.4.6 — 2026-11-13

### Added

- Connect an OpenRouter account in the browser or enter an API key.
- Add more provider presets, including regional endpoints and coding plans. Open the provider’s key page directly from setup where available.

### Fixed

- ChatGPT sign-in uses the system proxy to exchange tokens and reports timeouts, OpenAI refusals, and account save failures.

## 2.4.5 — 2026-11-12

Providers, ChatGPT accounts, and quota are managed together.

### Added

- New providers are chosen from one list: subscriptions, vendors, relays, local models, and custom endpoints.
- Entering an API URL fills the provider name and a default model. Both can still be edited.
- ChatGPT accounts sign in from the provider list. A verified account can be the default for new chats, with other accounts allowed as fallback.
- Usage and quota for a provider can be refreshed from the providers page.
- The built-in Pi runtime is 1.5.2.

### Fixed

- A new chat starts in the installed app.
- Text typed into a new chat stays in the composer while that chat opens.
- A saved API key can be copied without showing it in the provider form.
- Claude, Gemini CLI, and GitHub Copilot show what this app can and cannot use from a local login.

## 2.4.4 — 2026-11-12

The startup screen closes as soon as the app is ready.

### Fixed

- The startup screen closes instead of staying up when its fade cannot finish.

## 2.4.3 — 2026-11-11

The BigFish pet and its action packs install from the Resource Market. A failed install shows the reason.

### Fixed

- The BigFish pet and its action packs install from the Resource Market.
- A failed resource install shows the reason.

## 2.4.2 — 2026-11-11

Themes and desktop pets install from the Resource Market. Startup closes itself, a saved conversation opens with its project, and a saved theme stays selected when its pack is missing.

### Added

- Resource Market installs official themes and desktop pets from the GitHub catalog. Each pack installs, updates, and uninstalls on its own.
- Each supported platform has one installer.

### Fixed

- A saved theme or pet stays selected when its pack is missing, including at startup. The app uses the base appearance until that pack is installed.
- The startup screen closes after the environment check finishes.
- A saved conversation opens after startup instead of asking for a project.
- Workspace actions and file saving keep working after reload.
- Starship cockpit artwork loads only while that theme is selected.
- Quality evaluation runs after a finished turn instead of reporting that the run has not settled.
- Capabilities no longer lists Odai.

## 2.3.24 — 2026-11-08

### Fixed

- macOS still reports workspace file changes when its recursive watcher stays silent.

## 2.3.23 — 2026-11-08

### Fixed

- macOS still reports a workspace edit when the system sends the containing folder or the resolved path.
- Project MCP and instruction changes save for the open session.

## 2.3.22 — 2026-11-07

### Fixed

- DeepSeek and DeepSeek Pro show the looping video through the reading panel.
- DeepSeek Work Mode and DeepSeek Deep Dream show the wallpaper through the reading panel.
- The architecture module list scrolls inside the panel, so a module below the fold can be opened.

## 2.3.21 — 2026-11-07

This release adds portrait themes, a DeepSeek work-mode wallpaper, themed startup pages, and jelly desktop pets.

### Added

#### Themes and startup

- Added portrait themes for DeepSeek, DeepSeek Pro, Phoebe, Claude, Gemini, GPT, GLM, Grok, Kimi, and Qwen.
- Added DeepSeek Work Mode, a full-window chat wallpaper that uses the same startup page as DeepSeek and DeepSeek Pro.
- Added DeepSeek Deep Dream, a full-window whale and jellyfish wallpaper that uses the same startup page.
- DeepSeek and DeepSeek Pro show a looping video behind the window.
- DeepSeek, DeepSeek Pro, and DeepSeek Work Mode can open with the startup page, a boot video, or the page followed by a video.
- The other portrait themes except Phoebe use that startup page with their own name and ending.
- Startup plays once each launch and does not wait on the network.

#### Desktop pets

- Added six jelly desktop pets: Circle, Ghost, Jelly, Rounded, Star, and Triangle.
- 大肥鱼 keeps its own startup page when no theme is selected.

### Fixed

- Selecting a theme no longer makes that theme's startup follow the desktop pet.

## 2.3.20 — 2026-11-04

This release keeps navigation menus and your current focus intact when workspace imports or session actions finish in the background.

### Fixed

#### Reliable workspace navigation

- Fixed the More menu closing unexpectedly when an import or project session finishes opening.
- Prevented delayed workspace actions from moving focus away from the control or page you are using.

## 2.3.19 — 2026-11-04

This release makes switching pages and returning to long conversations more responsive, keeps drafts and ongoing replies intact while navigating, and updates the built-in Native Pi runtime to 1.5.0. It also fixes the More menu and missed workspace file updates on macOS.

### Added

#### Native Pi 1.5.0

- Updated the built-in Native Pi runtime to 1.5.0.

### Fixed

#### Faster navigation and conversations

- Reduced pauses when switching pages, returning to conversations, and moving between Workspace and Tools.
- Reduced repeated work while replies stream into long conversations.
- Preserved unsent drafts and conversation position when navigating away and back.

#### Menus and background activity

- Fixed the More menu not opening on click.
- Closed conversation menus and dialogs when switching to another page.
- Improved cleanup of background view activity and delayed updates.

#### Live workspace updates on macOS

- Fixed missed file changes immediately after opening a workspace, including explicitly opened agent worktrees.

## 2.3.18 — 2026-11-03

### Added

- Added turn duration and expandable execution details in conversations.
- Added file change previews, file-tree navigation, and undo for supported conversation edits.

### Fixed

- Prevented freezes when opening the home directory as a workspace.
- Simplified sidebar navigation and kept Settings accessible at the bottom.
- Moved search and workspace controls into compact, easier-to-reach positions.
- Improved search styling and conversation readability across themes.
- Fixed overlapping theme decorations and wrapped sidebar labels in narrow layouts.

## 2.3.17 — 2026-11-01

### Fixed

- Improved conversation titles to summarize requests and display clean plain-text fallbacks.
- Fixed missing model names and excessive spacing in composer controls.
- Added icons to composer controls with a compact display in narrow windows.
- Kept file panel headings readable alongside long conversation titles.
- Fixed command failures when opening large workspaces on macOS.

## 2.3.16 — 2026-11-01

### Fixed

- Fixed chat activity rows jumping as new commands arrive and preserved expanded command details.

## 2.3.15 — 2026-11-01

### Added

- Added updated model presets and automatic parameter defaults for common and custom models.
- Added independent conversations that can be created directly in the Sessions group.
- Added keyless setup for Ollama running on this computer.

### Fixed

- Fixed in-app update checks and downloads failing with a missing signature error.
- Made chat tool presets take effect as selected and changed the default preset to all tools.
- Simplified provider selection so every configured provider stays available.
- Removed outdated provider and model guidance.
- Fixed missing loading feedback when a reply starts and automatic scrolling stopping during new output.
- Improved automatic recovery when long conversations need summarization.
- Made reasoning controls follow the selected model's configured levels.
- Improved tool activity messages to distinguish empty searches and failed steps.
- Fixed text selection and scrolling in the message composer.
- Prevented duplicate submissions and preserved drafts when sending fails.
- Improved opening and focusing the console from the desktop pet and Dock.
- Reduced unnecessary desktop pet window updates.
- Removed an empty OpenCode provider filter from the model list.
- Improved startup detection and handling of concurrent configuration access.

## 2.3.13 — 2026-11-01

### Added

- Added updated model presets and automatic parameter defaults for common and custom models.
- Added independent conversations that can be created directly in the Sessions group.
- Added keyless setup for Ollama running on this computer.

### Fixed

- Fixed in-app update checks and downloads failing with a missing signature error.
- Made chat tool presets take effect as selected and changed the default preset to all tools.
- Simplified provider selection so every configured provider stays available.
- Removed outdated provider and model guidance.
- Fixed missing loading feedback when a reply starts and automatic scrolling stopping during new output.
- Improved automatic recovery when long conversations need summarization.
- Made reasoning controls follow the selected model's configured levels.
- Improved tool activity messages to distinguish empty searches and failed steps.
- Fixed text selection and scrolling in the message composer.
- Prevented duplicate submissions and preserved drafts when sending fails.
- Improved opening and focusing the console from the desktop pet and Dock.
- Reduced unnecessary desktop pet window updates.
- Removed an empty OpenCode provider filter from the model list.
- Improved startup detection and handling of concurrent configuration access.

## 2.3.12 — 2026-10-31

### Added

- Added updated model presets and automatic parameter defaults for common and custom models.
- Added independent conversations that can be created directly in the Sessions group.

### Fixed

- Improved automatic recovery when long conversations need summarization.
- Made reasoning controls follow the selected model's configured levels.
- Improved tool activity messages to distinguish empty searches and failed steps.
- Fixed text selection and scrolling in the message composer.
- Prevented duplicate submissions and preserved drafts when sending fails.
- Improved opening and focusing the console from the desktop pet and Dock.
- Removed an empty OpenCode provider filter from the model list.
- Improved startup detection and handling of concurrent configuration access.

## 2.3.11 — 2026-10-31

### Added

- Added 92 desktop pet actions, including lion dance, musical performances, and seasonal activities.

### Fixed

- Fixed Windows installers occasionally hanging during installation or upgrade.
- Improved Windows installation and upgrade speed while retaining all desktop pet actions.
- Removed desktop pet resources and controls from the nomascot build.
- Improved responsiveness when receiving large streamed responses.
- Improved workspace path handling across platforms.
- Improved recovery from interrupted configuration restores and prevented conflicting configuration saves.
- Reduced memory use in long conversations and improved conversation navigation responsiveness.
- Fixed cancelled tasks receiving late success updates and duplicate retries.
- Improved model connection diagnostics and prevented outdated test results from appearing after switching providers.
- Fixed blank scrolling and horizontal overflow in the model and reasoning menus.
- Changed desktop pet sizing to percentages, reduced the maximum size, and improved dragging near screen edges.

## 2.3.10 — 2026-10-30

### Added

- Added 92 desktop pet actions, including lion dance, musical performances, and seasonal activities.

### Fixed

- Fixed Windows installers occasionally hanging during installation or upgrade.
- Improved Windows installation and upgrade speed while retaining all desktop pet actions.
- Removed desktop pet resources and controls from the nomascot build.
- Improved responsiveness when receiving large streamed responses.
- Improved workspace path handling across platforms.
- Improved recovery from interrupted configuration restores and prevented conflicting configuration saves.
- Reduced memory use in long conversations and improved conversation navigation responsiveness.
- Fixed cancelled tasks receiving late success updates and duplicate retries.
- Improved model connection diagnostics and prevented outdated test results from appearing after switching providers.
- Fixed blank scrolling and horizontal overflow in the model and reasoning menus.
- Changed desktop pet sizing to percentages, reduced the maximum size, and improved dragging near screen edges.

## 2.3.9 — 2026-10-30

### Added

- Added 92 desktop pet actions, including lion dance, musical performances, and seasonal activities.

### Fixed

- Removed desktop pet resources and controls from the nomascot build.
- Improved responsiveness when receiving large streamed responses.
- Improved workspace path handling across platforms.
- Improved recovery from interrupted configuration restores and prevented conflicting configuration saves.
- Reduced memory use in long conversations and improved conversation navigation responsiveness.
- Fixed cancelled tasks receiving late success updates and duplicate retries.
- Improved model connection diagnostics and prevented outdated test results from appearing after switching providers.
- Fixed blank scrolling and horizontal overflow in the model and reasoning menus.
- Changed desktop pet sizing to percentages, reduced the maximum size, and improved dragging near screen edges.

## 2.3.8 — 2026-10-30

### Added

- Added 92 desktop pet actions, including lion dance, musical performances, and seasonal activities.

### Fixed

- Removed desktop pet resources and controls from the nomascot build.
- Improved responsiveness when receiving large streamed responses.
- Improved workspace path handling across platforms.
- Improved recovery from interrupted configuration restores and prevented conflicting configuration saves.
- Reduced memory use in long conversations and improved conversation navigation responsiveness.
- Fixed cancelled tasks receiving late success updates and duplicate retries.
- Improved model connection diagnostics and prevented outdated test results from appearing after switching providers.
- Fixed blank scrolling and horizontal overflow in the model and reasoning menus.
- Changed desktop pet sizing to percentages, reduced the maximum size, and improved dragging near screen edges.

## 2.3.7 — 2026-10-29

### Fixed

- Improved recovery from interrupted configuration restores and prevented conflicting configuration saves.
- Reduced memory use in long conversations and improved conversation navigation responsiveness.
- Fixed cancelled tasks receiving late success updates and duplicate retries.
- Improved model connection diagnostics and prevented outdated test results from appearing after switching providers.
- Fixed blank scrolling and horizontal overflow in the model and reasoning menus.
- Changed desktop pet sizing to percentages, reduced the maximum size, and improved dragging near screen edges.

## 2.3.6 — 2026-10-29

### Fixed

- Fixed bright scrollbars in the desktop pet menu and action list, keeping menu content within the pet window.
- Opening the pet action list now returns to the top so the search field is immediately visible.
- Refreshed interface screenshots and aligned feature descriptions across all eight README languages.

## 2.3.5 — 2026-10-28

### Added

- Added an optional BigFish desktop companion that reflects task activity and remains visible when the main window is minimized.
- Added 101 manually selectable pet actions in a searchable right-click menu.
- Added local pet pack imports from ZIP files or folders, with character selection and removal.

### Fixed

- Manual pet interactions now pause while tasks run, while dragging preserves the current task animation.
- Fixed clipped pet artwork, unintended falling after dragging, and saved positions extending beyond the screen.
- Fixed pet menu actions and synchronized menu text, bubbles, and settings with the application language.
- Improved pet size, opacity, and bubble controls with sliders and simplified pet settings.

## 2.3.4 — 2026-10-28

### Fixed

- Combined assistant replies into one response per prompt, with tool activity and context summaries collapsed until opened.
- Added two levels of detail for execution activity and kept the reading position when expanding output.
- Fixed title bar window controls and dragging and double-click resizing in empty title bar areas.
- Adjusted title bar icon sizing and simplified tool activity styling in portrait themes.
- Removed distracting input artwork and improved draft text visibility in the snowy palace theme.

## 2.3.3 — 2026-10-27

### Added

- Added the Everything Claude Code capability pack with install, update and uninstall controls.
- Installed capability packages can now be disabled and re-enabled without reinstalling.

### Fixed

- Cut-off replies now show a warning with controls to compact the conversation or enable automatic compaction.
- Conversation compaction failures are reported instead of appearing to complete successfully.
- Expanded the title bar drag area while keeping window controls and search clickable.

## 2.3.2 — 2026-10-27

### Added

- Session cleanup now has its own entry in Settings, at the same level as Workspace, instead of being embedded in the Workspace page.

## 2.3.1 — 2026-10-27

### Added

- Added session cleanup in Settings → Workspace: scan the current project, sessions older than 30 or 90 days, or the entire history, preview the exact number of sessions and disk space, and permanently delete them after a two-step confirmation. Running and pinned sessions are always protected.

### Fixed

- New prompts sent while the agent is busy are now queued and sent when the current run finishes instead of being rejected.
- Links in assistant messages are now clickable and open in the default browser.
- Fixed message copy not working, and moved the copy button next to the message bubble instead of the edge of the chat area.
- Image attachment metadata is no longer shown in the conversation.

## 2.3.0 — 2026-10-26

### Added

- Updated the built-in Pi engine to 1.4.0, bringing new models such as MiniMax-M3.1-Flash and refreshed defaults for the GitHub Copilot, NVIDIA and Xiaomi providers.

### Fixed

- Conversation compaction and summaries no longer fail when long reasoning uses most of the summary output budget.
- Parallel codemode scripts now wait for a free worker instead of failing immediately.
- Fixed sessions breaking after recovering from a response cut off at the output limit.
- Fixed resumed sessions leaving extension tools inactive when they were installed after the session started.
- Fixed @ file autocomplete returning no results for queries containing characters like [ or (.
- Fixed Markdown bold and italic not rendering next to CJK punctuation, including in HTML export.
- Fixed mcp.json files starting with a UTF-8 BOM being skipped, which removed their MCP servers.
- Improved Windows shell detection for Microsoft Store aliases and PowerShell installations outside PATH.

## 2.2.22 — 2026-10-25

### Added

- Added concise conversation titles based on the discussion, while preserving manually chosen names.
- Added previews for all standard themes and refreshed interface screenshots.

### Fixed

- Improved readability and consistency across light, dark and colored themes, controls and menus.
- Improved the conversation input layout and long-message scrolling.
- Prevented a light appearance from flashing when opening the app with a saved dark theme.
- Fixed intermittent failures when saving settings or switching models on Windows.

## 2.2.21 — 2026-10-25

### Added

- Added concise conversation titles based on the discussion, while preserving manually chosen names.
- Added previews for all standard themes and refreshed interface screenshots.

### Fixed

- Improved readability and consistency across light, dark and colored themes, controls and menus.
- Improved the conversation input layout and long-message scrolling.
- Prevented a light appearance from flashing when opening the app with a saved dark theme.

## 2.2.20 — 2026-10-25

### Fixed

- Kept the composer control bar on a single line, collapsing option buttons to icons when space is tight.
- Showed the stop button only for the conversation that is actually running a task.

## 2.2.18 — 2026-10-25

### Fixed

- Fixed sessions switching back and forth on their own after rapid switching in the sidebar.
- Speeded up session switching, opening conversations, and startup.

## 2.2.17 — 2026-10-25

### Fixed

- Enforced the selected permission mode in agent sessions so workspace write protection can no longer be bypassed.

## 2.2.16 — 2026-10-24

### Fixed

- Kept the stop button available while tasks are still running.
- Fixed duplicate user messages with image attachments during conversations and history reloads.
- Applied permission choices consistently and removed unnecessary approval prompts in full-access mode.
- Updated mode and permission menus with descriptions and clearer selection.

## 2.2.12 — 2026-10-24

### Fixed

- Removed unused DMG blockmap files from release downloads.

## 2.2.10 — 2026-10-24

### Added

- Added AI preferences, configurable shortcuts, and global or project instructions.
- Added workspace realtime voice with OpenAI Realtime, Gemini Live, and Codex Live, call controls, transcripts, and optional recent context sharing.
- Added MCP server management by scope, configuration scanning, 15 built-in templates, and official registry search.
- Added reusable subagent templates and task launch controls.
- Added remote host pairing, project and session browsing, conversations, and approval handling.
- Added workspace agent modes and permission choices, a conversation minimap, and adjustable conversation width.
- Added multilingual feature guides and refreshed product screenshots.

### Fixed

- Improved startup reliability for Harness plugins.
- Fixed closing Pi sessions on Windows.
- Improved detection and repair of outdated runtimes.
- Kept workspace composer controls compact with voice, agent modes, and permission choices.

## 2.2.9 — 2026-10-22

### Fixed

- Reissued community installers with the existing v2.2.6 feature set.

## 2.2.8 — 2026-10-22

### Fixed

- Reissued community installers without changes to existing features.

## 2.2.7 — 2026-10-22

### Fixed

- Reissued community installers with the same features as v2.2.6.

## 2.2.6 — 2026-10-21

### Added

- Added local Harness plugins for run metrics, custom evaluations, JSON trace exports and team templates.
- Added plugin management with explicit trust approval, permission details and diagnostics.
- Added plugin developer guides, a versioned SDK and three working examples.
- Refreshed both built-in Skills collections with the latest upstream instructions and resources.
- Updated the project homepage with product previews and clearer installation guidance.

### Fixed

- Preserved edits typed while an earlier file save is still completing.
- Restored access to the current app profile’s existing default workspace on startup.

## 2.2.5 — 2026-10-21

### Added

- Added a shared OpenCode Zen / Go setup with named API keys and automatic model loading.
- Added individual and batch model verification, with explicit permission for paid verification.
- Added model enablement controls and independently scrolling key and model lists.

## 2.2.4 — 2026-10-20

### Added

- Added verified update downloads with progress, cancellation, resume, and retry.
- Added release notes and an option to turn off automatic update checks.

### Fixed

- Kept unverified or incompatible update packages from being offered for installation.
- Improved guidance for installing downloaded updates manually.
- Fixed update status after restarting into a newly installed version.

## 2.2.1 — 2026-10-18

### Fixed

- Fixed duplicate Pi-Harness entries in macOS app search.

## 2.2.0 — 2026-10-17

### Added

- Added installed and latest version information in runtime settings, with manual update checks.

### Fixed

- Updated bundled Pi to 1.3.0 and improved runtime stability.
- Kept large workspaces responsive when opening projects and watching file changes.

## 2.1.1 — 2026-10-17

### Fixed

- Fixed missing application files after installation on Windows ARM64.

## 2.1.0 — 2026-10-17

### Added

- Bundled Node.js and Pi in community downloads for macOS, Windows, and Linux.
- Added conservative static dependency analysis for Python, Go, Java, and Rust, with visible coverage limits.
- Preserved traceable tool outcomes and historical file-change evidence in local task handoffs.

### Fixed

- Improved startup compatibility for community builds and opened official downloads for manual updates.
- Fixed task status updates when starting a new request after cancelling the previous one.
- Fixed duplicate user messages when sending the first message in a new conversation.
- Kept early replies visible and restored new conversations after refresh.
- Preserved Windows settings, workspace access and saved task history during upgrades.
- Improved navigation label spacing, architecture view resizing and repeated fullscreen transitions.
- Kept imported project folders active while the workspace opens.
- Kept glass themes responsive on computers without accelerated graphics.

## 2.0.0 — 2026-10-14

> **Breaking update:** Pi-Harness 2.0.0 adopts Pi 1.2.0’s breaking changes. Review older extensions and native terminal themes before upgrading. [Pi upgrade notes](https://github.com/earendil-works/pi/releases/tag/v1.2.0).

### Added

- Added project architecture analysis with interactive maps, source references, saved snapshots, and project information available to Pi. Local analysis uses no model tokens; AI descriptions are optional.
- Added JSON, offline HTML, and current-view PNG exports for project architecture.
- Added map pages, focused dependency views, package filters, entrypoints, and translated project analysis controls.
- Added fullscreen architecture maps with mouse-wheel and trackpad zoom, compact panels, and a floating toolbar for map navigation.
- Added theme-aware architecture backgrounds and frosted panels.
- Grouped Harness and Agents under Workspace Tools.

### Fixed

- Improved menu switching, history loading, file previews, and Skill editing responsiveness while preserving existing workflows.
- Made Dark the default theme for new installations while retaining existing appearance preferences.
- Fixed title-bar double-click resizing and translated sidebar ordering labels.
- Fixed access to default-workspace files and viewing stopped Harness sessions.
- Improved Pi tool execution, cancellation, session forks, failed-run reporting, and OpenRouter model discovery.
- Kept project analysis isolated between projects, with cancellable scans, retries, and stale source checks.
- Kept excluded analysis paths separate for each project and restored them from saved snapshots.

## 1.9.0 — 2026-10-11

### Added

- Added unified local conversation history for Claude Code, Codex, Cursor, Cursor Agent, Gemini CLI, OpenCode, and Pi, with search, project and date filters, and custom history folders.
- Added separate history viewing and task continuation with a local handoff preview and an editable next-step instruction. Original sessions remain read-only; browsing, local previews, and scan retries use no model tokens.
- Added optional AI handoff summaries using the configured model when requested.

### Fixed

- Improved Codex desktop history discovery and added scan retries that preserve previously imported history.
- Reused conversation project directories when continuing tasks and displayed continued chats under their projects, while keeping default chats under Sessions.
- Improved clickable history cards, readable conversation titles, date range selection, multilingual navigation labels, and rounded button states.
- Fixed chat errors with reasoning models, composer caret positioning, window controls, and model picker dismissal after selection.

## 1.8.1 — 2026-10-04

### Added

- Added `@Skill` autocomplete in the Workspace composer with search, keyboard navigation, scope-aware results, removable Skill chips, and Native Pi skill invocation.

### Fixed

- Kept expanded Skill prompts compact in conversations, full history, and restored session titles.
- Reduced visual density in Skill suggestions, file-panel view controls, and Workspace toolbar actions.
- Aligned the minimum Node.js requirement with the dependency floor at 22.22.2 so frozen installs and release builds remain reproducible.

## 1.8.0 — 2026-09-30

### Added

- Added macOS 27 Light and Dark themes with Liquid Ether, Lightfall, Lightning, Web Threads, and local-image backgrounds. New installations default to macOS 27 Dark with Liquid Ether.
- Added declarative custom skins: create a constrained starter project for Codex or Pi, then import its palette, preview, wallpaper, and optional portrait.
- Added customizable user and assistant display names with visually distinct conversation surfaces and role badges.
- Added standalone chats that do not require selecting a project first, plus unified Workspace navigation for chats and project sessions.
- Added an About settings page with author contact details, project links, and a GitHub Star action.

### Fixed

- Restored file-change artifacts and diffs from persisted write/edit tool calls, including older runs and newly written files.
- Hidden non-display and empty messages no longer leave blank entries in the conversation or full history.
- Kept project actions on project rows and chat actions on chat rows in the unified Workspace sidebar.
- Fixed opaque macOS 27 surfaces and nested input chrome so capability tabs and composite fields retain the intended liquid-glass appearance.

## 1.7.1 — 2026-09-26

### Added

- Defined Pi-Harness as the operational superset harness for Pi Coding Agent, with Native Pi remaining the execution foundation.
- Added image-model tasks on the Models page: text-to-image, or image editing when a PNG, JPEG, or WebP source up to 20 MB is attached. Results can be downloaded. Image models stay off Pi's active chat model, and SVG results are rasterized before display.
- Added show and hide for a saved provider API key. Provider Base URL values pasted with chat, messages, or images paths are normalized to the API root Pi expects.
- Updated the Pi SDK family and desktop dependencies to current compatible stable releases, including Pi SDK 0.87.1.

### Fixed

- Deleting the last provider now clears a dangling active model.
- Expanded runtime capability detection so unsupported Pi features degrade cleanly instead of being assumed.
- Aligned environment checks and CI with the Pi SDK requirement of Node.js 22.19.0 or newer.

## 1.6.0 — 2026-09-19

### Added

- Added a Codex-aligned thinking slider in the workspace composer, including Ultra. Ultra stays a UI alias for the highest Pi thinking level the current model supports; Pi still only receives off/minimal/low/medium/high/xhigh/max.
- Remembered composer thinking level and tool preset locally, including per-session overrides, so the next launch restores the last selection.
- Added a Max/Ultra “You are using forbidden power” hint on the thinking slider.
- Added smart compaction: Compact stays clickable whenever a session exists (except while the agent is actually busy); low-content sessions ask for confirmation; compaction temporarily uses medium thinking and restores the previous level afterwards.
- Added a Git commit-activity details view with weekly trend, peak day, and committers, plus localized weekday/week labels.

### Fixed

- Turned provider quota and 429 dumps into a recoverable switch-model hint instead of crashing compaction or chat.
- Fixed themed chart tooltips rendering unreadable light-on-light text.
- Kept the main window focused after screen-motion overlay updates, so sending a message no longer makes the app appear to vanish.
- Stopped chat auto-scroll from yanking the transcript when the user has scrolled away from the latest message.

## 1.5.0 — 2026-09-13

### Added

- Added Run Replay: every run records a redacted trace (spans + events) that can be replayed with play/pause, step, and 0.5x–4x/instant speeds; runs without a recorded trace are replayed from the persisted session log.
- Added Trace Waterfall: per-run span timeline (model, tool, shell, git, compaction, checkpoint, recovery, evaluation) with durations and status.
- Added the Run Tree: forks, retries, recoveries, and re-runs branch off their parent runs across sessions.
- Added Run Compare: pick any two runs to diff model, tokens, cost, duration, tool calls, failures, evaluation stages, prompt, configuration, tools, and changed files.
- Added Diagnostics: deterministic root-cause chains and recommendations for failed runs (tool/shell/model/provider failures, timeouts, budget exceedance, policy blocks, evaluation failures), plus rule-based insights (token delta vs baseline, tool-failure hotspots, duration and model shares, context compaction).
- Added Regression Baselines: mark any run as the project baseline and get deterministic threshold findings (±25% warning, ±50% regression, duration ×1.5/×2) on later runs.
- Added Artifact Tracking: files, test/lint/build logs, checkpoints, and git commits recorded per run from real evidence, with a type filter.
- Added evaluation presets (fast/standard/strict/custom) with selectable custom stages, and a pipeline view per evaluation.
- Added project statistics: run/success/failure rates, sessions, average duration and tokens, evaluation pass rate, recovery rate, and top failure categories over today/7d/30d/all-time ranges.
- Added Fork & Re-run from any run (new session at that entry, or same-session re-execution) and run exports (JSON/Markdown) plus a redacted debug bundle — all exports strip secrets.
- Added run-history persistence with retention settings (7/30/90/forever) and per-run trace event caps.
- Added Multi-Agent Orchestration: coordinate a team of Pi agents on one plan — tasks with dependencies, priorities, assignees, and manual, sequential, or dependency-based scheduling with parallel dispatch under configurable agent/run concurrency.
- Added the Orchestration console: a dashboard with status, tokens, cost, and cost-by-agent shares, an Agents board, a Tasks board, and Teams & Templates panels. Every agent state comes from a real Pi session — no mocked status.
- Added agent templates, reusable teams, and built-in team presets, including reviewer roles that approve or reject task results before completion.
- Added artifact handoff between agents: downstream tasks receive the artifacts and results of their dependencies instead of full session history.
- Added per-agent Git worktree isolation plus same-file conflict detection across concurrently running agents.
- Added orchestration budgets (tokens and cost) with per-agent token budgets, pause on budget exceed, and cost-by-agent breakdowns.
- Added orchestration recovery: pause/resume/abort, retry failed tasks with reviewer feedback carried into the retry, skip, and reassign; interrupted orchestrations are detected after restart and remain resumable.
- Added dependency cycle detection, stuck-agent hints, and an orchestration timeline of task, agent, handoff, and review events.
- Added a native Git workspace with history and activity graphs, a commit panel, and AI commit-message generation.
- Added a cascading vendor-then-model picker in Workspace and the Git commit panel.

### Fixed

- Anchored live runs to their session entries before settling, so persisted runs always keep their prompt anchor and working directory for replay and project statistics.
- Fixed Harness and Orchestration console surfaces rendering translucent, so they now stay solid under every theme and visual skin.
- Fixed doubled focus outlines on console inputs and search fields.
- Fixed the Orchestration console navigation highlighting and dropdowns to follow the active theme.

## 1.4.0

### Added

- Added the Harness Control Plane: unified Runs with per-run tokens, cost, tool calls, steps, and derived run events, merging live observation with history reconstructed from Pi session JSONL.
- Added Harness Policy: tool/file/git/network/shell decisions enforced at the Pi tool boundary, command allow/deny patterns, dangerous-command confirmation, and per-run budgets (tokens, cost, tool calls, duration) that abort runaway runs.
- Added Checkpoints and recovery: create, resume (session-tree navigation), fork, and retry-last-run, with optional pre-run checkpoints and pruning.
- Added evidence-based Run Evaluation: engineering checks over real run evidence (test/lint/build exit codes, tool results, git workspace state) with per-check evidence, plus evaluation status on every run.
- Added the Runs, Policy, Checkpoints, and Evaluation panels plus a filterable Timeline (runs/tools/policy/system) in the Harness Console.
- Added per-message usage (tokens and cost) to harness events and run statistics.

### Fixed

- Preserved pasted images throughout live chat rendering, restored session history, and Markdown/HTML exports by keeping Pi-native image content blocks intact.
- Fixed macOS update checks for unsigned or ad-hoc-signed community builds: available releases now remain visible with a manual-download action instead of being overwritten by a misleading network error.
- Enabled optional Developer ID signing and notarization credentials in the macOS release workflow so signed builds can use native automatic installation.

## 1.3.0 — 2026-08-30

### Added

- Added **Capabilities**, a unified center for built-in and local Skills, installed packages, featured add-ons, and the live Pi package registry.
- Added Superpowers as a recommended opt-in methodology; Odai remains optional. Neither installs automatically.
- Added the complete Classical Chinese theme across windows, menus, dropdowns, and Harness surfaces.
- Completed the v1.3 interface localization in eight languages.
- Added a quarantine-repair app (「修复」) inside the macOS DMG to clear the "app is damaged" Gatekeeper flag on unsigned installs.

### Fixed

- Harness now switches the entire right-hand workspace from the Project/Harness selector instead of appearing as a closable conversation tab.
- Fixed nested borders inside search fields and improved Classical theme consistency for menus, dropdowns, and inputs.

## 1.2.0 — 2026-08-30

### Added

- Added the visual Harness console with session, tool, stats, and timeline panels.
- Added multi-root `.code-workspace` support, workspace search, and file explorer context actions.
- Added project export to Markdown/HTML and portrait mascot skins.
- Added mascot-free packaging mode for source builds.

### Fixed

- Fixed Pi self-update PATH resolution, model/provider protocol sync, and market package installs from GUI launches.

## 1.1.2 — 2026-08-27

### Added

- Added Starship Cockpit and Frost Navigator appearance, settings sections, and sidebar order.

### Fixed

- Fixed workspace chat stability, Git handling outside repositories, and cockpit appearance consistency.

## 1.1.1 — 2026-08-25

### Added

- Improved provider and model configuration workflows.

### Fixed

- Fixed compatibility and stability issues in environment detection, updates, and provider handling.

## 1.1.0 — 2026-08-24

### Added

- Added environment setup, Skills and package management, and workspace experience improvements.

### Fixed

- Fixed provider state handling and general runtime stability.

## 1.0.9 — 2026-08-22

### Added

- Added chat, appearance, update, and installation experience improvements.

### Fixed

- Fixed configuration and update-state compatibility issues.

## 1.0.8 — 2026-08-22

### Added

- Added provider and model configuration improvements.

### Fixed

- Fixed dialog, selection, and theme consistency issues.

## 1.0.7 — 2026-08-22

### Added

- Added project workspace and file workflows.

### Fixed

- Fixed path compatibility and workspace stability issues.

## 0.3.0 — 2026-08-12

### Added

- Added refreshed desktop themes and interface components.

### Fixed

- Fixed visual consistency and density issues.

## 0.2.0 — 2026-08-12

### Added

- Added configuration, provider, model, skill, diagnostics, and update workflows.

### Fixed

- Fixed configuration conflicts and validation behavior.

## 0.1.0

### Added

- Initial Pi-Harness release.
