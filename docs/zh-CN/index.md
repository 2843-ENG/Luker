---
layout: home

hero:
  name: Luker
  text: 下一代角色扮演聊天平台
  tagline: 基于 SillyTavern 深度重构：增量同步、预设解耦、后端实时生成、随时可用的独立 App
  actions:
    - theme: brand
      text: 快速开始
      link: /zh-CN/guide/getting-started
    - theme: alt
      text: GitHub
      link: https://github.com/funnycups/Luker

features:
  - icon: 🖥️
    title: 独立 App
    details: 以桌面端或移动端 App 运行完整的服务端和界面，支持 macOS、Windows、Linux、Android、HarmonyOS。打开即可开始对话——不需要 Termux、不需要手动安装 Node、不需要端口转发。
  - icon: ⚡
    title: 增量同步与实时存储
    details: 只同步发生变化的部分；生成在后端运行并流式推送到界面，关闭标签页、断网后回复仍会继续，回来时自动重连。
  - icon: 🔌
    title: 换模型不必重配提示词
    details: API 预设与聊天补全预设解耦，自由搭配不同的 LLM 后端和提示词预设，换模型不会悄悄覆盖你的连接配置。
  - icon: 🛠️
    title: 函数调用运行时
    details: 统一的函数调用 / 工具调用运行时，既兼容 OpenAI、Claude、Gemini 等原生 tool call，也支持通过文本协议调用的模型。
  - icon: 🗣️
    title: TTS NPC 对白归属
    details: 开启 TTS 后，回复里的引号台词按说话者自己的声音播放；后台 AI 环节自动识别 NPC 并加入语音映射。
  - icon: 🧷
    title: 同步与迁移
    details: 通过配对的局域网设备或加密的 S3 存储同步所选聊天、角色卡、世界书与设置，也能把整套环境迁移到新设备。
---
