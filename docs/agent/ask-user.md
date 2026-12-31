# Ask User 原生交互问答

当缺失的信息会改变结果时，支持工具调用的模型可以用 `ask_user` 暂停当前工具。用户在消息输入框上方回答一组问题，Pi 收到一次工具结果，然后继续同一次执行。用户可以保留草稿、切换会话或把普通消息加入队列。普通对话里的问号和选项文字不会打开面板。

## 工具协议 v1

工具由 [AskUserService](../../src/main/agent/ask-user.ts) 提供。模型可以省略问题和选项的 ID。下面的输入同时演示单选、多选和自由输入。

```json
{
  "questions": [
    {
      "questionId": "layout",
      "title": "希望文件预览如何显示？",
      "description": "这会影响编辑区的可用宽度。",
      "options": [
        { "optionId": "side", "label": "并排显示", "description": "同时查看编辑器和预览" },
        { "optionId": "tab", "label": "单独标签页" }
      ]
    },
    {
      "questionId": "commands",
      "title": "保留哪些操作？",
      "selectionMode": "multiple",
      "options": [{ "optionId": "search", "label": "搜索" }]
    },
    { "questionId": "notes", "title": "还有哪些布局限制？" }
  ]
}
```

[共享协议](../../src/shared/schemas/ask-user.ts) 限定 1 至 12 题，每题至多 25 个有效普通选项。原始列表最多接收 64 项，允许先清理别名和空标签。题目、说明、选项标题、选项说明上限依次为 4000、8000、500、2000 个 UTF-16 码元。规范化后的问题 JSON 上限 120000 个码元。超出限制会返回参数错误，供模型拆分问题。

Main 与 Renderer 各自调用同一个幂等函数。先过滤完整的「其他」及其多语言别名，再为缺失、冲突或占用保留 ID 的条目分配稳定 ID，最后追加唯一的 `__other__`。界面按语言显示标签。没有普通候选时仍显示「其他」，不预选答案。自定义输入最多 80000 个 UTF-16 码元，给 16 MiB RPC 帧中的转义和结果副本预留空间。仅用去空白后的值判空，限内的内容原样提交。超限时提示编辑，禁止静默截断。

工具结果写入 Pi 的文本内容和 `details.askUser`，文本内容是同一个对象的 JSON。示例中的第三题被明确跳过。

```json
{
  "version": 1,
  "requestId": "2ef2e668-797f-4bac-8ee3-994984c89cb5",
  "status": "submitted",
  "answers": [
    {
      "questionId": "layout", "title": "希望文件预览如何显示？", "skipped": false,
      "selectedOptionIds": ["side"],
      "selectedOptions": [{ "optionId": "side", "label": "并排显示" }]
    },
    {
      "questionId": "commands", "title": "保留哪些操作？", "skipped": false,
      "selectedOptionIds": ["search", "__other__"],
      "selectedOptions": [{ "optionId": "search", "label": "搜索" }],
      "customAnswer": "也要保留撤销\n  保留缩进"
    },
    {
      "questionId": "notes", "title": "还有哪些布局限制？", "skipped": true,
      "selectedOptionIds": [], "selectedOptions": []
    }
  ]
}
```

## 执行与恢复

1. SDK 直接注册桌面自定义工具。RPC 通过 [桌面扩展](../../resources/desktop-extension/index.mjs) 注册同一份定义，在经过认证的本地桥上转发执行。两条路径沿用 Pi 工具预设、权限和安全审批。工具不可用时保留普通文本问答。用户选择不产生执行授权。
2. Main 根据当前运行绑定 session、agent、run、tool call 和新生成的随机 request ID。普通单会话没有独立 agent ID 时使用 session ID。模型可选的 requestId 不参与路由。Main 只在请求增减时广播 `pi-harness:agent:ask-user-changed`。Renderer 先订阅，再调用 `agent:ask-user:pending` 取快照，丢弃过期版本。
3. [问答 Store](../../src/renderer/src/stores/ask-user.ts) 按请求分别保存选择、题号、收起状态和草稿，同一会话按到达顺序显示。刷新窗口前通过当前标签页的 `sessionStorage` 暂存编辑状态，重载后读出即删除。只恢复 Main 仍持有且问题 ID 匹配的草稿。尚未进入索引的会话可通过正在等待的请求找回。禁止根据历史创建等待对象。
4. 全部答完或跳过后，Renderer 经过 preload 调用 `agent:ask-user:submit`。受信任主窗口的主 frame 才能调用。Main 校验参数、五项标识、题目顺序、选项范围、唯一性、单多选和空白输入。提交成功立即消费请求，重复提交和旧请求不会再次恢复执行。
5. 等待期间没有轮询或额外模型请求。只暂停对应的 RPC 工具等待与无进展监测。并行等待按时间区间的并集扣除，耗时预算、对话耗时和运行详情均使用有效时长。终止信号、运行结束、桥断开和应用关闭都会释放相关等待。
6. Pi 会话中的工具调用与结果生成可折叠的只读卡片。压缩时显式提醒原生摘要器保留用户决策，跳过或中断不能推断为同意。原始文本以 JSONL 的工具结果为准。压缩摘要受模型及上下文预算影响。

| 操作 | 结果 |
| --- | --- |
| 关闭或 Esc | 收起，仍为 `pending`，可继续回答 |
| 跳过 | 本题标记 `skipped`，不发送该题草稿。全组都跳过时状态为 `skipped` |
| 确认并继续 | 返回 `submitted` 和整组答案 |
| 停止 | 取消等待，状态为 `cancelled` 或 Pi 原生终止结果 |
| 断线、关闭、历史仅有未完成调用 | `interrupted`，可在会话中发消息继续 |
| 运行已被替换 | 拒绝旧请求，活动等待可返回 `expired` |

## 交互与主题

字母键选择实际选项，上下键移动焦点，空格选择或切换，Enter 确认。Shift + Enter 在文本框内换行。输入法组合期间不执行快捷键。面板内独立滚动，跟随输入区宽度并响应系统减弱动态效果偏好。

[样式表](../../src/renderer/src/styles/ask-user.css) 由面板和历史共用。优先复用输入区、控件、文字、按钮、强调色、阴影和圆角。XP 使用系统标题栏与浮雕，霓虹主题沿用渐变，古典主题沿用纸张，场景和立绘采用本身的控件与玻璃材质。素材缺失时保留语义色。

Skin Protocol v1 支持下列可选的 `#RRGGBB` 字段。混色时加入明暗底色以保持文字可见。切换皮肤会删除前一套内联颜色。

| 字段 | CSS 变量 | 缺省来源 |
| --- | --- | --- |
| `askUserBackground` | `--ask-user-background` | 输入区或浮起表面 |
| `askUserBorder` | `--ask-user-border` | 输入区或默认边框 |
| `askUserSelected` | `--ask-user-selected` | 当前强调色与表面混色 |

Theme Pack v1 保持原有变体和素材格式。`cssImages` 不能覆盖 `--ask-` 前缀。新增变体需在 [主题验收用例](../../e2e/docs-capture/ask-user-themes.spec.ts) 中验证注册样式与安装清单一致。

## 定向验证

先读 [Electron 测试指南](e2e-and-ci-rerun.md)。使用隔离配置和回环模拟 Provider。截图用例默认读取相邻的主题包和开发模板仓库，可通过 `PI_HARNESS_PACKAGES_DIR`、`PI_HARNESS_SKIN_DIR` 和 `PI_HARNESS_CAPTURE_DIR` 指定路径。

```sh
pnpm runtime:verify
pnpm typecheck
pnpm lint
pnpm exec vitest run --maxWorkers=2 ask-user src/renderer/src/i18n src/main/agent/compaction-policy.test.ts src/main/ipc/register-workspace-identity.test.ts
pnpm compile
PI_HARNESS_E2E_AGENT_MODE=sdk pnpm test:e2e:only e2e/ask-user.spec.ts
PI_HARNESS_E2E_AGENT_MODE=rpc pnpm test:e2e:only e2e/ask-user.spec.ts
PI_HARNESS_DOCS_CAPTURE=1 pnpm test:e2e:only e2e/docs-capture/ask-user-themes.spec.ts
```
