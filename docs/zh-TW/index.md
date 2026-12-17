---
layout: home

hero:
  name: Luker
  text: 下一代角色扮演聊天平台
  tagline: 基於 SillyTavern 深度重構：增量同步、預設解耦、後端即時生成、隨時可用的獨立 App
  actions:
    - theme: brand
      text: 快速開始
      link: /zh-TW/guide/getting-started
    - theme: alt
      text: GitHub
      link: https://github.com/funnycups/Luker

features:
  - icon: 🖥️
    title: 獨立 App
    details: 以桌面端或行動端 App 執行完整的伺服端和介面，支援 macOS、Windows、Linux、Android、HarmonyOS。開啟即可開始對話——不需要 Termux、不需要手動安裝 Node、不需要連接埠轉送。
  - icon: ⚡
    title: 增量同步與即時儲存
    details: 只同步發生變化的部分；生成在後端執行並串流推送到介面，關閉分頁、斷網後回覆仍會繼續，回來時自動重連。
  - icon: 🔌
    title: 換模型不必重配提示詞
    details: API 預設與聊天補全預設解耦，自由搭配不同的 LLM 後端和提示詞預設，換模型不會悄悄覆蓋你的連線設定。
  - icon: 🛠️
    title: 函式呼叫執行環境
    details: 統一的函式呼叫 / 工具呼叫執行環境，既相容 OpenAI、Claude、Gemini 等原生 tool call，也支援透過文字協定呼叫的模型。
  - icon: 🗣️
    title: TTS NPC 對白歸屬
    details: 開啟 TTS 後，回覆裡的引號台詞按說話者自己的聲音播放；後台 AI 環節自動辨識 NPC 並加入語音映射。
  - icon: 🧷
    title: 同步與遷移
    details: 透過配對的區域網路裝置或加密的 S3 儲存同步所選聊天、角色卡、世界書與設定，也能把整套環境遷移到新裝置。
---
