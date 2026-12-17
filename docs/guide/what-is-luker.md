# What is Luker

Luker is a deeply refactored roleplay chat platform based on [SillyTavern](https://github.com/SillyTavern/SillyTavern). It keeps compatibility with SillyTavern's character cards, data formats and extensions, and adds CardApp and other subsystems. This page explains who Luker is for and what each subsystem solves.

Luker is fully compatible with SillyTavern data — character cards, world info, and presets can be used directly with zero migration cost. If you decide to stop using Luker, you can downgrade back to SillyTavern at any time without data loss.

## Why Luker

SillyTavern is a roleplay frontend with an active community and a large character card ecosystem. Luker builds on it with systematic improvements in the following areas:

### More Efficient Data Transfer

Most save operations in SillyTavern use full-payload transfers — a message edit, settings toggle, or world info change sends the complete data to the backend. For cloud-deployed users, this means significant bandwidth consumption.

Luker introduces incremental sync, sending only what changed. Save operations also support debounced triggering and conflict detection, so concurrent writes do not overwrite each other.

### Stronger Extensibility

Luker provides richer infrastructure for plugin developers: character/preset state APIs, managed regex providers, unified extension injection settings, a function call runtime, and more. Plugins can conveniently reuse the user's existing API and chat completion presets without redundant configuration.

### Built-in Professional Tooling

Luker ships with several professional tools designed for roleplay scenarios — CardApp, TTS NPC dialogue attribution, function call runtime, and more — all ready to use out of the box without installing third-party extensions.

## Core Features Overview

### Skills

Reusable knowledge packs that agents read on demand, instead of one giant system prompt. Skills support the Anthropic Claude Skills format. Skills can travel with a character card or a preset, so distributing a card distributes the writing rules that make it work.

→ [Skills Documentation](/features/skills/)

### TTS NPC Dialogue Attribution

With TTS enabled, every quoted line in a reply can play with its own speaker's voice. A background pass works out who says each quote — NPCs it discovers appear in the voice map automatically, and names you add in advance are recognized from the first playback.

→ [TTS NPC Dialogue Attribution Documentation](/features/tts-npc-attribution)

### Chat Merge and Split

Split a chat at any turn, or merge two chats into one; branch history stays consistent on both sides.

→ [Chat Merge and Split Documentation](/features/chat-merge-split)

### Sync

Synchronize selected chats, cards, world info and settings through paired LAN devices or an encrypted S3 storage hub. Manage automatic sync, pending version decisions, chat branches and recovery in the unified Sync panel.

→ [Sync overview](/improvements/sync) · [LAN setup](/improvements/lan-sync) · [S3 setup](/improvements/s3-sync)

### Standalone App

Run the complete server and interface as a desktop or mobile app for macOS, Windows, Linux, Android, or HarmonyOS. The app runs everything itself — no Termux, no manual Node install, no port forwarding.

→ [Desktop App Guide](/guide/desktop)　·　[Android App Guide](/guide/android)　·　[HarmonyOS App Guide](/guide/harmonyos)

### Change the Model, Keep Your Prompt Setup

In SillyTavern, API presets and chat completion presets are switched together, so changing the model can silently overwrite your API address, key, or prompt configuration. Luker separates the connection fields from the generation parameters, letting you freely combine different LLM backends with different prompt presets.

→ [Preset Decoupling](/improvements/preset-decoupling)

### Nothing Lost to a Closed Tab

Generation runs on the backend and streams to the UI, and saves happen on the backend as data changes reach the server. Reload the tab, close the laptop lid, or lose your Wi-Fi connection mid-reply: the generation keeps running on the server and reconnects to your UI when you return.

→ [Backend Storage and Lifecycle](/improvements/backend-storage)

### Function Call Runtime

A unified function call / tool call runtime supporting these modes:

- **Native tool calls**: Compatible with native tool call formats from OpenAI, Claude, Gemini, and other APIs
- **Plain-text function calls**: Implements tool calls through a text protocol, suitable for models that don't support native tool calls

→ [Function Call Runtime](/improvements/function-call-runtime)

### CardApp

An embedded application runtime within character cards. Allows character cards to carry custom application logic, providing context APIs and lifecycle management.

→ [CardApp](/features/cardapp)

### Card-Bound Presets and Personas

Character cards can bind dedicated chat completion presets and user personas. Bound presets and personas are independent of the global list, won't pollute the user's global configuration, automatically disappear when the character card chat is closed, and can be imported/exported with the character card. Card creators no longer need to ask users to manually import dedicated presets.

→ [Card-Bound Presets and Personas](/improvements/card-bound-presets)

### Request Inspector

A per-user generation request diagnostic tool that can trace request details for all backends (including image generation and vector embedding / rerank calls), making debugging and troubleshooting easy.

→ [Request Inspector](/improvements/request-inspector)

### Authentication and Quotas

Supports GitHub / Discord OAuth login. Administrators can configure storage quotas for each user. Discord login can additionally require users to be members of a specific server or hold specific roles.

→ [Authentication and Quotas](/improvements/auth-and-quota)

::: tip More Features

- **Backups, storage, and migration** — [back up and restore](/features/user-settings-additions) by data category, inspect [server-side](/features/storage-inspector) and browser-side storage, and move a whole setup to a new device over the LAN.
- **Structured data for card authors** — [per-message variables](/features/variable-op-log) and the [state system](/features/state-system).
- **Troubleshooting** — a [log viewer](/features/logging) with frontend and server sources, plus a one-click debug export.
- **Day-to-day comforts** — [immersive mode, mobile background keep-alive, desktop notifications, lazy media loading](/features/user-settings-additions), undo toasts, personas carried by Character Cards, collapsible groups for presets and prompts, model lists loaded live from the provider, World Info activation tracing, preset-associated World Info, and plugin-registered regex rules.
:::

## Compatibility

Luker maintains full data format compatibility with SillyTavern:

| Data Type | Compatibility |
|---------|--------|
| Character Cards (PNG/JSON) | ✅ Fully compatible, bidirectional import/export |
| World Info / Lorebook | ✅ Fully compatible |
| Chat Logs | ✅ Fully compatible |
| Chat Completion Presets | ✅ Fully compatible |
| Third-party Extensions | ✅ Compatible, with isomorphic-git fallback support |
| User Settings | ✅ Fully compatible |

::: info Bidirectional Migration
You can migrate from SillyTavern to Luker at any time, and vice versa. Data generated by Luker-exclusive features is stored in separate state files and won't affect SillyTavern's core data structures. However, it's still recommended to back up your data before migrating.
:::

## Next Steps

Ready to get started?

→ [Getting Started](/guide/getting-started) — Install and deploy Luker
