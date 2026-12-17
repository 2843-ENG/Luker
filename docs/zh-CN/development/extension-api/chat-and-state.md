# 聊天 API

读取聊天数据、发送和编辑消息、持久化聊天元数据、管理聊天生命周期的相关 API。

## 聊天数据（只读）

以下属性提供当前聊天的只读访问：

| 属性 | 类型 | 说明 |
|------|------|------|
| `context.chat` | `ChatMessage[]` | 当前聊天消息数组 |
| `context.characters` | `Character[]` | 角色列表 |
| `context.groups` | `Group[]` | 群组列表 |
| `context.name1` | `string` | 用户名 |
| `context.name2` | `string` | 角色名 |
| `context.characterId` | `number` | 当前角色 ID |
| `context.groupId` | `string` | 当前群组 ID |
| `context.chat_metadata` | `object` | 当前聊天的元数据 |
| `context.online_status` | `string` | API 连接状态 |

## 在插件请求中读取聊天楼层

自行驱动 LLM 请求的插件（图像生成、AI 迭代重建等）需要把聊天历史变成 prompt 消息。不要自行遍历 `context.chat`：

- **深度计算很容易出错。** 带 `minDepth` / `maxDepth` 的正则脚本期望的深度是从可用聊天的末尾起算（跳过系统楼层）。自行编写的遍历通常用数组位置当深度——那是另一个数字。
- **裸 `.mes` 会漏掉正则。** 主聊天在文本进入模型前会把每个楼层均过一遍用户的正则脚本。自行编写的遍历会把原始文本提供给 agent，而界面上看到的是改写后的文本。

### readPluginFloors

```ts
context.readPluginFloors(options?: {
  fromSeq?: number,     // 聊天位置下界（1-based，含）
  toSeq?: number,       // 聊天位置上界（1-based，含）
  fromDepth?: number,   // 计算深度的下界（含）
  toDepth?: number,     // 计算深度的上界（含）
  roles?: string[],     // 默认 ['user', 'assistant']
}): FloorRecord[]
```

把当前聊天读成可直接进 prompt 的楼层记录。只遍历 `context.chat` 一次，每个楼层均携带真实的「距末尾深度」经过一次插件正则处理——脚本上的 `maxDepth` 在这里和在主聊天里含义一致。

过滤器决定返回哪些记录；返回的每条记录始终带有下面表格里的全部字段。默认角色白名单会排除系统楼层，与主聊天对它们的处理一致。传 `roles: ['user', 'assistant', 'system']` 可以把它们加回来——这类记录的 `depth` 为 `undefined`，因为系统楼层不在深度编号之内。

| 字段 | 类型 | 说明 |
|------|------|------|
| `seq` | `number` | 聊天中的位置（1-based） |
| `sourceIndex` | `number` | `chat` 中的索引（0-based） |
| `depth` | `number \| undefined` | 从聊天末尾起算的深度（0-based），系统楼层被跳过；系统楼层的值为 `undefined` |
| `is_user` | `boolean` | 是否由用户写入 |
| `is_system` | `boolean` | 是否为系统消息 |
| `mesRaw` | `string` | 原始 `.mes` 文本，未做任何处理 |
| `mesCooked` | `string` | 经过插件正则处理后的文本 |

绝大多数场景应使用 `mesCooked`：注入定位跟随作者身份（`is_user` → 用户输入规则，否则 AI 输出规则），插件作用域的正则脚本会在读取时按该楼层的真实聊天深度套用。

### floorRecordToTaskMessage

```ts
context.floorRecordToTaskMessage(record: FloorRecord): {
  role: string,
  content: string,
  sourceFloorIndex: number,
}
```

把记录转换成可传入 [`generateTask`](/zh-CN/development/extension-api/generation) 的 task message。role 由作者标记推导（先看 `is_user` → `'user'`，再看 `is_system` → `'system'`，否则 `'assistant'`），content 取 `mesCooked`。

```js
const ctx = Luker.getContext();

const taskMessages = [
    { role: 'system', content: 'Summarize the conversation so far.' },
    ...ctx.readPluginFloors({ roles: ['user', 'assistant', 'system'] })
        .map(ctx.floorRecordToTaskMessage),
];

const result = await ctx.generateTask({ taskMessages });
```

### 楼层来源标记

转换后消息上的 `sourceFloorIndex` 是一个来源标记：它告诉派发层这段文本已经由 `readPluginFloors` 完成正则处理，自身的正则 pass 会跳过这条消息，避免脚本被套用第二次。

这份契约涵盖：

- 读 API 为其产出的每条消息盖上标记——调用方永远不需要自行计算或维护这个字段
- 派发层识别标记，原样放行带标记消息，并在任何内容发往网络之前剥掉标记
- 插件代码只负责传递带标记的消息（重排、过滤、嵌入更大的 payload）；标记在常规对象操作中自动保留

因此，无论数组被派发多少次，每个楼层均只会经过一次正则处理。

### tool 载荷豁免

派发层的正则 pass 只处理 `role: 'user'` 或 `'assistant'` 且 content 为字符串的消息。工具流量（`tool_result` 等）一律不动。因此嵌入 tool JSON 的楼层文本保持 `readPluginFloors` 读取时完成正则处理后的样子——不会被二次套用，历史经工具重放时也不会有重复处理的风险。

响应方向同样无需任何操作：插件请求返回的助手正文由核心在 `generateTask` 内完成正则处理后才会 resolve，子代理输出经工具结果重新进入 LLM 上下文时也走同一套处理。插件侧代码永远不需要自行套用正则。

### 哪些正则规则应用在哪些位置

规则的消息目标与短暂视图互相独立。

**消息目标**

- `placement` 收窄规则处理的消息类型。没有 placement 的规则只在带插件回复应用点时执行。
- `pluginLanes: ['request']` 规则作用于进入插件请求的文本：楼层文本、插件拼写的消息、世界信息；至少需要一个 `placement`。
- `pluginLanes: ['reply']` 规则作用于插件请求返回的助手正文，`placement` 不参与这个位置。
- 两个插件应用点各为独立文本，规则在两者上各执行一次。

**短暂**

- `promptOnly` 规则作用于主聊天发送给模型的提示词。
- `markdownOnly` 规则作用于聊天显示。
- 至少有一个 placement、未勾选短暂选项且不带插件应用点的规则会改写存储的聊天历史本身，在消息编辑或保存时套用。只带插件应用点的规则不会。

插件应用点、`promptOnly` 与 `markdownOnly` 互相独立，每个已选择的选项仅增加自己对应的处理。

面向用户的说明见[正则规则作用范围](/zh-CN/features/regex-scope)。

## 消息 API

Luker 提供了统一的高层消息操作 API。每个操作均为完整的一条龙流程：内存更新 + DOM 渲染 + 事件触发 + 持久化。

### addMessages

```ts
addMessages(
 messages: ChatMessage | ChatMessage[],
 options?: { scroll?: boolean, silent?: boolean }
): Promise<number | number[]>
```

添加一条或多条消息到聊天中。

- 自动 push 到 `chat[]`、渲染 DOM、触发 `MESSAGE_SENT`/`MESSAGE_RECEIVED` 和 `MESSAGE_RENDERED` 事件、持久化到后端
- 传入数组时批量操作，只触发一次持久化
- 返回新消息的索引（单条返回 `number`，批量返回 `number[]`）

```js
// 添加单条消息
const index = await context.addMessages({
 name: 'System',
 mes: '这是一条系统消息',
 is_system: true,
});

// 批量添加
const indices = await context.addMessages([
 { name: 'User', mes: '你好', is_user: true },
 { name: 'Assistant', mes: '你好！有什么可以帮你的？', is_user: false },
]);
```

### updateMessages

```ts
updateMessages(
 updates: { index: number, patch: object } | { index: number, patch: object }[],
 options?: { rerender?: boolean, silent?: boolean }
): Promise<void>
```

更新一条或多条消息的内容并持久化。

- `patch` 对象的字段会合并到 `chat[index]` 中
- 自动重渲染 DOM、触发 `MESSAGE_EDITED` 和 `MESSAGE_UPDATED` 事件、通过 RFC 6902 增量持久化
- 批量操作时合并为一次持久化调用

```js
// 更新单条消息
await context.updateMessages({
 index: 4,
 patch: { mes: '修改后的内容' },
});

// 批量更新
await context.updateMessages([
 { index: 3, patch: { mes: '新内容 A' } },
 { index: 5, patch: { mes: '新内容 B', extra: { model: 'gpt-4o' } } },
]);
```

### deleteMessages

```ts
deleteMessages(
 index: number | number[],
 options?: { swipe?: number, silent?: boolean }
): Promise<ChatMessage | ChatMessage[]>
```

删除一条或多条消息。

- 自动从 `chat[]` 移除、清理 DOM、触发 `MESSAGE_DELETED` 事件、通过 RFC 6902 增量持久化
- 批量删除时自动处理索引偏移
- 指定 `swipe` 选项时，只删除该消息的特定 swipe 而非整条消息
- 返回被删除的消息对象

```js
// 删除单条消息
const deleted = await context.deleteMessages(5);

// 批量删除
const deletedList = await context.deleteMessages([3, 5, 7]);

// 只删除特定 swipe
await context.deleteMessages(5, { swipe: 2 });
```

### getMessage

```ts
getMessage(index: number): Readonly<ChatMessage> | null
```

获取指定索引的消息（只读）。返回一个 Proxy 对象，尝试修改属性会抛出错误并引导使用 `updateMessages()`。

### getMessageCount

```ts
getMessageCount(): number
```

返回当前聊天的消息总数。

### sendTextareaMessage

```ts
sendTextareaMessage(): Promise<void>
```

像「用户在消息文本框里打了字然后按了发送」一样，程序化触发用户侧发送管道。会发送文本框中现有内容（先用 `$('#send_textarea').val(...)` 写入内容），然后执行标准生成流程。发送完成时解析。

---

::: warning 已弃用的底层 API
以下函数仍然可用但已标记为 deprecated，插件开发者应使用上述统一 API：

- `addOneMessage()` → 使用 `addMessages()`
- `deleteLastMessage()` → 使用 `deleteMessages(chat.length - 1)`
- `deleteMessage()` → 使用 `deleteMessages()`
- `updateMessageBlock()` → 使用 `updateMessages()`
- `patchChatMessages()` → 底层 RFC 6902 传输层，使用 `updateMessages()` / `deleteMessages()`
- `appendChatMessages()` → 底层追加传输层，使用 `addMessages()`
:::

## 聊天持久化

### saveChatMetadata

```ts
saveChatMetadata(withMetadata?: object): Promise<boolean>
```

保存聊天元数据。如果传入 `withMetadata`，会先合并到 `chat_metadata` 再保存。

## 聊天生命周期

### getCurrentChatId

```ts
getCurrentChatId(): string | undefined
```

返回当前聊天的文件名（不带 `.jsonl`）。群组聊天返回群组的 `chat_id`，独立角色返回 `characters[characterId].chat`。无角色或群组被选中时返回 `undefined`。

### reloadCurrentChat

```ts
reloadCurrentChat(): Promise<void>
```

从磁盘重新加载当前聊天。带互斥锁——并发调用会被串行化，可以从多个事件处理器安全调用。

### renameChat

```ts
renameChat(oldFileName: string, newName: string): Promise<void>
```

重命名聊天文件。`newName` 应不带 `.jsonl` 扩展名传入。

### openCharacterChat

```ts
openCharacterChat(fileName: string): Promise<void>
```

切换到当前角色的另一个聊天。会先清空当前聊天数据。

### closeCurrentChat

```ts
closeCurrentChat(): Promise<boolean>
```

关闭当前聊天，返回角色列表。返回 `true` 表示成功，`false` 表示生成正在进行且用户拒绝中断。

### doNewChat

```ts
doNewChat(options?: { deleteCurrentChat?: boolean }): Promise<void>
```

为当前角色创建一个全新的聊天。当 `deleteCurrentChat: true` 时会删除之前活跃的聊天文件 —— 谨慎使用，这是破坏性操作。

### getPastCharacterChats

```ts
getPastCharacterChats(characterId?: number): Promise<Array<{
    file_name: string,    // 含 ".jsonl" — 想拿 chat id 用 path.parse(name).name 取
    file_id: string,      // 不带 ".jsonl" 的 basename;openCharacterChat 期望这种形式
    file_size: string,    // 格式化后的大小(如 "12.3 KB")
    mes: string,          // 第一条消息预览
    last_mes: number,     // 最后修改时间戳(ms)
}>>
```

列出某个角色已有的全部聊天。`characterId` 省略时默认为当前角色（`this_chid`）。`file_id` 字段是应用层 chat 标识符 —— 把它传回 `openCharacterChat` / `deleteCharacterChat` / `renameChat`（这些函数期望不带 `.jsonl` 后缀的名字）。

### deleteCharacterChat

```ts
deleteCharacterChat(characterId: string, fileName: string): Promise<void>
```

永久删除指定角色的某个历史聊天。`fileName` 是 chat id（不带后缀）；末尾若带 `.jsonl` 会被自动剥除。

### openGroupChat

```ts
openGroupChat(groupId: string, chatId: string): Promise<void>
```

切换到群组中的特定聊天。

### saveChat

```ts
saveChat(): Promise<void>
```

如果当前没有正在保存，则把当前聊天写入磁盘。会等待短暂时间窗口让正在进行的保存完成，再触发自身的保存。大多数插件不需要调用——[消息 API](#消息-api) 会自动持久化。

### saveChatDebounced

```ts
saveChatDebounced(): void
```

安排一次聊天保存，触发后等 1 秒空档再真正落盘；窗口内重复调用会合并成一次保存。适合连续编辑的场景批量持久化，例如一条消息陆续插入多张生成图片时，每张图均调一次也只会落盘一次。同步返回，实际保存在后台经由 [`saveChat`](#savechat) 执行。

### printMessages

```ts
printMessages(options?: { clear?: boolean }): Promise<void>
```

从内存中的 `chat` 数组重新渲染聊天 DOM。在消息 API 之外执行了大规模聊天变更后使用。

### clearChat

```ts
clearChat(options?: { clearData?: boolean }): Promise<void>
```

清空已渲染的消息。`clearData: true` 时还会清空内存中的 `chat` 数组并重置 `extensionPrompts`。

### sendSystemMessage

```ts
sendSystemMessage(type: string, text?: string, extra?: object): void
```

向聊天插入一条系统消息。`type` 必须是系统消息类型之一（`HELP`、`WELCOME`、`EMPTY`、`GENERIC`、`NARRATOR`、`COMMENT`、`SLASH_COMMANDS`、`FORMATTING`、`HOTKEYS`、`MACROS`、`WELCOME_PROMPT`、`ASSISTANT_NOTE`、`ASSISTANT_MESSAGE`）。

```js
ctx.sendSystemMessage('GENERIC', 'Plugin loaded successfully.');
```

## 扩展 Prompt（深度注入）

扩展 prompt 让插件能在 prompt 的特定位置和深度注入文本。它们在 prompt 组装阶段被求值，对每次生成请求均生效。

### setExtensionPrompt

```ts
setExtensionPrompt(
    key: string,
    value: string,
    position: number,
    depth: number,
    scan?: boolean,
    role?: number,
    filter?: () => boolean | Promise<boolean>,
): void
```

| 参数 | 说明 |
|------|------|
| `key` | 该 prompt 槽位的唯一标识。重复使用 key 会覆盖 |
| `value` | 要注入的文本。传 `''` 移除 |
| `position` | `0` = 故事字符串之后（BEFORE_PROMPT），`1` = 在聊天的 `depth` 处（IN_CHAT），`2` = 聊天之后（IN_PROMPT） |
| `depth` | `position === 1` 时距离聊天尾部的距离。`0` = 最后一条消息之后 |
| `scan` | 为 `true` 时该 prompt 文本会参与世界书扫描 |
| `role` | 说话人角色（`0` = system，`1` = user，`2` = assistant） |
| `filter` | 可选的门控；存在且返回 falsy 时跳过该 prompt |

```js
const ctx = Luker.getContext();

ctx.setExtensionPrompt(
    'my-plugin-context',
    'You have access to a calculator tool.',
    1,                  // IN_CHAT
    0,                  // depth：在最后一条消息之后插入
    false,              // 不参与 WI 扫描
    0,                  // SYSTEM 角色
);

// 移除该 prompt
ctx.setExtensionPrompt('my-plugin-context', '');
```

### extensionPrompts

```ts
context.extensionPrompts: Record<string, ExtensionPrompt>
```

当前已注册扩展 prompt 的只读视图。每次 `clearChat` 调用时该 map 会被重置为 `{}`。

## Swipe API

插件可以以编程方式驱动 swipe 导航并检视 swipe 状态。

```ts
context.swipe.left(event?, options?): Promise<void>
context.swipe.right(event?, options?): Promise<void>
context.swipe.to(event, direction, options?): Promise<void>
context.swipe.show(): void
context.swipe.hide(options?: { hideCounters?: boolean }): void
context.swipe.refresh(updateCounters?: boolean, fade?: boolean): void
context.swipe.isAllowed(): boolean
context.swipe.state(): SwipeState
```

| 方法 | 说明 |
|------|------|
| `left` / `right` | 朝指定方向滑动（event 参数可选，仅在 UI 集成时有意义） |
| `to` | 通用滑动；`direction` 为 `SWIPE_DIRECTION.LEFT` / `RIGHT`。支持 `forceMesId`、`forceSwipeId`、`forceDuration` 覆盖 |
| `show` / `hide` | 切换滑动按钮可见性 |
| `refresh` | 重新计算每条消息的滑动控件 |
| `isAllowed` | 当前是否允许滑动（聊天存在、未在生成、未在动画中） |
| `state` | 当前 `SWIPE_STATE`（`NONE`，加上动画状态） |

```js
const ctx = Luker.getContext();

if (ctx.swipe.isAllowed()) {
    await ctx.swipe.right();
}
```

## 消息媒体辅助函数

用于管理消息上图像 / 文件附件的辅助函数。它们操作消息对象的 `extra.media` 和 `extra.files` 数组。

### appendMediaToMessage

```ts
appendMediaToMessage(messageObj: ChatMessage, messageElement: JQuery, scrollBehavior?: string): void
```

把 `messageObj.extra.media[]` 和 `messageObj.extra.files[]` 中引用的所有媒体渲染到给定的消息元素中。会遵守 `media_display` 和 `inline_image` 标志。在重新渲染已添加媒体的消息时有用。

### ensureMessageMediaIsArray

```ts
ensureMessageMediaIsArray(messageObj: ChatMessage): void
```

就地把旧版的单项 `extra.media` / `extra.image` 属性迁移为数组。如果你需要处理可能由更老代码写出的消息，在读取 `extra.media` 之前调用此函数。

### getMediaDisplay

```ts
getMediaDisplay(messageObj: ChatMessage): string
```

返回消息当前的 `MEDIA_DISPLAY` 模式（默认走全局设置）。

### getMediaIndex

```ts
getMediaIndex(messageObj: ChatMessage): number
```

返回当前选中的媒体索引，强制限定在 `0..media.length-1` 的合法范围。索引越界时返回 `0`。

### scrollChatToBottom

```ts
scrollChatToBottom(options?: { waitForFrame?: boolean }): void
```

把聊天滚动到底部。当用户向上滚动且 `auto_scroll_chat_to_bottom` 关闭时为 no-op。`waitForFrame: true` 时先等待 `requestAnimationFrame`，让布局先 settle。

### scrollOnMediaLoad

```ts
scrollOnMediaLoad(): Promise<void>
```

等待聊天中所有 `<img>` / `<video>` / `<audio>` 元素的 load 事件（带超时），等它们最终确定布局后重新锚定滚动位置。在追加媒体后调用，避免聊天画面跳动。
