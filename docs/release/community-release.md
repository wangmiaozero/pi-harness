# Community Release

Download Pi-Harness from the [official Releases page](https://github.com/wangmiaozero/pi-harness/releases).
Choose the package for your operating system and architecture. Themes and desktop pets are
installed from the Resource Market.

- Apple silicon Macs use the `-arm64.dmg` installer.
- Intel Macs (x86_64) can use the `-x64.dmg` preview starting with v2.5.3. Intel support is scheduled to end on November 29, 2027, when [GitHub plans to retire the Intel build environment](https://github.com/actions/runner-images/issues/15456). Installed copies won't be disabled. Back up your projects and plan a move to Apple silicon when convenient.
- Both macOS builds use ad-hoc signing and are distributed without notarization. `pnpm build:mac` builds the Apple silicon DMG and ZIP. Use `pnpm build:mac:intel` for Intel.
- Windows: NSIS installer. Community installers are unsigned and may show a SmartScreen warning.
- Linux: AppImage.

For the first upgrade to v2.5.3, download the matching installer from the official Releases page, verify it and reinstall the app. The Intel preview is listed only when its native checks pass.

Verify the download against the release's `SHA256SUMS`. A matching checksum checks file
consistency, not publisher identity; use the official repository.

Keep operating-system security protections enabled. See [troubleshooting](troubleshooting.md)
for installation warnings and [update details](update-strategy.md) for manual upgrades.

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

