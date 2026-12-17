# Chat API

APIs for reading chat data, sending and editing messages, persisting chat metadata, and managing the chat lifecycle.

## Chat Data (Read-Only)

The following properties provide read-only access to the current chat:

| Property | Type | Description |
|------|------|------|
| `context.chat` | `ChatMessage[]` | Current chat message array |
| `context.characters` | `Character[]` | Character list |
| `context.groups` | `Group[]` | Group list |
| `context.name1` | `string` | User name |
| `context.name2` | `string` | Character name |
| `context.characterId` | `number` | Current character ID |
| `context.groupId` | `string` | Current group ID |
| `context.chat_metadata` | `object` | Metadata of the current chat |
| `context.online_status` | `string` | API connection status |

## Reading Chat Floors in Plugin Requests

Plugins that drive their own LLM requests (image generation, AI iteration rebuilds, ...) need the chat history as prompt messages. Do not traverse `context.chat` manually:

- **Depth computation is error-prone.** Regex scripts authored with `minDepth` / `maxDepth` expect depth counted from the end of the usable chat (system floors skipped). Ad-hoc traversals usually derive depth from array position — a different number.
- **Raw `.mes` skips regex.** The main chat cooks every floor through the user's regex scripts before the text reaches the model. An ad-hoc traversal feeds raw text to the agents while the display shows rewritten text.

### readPluginFloors

```ts
context.readPluginFloors(options?: {
  fromSeq?: number,     // inclusive 1-based lower chat-position bound
  toSeq?: number,       // inclusive 1-based upper chat-position bound
  fromDepth?: number,   // inclusive lower bound on computed depth
  toDepth?: number,     // inclusive upper bound on computed depth
  roles?: string[],     // default ['user', 'assistant']
}): FloorRecord[]
```

Reads the current chat as prompt-ready floor records. Walks `context.chat` exactly once and routes every floor through the plugin regex pass with real depth-from-end, so a script's `maxDepth` means the same thing here as it does in the main chat.

Filters narrow which records come back; every returned record always carries all fields below. The default role whitelist excludes system floors, matching how the main chat treats them. Pass `roles: ['user', 'assistant', 'system']` to re-include them — such records have `depth: undefined` because system floors sit outside the depth numbering.

| Field | Type | Description |
|------|------|------|
| `seq` | `number` | 1-based position in the chat |
| `sourceIndex` | `number` | 0-based index into `chat` |
| `depth` | `number \| undefined` | 0-based depth from the chat tail, system floors skipped; `undefined` for system floors |
| `is_user` | `boolean` | Whether the floor was written by the user |
| `is_system` | `boolean` | Whether the floor is a system message |
| `mesRaw` | `string` | Raw `.mes` text, untouched |
| `mesCooked` | `string` | Text after the plugin regex pass |

`mesCooked` is the field to use in most cases: placement follows authorship (`is_user` → user input rules, otherwise AI output rules) and plugin-scoped regex scripts apply at read time with the floor's real chat depth.

### floorRecordToTaskMessage

```ts
context.floorRecordToTaskMessage(record: FloorRecord): {
  role: string,
  content: string,
  sourceFloorIndex: number,
}
```

Converts a record into a task message for arrays passed to [`generateTask`](/development/extension-api/generation). The role is derived from authorship flags (`is_user` → `'user'`, then `is_system` → `'system'`, otherwise `'assistant'`) and the content is `mesCooked`.

```js
const ctx = Luker.getContext();

const taskMessages = [
    { role: 'system', content: 'Summarize the conversation so far.' },
    ...ctx.readPluginFloors({ roles: ['user', 'assistant', 'system'] })
        .map(ctx.floorRecordToTaskMessage),
];

const result = await ctx.generateTask({ taskMessages });
```

### Floor provenance

The `sourceFloorIndex` field on converted messages is a provenance stamp: it tells the dispatch layer that this text was already cooked by `readPluginFloors`, so its own regex pass skips the message instead of applying scripts a second time.

The contract covers:

- The read API stamps every message it produces; the field is never computed or maintained by the caller
- The dispatcher recognizes the stamp, passes those messages through uncooked, and strips the marker before anything leaves for the network
- Plugin code only transports stamped messages (reordering, filtering, embedding in larger payloads); the stamp survives normal object handling

As a result, each floor is cooked exactly once regardless of how many times the array is dispatched.

### Tool payloads are exempt

The dispatch-layer regex pass only touches messages with `role: 'user'` or `'assistant'` and string content. Tool traffic (`tool_result` and friends) is never modified. Floor text embedded inside tool JSON therefore stays exactly as `readPluginFloors` cooked it at read time — no second application, and no risk of double-cooking when history is replayed through tools.

No action is required on the response side either: the assistant text a plugin request returns is cooked by core inside `generateTask` before it resolves, and sub-agent output that re-enters an LLM context through a tool result is cooked the same way. Plugin-side code never needs to apply regex itself.

### Which regex rules apply where

A rule selects message targets and ephemerality independently.

**Message targets**

- `placement` narrows which message types a rule processes. A rule with no placement runs only when it has the plugin reply lane.
- `pluginLanes: ['request']` rules apply to text going into a plugin request — floor text, plugin-composed messages, world info — and need at least one `placement`.
- `pluginLanes: ['reply']` rules apply to the assistant text a plugin request returns; `placement` does not gate this pass.
- The two plugin lanes are separate text streams, so a rule never fires twice on the same text.

**Ephemerality**

- `promptOnly` rules apply to the main chat's outgoing prompt.
- `markdownOnly` rules apply to the chat display.
- A rule with at least one placement, neither ephemerality flag, and no plugin lanes rewrites the stored chat history itself when messages are edited or saved. A rule with only plugin lanes does not.

Plugin lanes, `promptOnly`, and `markdownOnly` are independent; each selected option adds only its own pass.

For the user-facing picture, see [Regex rule scope](/features/regex-scope).

## Messages API

Luker provides a unified high-level message API. Every operation is a full pipeline: memory update + DOM rendering + event emission + persistence.

### addMessages

```ts
addMessages(
 messages: ChatMessage | ChatMessage[],
 options?: { scroll?: boolean, silent?: boolean }
): Promise<number | number[]>
```

Adds one or more messages to the chat.

- Automatically pushes to `chat[]`, renders DOM, emits `MESSAGE_SENT`/`MESSAGE_RECEIVED` and `MESSAGE_RENDERED` events, and persists to backend
- When an array is passed, operations are batched with a single persistence call
- Returns the index of the new message(s) (`number` for single, `number[]` for batch)

```js
// Add a single message
const index = await context.addMessages({
 name: 'System',
 mes: 'This is a system message',
 is_system: true,
});

// Batch add
const indices = await context.addMessages([
 { name: 'User', mes: 'Hello', is_user: true },
 { name: 'Assistant', mes: 'Hi! How can I help?', is_user: false },
]);
```

### updateMessages

```ts
updateMessages(
 updates: { index: number, patch: object } | { index: number, patch: object }[],
 options?: { rerender?: boolean, silent?: boolean }
): Promise<void>
```

Updates one or more messages and persists the changes.

- Fields from the `patch` object are merged into `chat[index]`
- Automatically re-renders DOM, emits `MESSAGE_EDITED` and `MESSAGE_UPDATED` events, and persists via RFC 6902 incremental patch
- Batch operations are merged into a single persistence call

```js
// Update a single message
await context.updateMessages({
 index: 4,
 patch: { mes: 'Updated content' },
});

// Batch update
await context.updateMessages([
 { index: 3, patch: { mes: 'New content A' } },
 { index: 5, patch: { mes: 'New content B', extra: { model: 'gpt-4o' } } },
]);
```

### deleteMessages

```ts
deleteMessages(
 index: number | number[],
 options?: { swipe?: number, silent?: boolean }
): Promise<ChatMessage | ChatMessage[]>
```

Deletes one or more messages.

- Automatically removes from `chat[]`, cleans up DOM, emits `MESSAGE_DELETED` event, and persists via RFC 6902 incremental patch
- Batch deletion automatically handles index shifting
- When the `swipe` option is specified, only that specific swipe is deleted rather than the entire message
- Returns the deleted message object(s)

```js
// Delete a single message
const deleted = await context.deleteMessages(5);

// Batch delete
const deletedList = await context.deleteMessages([3, 5, 7]);

// Delete only a specific swipe
await context.deleteMessages(5, { swipe: 2 });
```

### getMessage

```ts
getMessage(index: number): Readonly<ChatMessage> | null
```

Retrieves the message at the specified index (read-only). Returns a Proxy object that throws an error on write attempts, guiding developers to use `updateMessages()`.

### getMessageCount

```ts
getMessageCount(): number
```

Returns the total number of messages in the current chat.

### sendTextareaMessage

```ts
sendTextareaMessage(): Promise<void>
```

Programmatically triggers the user-send pipeline as if the user typed in the message textarea and pressed the send button. Sends whatever is currently in the textarea (seed it first with `$('#send_textarea').val(...)`), then runs the standard generation flow. Resolves once the send completes.

---

::: warning Deprecated Low-Level APIs
The following functions are still available but marked as deprecated. Plugin developers should use the unified API above:

- `addOneMessage()` → Use `addMessages()`
- `deleteLastMessage()` → Use `deleteMessages(chat.length - 1)`
- `deleteMessage()` → Use `deleteMessages()`
- `updateMessageBlock()` → Use `updateMessages()`
- `patchChatMessages()` → Low-level RFC 6902 transport, use `updateMessages()` / `deleteMessages()`
- `appendChatMessages()` → Low-level append transport, use `addMessages()`
:::

## Chat Persistence

### saveChatMetadata

```ts
saveChatMetadata(withMetadata?: object): Promise<boolean>
```

Saves chat metadata. If `withMetadata` is provided, it is merged into `chat_metadata` before saving.

## Chat Lifecycle

### getCurrentChatId

```ts
getCurrentChatId(): string | undefined
```

Returns the current chat's filename (without `.jsonl`). Returns the group's `chat_id` for groups, or `characters[characterId].chat` for solo. `undefined` when no character or group is selected.

### reloadCurrentChat

```ts
reloadCurrentChat(): Promise<void>
```

Reloads the current chat from disk. Mutex-bound — concurrent calls serialize, so it's safe to call from multiple event handlers.

### renameChat

```ts
renameChat(oldFileName: string, newName: string): Promise<void>
```

Renames the chat file. `newName` should be passed without the `.jsonl` extension.

### openCharacterChat

```ts
openCharacterChat(fileName: string): Promise<void>
```

Switches to a different chat for the current character. Clears the current chat data first.

### closeCurrentChat

```ts
closeCurrentChat(): Promise<boolean>
```

Closes the active chat and returns the user to the character list. Returns `true` on success, `false` if a generation is in progress and the user declined to stop it.

### doNewChat

```ts
doNewChat(options?: { deleteCurrentChat?: boolean }): Promise<void>
```

Creates a fresh chat for the active character. With `deleteCurrentChat: true`, the previously active chat file is removed (use sparingly — destructive).

### getPastCharacterChats

```ts
getPastCharacterChats(characterId?: number): Promise<Array<{
    file_name: string,    // includes ".jsonl" — strip via path.parse(name).name if you want the chat id
    file_id: string,      // basename without ".jsonl"; this is the form openCharacterChat expects
    file_size: string,    // formatted size (e.g. "12.3 KB")
    mes: string,          // first message preview
    last_mes: number,     // last-modified timestamp (ms)
}>>
```

List all chats stored for a character. Defaults to the current character (`this_chid`) when `characterId` is omitted. The `file_id` field is the application-level chat identifier — pass it back into `openCharacterChat` / `deleteCharacterChat` / `renameChat` (those expect names without the `.jsonl` extension).

### deleteCharacterChat

```ts
deleteCharacterChat(characterId: string, fileName: string): Promise<void>
```

Permanently delete a past chat for the named character. `fileName` is the chat id (no extension); a trailing `.jsonl` is tolerated and stripped.

### openGroupChat

```ts
openGroupChat(groupId: string, chatId: string): Promise<void>
```

Switches to a specific chat within a group.

### saveChat

```ts
saveChat(): Promise<void>
```

Writes the current chat to disk if it's not already being saved. Waits up to a short window for any in-progress save to complete before triggering its own. Most plugins should not need to call this — the [Messages API](#messages-api) persists automatically.

### saveChatDebounced

```ts
saveChatDebounced(): void
```

Schedules a chat save after 1 second of inactivity. Repeated calls within the window collapse into a single save, so it's the preferred choice when persisting a burst of edits (e.g. one save per image as a batch of generated images is inserted into a message). Returns synchronously; the actual save runs in the background via [`saveChat`](#savechat).

### printMessages

```ts
printMessages(options?: { clear?: boolean }): Promise<void>
```

Re-renders the chat DOM from the in-memory `chat` array. Use after large chat mutations performed outside the Messages API.

### clearChat

```ts
clearChat(options?: { clearData?: boolean }): Promise<void>
```

Clears the rendered messages. With `clearData: true`, also empties the in-memory `chat` array and resets `extensionPrompts`.

### sendSystemMessage

```ts
sendSystemMessage(type: string, text?: string, extra?: object): void
```

Inserts a system message into the chat. `type` must be one of the system message types (`HELP`, `WELCOME`, `EMPTY`, `GENERIC`, `NARRATOR`, `COMMENT`, `SLASH_COMMANDS`, `FORMATTING`, `HOTKEYS`, `MACROS`, `WELCOME_PROMPT`, `ASSISTANT_NOTE`, `ASSISTANT_MESSAGE`).

```js
ctx.sendSystemMessage('GENERIC', 'Plugin loaded successfully.');
```

## Extension Prompts (Depth Injection)

Extension prompts let plugins inject text into the prompt at a specific position and depth. These are evaluated during prompt assembly and apply to every generation request.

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

| Parameter | Description |
|------|------|
| `key` | Unique identifier for this prompt slot. Re-using the key overwrites |
| `value` | The text to inject. Pass `''` to remove |
| `position` | `0` = after story string (BEFORE_PROMPT), `1` = in-chat at `depth` (IN_CHAT), `2` = after chat (IN_PROMPT) |
| `depth` | When `position === 1`, distance from the chat tail. `0` = after the last message |
| `scan` | When `true`, the prompt's text contributes to the World Info scan |
| `role` | Speaker role (`0` = system, `1` = user, `2` = assistant) |
| `filter` | Optional gate; when present and resolves falsy, the prompt is skipped |

```js
const ctx = Luker.getContext();

ctx.setExtensionPrompt(
    'my-plugin-context',
    'You have access to a calculator tool.',
    1,                  // IN_CHAT
    0,                  // depth: insert after the last message
    false,              // do not scan as WI source
    0,                  // SYSTEM role
);

// Remove the prompt
ctx.setExtensionPrompt('my-plugin-context', '');
```

### extensionPrompts

```ts
context.extensionPrompts: Record<string, ExtensionPrompt>
```

Read-only view of currently registered extension prompts. The map is reset to `{}` on every `clearChat` call.

## Swipe API

Plugins can drive swipe navigation programmatically and inspect swipe state.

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

| Method | Description |
|------|------|
| `left` / `right` | Swipe in the named direction (event arg is optional and only matters for UI integration) |
| `to` | General swipe; `direction` is `SWIPE_DIRECTION.LEFT` / `RIGHT`. Supports `forceMesId`, `forceSwipeId`, `forceDuration` overrides |
| `show` / `hide` | Toggle swipe button visibility |
| `refresh` | Recompute per-message swipe controls |
| `isAllowed` | Whether swipes are currently permitted (chat exists, not generating, not animating) |
| `state` | Current `SWIPE_STATE` (`NONE`, plus animating states) |

```js
const ctx = Luker.getContext();

if (ctx.swipe.isAllowed()) {
    await ctx.swipe.right();
}
```

## Message Media Helpers

Helpers for managing image/file attachments on messages. These operate on the `extra.media` and `extra.files` arrays of a message object.

### appendMediaToMessage

```ts
appendMediaToMessage(messageObj: ChatMessage, messageElement: JQuery, scrollBehavior?: string): void
```

Renders all media referenced in `messageObj.extra.media[]` and `messageObj.extra.files[]` into the given message element. Honors `media_display` and `inline_image` flags. Useful when re-rendering a message that has had media added.

### ensureMessageMediaIsArray

```ts
ensureMessageMediaIsArray(messageObj: ChatMessage): void
```

Migrates legacy single-item `extra.media` / `extra.image` properties to arrays in-place. Call before reading `extra.media` if you need to handle messages that may have been written by older code.

### getMediaDisplay

```ts
getMediaDisplay(messageObj: ChatMessage): string
```

Returns the active `MEDIA_DISPLAY` mode for the message (defaults to the global setting).

### getMediaIndex

```ts
getMediaIndex(messageObj: ChatMessage): number
```

Returns the currently selected media index, clamped to a valid `0..media.length-1` range. Returns `0` when the index is out of range.

### scrollChatToBottom

```ts
scrollChatToBottom(options?: { waitForFrame?: boolean }): void
```

Scrolls the chat to the bottom. No-op when the user has scrolled up and `auto_scroll_chat_to_bottom` is off. With `waitForFrame: true`, waits for `requestAnimationFrame` first to let layout settle.

### scrollOnMediaLoad

```ts
scrollOnMediaLoad(): Promise<void>
```

Awaits the load events of all chat `<img>`/`<video>`/`<audio>` elements (with a timeout) and re-anchors scroll position once they finalize layout. Call after appending media so the chat doesn't jump.
