<div align="center">

<img src="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/assets/pi-harness-logo.gif" width="520" alt="Pi-Harness">

### L’Operational Superset de Pi Coding Agent

**Observez, contrôlez et orchestrez des agents Native Pi dans un seul espace de travail de bureau.**<br>
Pi exécute toujours chaque agent. Pi-Harness y ajoute l’espace de travail, l’historique des exécutions, la récupération et les équipes d’agents,<br>
et vos sessions, configurations, Skills et extensions Pi continuent de fonctionner dans l’application comme en dehors.

`Pi Coding Agent ⊂ Pi-Harness`

[![Release](https://img.shields.io/github/v/release/wangmiaozero/pi-harness?label=release&color=111111)](https://github.com/wangmiaozero/pi-harness/releases) [![Stars](https://img.shields.io/github/stars/wangmiaozero/pi-harness?style=flat&color=111111)](https://github.com/wangmiaozero/pi-harness/stargazers) [![CI](https://github.com/wangmiaozero/pi-harness/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/wangmiaozero/pi-harness/actions/workflows/ci.yml) [![License](https://img.shields.io/badge/license-AGPL--3.0--only-111111)](LICENSE)<br>
![macOS](https://img.shields.io/badge/macOS-000000?logo=apple&logoColor=white) ![Windows](https://img.shields.io/badge/Windows-0078D4?logo=windows&logoColor=white) ![Linux](https://img.shields.io/badge/Linux-FCC624?logo=linux&logoColor=black)

**[Télécharger](https://github.com/wangmiaozero/pi-harness/releases)** &nbsp;·&nbsp; **[Vidéo](#watch)** &nbsp;·&nbsp; **[Fonctionnalités](#features)** &nbsp;·&nbsp; **[Harness Plugins](#harness-plugins)** &nbsp;·&nbsp; **[Documentation](#documentation)** &nbsp;·&nbsp; **[Historique des versions](CHANGELOG.md)**

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja-JP.md) · [한국어](README.ko-KR.md) · [Русский](README.ru-RU.md) · **Français** · [Deutsch](README.de-DE.md) · [Español](README.es-ES.md)

<br>

<img src=".github/assets/pi-harness-hero.png" width="900" alt="Espace de travail Pi-Harness avec la barre latérale des projets et une discussion sur les raccourcis clavier">

</div>

<br>

## Sponsors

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

## Pi-Harness est-il fait pour vous ?

[Pi Coding Agent](https://github.com/earendil-works/pi) fonctionne bien dans un terminal. Sur de vrais projets, on en veut vite davantage : voir ce que chaque exécution a réellement fait, revenir à un état sain quand une exécution tourne mal et répartir un travail plus important entre plusieurs agents. Pi-Harness réunit tout cela dans une application de bureau, au-dessus du même Pi :

- Ouvrez [SkyDive](./docs/skydive.md) en bas de la barre latérale pour parler, partager un écran ou demander une action sur le bureau. Le partage commence en mode observation.
- **Voir chaque exécution** : Runs, Trace, Replay et Evaluation montrent l’activité des outils, comparent les résultats et permettent d’analyser les échecs à partir des données enregistrées.
- **Garder le travail récupérable** : Policy, Budget, Checkpoints et Recovery définissent les autorisations des outils et les limites de dépenses, conservent des points de récupération et permettent de reprendre, créer une branche ou relancer.
- **Coordonner une équipe** : Agent Teams, Task DAG et Worktrees affectent des tâches dépendantes, transmettent les résultats entre agents Pi et séparent les modifications de chaque agent.
- **Rester sur Native Pi** : Pi gère la boucle d’agent, les sessions, le contexte, les outils, les modèles et le raisonnement. Pi-Harness les gère visuellement, et vous pouvez continuer à utiliser Pi en dehors de l’application.

Pi-Harness est fait pour vous si vous utilisez Pi sur de vrais projets et voulez voir, piloter et coordonner son travail depuis une seule fenêtre. Si une conversation dans un terminal vous suffit, Pi seul suffit.

Fonctionne sur macOS, Windows et Linux. Les installateurs communautaires incluent Pi et Node.js : rien d’autre à installer au préalable.

<a id="watch"></a>

## Vidéo

<video controls preload="metadata" width="900" poster="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/public/videos/pi-harness-demo.webp">
  <source src="https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/promo/pi-harness-demo.mp4" type="video/mp4">
  Your browser does not support embedded video.
</video>

[▶ Voir la démonstration Pi-Harness](https://raw.githubusercontent.com/wangmiaozero/pi-harness-website/main/assets/docs/promo/pi-harness-demo.mp4)
<a id="download"></a>
<a id="get-started"></a>

## Démarrage rapide

**1 · Installer.** Téléchargez l’installateur adapté à votre système sur **[GitHub Releases](https://github.com/wangmiaozero/pi-harness/releases)** :

| | |
| :-- | :-- |
| **macOS** | Le `.dmg` pour Apple Silicon (`arm64`). Ouvrez-le et faites glisser Pi-Harness dans Applications |
| **Intel Mac** (x86_64) | Aperçu depuis la v2.5.3. Téléchargez le fichier `-x64.dmg` et réinstallez l’application. Fin de prise en charge prévue le 29 novembre 2027. |
| **Windows** | L’installateur `.exe` x64. Lancez-le et choisissez un dossier d’installation |
| **Linux** | Le `.AppImage` x64. Rendez-le exécutable, puis ouvrez-le |

```sh
chmod +x "./Pi-Harness-VERSION.AppImage"   # remplacez VERSION par la version téléchargée
./Pi-Harness-VERSION.AppImage
```

<sub>Les installateurs incluent Pi, Node.js, npm et npx : inutile d’installer Pi ou Node.js, de cloner ce dépôt ou d’installer pnpm. La validation des versions couvre macOS Apple Silicon, Windows x64 et Linux x64, et les résultats vérifiés de chaque version déterminent les plateformes pour lesquelles elle est publiée. La validation Linux cible Ubuntu 24.04 ; les autres distributions ainsi que FUSE et l’intégration au bureau doivent être vérifiés séparément. Windows et Linux ARM64 sont des cibles en préversion. Les anciens paquets peuvent avoir d’autres exigences : suivez les notes de la version que vous téléchargez. Les builds macOS ont une signature ad hoc et les installateurs Windows ne sont pas signés : voir <a href="#verify-your-download">Vérifier le téléchargement</a>.</sub>

**2 · Vérifier l’environnement.** Lancez Pi-Harness et vérifiez l’environnement dans la vue d’ensemble.

**3 · Choisir un modèle.** Ouvrez **Free Models** dans le sélecteur du chat pour essayer Kilo. Pour utiliser votre abonnement ChatGPT, ouvrez **Modèles → Nouveau fournisseur → ChatGPT**, puis connectez-vous dans votre navigateur. Vous pouvez aussi configurer un fournisseur avec une clé API.

**4 · Commencer à travailler.** Commencez une conversation indépendante ou ouvrez un projet, puis lancez ou reprenez une session Pi et travaillez avec conversations, fichiers et Git dans une seule fenêtre. Ouvrez **Espace de travail → Outils → Harness / Agents** pour examiner les exécutions ou coordonner une équipe.

<a id="verify-your-download"></a>

### Vérifier le téléchargement

Les versions communautaires sont gratuites. Les paquets macOS utilisent une **signature ad hoc, sans Apple Developer ID ni notarisation**. Les installateurs Windows ne sont **pas signés** et peuvent afficher des avertissements SmartScreen. Vérifiez la source officielle du téléchargement et la somme de contrôle avant d’autoriser l’ouverture de l’application. Si macOS bloque le premier lancement, utilisez **Réglages Système → Confidentialité et sécurité → Ouvrir quand même** pour cette application. Laissez les protections de sécurité du système activées.

Téléchargez `SHA256SUMS` avec l’installateur, calculez l’empreinte de votre fichier et comparez-la avec celle du même nom de fichier dans la liste (remplacez `VERSION` et l’architecture par les valeurs de votre téléchargement) :

```sh
shasum -a 256 "Pi-Harness-VERSION-arm64.dmg"   # Apple Silicon
shasum -a 256 "Pi-Harness-VERSION-x64.dmg"     # Intel Mac
sha256sum "Pi-Harness-VERSION.AppImage"        # Linux
```

```powershell
Get-FileHash ".\Pi-Harness-Setup-VERSION.exe" -Algorithm SHA256   # Windows
```

<sub>SHA256 vérifie la cohérence avec la liste des sommes de contrôle ; il ne prouve pas à lui seul l’identité de l’éditeur. Utilisez la page officielle <a href="https://github.com/wangmiaozero/pi-harness/releases">GitHub Releases</a> et signalez en privé toute vulnérabilité présumée à <a href="mailto:tuziling84@gmail.com">tuziling84@gmail.com</a>. Les builds communautaires recherchent les nouvelles versions dans l’application et ouvrent la page Releases pour un téléchargement et une installation manuels sur toutes les plateformes. L’installation automatique reste désactivée tant que l’installation entre versions n’est pas vérifiée, et les installations existantes conservent leur comportement de mise à jour. Voir <a href="docs/release/community-release.md">Community Release</a> et les <a href="docs/release/update-strategy.md">détails des mises à jour</a>.</sub>

<a id="architecture"></a>

## Comment tout s’articule

Pi gère l’exécution et les sessions natives. Harness observe chaque exécution et applique autour d’elle politiques, budgets, points de contrôle, récupération et évaluation. Les équipes d’agents utilisent le même moteur d’exécution Pi. L’historique des conversations et l’architecture du projet sont des outils de l’espace de travail, et les thèmes personnalisent l’apparence. Le diagramme montre les relations entre modules, pas un héritage de classes.

```mermaid
flowchart TD
    subgraph Desktop["Pi-Harness Desktop"]
        W["Espace de travail visuel"] --> H["Harness Control Plane"]
        A["Agent Teams / Task DAG"] --> H
        W --> G["Fichiers / Git / Worktrees"]
        A --> G
        C["Fournisseurs / Modèles / Skills / MCP"]
    end
    H --> P["Native Pi Coding Agent"]
    C --> P
    P --> M["Fournisseurs de modèles"]
```

<a id="pi-vs-pi-harness"></a>

<details open>
<summary><b>Native Pi et Pi-Harness</b>, fonction par fonction</summary>

<br>

| Fonction                 | Native Pi | Pi-Harness                    |
| ------------------------ | --------- | ----------------------------- |
| Agent Runtime            | Oui       | Native Pi                     |
| Agent Loop               | Oui       | Native Pi                     |
| Sessions                 | Oui       | Oui + gestion visuelle        |
| Context                  | Oui       | Oui + inspection              |
| Compaction               | Oui       | Oui + contrôle visuel         |
| Steering                 | Oui       | Oui                           |
| Follow-up                | Oui       | Oui                           |
| Models                   | Oui       | Oui + gestion                 |
| Thinking                 | Oui       | Oui + contrôle visuel         |
| Tools                    | Oui       | Oui + sélection et politiques |
| Skills                   | Oui       | Oui + gestion                 |
| Extensions               | Oui       | Oui + gestion                 |
| Packages                 | Oui       | Oui + gestion                 |
| MCP / Codemode           | Oui       | Oui + sélection et politiques |
| Runs                     | —         | Oui                           |
| Trace                    | —         | Oui                           |
| Replay                   | —         | Oui                           |
| Run Compare              | —         | Oui                           |
| Evaluation               | —         | Oui                           |
| Policy                   | —         | Oui                           |
| Budget                   | —         | Oui                           |
| Checkpoints              | —         | Oui                           |
| Recovery                 | —         | Oui                           |
| Diagnostics              | —         | Oui                           |
| Regression               | —         | Oui                           |
| Artifacts                | —         | Oui                           |
| Multi-Agent              | —         | Oui                           |
| Task DAG                 | —         | Oui                           |
| Handoff                  | —         | Oui                           |
| Review Gates             | —         | Oui                           |
| Worktree isolation       | —         | Oui                           |
| Project architecture map | —         | Oui                           |

</details>

<a id="features"></a>

## Fonctionnalités

### Espace de travail, fichiers et Git

Commencez une conversation indépendante ou ouvrez un projet pour reprendre une session Pi. Suivez les réponses en streaming, le raisonnement, les appels d’outils, les images et les fichiers modifiés ; choisissez le modèle, le niveau de raisonnement et les outils, ou compactez la conversation. Ouvrir Harness ou Agents depuis les outils de l’espace de travail conserve la conversation et le brouillon. Chaque conversation mémorise sa sélection d’outils.

Parcourez et recherchez les fichiers, prévisualisez médias et documents, et modifiez le texte lisible avec coloration syntaxique, numéros de ligne, recherche, annuler/rétablir, enregistrement explicite et protection contre les conflits de modifications externes. Git propose différences, historique, graphiques d’activité, commits, messages de commit IA facultatifs et worktrees.



<a id="harness"></a>

### Plan de contrôle Harness

Chaque exécution Pi laisse une trace que vous pouvez examiner, comparer et utiliser pour récupérer le travail.

| | |
| :-- | :-- |
| **Observer** | Runs, Trace, Replay, chronologies et activité des outils. Comparez les exécutions et suivez les branches et les nouvelles tentatives dans Run Tree |
| **Mesurer** | Tokens, coût et durée de chaque exécution, ainsi qu’artefacts et statistiques du projet |
| **Contrôler** | Politiques des outils et budgets par exécution. Créez des points de contrôle, puis reprenez, créez une branche ou relancez le travail |
| **Vérifier** | Evaluation, Diagnostics et références de régression vérifient les résultats et aident à analyser les échecs à partir des données d’exécution enregistrées |



<a id="multi-agent"></a>

### Orchestration multi-agents

Ouvrez **Espace de travail → Outils → Agents** pour coordonner les agents Pi avec des équipes et modèles réutilisables. Affectez des tâches avec dépendances et priorités, planifiez-les manuellement, en séquence ou en parallèle, transmettez résultats et artefacts à la tâche suivante et ajoutez des étapes de revue. Les worktrees séparent les modifications de chaque agent. Budgets, alertes de conflit et commandes de pause, reprise, arrêt, nouvelle tentative, saut et réaffectation vous aident à gérer le travail.



<a id="conversation-history"></a>

### Historique universel des conversations

Consultez ensemble les historiques de Claude Code, Codex (bureau et archives compris), Cursor, Cursor Agent, Gemini CLI, OpenCode et Pi. Recherchez, filtrez par source, projet ou période, et ajoutez vos propres dossiers d’historique.

Ouvrez la conversation originale en lecture seule, prévisualisez la transmission et modifiez la prochaine instruction avant de continuer dans un nouveau chat Pi du même projet. Consultation, aperçus locaux et nouvelles tentatives de scan ne consomment aucun token de modèle ; les synthèses IA facultatives utilisent votre modèle configuré uniquement à votre demande.



<a id="project-architecture"></a>

### Carte de l’architecture du projet

Ouvrez Architecture dans l’espace de travail pour explorer modules, dépendances, points d’entrée et références au code. Filtrez par paquet, ciblez un module, parcourez la carte page par page, zoomez ou passez en plein écran. Enregistrez des instantanés d’analyse, repérez ceux que des changements dans les sources ont rendus obsolètes et exportez en JSON, en HTML hors ligne ou la vue actuelle en PNG.

| | |
| :-- | :-- |
| **Local d’abord** | L’analyse s’exécute localement et ne consomme aucun token de modèle ; les descriptions IA sont facultatives |
| **Couverture** | Les imports JavaScript, TypeScript et Vue sont analysés localement ; les autres langages compatibles disposent d’un index par fichier. Chaque analyse indique sa couverture et ses limites |
| **Portée** | Les cartes décrivent les dépendances statiques prises en charge ; ce n’est pas un graphe complet des appels de fonctions |


<a id="providers-and-models"></a>
<a id="skills-extensions-packages-and-mcp"></a>

### Fournisseurs, modèles et Skills

| | |
| :-- | :-- |
| **Fournisseurs** | Configurez des fournisseurs compatibles Pi à partir de préréglages ou d’adresses personnalisées, gérez les identifiants, récupérez les modèles lorsque le service le permet, testez la connexion et choisissez votre modèle de conversation. L’onglet des fournisseurs propose des raccourcis vers ChatGPT, Claude, Gemini et la passerelle locale. Activez la **Passerelle** dans la liste lorsqu’un fournisseur ne peut pas combiner outils et raisonnement. Un test de connexion échoué indique la cause et la marche à suivre, et le proxy automatique utilise aussi celui défini dans votre shell. |
| **Se connecter avec ChatGPT** | Associez votre abonnement ChatGPT dans le navigateur, puis choisissez les modèles du compte dans le chat. Gérez chaque compte Codex associé dans la liste des fournisseurs API, consultez son quota restant et utilisez une carte de réinitialisation si elle est disponible. Activez **⚡ Rapide** dans la ligne de raisonnement du sélecteur de modèle pour des réponses plus rapides sur les modèles GPT compatibles. |
| **Modèles, utilisation et quotas** | Filtrez les modèles configurés par fournisseur, choisissez le modèle par défaut et consultez les requêtes enregistrées ainsi que les jetons utilisés. La page d’utilisation affiche aussi les soldes API et les quotas d’abonnement disponibles. Choisissez avec **Affiché** les modèles visibles dans le sélecteur du chat, ou utilisez **Afficher les derniers modèles** pour ne garder que les modèles les plus récents de chaque fournisseur. |
| **Modèles gratuits** | Sélectionnez un modèle Kilo directement dans le sélecteur du chat. Aucun compte ni clé API n’est nécessaire. La disponibilité et les limites dépendent de Kilo. Un avis de confidentialité s’affiche lors de la première sélection. |
| **Images** | Utilisez les modèles d’image compatibles pour générer ou modifier des images, puis téléchargez les résultats |
| **Skills** | Parcourez et modifiez les Skills intégrés et locaux. Saisissez `@` dans le champ de message pour rechercher et invoquer un Skill installé |
| **Paquets et extensions** | Gérez les paquets et extensions Pi depuis le centre de capacités. Les compléments facultatifs tels que [Superpowers](https://github.com/obra/superpowers) ne s’installent, ne se mettent à jour ou ne se désinstallent qu’à votre demande |



<a id="mcp-marketplace"></a>

### Serveurs et catalogue MCP

Ouvrez **Paramètres → MCP** pour ajouter des serveurs lancés par une commande locale ou accessibles par HTTP, filtrer par **Tous / Global / Projet**, choisir un projet, et modifier ou activer chaque serveur dans sa propre portée. Analysez les configurations d’autres outils et vérifiez-les avant de les importer.

Le catalogue propose **15 modèles de serveurs intégrés**, dont Memory, Context7, Playwright, Filesystem et GitHub, ainsi que la recherche et la pagination du registre officiel MCP. Vérifiez la configuration et sa destination avant l’enregistrement. Les modèles sont là pour être installés ; ils ne sont pas tous activés par défaut. Les entrées importées et celles du registre sont enregistrées désactivées, pour que vous puissiez d’abord terminer leur configuration.

L’interface intégrée de Pi-Harness permet de configurer ses propres serveurs MCP. Il est inutile d’inscrire les adresses des services tiers dans le catalogue officiel.

Les responsables de Pi-Harness sélectionnent les modèles du catalogue MCP intégré. Les PR qui ajoutent des adresses uniquement pour promouvoir ou distribuer un service tiers sont généralement refusées.

Pour les services tiers, utilisez le formulaire MCP personnalisé ou la place de marché MCP existante.

Choisissez **+ MCP personnalisé → JSON** et prévisualisez ces exemples Stdio local et HTTP distant. Remplacez le paquet et l’adresse par des valeurs de confiance. Activez les serveurs après l’importation.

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

### Réglages des agents

**Disponible à partir de v2.2.10.** Consultez les notes de version pour savoir si ces réglages sont inclus dans l’installateur téléchargé.

| Page | Ce que vous réglez | |
| :-- | :-- | :-- |

<a id="realtime-voice"></a>

### Voix en temps réel

Parlez à votre espace de travail avec **OpenAI Realtime, Gemini Live ou Codex Live**. Utilisez un compte de fournisseur compatible ou une clé API distincte ; Codex Live utilise votre connexion Codex existante dans Pi. La disponibilité du service et les frais dépendent de votre compte.

1. Ouvrez **Paramètres → Voix en temps réel**, activez la voix, choisissez le service et le compte, puis enregistrez.
2. Dans une conversation de l’espace de travail, cliquez sur le bouton en forme d’onde à côté du champ de message.
3. Vérifiez la conversation cible et le partage facultatif du contexte, sélectionnez **Démarrer la voix en temps réel** et autorisez l’accès au microphone.
4. Coupez le micro, consultez la transcription ou terminez l’appel depuis les commandes flottantes, même après être passé à une autre page.

Le partage du contexte récent est désactivé par défaut. Une fois activé, il inclut seulement les six derniers messages en texte brut, sans pièces jointes ni résultats d’outils. Les demandes de travail issues d’un appel ne sont envoyées à la conversation de travail qu’après votre vérification.


<a id="remote-hosts"></a>

### Hôtes distants

Appairez un hôte exécutant **pi-host** depuis **Paramètres → Hôtes distants** avec son adresse et son jeton d’appairage. Connectez ou déconnectez les hôtes, parcourez leurs projets et sessions, consultez les conversations, envoyez des prompts et répondez aux demandes d’approbation. L’hôte distant doit déjà être lancé et accessible.

<a id="desktop-companion"></a>

### Compagnon de bureau

Activez un animal de bureau installé dans **Paramètres → Mascotte de bureau** pour suivre sur votre bureau la réflexion, l’activité des outils, l’attente et la fin des tâches. Il est désactivé par défaut et reste disponible lorsque la fenêtre principale est réduite.

Au repos, choisissez parmi 193 actions dans un menu contextuel avec recherche. Pendant les tâches, les interactions manuelles sont suspendues et le déplacement conserve l’animation de travail. Importez des packs locaux et réglez la taille, l’opacité et les bulles avec des curseurs.



<a id="themes-and-custom-skins"></a>
<a id="screenshots"></a>

### Thèmes et habillages personnalisés

Choisissez les palettes classiques, les thèmes Ming, Starship Cockpit, les fonds macOS 27 ou un habillage personnalisé importé. Les nouvelles installations démarrent en **Clair doux**. Personnalisez les noms affichés dans le chat, les icônes de l’application, les images de fond locales, les halos de fenêtre et d’écran et l’effet de flamme du champ de saisie. Une animation de démarrage accompagne la vérification de l’environnement.

Les thèmes de personnages et les animaux de bureau sont des packs facultatifs. Ouvrez **Paramètres → Marché de ressources** pour installer un pack `@piharness` à la fois depuis le catalogue GitHub. L’application démarre sans connexion réseau. Un thème ou un animal déjà choisi reste sélectionné tant que ses fichiers ne sont pas installés, et l’espace de travail utilise l’apparence de base jusqu’à l’installation du pack. Voir [docs/market/MARKET.md](docs/market/MARKET.md).

**Créez votre propre habillage** avec le [modèle d’habillage Pi-Harness](https://github.com/wangmiaozero/pi-harness-skin-starter) :

1. Utilisez le dépôt comme modèle ou téléchargez-le.
2. Ouvrez-le avec votre agent de programmation et décrivez le style souhaité dans le prompt fourni.
3. Importez le projet terminé depuis **Paramètres → Thème → Importer un thème**.

Le modèle multilingue propose des indications pour les couleurs, aperçus, fonds d’écran et illustrations de personnages facultatives. Conservez l’habillage dans son propre dépôt pour le mettre à jour et le partager indépendamment.



<a id="harness-plugins"></a>

### Harness Plugins

**Plugin SDK v1.0.0 · Inclus à partir de Pi-Harness v2.2.6.** Les plugins étendent les opérations autour de l’agent, en complément des moyens d’étendre Pi lui-même :

| Extension | Rôle |
| :-- | :-- |
| **Pi Extensions** | Étendre l’agent Pi lui-même |
| **Skills** | Donner à l’agent des instructions et des connaissances sur les workflows |
| **MCP** | Connecter l’agent à des outils et des services externes |
| **Harness Plugins** | Étendre les opérations de Pi-Harness autour de l’agent |

Contribuez des **Harness Event Subscribers, Custom Evaluators, Trace Exporters et Agent Team Templates**. Les évaluations sont complémentaires, les exports utilisent des données JSON autorisées et les modèles d’équipe créent des workflows en attente que vous examinez et lancez vous-même. Essayez les exemples maintenus du SDK : [Run Metrics](examples/harness-plugins/run-metrics/plugin.json), [Quality Evaluator](examples/harness-plugins/quality-evaluator/plugin.json) et [Team Template](examples/harness-plugins/team-template/plugin.json).

Dans un build depuis les sources, ouvrez **Espace de travail → Outils → Harness → Harness Plugins → Install local plugin**, choisissez son dossier, vérifiez les autorisations et activez-le. L’installation n’exécute aucun code. Les plugins exécutables exigent une approbation de confiance native explicite : **le processus séparé n’est pas un bac à sable de sécurité ; le code Node approuvé peut accéder à votre ordinateur**. Utilisez des modèles déclaratifs pour les contenus non fiables.

[Développer et installer](docs/plugins/getting-started.md) · [Architecture](docs/plugins/architecture.md) · [SDK API](docs/plugins/api-reference.md) · [Limites de sécurité](docs/plugins/security.md)

### Et aussi

- **Vérification de l’environnement** : vérifiez Node.js, npm, PATH, Pi Coding Agent et la configuration active ; installez, mettez à jour ou réparez Pi dans les environnements compatibles, consultez le diagnostic et gérez les sauvegardes de configuration.
- **Environnements d’exécution** : les environnements Pi et Node intégrés fonctionnent immédiatement, avec les choix Système et Personnalisé dans les paramètres.
- **Mises à jour de l’application** : recherchez les nouvelles versions depuis l’application.
- **Huit langues** : English, 简体中文, 繁體中文, 日本語, 한국어, Русский, Français et Deutsch.

<a id="documentation"></a>

## Documentation

| | |
| :-- | :-- |
| **[Guide des réglages des agents](docs/agent-settings.md)** | AI, voix en temps réel, raccourcis, instructions, MCP, sous-agents et hôtes distants |
| **[Marché de ressources](docs/market/MARKET.md)** | Installer des packs de thèmes et d’animaux de bureau |
| **[Harness Plugins](docs/plugins/getting-started.md)** | Développer et installer des plugins ; voir aussi [architecture](docs/plugins/architecture.md), [SDK API](docs/plugins/api-reference.md) et [limites de sécurité](docs/plugins/security.md) |
| **[Community Release](docs/release/community-release.md)** | Comment les builds communautaires sont signés, vérifiés et [mis à jour](docs/release/update-strategy.md) |
| **[Dépannage](docs/release/troubleshooting.md)** | Problèmes de somme de contrôle, d’avertissement de sécurité, de lancement et de mise à jour |
| **[Index des captures](https://wangmiaozero.github.io/pi-harness-website/#gallery)** | Toutes les interfaces et tous les thèmes, par catégorie |
| **[Historique des versions](CHANGELOG.md)** | Les changements de chaque version |

## Développement

Installez **Node.js 24 LTS (≥ 24.22.1)** et **pnpm 9.12.1**, puis exécutez :

```sh
git clone https://github.com/wangmiaozero/pi-harness.git
cd pi-harness
pnpm install --frozen-lockfile
pnpm dev
```

<sub>Pour développer sans installation séparée de Pi, utilisez la configuration d’exemple dans <a href="fixtures/README.md">fixtures</a> : dans les paramètres, faites pointer le dossier de configuration manuel vers le chemin absolu de <code>fixtures/mock-pi</code>. La configuration d’exemple ne donne pas accès à de vrais modèles ; configurez votre propre fournisseur si nécessaire.</sub>

Avant de proposer une modification, lancez les vérifications. Pour les modifications des parcours essentiels de l’application, lancez aussi `pnpm test:e2e`.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm compile
```

## Communauté

- **[Issues](https://github.com/wangmiaozero/pi-harness/issues)** : signalez un bug ou proposez une amélioration. Indiquez la version de l’application, le système d’exploitation et les étapes pour reproduire le problème, et retirez identifiants et contenus de conversation privés.
- **[Pull requests](https://github.com/wangmiaozero/pi-harness/pulls)** : décrivez le problème, le changement visible pour l’utilisateur et vos résultats de validation. Documentation, traductions, thèmes et corrections ciblées sont les bienvenus.
- **[Habillages personnalisés](https://github.com/wangmiaozero/pi-harness-skin-starter)** : créez un habillage et partagez-le.
- **Groupe QQ** : pi-harness · **1109717308**

Si Pi-Harness vous simplifie le travail avec Pi, **une ⭐ aide d’autres personnes à le découvrir.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=wangmiaozero/pi-harness&type=Date&theme=dark">
  <img src="https://api.star-history.com/svg?repos=wangmiaozero/pi-harness&type=Date" width="600" alt="Historique des étoiles">
</picture>

## Remerciements

Pi-Harness est construit autour des projets officiels [Pi Coding Agent et Pi Agent Harness](https://github.com/earendil-works/pi). Créé et maintenu par [wangmiao](https://github.com/wangmiaozero) · [tuziling84@gmail.com](mailto:tuziling84@gmail.com).

**Contributeurs aux PR**

<p>
  <a href="https://github.com/wangmiaozero/pi-harness/pull/8" title="HenryArch · PR #8"><img src="https://wsrv.nl/?url=avatars.githubusercontent.com/u/244436357&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle" width="56" height="56" alt="HenryArch" /></a>
  <a href="https://github.com/wangmiaozero/pi-harness/pull/27" title="geycha · PR #27"><img src="https://wsrv.nl/?url=avatars.githubusercontent.com/u/74646460&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle" width="56" height="56" alt="geycha" /></a>
  <a href="https://github.com/wangmiaozero/pi-harness/pull/38" title="LilRind · PR #38"><img src="https://wsrv.nl/?url=avatars.githubusercontent.com/u/66501637&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle" width="56" height="56" alt="LilRind" /></a>
</p>

Les PR pour améliorer Pi-Harness sont les bienvenues. Merci à toutes les personnes qui contribuent à faire progresser le projet !

## Contributeurs

<a href="https://github.com/wangmiaozero/pi-harness/graphs/contributors"><img src="https://contrib.rocks/image?repo=wangmiaozero/pi-harness&amp;max=100&amp;columns=12" alt="Contributeurs" /></a>

## Licence

[GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`).

Copyright © 2026 [wangmiao](https://github.com/wangmiaozero).

> **Utilisation et distribution**
>
> La licence [AGPL-3.0-only](LICENSE) autorise la distribution payante dans le respect de ses conditions. Changer le nom, le logo ou le conditionnement du logiciel, facturer un abonnement ou des services ne vous dispense d’aucune obligation. Pour obtenir des droits supplémentaires, demandez au préalable l’autorisation écrite des titulaires concernés. Le présent avis ne modifie pas la licence.
>
> Lors de toute distribution, joignez le texte de la licence et conservez les mentions requises relatives au droit d’auteur, à la licence et à l’absence de garantie. Pour une version modifiée, signalez de manière visible que vous avez modifié le logiciel, indiquez la date et accordez aux destinataires la même licence sur l’ensemble de l’œuvre couverte. Aucun accord de confidentialité ni aucune condition de vente ne doit restreindre leurs droits de modification et de redistribution.
>
> **Code source correspondant**
>
> Si vous distribuez des programmes d’installation ou des exécutables, fournissez le code source correspondant à cette version dans son intégralité, y compris les scripts de compilation et d’installation requis par les articles 1 et 6. Un code incomplet, un lien rompu ou un simple renvoi au dépôt d’origine sans vos modifications ne suffit pas.
>
> Si votre version modifiée permet des interactions à distance par réseau, l’article 13 vous impose de proposer de façon bien visible le code source correspondant à cette version. Toute personne qui interagit avec elle à distance doit pouvoir obtenir ce code gratuitement en ligne.
>
> **Il est strictement interdit de falsifier des autorisations, d’usurper l’identité de l’auteur ou de faire passer une version tierce pour une version officielle.** La licence ne vous confère aucun mandat de représentation officielle et n’implique aucune recommandation de produits tiers par l’auteur.
>
> Ce projet ne peut servir à aucune activité illégale ou criminelle, y compris, sans s’y limiter, la fraude, le vol de comptes ou de données, l’accès non autorisé, la diffusion de logiciels malveillants, l’atteinte aux droits d’autrui, ou tout autre acte contraire à la loi.
>
> **Fin des droits et recours**
>
> Si vous propagez ou modifiez une œuvre couverte en violation de la licence, vos droits prennent fin automatiquement en vertu de l’article 8. Ils peuvent être rétablis dans les conditions prévues par cet article après la cessation de toute violation. Les destinataires en aval conservent leur licence.
>
> **Je ferai valoir mes droits en cas d’atteinte.** Je conserverai les preuves de toute atteinte à mes droits, en exigerai la cessation et demanderai aux plateformes de retirer les offres litigieuses. Si nécessaire, je saisirai la justice pour obtenir réparation du préjudice et le remboursement des frais raisonnables engagés pour faire cesser l’atteinte. En cas d’atteinte grave et intentionnelle, je réclamerai des dommages-intérêts punitifs lorsque la loi le permet.
>
> Pour obtenir une licence distincte ou discuter de l’achat du projet, contactez [wangmiao](mailto:tuziling84@gmail.com).
>
> **Clause de non-responsabilité**
>
> Ce projet est fourni en l’état. Il vous appartient de vérifier que votre utilisation est licite et adaptée à votre environnement. Vous répondez, conformément au droit applicable, de votre utilisation, de vos modifications et de la distribution du projet. Cela inclut tout usage illicite ou abusif, toute altération et toute utilisation de contenus tiers. Sauf obligation légale ou accord écrit contraire, l’auteur n’accorde aucune garantie expresse ou implicite et décline toute responsabilité pour les dommages directs ou indirects, y compris la perte de données, résultant de l’utilisation du projet ou de l’impossibilité de l’utiliser.
