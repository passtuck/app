<p align="center">
  <img src="assets/banner.png" alt="Passtuck на телефоні та в браузері" width="100%">
</p>

<p align="center">
  <b>Менеджер паролів для команд із наскрізним шифруванням.</b><br>
  У цьому репозиторії — вебклієнт: інтерфейс сховища й уся криптографія на боці клієнта.
</p>

<p align="center">
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-8b74e8" alt="Ліцензія: AGPL-3.0"></a>
  <a href="https://www.bestpractices.dev/projects/18617"><img src="https://www.bestpractices.dev/projects/18617/badge" alt="OpenSSF Best Practices"></a>
  <img src="https://img.shields.io/badge/react-18-8b74e8" alt="React 18">
  <img src="https://img.shields.io/badge/typescript-5-8b74e8" alt="TypeScript">
  <img src="https://img.shields.io/badge/vite-6-8b74e8" alt="Vite 6">
</p>

<p align="center">
  <a href="../README.md">English</a> · <b>Українська</b>
</p>

<p align="center">
  📖 <a href="https://docs.passtuck.com/"><b>Посібник користувача</b></a>
</p>

---

## Про проєкт

Passtuck зберігає паролі, сервери, SSH-ключі й нотатки команди в одному місці. Усе шифрується в цьому клієнті ще до відправлення: сервер зберігає лише шифротекст і перевіряє права.

| Крок | Алгоритм |
|---|---|
| Майстер-пароль → майстер-ключ | Argon2id, 64 МіБ, 3 проходи |
| Майстер-ключ → ключ шифрування й хеш для входу | HKDF-SHA-256 |
| Кожен запис, назва папки й групи | AES-256-GCM, прив’язка до ID |
| Передача ключів учасникам команди | ECDH P-256 + ML-KEM-768 (постквантовий гібрид) |
| Ключ відновлення | 160 випадкових біт, HKDF |

Код — у [`src/core`](../src/core). Крім Web Crypto API, він залежить лише від `hash-wasm` (Argon2id) і `@noble/post-quantum` (ML-KEM).

## Локальний запуск

Потрібні Node.js 20 або новіший і запущений [сервер](https://github.com/passtuck/backend-go) на `http://localhost:8080`.

```bash
git clone https://github.com/passtuck/app.git
cd app
npm install
npm run dev
```

Відкрийте `http://localhost:5173`. Запити до `/api` проксуються на сервер.

| Команда | Що робить |
|---|---|
| `npm run dev` | Запуск dev-сервера |
| `npm run build` | Перевірка типів і збірка в `dist/` |
| `npm test` | Юніт-тести: криптографія, імпорт, офлайн-режим |
| `npm run test:e2e` | Наскрізні тести проти сервера на `localhost:8080` |
| `npm run typecheck` | Перевірка TypeScript |

## Структура

```
src/
├── core/         Криптографія, генератор паролів, TOTP, імпорт
├── components/   Екрани й компоненти інтерфейсу
├── i18n/         Українські, англійські й російські рядки
├── api.ts        HTTP-клієнт для API сервера
└── session.ts    Сеанс, ключі й автоблокування
test/             Юніт- і наскрізні тести
```

## Репозиторії

| Репозиторій | Що це |
|---|---|
| [backend-go](https://github.com/passtuck/backend-go) | API-сервер на Go і PostgreSQL |
| [app](https://github.com/passtuck/app) | Вебклієнт і вся криптографія на боці клієнта |
| [extension](https://github.com/passtuck/extension) | Розширення браузера для Chrome і Firefox |
| [download](https://github.com/passtuck/download) | Десктопний застосунок для Windows, macOS і Linux |

## Участь у розробці

Повідомлення про помилки, ідеї та pull request вітаються. Див. [CONTRIBUTING.uk.md](CONTRIBUTING.uk.md) і [Кодекс поведінки](CODE_OF_CONDUCT.uk.md).

## Безпека

Не повідомляйте про вразливості в публічних issues. Як повідомити приватно — у [SECURITY.uk.md](SECURITY.uk.md).

## Ліцензія

Copyright © 2026 Passtuck.

Passtuck поширюється за ліцензією [GNU Affero General Public License v3.0](../LICENSE). Його можна використовувати, вивчати, змінювати й поширювати, зокрема запускати як сервіс. Якщо ви надаєте змінену версію іншим людям через мережу, ви маєте запропонувати їм її вихідний код на тих самих умовах. Юридично чинним є англійський текст ліцензії.

Назва «Passtuck» і логотип — торговельні марки проєкту, ліцензія на код на них не поширюється. Публічний форк або сервіс має називатися інакше.
