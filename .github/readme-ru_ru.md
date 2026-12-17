<a name="readme-top"></a>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/funnycups/Luker/release/docs/public/images/branding/hero-dark.png">
  <img alt="Luker — платформа для ролевого общения нового поколения" src="https://raw.githubusercontent.com/funnycups/Luker/release/docs/public/images/branding/hero-light.png">
</picture>

<div align="center">

[English](readme.md) | [Deutsch](readme-de_de.md) | [简体中文](readme-zh_cn.md) | [繁體中文](readme-zh_tw.md) | [日本語](readme-ja_jp.md) | **Русский** | [한국어](readme-ko_kr.md)

[![GitHub Stars](https://img.shields.io/github/stars/funnycups/Luker.svg?style=flat)](https://github.com/funnycups/Luker/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/funnycups/Luker.svg?style=flat)](https://github.com/funnycups/Luker/forks)
[![GitHub Issues](https://img.shields.io/github/issues/funnycups/Luker.svg?style=flat)](https://github.com/funnycups/Luker/issues)
[![License](https://img.shields.io/github/license/funnycups/Luker.svg?style=flat)](../LICENSE)
[![Docs](https://img.shields.io/badge/docs-luker.cups.moe-orange?style=flat)](https://luker.cups.moe)
[![Android APK](https://img.shields.io/badge/download-Android%20APK-3ddc84?style=flat&logo=android&logoColor=white)](https://github.com/funnycups/Luker/releases)
[![HarmonyOS HAP](https://img.shields.io/badge/build-HarmonyOS%20HAP-000000?style=flat)](https://luker.cups.moe/guide/harmonyos)
[![iOS IPA](https://img.shields.io/badge/download-iOS%20IPA-000000?style=flat&logo=apple&logoColor=white)](https://github.com/funnycups/Luker/releases)
[![Desktop app](https://img.shields.io/badge/download-Windows%2C%20macOS%20%26%20Linux-0078d4?style=flat)](https://luker.cups.moe/guide/desktop)

</div>

---

Luker — платформа для ролевого общения нового поколения.

- Детали раннего сюжета точно цитируются, когда это уместно

## Что такое Luker

Luker — это среда, созданная специально для ролевой игры с большими языковыми моделями. В комплекте — библиотека переиспользуемых навыков с панелью выполнения, нативная синхронизация по локальной сети и настоящее приложение для Android, запускающее весь бэкенд на телефоне — всё в одной установке, без сторонних расширений.

Luker построен на базе [SillyTavern](https://github.com/SillyTavern/SillyTavern) и сохраняет с ним **100% совместимость данных**. Карточки персонажей, информация о мире, пресеты и чаты переносятся в обе стороны без каких-либо затрат на миграцию.

## Ключевые возможности

### Skills — переиспользуемые наборы знаний по мере необходимости

Переиспользуемые наборы знаний, которые агент читает по мере необходимости: правила письма, речевые конвенции, чек-листы против штампов. Формат совместим с Anthropic Claude Skills. Навыки можно передавать вместе с карточкой персонажа или пресетом.

<img alt="Менеджер навыков с установленными и встроенными навыками" src="https://raw.githubusercontent.com/funnycups/Luker/release/docs/public/images/skills/manager-installed-tab.png" width="720">

→ [Документация Skills](https://luker.cups.moe/features/skills/)

### Нативное приложение для Android — вся платформа в вашем телефоне

Бэкенд Luker работает *внутри* приложения для Android. Установите APK, откройте его — и получите полноценный сервер вместе с интерфейсом на одном устройстве: без Termux, без ручной установки Node, без проброса портов. Импорт резервной копии в формате ZIP прямо на экране первого запуска делает переезд безболезненным.

![Демонстрация Android APK](https://raw.githubusercontent.com/funnycups/Luker/release/docs/public/images/branding/android-apk-demo.gif)

→ [Руководство по приложению для Android](https://luker.cups.moe/guide/android)

### Нативное приложение для HarmonyOS — вся платформа в вашем устройстве

Бэкенд Luker также работает *внутри* приложения для HarmonyOS. Соберите HAP из исходного кода с помощью DevEco Studio, подпишите его своим аккаунтом разработчика Huawei и установите — полноценный сервер вместе с интерфейсом работает на одном устройстве, без терминальных инструментов и без ручной установки Node.

![Демонстрация HarmonyOS](https://raw.githubusercontent.com/funnycups/Luker/release/docs/public/images/branding/harmonyos-demo.gif)

→ [Руководство по приложению для HarmonyOS](https://luker.cups.moe/guide/harmonyos)

### Нативное приложение для iOS — вся платформа на iPhone и iPad

Бэкенд Luker также работает *внутри* приложения для iOS. Установите неподписанную IPA, подпишите её своим Apple ID через AltStore или SideStore — и полноценный сервер вместе с интерфейсом будет работать на одном устройстве, без терминала, без ручной установки Node и без проброса портов.

![Демонстрация iOS](https://raw.githubusercontent.com/funnycups/Luker/release/docs/public/images/branding/ios-demo.gif)

→ [Руководство по приложению для iOS](https://luker.cups.moe/guide/ios)

### Нативное приложение для десктопа — Windows, macOS и Linux

Бэкенд Luker также работает *внутри* упакованного приложения для десктопа. Скачайте установщик или архив для своей платформы со страницы Releases, откройте его и разрешите предупреждение безопасности при первом запуске в macOS и Windows — полноценный сервер вместе с интерфейсом заработает в нативном окне, без терминала, без ручной установки Node и без проброса портов.

→ [Руководство по приложению для десктопа](https://luker.cups.moe/guide/desktop)

### LAN Sync

Свяжите два экземпляра Luker в одной сети. Чаты, карточки, информация о мире и настройки синхронизируются между ними, так что компьютер и телефон остаются синхронными, а в облако ничего отправлять не нужно.

→ [Руководство по LAN Sync](https://luker.cups.moe/improvements/lan-sync)

### Объединение и разделение чатов

Разделите длинный чат в любой реплике или объедините чаты — история ветвлений остаётся согласованной. Пригодится, когда сцена вышла из-под контроля и хочется ответвить интересные фрагменты, не потеряв всё остальное.

<img alt="Объединение и разделение чатов" src="https://raw.githubusercontent.com/funnycups/Luker/release/docs/public/images/chat-merge-split/07-split-dialog-three-segments.png" width="720">

→ [Управление чатами](https://luker.cups.moe/basics/chat-management)

### Атрибуция реплик NPC в TTS

Когда TTS включён, реплики в кавычках могут звучать голосом своего персонажа. Фоновый проход определяет, кому принадлежит реплика: обнаруженные NPC автоматически попадают в карту голосов, а имена, добавленные заранее, распознаются уже при первом воспроизведении.

<img alt="Кнопки воспроизведения у реплик в сообщении чата" src="https://raw.githubusercontent.com/funnycups/Luker/release/docs/public/images/tts-npc-attribution/03-inline-buttons-zoom.png" width="678">

→ [Атрибуция реплик NPC в TTS](https://luker.cups.moe/features/tts-npc-attribution)

### Меняйте модель, сохраняя настройку промптов

В SillyTavern API-подключения и пресеты чат-комплита связаны между собой, поэтому переключение на другую модель тянет за собой всю вашу конфигурацию промптов. Luker развязывает эти две вещи: меняйте модель, не пересобирая промпты, и меняйте пресет, не трогая API-ключи.

### Закройте вкладку — ответ продолжит писаться

Генерация выполняется на бэкенде и стримится в интерфейс по WebSocket. Перезагрузите вкладку, закройте крышку ноутбука, потеряйте Wi-Fi — ответ продолжит писаться на сервере и подключится к вашему интерфейсу, как только вы вернётесь. Ничего не теряется, ничего не приходится перезапускать.

→ [Хранение на бэкенде и жизненный цикл](https://luker.cups.moe/improvements/backend-storage)

---

Завершает картину длинный хвост мелких удобств — группировка пресетов и промптов, персоны, экспортируемые вместе с карточками персонажей, уведомления с отменой, трассировка того, какие записи Информации о мире сработали и почему, списки моделей, подгружаемые в реальном времени от каждого провайдера. Всё это описано в [документации](https://luker.cups.moe).

## Начало работы

- **Десктоп (Node.js)** — `git clone https://github.com/funnycups/Luker.git && cd Luker && npm install && node server.js`. Требуется Node.js 24 или новее. → [Начало работы](https://luker.cups.moe/guide/getting-started)
- **Десктоп-приложение** — скачайте установщик или архив для своей платформы со страницы [Releases](https://github.com/funnycups/Luker/releases) и установите. → [Руководство по приложению для десктопа](https://luker.cups.moe/guide/desktop)
- **Android APK** — скачайте последний подписанный APK со страницы [Releases](https://github.com/funnycups/Luker/releases) и установите. → [Руководство по приложению для Android](https://luker.cups.moe/guide/android)
- **HarmonyOS HAP** — соберите неподписанный HAP из исходного кода, подпишите его своим аккаунтом разработчика Huawei и установите. → [Руководство по приложению для HarmonyOS](https://luker.cups.moe/guide/harmonyos)
- **Docker** — `docker compose up` с использованием compose-файла в корне репозитория. → [Начало работы](https://luker.cups.moe/guide/getting-started)

## Переходите из SillyTavern?

Luker на 100% совместим с SillyTavern по данным в обе стороны. Скопируйте папку `data/` — и готово: карточки, информация о мире, пресеты, чаты, персоны, настройки. Глобальные сторонние расширения хранятся вне `data/`, в `public/scripts/extensions/third-party/`, поэтому скопируйте их отдельно. Если решите вернуться, скопируйте её в обратную сторону. **Впрочем, перед миграцией всё равно сделайте резервную копию.**

→ [Руководство по миграции](https://luker.cups.moe/guide/migration)

## Сообщество и обратная связь

- Отчёты об ошибках и предложения по функциям: [GitHub Issues](https://github.com/funnycups/Luker/issues)
- Перед созданием issue прочитайте документацию: [luker.cups.moe](https://luker.cups.moe)

## Участие в разработке

Pull request'ы приветствуются. См. [CONTRIBUTING.md](../CONTRIBUTING.md) и, пожалуйста, поищите среди существующих issue, прежде чем открывать новое.

## Лицензия и благодарности

Лицензия — **AGPL-3.0**. Программа распространяется в надежде, что окажется полезной, но БЕЗ КАКИХ-ЛИБО ГАРАНТИЙ; подробности — в [GNU Affero General Public License](../LICENSE).

- В основе — **SillyTavern** от Cohee, RossAscends, Wolfsblvt и ещё более 300 участников: <https://github.com/SillyTavern/SillyTavern>
- [TavernAI](https://github.com/TavernAI/TavernAI-v1) 1.2.8 от Humi (лицензия MIT)
- Части мода TavernAITurbo от CncAnon используются с разрешения
- Режим визуальной новеллы вдохновлён [PepperTaco](https://github.com/peppertaco/Tavern/)
- Шрифт Noto Sans от Google (лицензия OFL)
- Лексер и парсер — [Chevrotain](https://github.com/chevrotain/chevrotain) (Apache-2.0)
- Набор иконок — [Font Awesome](https://fontawesome.com) (иконки CC BY 4.0, шрифты SIL OFL 1.1, код MIT)
- Контент персонажа по умолчанию от @OtisAlejandro (Seraphina) и @kallmeflocc
- Руководство по Docker от [@mrguymiah](https://github.com/mrguymiah) и [@Bronya-Rand](https://github.com/Bronya-Rand)
- Библиотека kokoro-js от [@hexgrad](https://github.com/hexgrad) (Apache-2.0)

## Основные участники

[![Contributors](https://contrib.rocks/image?repo=funnycups/Luker)](https://github.com/funnycups/Luker/graphs/contributors)
