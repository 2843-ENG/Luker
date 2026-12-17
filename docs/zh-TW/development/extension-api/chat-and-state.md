# 聊天 API

讀取聊天資料、發送和編輯訊息、持久化聊天中繼資料、管理聊天生命週期的相關 API。

## 聊天資料（唯讀）

以下屬性提供當前聊天的唯讀存取：

| 屬性 | 類型 | 說明 |
|------|------|------|
| `context.chat` | `ChatMessage[]` | 當前聊天訊息陣列 |
| `context.characters` | `Character[]` | 角色列表 |
| `context.groups` | `Group[]` | 群組列表 |
| `context.name1` | `string` | 使用者名稱 |
| `context.name2` | `string` | 角色名 |
| `context.characterId` | `number` | 當前角色 ID |
| `context.groupId` | `string` | 當前群組 ID |
| `context.chat_metadata` | `object` | 當前聊天的中繼資料 |
| `context.online_status` | `string` | API 連線狀態 |

## 在外掛請求中讀取聊天樓層

自行驅動 LLM 請求的外掛（圖像生成、AI 迭代重建等）需要把聊天歷史變成 prompt 訊息。不要自行遍歷 `context.chat`：

- **深度計算很容易出錯。** 帶 `minDepth` / `maxDepth` 的正則腳本期望的深度是從可用聊天的末尾起算（跳過系統樓層）。自行編寫的遍歷通常用陣列位置當深度——那是另一個數字。
- **裸 `.mes` 會漏掉正則。** 主聊天在文字進入模型前會把每個樓層均過一遍使用者的正則腳本。自行編寫的遍歷會把原始文字提供給 agent，而介面上看到的是改寫後的文字。

### readPluginFloors

```ts
context.readPluginFloors(options?: {
  fromSeq?: number,     // 聊天位置下界（1-based，含）
  toSeq?: number,       // 聊天位置上界（1-based，含）
  fromDepth?: number,   // 計算深度的下界（含）
  toDepth?: number,     // 計算深度的上界（含）
  roles?: string[],     // 預設 ['user', 'assistant']
}): FloorRecord[]
```

把當前聊天讀成可直接進 prompt 的樓層記錄。只遍歷 `context.chat` 一次，每個樓層均攜帶真實的「距末尾深度」經過一次外掛正則處理——腳本上的 `maxDepth` 在這裡和主聊天裡含義一致。

過濾器決定回傳哪些記錄；回傳的每條記錄始終帶有下面表格裡的全部欄位。預設角色白名單會排除系統樓層，與主聊天對它們的處理一致。傳 `roles: ['user', 'assistant', 'system']` 可以把它們加回來——這類記錄的 `depth` 為 `undefined`，因為系統樓層不在深度編號之內。

| 欄位 | 型別 | 說明 |
|------|------|------|
| `seq` | `number` | 聊天中的位置（1-based） |
| `sourceIndex` | `number` | `chat` 中的索引（0-based） |
| `depth` | `number \| undefined` | 從聊天末尾起算的深度（0-based），系統樓層被跳過；系統樓層的值為 `undefined` |
| `is_user` | `boolean` | 是否由使用者寫入 |
| `is_system` | `boolean` | 是否為系統訊息 |
| `mesRaw` | `string` | 原始 `.mes` 文字，未做任何處理 |
| `mesCooked` | `string` | 經過外掛正則處理後的文字 |

絕大多數場景應使用 `mesCooked`：注入定位跟隨作者身份（`is_user` → 使用者輸入規則，否則 AI 輸出規則），外掛作用域的正則腳本會在讀取時按該樓層的真實聊天深度套用。

### floorRecordToTaskMessage

```ts
context.floorRecordToTaskMessage(record: FloorRecord): {
  role: string,
  content: string,
  sourceFloorIndex: number,
}
```

把記錄轉換成可傳入 [`generateTask`](/zh-TW/development/extension-api/generation) 的 task message。role 由作者標記推導（先看 `is_user` → `'user'`，再看 `is_system` → `'system'`，否則 `'assistant'`），content 取 `mesCooked`。

```js
const ctx = Luker.getContext();

const taskMessages = [
    { role: 'system', content: 'Summarize the conversation so far.' },
    ...ctx.readPluginFloors({ roles: ['user', 'assistant', 'system'] })
        .map(ctx.floorRecordToTaskMessage),
];

const result = await ctx.generateTask({ taskMessages });
```

### 樓層來源標記

轉換後訊息上的 `sourceFloorIndex` 是一個來源標記：它告訴派發層這段文字已經由 `readPluginFloors` 完成正則處理，自身的正則 pass 會跳過這條訊息，避免腳本被套用第二次。

這份契約涵蓋：

- 讀 API 為其產出的每條訊息蓋上標記——呼叫端永遠不需要自行計算或維護這個欄位
- 派發層識別標記，原樣放行帶標記訊息，並在任何內容發往網路之前剝掉標記
- 外掛程式碼只負責傳遞帶標記的訊息（重排、過濾、嵌入更大的 payload）；標記在常規物件操作中自動保留

因此，無論陣列被派發多少次，每個樓層均只會經過一次正則處理。

### tool 載荷豁免

派發層的正則 pass 只處理 `role: 'user'` 或 `'assistant'` 且 content 為字串的訊息。工具流量（`tool_result` 等）一律不動。因此嵌入 tool JSON 的樓層文字保持 `readPluginFloors` 讀取時完成正則處理後的樣子——不會被二次套用，歷史經工具重放時也不會有重複處理的風險。

回應方向同樣無需任何操作：外掛請求回傳的助手正文由核心在 `generateTask` 內完成正則處理後才會 resolve，子代理輸出經工具結果重新進入 LLM 上下文時也走同一套處理。外掛側程式碼永遠不需要自行套用正則。

### 哪些正則規則應用在哪些位置

規則的訊息目標與暫時性檢視互相獨立。

**訊息目標**

- `placement` 收窄規則處理的訊息類型。沒有 placement 的規則只在帶有外掛回覆應用點時執行。
- `pluginLanes: ['request']` 規則作用於進入外掛請求的文字：樓層文字、外掛拼寫的訊息、世界資訊；至少需要一個 `placement`。
- `pluginLanes: ['reply']` 規則作用於外掛請求回傳的助手正文，`placement` 不參與這個位置。
- 兩個外掛應用點各為獨立文字，規則在兩者上各執行一次。

**暫時性**

- `promptOnly` 規則作用於主聊天傳送給模型的提示詞。
- `markdownOnly` 規則作用於聊天顯示。
- 至少有一個 placement、未勾選暫時性選項且不帶外掛應用點的規則會改寫儲存的聊天歷史本身，在訊息編輯或儲存時套用。只帶外掛應用點的規則不會。

外掛應用點、`promptOnly` 與 `markdownOnly` 互相獨立，每個已選擇的選項僅增加自己對應的處理。

面向使用者的說明見[正則規則作用範圍](/zh-TW/features/regex-scope)。

## 訊息 API

Luker 提供了統一的高層訊息操作 API。每個操作均為完整的一條龍流程：記憶體更新 + DOM 渲染 + 事件觸發 + 持久化。

### addMessages

```ts
addMessages(
 messages: ChatMessage | ChatMessage[],
 options?: { scroll?: boolean, silent?: boolean }
): Promise<number | number[]>
```

新增一條或多條訊息到聊天中。

- 自動 push 到 `chat[]`、渲染 DOM、觸發 `MESSAGE_SENT`/`MESSAGE_RECEIVED` 和 `MESSAGE_RENDERED` 事件、持久化到後端
- 傳入陣列時批次操作，只觸發一次持久化
- 回傳新訊息的索引（單條回傳 `number`，批次回傳 `number[]`）

```js
// 新增單條訊息
const index = await context.addMessages({
 name: 'System',
 mes: '這是一條系統訊息',
 is_system: true,
});

// 批次新增
const indices = await context.addMessages([
 { name: 'User', mes: '你好', is_user: true },
 { name: 'Assistant', mes: '你好！有什麼可以幫你的？', is_user: false },
]);
```

### updateMessages

```ts
updateMessages(
 updates: { index: number, patch: object } | { index: number, patch: object }[],
 options?: { rerender?: boolean, silent?: boolean }
): Promise<void>
```

更新一條或多條訊息的內容並持久化。

- `patch` 物件的欄位會合併到 `chat[index]` 中
- 自動重新渲染 DOM、觸發 `MESSAGE_EDITED` 和 `MESSAGE_UPDATED` 事件、透過 RFC 6902 增量持久化
- 批次操作時合併為一次持久化呼叫

```js
// 更新單條訊息
await context.updateMessages({
 index: 4,
 patch: { mes: '修改後的內容' },
});

// 批次更新
await context.updateMessages([
 { index: 3, patch: { mes: '新內容 A' } },
 { index: 5, patch: { mes: '新內容 B', extra: { model: 'gpt-4o' } } },
]);
```

### deleteMessages

```ts
deleteMessages(
 index: number | number[],
 options?: { swipe?: number, silent?: boolean }
): Promise<ChatMessage | ChatMessage[]>
```

刪除一條或多條訊息。

- 自動從 `chat[]` 移除、清理 DOM、觸發 `MESSAGE_DELETED` 事件、透過 RFC 6902 增量持久化
- 批次刪除時自動處理索引偏移
- 指定 `swipe` 選項時，只刪除該訊息的特定 swipe 而非整條訊息
- 回傳被刪除的訊息物件

```js
// 刪除單條訊息
const deleted = await context.deleteMessages(5);

// 批次刪除
const deletedList = await context.deleteMessages([3, 5, 7]);

// 只刪除特定 swipe
await context.deleteMessages(5, { swipe: 2 });
```

### getMessage

```ts
getMessage(index: number): Readonly<ChatMessage> | null
```

取得指定索引的訊息（唯讀）。回傳一個 Proxy 物件，嘗試修改屬性會拋出錯誤並引導使用 `updateMessages()`。

### getMessageCount

```ts
getMessageCount(): number
```

回傳當前聊天的訊息總數。

### sendTextareaMessage

```ts
sendTextareaMessage(): Promise<void>
```

像「使用者在訊息文字框裡打了字然後按了傳送」一樣，程式化觸發使用者側傳送管道。會傳送文字框中現有內容（先用 `$('#send_textarea').val(...)` 寫入內容），然後執行標準生成流程。傳送完成時解析。

---

::: warning 已棄用的底層 API
以下函式仍然可用但已標記為 deprecated，外掛開發者應使用上述統一 API：

- `addOneMessage()` → 使用 `addMessages()`
- `deleteLastMessage()` → 使用 `deleteMessages(chat.length - 1)`
- `deleteMessage()` → 使用 `deleteMessages()`
- `updateMessageBlock()` → 使用 `updateMessages()`
- `patchChatMessages()` → 底層 RFC 6902 傳輸層，使用 `updateMessages()` / `deleteMessages()`
- `appendChatMessages()` → 底層追加傳輸層，使用 `addMessages()`
:::

## 聊天持久化

### saveChatMetadata

```ts
saveChatMetadata(withMetadata?: object): Promise<boolean>
```

儲存聊天中繼資料。如果傳入 `withMetadata`，會先合併到 `chat_metadata` 再儲存。

## 聊天生命週期

### getCurrentChatId

```ts
getCurrentChatId(): string | undefined
```

回傳當前聊天的檔名（不含 `.jsonl`）。群組回傳群組的 `chat_id`，單人聊天回傳 `characters[characterId].chat`。沒有選中角色或群組時回傳 `undefined`。

### reloadCurrentChat

```ts
reloadCurrentChat(): Promise<void>
```

從硬碟重新載入當前聊天。使用互斥鎖——併發呼叫會被串行化，所以從多個事件處理器中呼叫是安全的。

### renameChat

```ts
renameChat(oldFileName: string, newName: string): Promise<void>
```

重新命名聊天檔案。`newName` 應該不帶 `.jsonl` 副檔名。

### openCharacterChat

```ts
openCharacterChat(fileName: string): Promise<void>
```

切換到當前角色的另一個聊天。會先清空當前的聊天資料。

### closeCurrentChat

```ts
closeCurrentChat(): Promise<boolean>
```

關閉當前聊天，返回角色列表。返回 `true` 表示成功，`false` 表示生成正在進行且使用者拒絕中斷。

### doNewChat

```ts
doNewChat(options?: { deleteCurrentChat?: boolean }): Promise<void>
```

為當前角色建立一個全新的聊天。當 `deleteCurrentChat: true` 時會刪除之前活躍的聊天檔案 —— 謹慎使用，這是破壞性操作。

### getPastCharacterChats

```ts
getPastCharacterChats(characterId?: number): Promise<Array<{
    file_name: string,    // 含 ".jsonl" — 想拿 chat id 用 path.parse(name).name 取
    file_id: string,      // 不帶 ".jsonl" 的 basename;openCharacterChat 期望這種形式
    file_size: string,    // 格式化後的大小(如 "12.3 KB")
    mes: string,          // 第一條訊息預覽
    last_mes: number,     // 最後修改時間戳(ms)
}>>
```

列出某個角色已有的全部聊天。`characterId` 省略時預設為當前角色（`this_chid`）。`file_id` 欄位是應用層 chat 識別符 —— 把它傳回 `openCharacterChat` / `deleteCharacterChat` / `renameChat`（這些函式期望不帶 `.jsonl` 後綴的名字）。

### deleteCharacterChat

```ts
deleteCharacterChat(characterId: string, fileName: string): Promise<void>
```

永久刪除指定角色的某個歷史聊天。`fileName` 是 chat id（不帶後綴）；末尾若帶 `.jsonl` 會被自動剝除。

### openGroupChat

```ts
openGroupChat(groupId: string, chatId: string): Promise<void>
```

切換到某個群組內的特定聊天。

### saveChat

```ts
saveChat(): Promise<void>
```

如果當前還沒在儲存，把當前聊天寫到硬碟。會等一個短時間視窗讓進行中的儲存完成，再觸發自身的儲存。多數外掛不需要呼叫這個——[訊息 API](#訊息-api) 會自動持久化。

### saveChatDebounced

```ts
saveChatDebounced(): void
```

安排一次聊天儲存，觸發後等 1 秒空檔才真正落盤；視窗內重複呼叫會合併成一次儲存。適合連續編輯的場景批次持久化，例如一條訊息陸續插入多張生成圖片時，每張圖均呼叫一次也只會落盤一次。同步回傳，實際儲存在背景經由 [`saveChat`](#savechat) 執行。

### printMessages

```ts
printMessages(options?: { clear?: boolean }): Promise<void>
```

從記憶體中的 `chat` 陣列重新渲染聊天 DOM。在訊息 API 之外執行了大量聊天突變後使用。

### clearChat

```ts
clearChat(options?: { clearData?: boolean }): Promise<void>
```

清空已渲染的訊息。`clearData: true` 還會清空記憶體中的 `chat` 陣列並重置 `extensionPrompts`。

### sendSystemMessage

```ts
sendSystemMessage(type: string, text?: string, extra?: object): void
```

把一條系統訊息插入聊天。`type` 必須是系統訊息類型之一（`HELP`、`WELCOME`、`EMPTY`、`GENERIC`、`NARRATOR`、`COMMENT`、`SLASH_COMMANDS`、`FORMATTING`、`HOTKEYS`、`MACROS`、`WELCOME_PROMPT`、`ASSISTANT_NOTE`、`ASSISTANT_MESSAGE`）。

```js
ctx.sendSystemMessage('GENERIC', 'Plugin loaded successfully.');
```

## 擴充提示詞（深度注入）

擴充提示詞讓外掛可以在 prompt 的指定位置與深度注入文字。它們在 prompt 組裝期間被求值，並應用於每次生成請求。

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

| 參數 | 說明 |
|------|------|
| `key` | 此提示詞 slot 的唯一識別碼。重用同一 key 會覆寫 |
| `value` | 要注入的文字。傳 `''` 移除 |
| `position` | `0` = 故事字串之後（BEFORE_PROMPT）、`1` = 在聊天中於 `depth`（IN_CHAT）、`2` = 聊天之後（IN_PROMPT） |
| `depth` | `position === 1` 時，距離聊天尾端的距離。`0` = 在最後一條訊息之後 |
| `scan` | 為 `true` 時，提示詞文字會貢獻給世界書掃描 |
| `role` | 說話者角色（`0` = system、`1` = user、`2` = assistant） |
| `filter` | 可選 gate；提供且解析為 falsy 時，跳過此提示詞 |

```js
const ctx = Luker.getContext();

ctx.setExtensionPrompt(
    'my-plugin-context',
    'You have access to a calculator tool.',
    1,                  // IN_CHAT
    0,                  // depth：插在最後一條訊息之後
    false,              // 不作為 WI 來源掃描
    0,                  // SYSTEM 角色
);

// 移除提示詞
ctx.setExtensionPrompt('my-plugin-context', '');
```

### extensionPrompts

```ts
context.extensionPrompts: Record<string, ExtensionPrompt>
```

當前已註冊擴充提示詞的唯讀視圖。每次呼叫 `clearChat` 時這個 map 會被重置為 `{}`。

## Swipe API

外掛可以用程式驅動 swipe 導航，並檢視 swipe 狀態。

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

| 方法 | 說明 |
|------|------|
| `left` / `right` | 在指定方向 swipe（event 引數可選，僅 UI 整合需要） |
| `to` | 通用 swipe；`direction` 為 `SWIPE_DIRECTION.LEFT` / `RIGHT`。支援 `forceMesId`、`forceSwipeId`、`forceDuration` 覆寫 |
| `show` / `hide` | 切換 swipe 按鈕顯示 |
| `refresh` | 重新計算每條訊息的 swipe 控制項 |
| `isAllowed` | 當前是否允許 swipe（聊天存在、未在生成、未在動畫中） |
| `state` | 當前的 `SWIPE_STATE`（`NONE` 加上動畫中狀態） |

```js
const ctx = Luker.getContext();

if (ctx.swipe.isAllowed()) {
    await ctx.swipe.right();
}
```

## 訊息媒體輔助函式

管理訊息上的圖片 / 檔案附件的輔助函式。它們作用於訊息物件的 `extra.media` 與 `extra.files` 陣列。

### appendMediaToMessage

```ts
appendMediaToMessage(messageObj: ChatMessage, messageElement: JQuery, scrollBehavior?: string): void
```

把 `messageObj.extra.media[]` 與 `messageObj.extra.files[]` 中的所有媒體渲染到指定的訊息元素中。會遵循 `media_display` 與 `inline_image` 旗標。在重新渲染加入了媒體的訊息時用得到。

### ensureMessageMediaIsArray

```ts
ensureMessageMediaIsArray(messageObj: ChatMessage): void
```

就地把舊版的單條 `extra.media` / `extra.image` 屬性遷移成陣列。若需要處理可能由舊程式寫過的訊息，先呼叫此函式再讀 `extra.media`。

### getMediaDisplay

```ts
getMediaDisplay(messageObj: ChatMessage): string
```

回傳訊息的 `MEDIA_DISPLAY` 模式（預設取全域設定）。

### getMediaIndex

```ts
getMediaIndex(messageObj: ChatMessage): number
```

回傳當前選中的媒體索引，會被夾到有效的 `0..media.length-1` 範圍內。索引超出範圍時回傳 `0`。

### scrollChatToBottom

```ts
scrollChatToBottom(options?: { waitForFrame?: boolean }): void
```

把聊天滾動到底部。當使用者已往上滾且 `auto_scroll_chat_to_bottom` 為關時是 no-op。`waitForFrame: true` 會先等 `requestAnimationFrame` 讓 layout 穩定。

### scrollOnMediaLoad

```ts
scrollOnMediaLoad(): Promise<void>
```

等所有聊天 `<img>` / `<video>` / `<audio>` 元素的 load 事件（帶 timeout）並在它們確定 layout 後重新錨定捲動位置。在加入媒體後呼叫，這樣聊天不會跳動。
