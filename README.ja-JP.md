<div align="center">

<img src="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/assets/pi-harness-logo.gif" width="520" alt="Pi-Harness">

### Pi Coding Agent の Operational Superset

**Native Pi エージェントの観測、制御、編成を、ひとつのデスクトップワークスペースで。**<br>
エージェントを実行するのは引き続き Pi です。Pi-Harness はその周りにワークスペース、実行履歴、復旧、エージェントチームを加えます。<br>
Pi のセッション、設定、Skills、拡張機能は、アプリの中でも外でもそのまま使えます。

`Pi Coding Agent ⊂ Pi-Harness`

[![Release](https://img.shields.io/github/v/release/wangmiaozero/pi-harness?label=release&color=111111)](https://github.com/wangmiaozero/pi-harness/releases) [![Stars](https://img.shields.io/github/stars/wangmiaozero/pi-harness?style=flat&color=111111)](https://github.com/wangmiaozero/pi-harness/stargazers) [![CI](https://github.com/wangmiaozero/pi-harness/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/wangmiaozero/pi-harness/actions/workflows/ci.yml) [![License](https://img.shields.io/badge/license-AGPL--3.0--only-111111)](LICENSE)<br>
![macOS](https://img.shields.io/badge/macOS-000000?logo=apple&logoColor=white) ![Windows](https://img.shields.io/badge/Windows-0078D4?logo=windows&logoColor=white) ![Linux](https://img.shields.io/badge/Linux-FCC624?logo=linux&logoColor=black)

**[ダウンロード](https://github.com/wangmiaozero/pi-harness/releases)** &nbsp;·&nbsp; **[動画](#watch)** &nbsp;·&nbsp; **[機能](#features)** &nbsp;·&nbsp; **[Harness Plugins](#harness-plugins)** &nbsp;·&nbsp; **[ドキュメント](#documentation)** &nbsp;·&nbsp; **[変更履歴](CHANGELOG.md)**

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · **日本語** · [한국어](README.ko-KR.md) · [Русский](README.ru-RU.md) · [Français](README.fr-FR.md) · [Deutsch](README.de-DE.md) · [Español](README.es-ES.md)

<br>

<img src=".github/assets/pi-harness-hero.png" width="900" alt="Pi-Harness のワークスペースに表示されたプロジェクトのサイドバーとキーボードショートカットに関する会話">

</div>

<br>

## スポンサー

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

## Pi-Harness はあなたに合っていますか？

[Pi Coding Agent](https://github.com/earendil-works/pi) はターミナルで十分に使えます。しかし実際のプロジェクトでは、すぐにそれ以上のことが必要になります。各実行が実際に何をしたのかを確認したい、実行がうまくいかなかったときに正常な状態へ戻したい、大きな作業を複数のエージェントに分けたい。Pi-Harness は同じ Pi の上で、これらをひとつのデスクトップアプリにまとめます。

- サイドバー下部から [SkyDive](./docs/skydive.md) を開き、音声やテキストでの質問、画面共有、デスクトップ操作の依頼ができます。共有は毎回閲覧専用で始まります。
- **すべての実行を確認**：Runs、Trace、Replay、Evaluation でツールの動作を表示し、結果を比較し、記録された証拠から失敗を調査できます。
- **作業を復旧可能に**：Policy、Budget、Checkpoints、Recovery でツールの権限と費用の上限を設定し、復旧ポイントを残して、再開、分岐、再試行ができます。
- **チームを連携**：Agent Teams、Task DAG、Worktrees で依存関係のあるタスクを割り当て、Pi エージェント間で結果を引き渡し、各エージェントの変更を分離します。
- **Native Pi のまま**：エージェントループ、セッション、コンテキスト、ツール、モデル、思考は Pi が実行します。Pi-Harness はそれらを視覚的に管理し、アプリの外でも Pi を使い続けられます。

実際のプロジェクトで Pi を使い、その作業をひとつのウィンドウで確認、誘導、連携したい方に向いています。ターミナルでのチャットひとつで足りるなら、Pi 単体で十分です。

macOS、Windows、Linux で動作します。コミュニティ版のインストーラーには Pi と Node.js が同梱されているため、事前にほかのものをインストールする必要はありません。

<a id="watch"></a>

## 動画

<video controls preload="metadata" width="900" poster="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/public/videos/pi-harness-demo.webp">
  <source src="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/promo/pi-harness-demo.mp4" type="video/mp4">
  Your browser does not support embedded video.
</video>

[▶ Pi-Harness のデモ動画を見る](https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/promo/pi-harness-demo.mp4)
<a id="download"></a>
<a id="get-started"></a>

## クイックスタート

**1 · インストール。** **[GitHub Releases](https://github.com/wangmiaozero/pi-harness/releases)** からお使いのシステム用のインストーラーをダウンロードします。

| | |
| :-- | :-- |
| **macOS** | Apple Silicon（`arm64`）用の `.dmg`。開いて Pi-Harness を「アプリケーション」にドラッグします |
| **Intel Mac** (x86_64) | v2.5.3 からプレビュー版を提供。`-x64.dmg` をダウンロードして再インストールしてください。2027 年 11 月 29 日にサポート終了予定です。 |
| **Windows** | x64 用 `.exe` インストーラー。実行してインストール先を選びます |
| **Linux** | x64 用 `.AppImage`。実行可能にしてから開きます |

```sh
chmod +x "./Pi-Harness-VERSION.AppImage"   # VERSION をダウンロードしたバージョンに置き換えます
./Pi-Harness-VERSION.AppImage
```

<sub>インストーラーには Pi、Node.js、npm、npx が含まれています。Pi や Node.js のインストール、このリポジトリの clone、pnpm のインストールは不要です。リリースの検証は macOS Apple Silicon、Windows x64、Linux x64 を対象とし、各リリースがどのプラットフォーム向けに提供されるかは検証結果によって決まります。Linux の検証は Ubuntu 24.04 を対象としており、ほかのディストリビューションや FUSE、デスクトップ統合は個別の確認が必要です。Windows と Linux の ARM64 はプレビュー対象です。古いパッケージは要件が異なる場合があるため、ダウンロードするバージョンの説明に従ってください。macOS 版は ad-hoc 署名、Windows インストーラーは未署名です。<a href="#verify-your-download">ダウンロードの検証</a>を参照してください。</sub>

**2 · 環境を確認。** Pi-Harness を起動し、概要で環境を確認します。

**3 · モデルを選択。** チャットのモデル選択メニューで「**Free Models**」を開くと Kilo を利用できます。ChatGPT のサブスクリプションを使うには「**モデル → 新規プロバイダー → ChatGPT**」を開き、ブラウザーで認証します。API キーで Provider を設定することもできます。

**4 · 作業を開始。** 単独のチャットを開始するかプロジェクトを開き、Pi セッションを開始・再開して、会話、ファイル、Git をひとつのウィンドウで操作します。実行の確認やチームの連携には「**ワークスペース → ツール → Harness / エージェント**」を開きます。

<a id="verify-your-download"></a>

### ダウンロードの検証

コミュニティ版は無料です。macOS パッケージは **Apple Developer ID による署名や公証のない ad-hoc 署名**です。Windows インストーラーは**未署名**のため、SmartScreen の警告が表示されることがあります。アプリを開く前に、公式のダウンロード元とチェックサムを確認してください。macOS で初回起動がブロックされた場合は、そのアプリに対して「**システム設定 → プライバシーとセキュリティ → このまま開く**」を使用してください。システムのセキュリティ保護は有効のままにしてください。

インストーラーと一緒に `SHA256SUMS` をダウンロードし、ファイルのハッシュを計算して、一覧の同じファイル名の値と比較します（`VERSION` とアーキテクチャはダウンロードしたものに置き換えてください）。

```sh
shasum -a 256 "Pi-Harness-VERSION-arm64.dmg"   # Apple Silicon
shasum -a 256 "Pi-Harness-VERSION-x64.dmg"     # Intel Mac
sha256sum "Pi-Harness-VERSION.AppImage"        # Linux
```

```powershell
Get-FileHash ".\Pi-Harness-Setup-VERSION.exe" -Algorithm SHA256   # Windows
```

<sub>SHA256 はチェックサム一覧との一致を確認するもので、発行者の身元を単独で証明するものではありません。公式の <a href="https://github.com/wangmiaozero/pi-harness/releases">GitHub Releases</a> ページを利用し、脆弱性の疑いは <a href="mailto:tuziling84@gmail.com">tuziling84@gmail.com</a> へ非公開で報告してください。コミュニティ版はアプリ内で新しいバージョンを確認し、すべてのプラットフォームで Releases ページを開いて手動でダウンロード・インストールします。バージョンをまたぐインストールが検証されるまで自動インストールは無効のままで、既存のインストールは従来の更新動作を維持します。<a href="docs/release/community-release.md">コミュニティリリース</a>と<a href="docs/release/update-strategy.md">更新の詳細</a>を参照してください。</sub>

<a id="architecture"></a>

## 全体の仕組み

実行とネイティブセッションは Pi が担当します。Harness は各実行を観測し、その周りでポリシー、予算、チェックポイント、復旧、評価を適用します。エージェントチームも同じ Pi の実行エンジンを使います。会話履歴とプロジェクト構成図はワークスペースのツールで、テーマで外観をカスタマイズできます。図はモジュールの関係を表したもので、クラスの継承ではありません。

```mermaid
flowchart TD
    subgraph Desktop["Pi-Harness デスクトップ"]
        W["視覚的なワークスペース"] --> H["Harness コントロールプレーン"]
        A["Agent Teams / Task DAG"] --> H
        W --> G["ファイル / Git / Worktrees"]
        A --> G
        C["Provider / モデル / Skills / MCP"]
    end
    H --> P["Native Pi Coding Agent"]
    C --> P
    P --> M["モデルプロバイダー"]
```

<a id="pi-vs-pi-harness"></a>

<details open>
<summary><b>Native Pi と Pi-Harness</b>：機能ごとの比較</summary>

<br>

| 機能                     | Native Pi | Pi-Harness            |
| ------------------------ | --------- | --------------------- |
| Agent Runtime            | 対応      | Native Pi             |
| Agent Loop               | 対応      | Native Pi             |
| Sessions                 | 対応      | 対応 + 視覚的な管理   |
| Context                  | 対応      | 対応 + 確認画面       |
| Compaction               | 対応      | 対応 + 視覚的な制御   |
| Steering                 | 対応      | 対応                  |
| Follow-up                | 対応      | 対応                  |
| Models                   | 対応      | 対応 + 管理画面       |
| Thinking                 | 対応      | 対応 + 視覚的な制御   |
| Tools                    | 対応      | 対応 + 選択とポリシー |
| Skills                   | 対応      | 対応 + 管理画面       |
| Extensions               | 対応      | 対応 + 管理画面       |
| Packages                 | 対応      | 対応 + 管理画面       |
| MCP / Codemode           | 対応      | 対応 + 選択とポリシー |
| Runs                     | —         | 対応                  |
| Trace                    | —         | 対応                  |
| Replay                   | —         | 対応                  |
| Run Compare              | —         | 対応                  |
| Evaluation               | —         | 対応                  |
| Policy                   | —         | 対応                  |
| Budget                   | —         | 対応                  |
| Checkpoints              | —         | 対応                  |
| Recovery                 | —         | 対応                  |
| Diagnostics              | —         | 対応                  |
| Regression               | —         | 対応                  |
| Artifacts                | —         | 対応                  |
| Multi-Agent              | —         | 対応                  |
| Task DAG                 | —         | 対応                  |
| Handoff                  | —         | 対応                  |
| Review Gates             | —         | 対応                  |
| Worktree isolation       | —         | 対応                  |
| Project architecture map | —         | 対応                  |

</details>

<a id="features"></a>

## 機能

### ワークスペース、ファイル、Git

単独のチャットを開始したり、プロジェクトを開いて Pi セッションを再開したりできます。ストリーミング応答、思考、ツール呼び出し、画像、ファイル変更を確認し、モデル、思考レベル、ツールを選択したり、会話を圧縮したりできます。ワークスペースの「ツール」から Harness やエージェントを開いても、会話と下書きは保持されます。ツールの選択は会話ごとに保存されます。

ファイルの閲覧・検索、メディアとドキュメントのプレビューに加え、構文ハイライト、行番号、検索、元に戻す/やり直し、明示的な保存、外部変更との競合保護を備えたテキスト編集ができます。Git では差分、履歴、活動グラフ、コミット、任意の AI コミットメッセージ、worktree を利用できます。



<a id="harness"></a>

### Harness コントロールプレーン

Pi の実行はすべて、確認、比較、復旧に使える記録として残ります。

| | |
| :-- | :-- |
| **観測** | Runs、Trace、Replay、タイムライン、ツールの動作。実行を比較し、Run Tree で分岐や再試行を追跡します |
| **計測** | 実行ごとのトークン、費用、所要時間に加え、成果物とプロジェクト統計 |
| **制御** | ツールのポリシーと実行ごとの予算。チェックポイントを作成し、作業を再開、分岐、再試行します |
| **確認** | Evaluation、Diagnostics、回帰ベースラインで、記録された実行の証拠から結果を確認し、失敗を調査します |



<a id="multi-agent"></a>

### マルチエージェントの編成

「**ワークスペース → ツール → エージェント**」を開き、再利用可能なチームとテンプレートで Pi エージェントを連携させます。タスクに依存関係と優先順位を設定し、手動・順次・並列で実行し、結果と成果物を次のタスクへ引き渡し、レビューゲートを追加できます。Worktrees で各エージェントの変更を分離します。予算、競合の通知、一時停止、再開、中止、再試行、スキップ、再割り当ての操作で作業を管理できます。



<a id="conversation-history"></a>

### 統合された会話履歴

Claude Code、Codex（デスクトップとアーカイブを含む）、Cursor、Cursor Agent、Gemini CLI、OpenCode、Pi の履歴をまとめて閲覧できます。検索、ソース・プロジェクト・日付範囲での絞り込み、独自の履歴フォルダーの追加に対応します。

元の会話を読み取り専用で開き、引き継ぎをプレビューし、次の指示を編集してから、同じプロジェクトの新しい Pi チャットで続行できます。閲覧、ローカルプレビュー、スキャンの再試行ではモデルのトークンを消費しません。任意の AI 要約は、依頼したときだけ設定済みのモデルを使います。



<a id="project-architecture"></a>

### プロジェクト構成図

ワークスペースの「構成図」を開くと、モジュール、依存関係、エントリーポイント、ソース参照を探索できます。パッケージでの絞り込み、モジュールへのフォーカス、ページ切り替え、ズーム、全画面表示に対応します。分析スナップショットを保存し、ソースの変更で古くなったときに確認でき、JSON、オフライン HTML、現在の表示の PNG を出力できます。

| | |
| :-- | :-- |
| **ローカル優先** | 分析はローカルで実行され、モデルのトークンを消費しません。AI による説明は任意です |
| **対象範囲** | JavaScript、TypeScript、Vue のインポートをローカルで解析し、その他の対応言語にはファイル単位の索引を提供します。分析ごとに対象範囲と制限を表示します |
| **範囲の注意** | 構成図は対応する静的な依存関係を表すもので、完全な関数呼び出しグラフではありません |


<a id="providers-and-models"></a>
<a id="skills-extensions-packages-and-mcp"></a>

### Provider、モデル、Skills

| | |
| :-- | :-- |
| **Provider** | プリセットや独自の接続先で Pi 互換 Provider を設定し、認証情報を管理し、対応している場合はモデルを取得し、接続をテストしてチャットモデルを選択します。プロバイダーのタブには ChatGPT、Claude、Gemini、ローカルゲートウェイへのショートカットがあります。ツールと思考を同時に使えない Provider は、一覧で**ゲートウェイ**をオンにすると利用できます。接続テストに失敗すると原因と対処方法が表示され、自動プロキシはシェルで設定したプロキシも使用します。 |
| **ChatGPT でサインイン** | ブラウザーで ChatGPT のサブスクリプションを連携し、チャットでそのアカウントのモデルを選択できます。連携した Codex アカウントは API プロバイダーと同じ一覧で個別に管理でき、残りの利用枠の確認や、利用できるリセットカードの使用ができます。モデル選択メニューの思考の行で **⚡ 高速** をオンにすると、対応する GPT モデルの応答が速くなります。 |
| **モデルと使用量** | 設定済みのモデルをプロバイダーで絞り込み、既定のモデルを設定して、記録されたリクエストとトークン使用量を確認できます。使用量の画面では取得できる API 残高やサブスクリプションの利用枠も表示します。**表示**スイッチでチャットのモデル選択メニューに出すモデルを選べます。**最新モデルを表示**を押すと、各プロバイダーの最新モデルだけを残せます。 |
| **無料モデル** | チャットのモデル選択メニューから Kilo のモデルを選べます。アカウントや API キーは不要です。利用できるモデルと利用上限は Kilo によって変わります。初回の選択時にはプライバシーに関する案内が表示されます。 |
| **画像** | 対応する画像モデルで、テキストからの画像生成や画像編集を行い、結果をダウンロードできます |
| **Skills** | 組み込みとローカルの Skills を閲覧・編集できます。入力欄で `@` を入力すると、インストール済みの Skill を検索して呼び出せます |
| **パッケージと拡張機能** | 機能センターで Pi のパッケージと拡張機能を管理します。[Superpowers](https://github.com/obra/superpowers) などの任意のアドオンは、選択したときだけインストール、更新、削除されます |



<a id="mcp-marketplace"></a>

### MCP サーバーとマーケット

「**設定 → MCP**」でローカルコマンドまたは HTTP サーバーを追加し、「**すべて / グローバル / プロジェクト**」で絞り込み、プロジェクトを選択して、各サーバーをそれぞれの範囲で編集・有効化できます。他のツールの設定をスキャンし、確認してからインポートすることもできます。

マーケットには Memory、Context7、Playwright、Filesystem、GitHub など **15 個の組み込みサーバーテンプレート**があり、公式 MCP レジストリの検索とページ送りにも対応します。保存前に設定と保存先を確認できます。テンプレートは導入のためのもので、すべてが既定で有効になっているわけではありません。インポートした項目とレジストリの項目は無効な状態で保存されるため、先に設定を済ませられます。

Pi-Harness の設定画面から独自の MCP サーバーを追加できます。外部サービスの URL を公式カタログに組み込む必要はありません。

組み込み MCP カタログは Pi-Harness のメンテナーが選定します。外部サービスの宣伝や配布だけを目的としたエンドポイント追加の PR は、原則として受け付けていません。

外部サービスにはカスタム MCP 設定か既存の MCP マーケットをご利用ください。

**+ カスタム MCP → JSON** で以下のローカル Stdio とリモート HTTP の例を貼り付けて確認します。信頼できるパッケージと URL に置き換え、インポート後に有効にしてください。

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

### エージェント設定

**v2.2.10 以降で利用できます。** インストーラーでの提供状況はリリースノートを確認してください。

| ページ | 設定する内容 | |
| :-- | :-- | :-- |

<a id="realtime-voice"></a>

### リアルタイム音声

**OpenAI Realtime、Gemini Live、Codex Live** でワークスペースと会話できます。対応するサービスアカウントまたは個別の API キーを使用でき、Codex Live は Pi の既存の Codex ログインを使用します。利用可否と料金はアカウントによって異なります。

1. 「**設定 → リアルタイム音声**」で音声を有効にし、サービスとアカウントを選んで保存します。
2. ワークスペースの会話で、入力欄の横にある波形ボタンをクリックします。
3. 対象の会話と任意のコンテキスト共有を確認し、「**リアルタイム音声を開始**」を選んでマイクへのアクセスを許可します。
4. フローティング操作部からミュート、文字起こしの表示、通話の終了ができます。別のページに移動しても操作できます。

最近のコンテキストの共有は既定でオフです。オンにすると、直近六件のプレーンテキストのメッセージだけを含め、添付ファイルとツール結果は含めません。通話中の作業依頼は、確認してから作業用の会話へ送信されます。


<a id="remote-hosts"></a>

### リモートホスト

「**設定 → リモートホスト**」で、**pi-host** を実行しているホストをアドレスとペアリングトークンでペアリングします。ホストの接続・切断、プロジェクトとセッションの閲覧、会話の確認、プロンプトの送信、承認依頼への応答ができます。リモートホストはあらかじめ起動しており、到達可能である必要があります。

<a id="desktop-companion"></a>

### デスクトップコンパニオン

「**設定 → デスクトップペット**」でインストール済みのデスクトップペットを有効にすると、思考、ツールの動作、入力待ち、完了をデスクトップで確認できます。初期状態では無効で、メインウィンドウを最小化しても表示されます。

待機中は、検索できる右クリックメニューから 193 種類のアクションを選べます。タスク実行中は手動操作を停止し、ドラッグしてもタスクのアニメーションは続きます。ローカルのペットパックを読み込み、サイズ、透明度、吹き出しをスライダーで調整できます。



<a id="themes-and-custom-skins"></a>
<a id="screenshots"></a>

### テーマとカスタムスキン

クラシック配色、Ming テーマ、Starship Cockpit、macOS 27 の背景、読み込んだカスタムスキンから選べます。新規インストールは**ソフトライト**で始まります。チャットの表示名、アプリアイコン、ローカルの背景画像、ウィンドウと画面のグロー、入力欄の炎エフェクトを変更できます。起動時の環境確認にはアニメーションが付きます。

キャラクターテーマとデスクトップペットは任意のパックです。「**設定 → リソースマーケット**」を開き、GitHub カタログから `@piharness` パックを 1 つずつインストールします。アプリはネットワーク接続なしで起動します。以前選んだテーマやペットはファイルが未インストールの間も保持され、そのパックをインストールするまでワークスペースは基本の外観になります。[docs/market/MARKET.md](docs/market/MARKET.md) を参照してください。

[Pi-Harness カスタムスキン・スターター](https://github.com/wangmiaozero/pi-harness-skin-starter)で**自分だけのスキンを作成**できます。

1. スターターリポジトリをテンプレートとして使うか、ダウンロードします。
2. コーディングエージェントで開き、付属のプロンプトで希望するスタイルを説明します。
3. 完成したプロジェクトを「**設定 → テーマ → スキンを読み込む**」から読み込みます。

多言語のスターターには、配色、プレビュー、壁紙、任意のキャラクター画像についての説明があります。スキンを独自のリポジトリで管理すれば、単独で更新・共有できます。



<a id="harness-plugins"></a>

### Harness Plugins

**Plugin SDK v1.0.0 · Pi-Harness v2.2.6 以降に同梱。** プラグインは、Pi 自体を拡張する方法と並んで、エージェントの周りの運用を拡張します。

| 拡張 | 目的 |
| :-- | :-- |
| **Pi Extensions** | Pi エージェント自体を拡張します |
| **Skills** | エージェントに指示とワークフローの知識を与えます |
| **MCP** | エージェントをツールや外部サービスに接続します |
| **Harness Plugins** | エージェントの周りにある Pi-Harness の運用を拡張します |

**Harness Event Subscribers、Custom Evaluators、Trace Exporters、Agent Team Templates** を提供できます。評価は補助的なもので、エクスポートは許可された JSON データを使い、チームテンプレートは確認してから開始する未実行のワークフローを作成します。メンテナンスされている SDK の例を試せます：[Run Metrics](examples/harness-plugins/run-metrics/plugin.json)、[Quality Evaluator](examples/harness-plugins/quality-evaluator/plugin.json)、[Team Template](examples/harness-plugins/team-template/plugin.json)。

ソースからのビルドでは、「**ワークスペース → ツール → Harness → Harness Plugins → ローカルプラグインをインストール**」を開き、フォルダーを選んで権限を確認し、有効にします。インストール時にコードは実行されません。実行可能なプラグインには明示的なネイティブの信頼承認が必要です。**別プロセスはセキュリティのサンドボックスではなく、承認された Node のコードはコンピューターにアクセスできます**。信頼できない内容には宣言的なテンプレートを使ってください。

[開発とインストール](docs/plugins/getting-started.md) · [アーキテクチャ](docs/plugins/architecture.md) · [SDK API](docs/plugins/api-reference.md) · [セキュリティ境界](docs/plugins/security.md)

### その他

- **環境チェック**：Node.js、npm、PATH、Pi Coding Agent、現在の設定を確認します。対応環境では Pi のインストール、更新、修復を行い、診断の確認と設定のバックアップ管理ができます。
- **ランタイム**：同梱の Pi と Node のランタイムはそのまま使え、設定でシステムまたはカスタムのランタイムも選べます。
- **アプリの更新**：アプリ内で新しいバージョンを確認できます。
- **8 言語**：English、简体中文、繁體中文、日本語、한국어、Русский、Français、Deutsch。

<a id="documentation"></a>

## ドキュメント

| | |
| :-- | :-- |
| **[エージェント設定ガイド](docs/agent-settings.md)** | AI、リアルタイム音声、ショートカット、指示、MCP、サブエージェント、リモートホスト |
| **[リソースマーケット](docs/market/MARKET.md)** | テーマとデスクトップペットのパックをインストール |
| **[Harness Plugins](docs/plugins/getting-started.md)** | プラグインの開発とインストール。[アーキテクチャ](docs/plugins/architecture.md)、[SDK API](docs/plugins/api-reference.md)、[セキュリティ境界](docs/plugins/security.md)も参照 |
| **[コミュニティリリース](docs/release/community-release.md)** | コミュニティ版の署名、検証、[更新](docs/release/update-strategy.md)の仕組み |
| **[トラブルシューティング](docs/release/troubleshooting.md)** | チェックサム、セキュリティ警告、起動、更新の問題 |
| **[スクリーンショット一覧](https://wangmiaozero.github.io/pi-harness-website/#gallery)** | すべての画面とテーマをカテゴリ別に掲載 |
| **[変更履歴](CHANGELOG.md)** | 各リリースの変更内容 |

## 開発

**Node.js 24 LTS (≥ 24.22.1)** と **pnpm 9.12.1** をインストールしてから、次を実行します。

```sh
git clone https://github.com/wangmiaozero/pi-harness.git
cd pi-harness
pnpm install --frozen-lockfile
pnpm dev
```

<sub>Pi を別途インストールせずに開発する場合は、<a href="fixtures/README.md">fixtures</a> のサンプル設定を使います。設定で、手動の設定ディレクトリを <code>fixtures/mock-pi</code> の絶対パスに指定してください。サンプル設定では実際のモデルにはアクセスできません。必要に応じて独自の Provider を設定してください。</sub>

変更を送る前にチェックを実行してください。主要なデスクトップの操作フローを変更した場合は、`pnpm test:e2e` も実行します。

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm compile
```

## コミュニティ

- **[Issues](https://github.com/wangmiaozero/pi-harness/issues)**：不具合の報告や改善の提案。アプリのバージョン、OS、再現手順を記載し、認証情報と非公開の会話内容は削除してください。
- **[Pull requests](https://github.com/wangmiaozero/pi-harness/pulls)**：問題、ユーザーに見える変更、検証結果を記載してください。ドキュメント、翻訳、テーマ、焦点を絞った修正を歓迎します。
- **[カスタムスキン](https://github.com/wangmiaozero/pi-harness-skin-starter)**：スキンを作成して共有できます。
- **QQ グループ**：pi-harness · **1109717308**

Pi-Harness で Pi での作業が楽になったら、**⭐ を付けていただくと、ほかの人が見つけやすくなります。**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=wangmiaozero/pi-harness&type=Date&theme=dark">
  <img src="https://api.star-history.com/svg?repos=wangmiaozero/pi-harness&type=Date" width="600" alt="Star の推移">
</picture>

## 謝辞

Pi-Harness は公式の [Pi Coding Agent と Pi Agent Harness](https://github.com/earendil-works/pi) を中心に構築しています。作成・保守：[wangmiao](https://github.com/wangmiaozero) · [tuziling84@gmail.com](mailto:tuziling84@gmail.com)。

**PR コントリビューター**

<p>
  <a href="https://github.com/wangmiaozero/pi-harness/pull/8" title="HenryArch · PR #8"><img src="https://wsrv.nl/?url=avatars.githubusercontent.com/u/244436357&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle" width="56" height="56" alt="HenryArch" /></a>
  <a href="https://github.com/wangmiaozero/pi-harness/pull/27" title="geycha · PR #27"><img src="https://wsrv.nl/?url=avatars.githubusercontent.com/u/74646460&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle" width="56" height="56" alt="geycha" /></a>
  <a href="https://github.com/wangmiaozero/pi-harness/pull/38" title="LilRind · PR #38"><img src="https://wsrv.nl/?url=avatars.githubusercontent.com/u/66501637&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle" width="56" height="56" alt="LilRind" /></a>
</p>

Pi-Harness をより良くする PR を歓迎します。プロジェクトの改善に協力してくださるすべての方に感謝します！

## コントリビューター

<a href="https://github.com/wangmiaozero/pi-harness/graphs/contributors"><img src="https://contrib.rocks/image?repo=wangmiaozero/pi-harness&amp;max=100&amp;columns=12" alt="コントリビューター" /></a>

## ライセンス

[GNU Affero General Public License v3.0 only](LICENSE)（`AGPL-3.0-only`）。

Copyright © 2026 [wangmiao](https://github.com/wangmiaozero).

> **利用と配布**
>
> [AGPL-3.0-only](LICENSE) の条件を守れば、有償で配布できます。名称やロゴの変更、再パッケージ化、会費やサービス料の徴収によって、ライセンス上の義務が免除されることはありません。別途許諾が必要な場合は、事前に関係する権利者から書面で許諾を得てください。本声明はライセンスの条件を変更するものではありません。
>
> 配布時には、ライセンスの全文を添付し、所定の著作権表示、ライセンス表示、無保証の告知を保持する必要があります。改変版を配布する場合は、改変の事実と日付を目立つ位置に明記し、対象となる著作物全体を同じライセンスの下で受領者に許諾してください。秘密保持契約や販売条件によって、受領者が改変・再配布する権利を制限してはなりません。
>
> **対応するソースコード**
>
> インストーラーや実行ファイルを配布する場合は、第1条および第6条に従い、必要なビルド・インストール用スクリプトを含め、その版に対応する完全なソースコードを提供する必要があります。不完全なコード、無効なリンク、改変を反映していない元のリポジトリへのリンクだけでは、この義務を果たせません。
>
> プログラムを改変し、その版がネットワーク経由での対話に対応している場合は、第13条に従い、その版に対応するソースコードの入手方法を目立つ位置に示す必要があります。ネットワーク経由でその版とやり取りするすべての利用者が、オンラインで無償で取得できるようにしてください。
>
> **許諾書の偽造、作者へのなりすまし、第三者が作成した版を公式版と偽る行為を固く禁じます。** 本ライセンスは公式代理店の資格を与えるものではなく、作者が第三者の製品を推奨していることも意味しません。
>
> 詐欺、アカウントやデータの窃取、不正アクセス、マルウェアの配布、他者の権利侵害、その他法令に違反する行為を含め、いかなる違法・犯罪行為にも本プロジェクトを利用してはなりません。
>
> **許諾の終了と法的措置**
>
> ライセンスに違反して対象著作物を伝達または改変すると、第8条により、ライセンス上の権利は自動的に終了します。違反をすべて解消した場合、同条の条件に従って権利が回復することがあります。受領者がすでに得た許諾には影響しません。
>
> **私の権利を侵害した者に対しては、法的責任を追及します。** 証拠を保全し、侵害行為の停止を求め、プラットフォームに通報して侵害商品の掲載削除を要請します。必要に応じて訴訟を提起し、損害の賠償と侵害を止めるために要した合理的な費用を請求します。故意による重大な侵害については、法律で認められる範囲で懲罰的損害賠償を請求します。
>
> 別途の許諾やプロジェクトの買収については、[wangmiao](mailto:tuziling84@gmail.com) までご連絡ください。
>
> **免責事項**
>
> 本プロジェクトは現状のまま提供されます。利用目的が適法か、ご自身の環境に適しているかは利用者が判断し、利用、改変、配布について適用法に従って責任を負うものとします。これには違法な利用、誤用、改ざん、第三者のコンテンツの利用も含まれます。適用法に別段の定めがある場合または書面で別途合意した場合を除き、作者は明示・黙示を問わず一切の保証をせず、本プロジェクトの利用または利用不能により生じた直接・間接の損害（データの消失を含む）について責任を負いません。
