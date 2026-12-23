<p align="center">
  <img src="docs/assets/banner.png" alt="Passtuck on a phone and in the browser" width="100%">
</p>

<p align="center">
  <b>End-to-end encrypted password manager for teams.</b><br>
  This repository contains the web client: the vault UI and all client-side cryptography.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-8b74e8" alt="License: AGPL-3.0"></a>
  <a href="https://www.bestpractices.dev/projects/18617"><img src="https://www.bestpractices.dev/projects/18617/badge" alt="OpenSSF Best Practices"></a>
  <img src="https://img.shields.io/badge/react-18-8b74e8" alt="React 18">
  <img src="https://img.shields.io/badge/typescript-5-8b74e8" alt="TypeScript">
  <img src="https://img.shields.io/badge/vite-6-8b74e8" alt="Vite 6">
</p>

<p align="center">
  <b>English</b> · <a href="docs/README.uk.md">Українська</a>
</p>

<p align="center">
  📖 <a href="https://docs.passtuck.com/en/"><b>User guide</b></a>
</p>

---

## About

Passtuck keeps a team's passwords, servers, SSH keys and notes in one place. Everything is encrypted in this client before it is sent: the server only stores ciphertext and enforces permissions.

| Step | Algorithm |
|---|---|
| Master password → master key | Argon2id, 64 MiB, 3 passes |
| Master key → encryption key and login hash | HKDF-SHA-256 |
| Every entry, folder and group name | AES-256-GCM, bound to its ID |
| Sharing keys with team members | ECDH P-256 + ML-KEM-768 (post-quantum hybrid) |
| Recovery key | 160 random bits, HKDF |

The code lives in [`src/core`](src/core). It has no dependencies besides the Web Crypto API, `hash-wasm` for Argon2id and `@noble/post-quantum` for ML-KEM.

## Run locally

You need Node.js 20 or newer and a running [server](https://github.com/passtuck/backend-go) on `http://localhost:8080`.

```bash
git clone https://github.com/passtuck/app.git
cd app
npm install
npm run dev
```

Open `http://localhost:5173`. Requests to `/api` are proxied to the server.

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Type-check and build into `dist/` |
| `npm test` | Unit tests: cryptography, importers, offline mode |
| `npm run test:e2e` | End-to-end tests against a server on `localhost:8080` |
| `npm run typecheck` | TypeScript check |

## Project structure

```
src/
├── core/         Cryptography, password generator, TOTP, importers
├── components/   Screens and UI components
├── i18n/         Ukrainian, English and Russian strings
├── api.ts        HTTP client for the server API
└── session.ts    Session, keys and auto-lock
test/             Unit and end-to-end tests
```

## Repositories

| Repository | What it is |
|---|---|
| [backend-go](https://github.com/passtuck/backend-go) | API server in Go and PostgreSQL |
| [app](https://github.com/passtuck/app) | Web client and all client-side cryptography |
| [extension](https://github.com/passtuck/extension) | Browser extension for Chrome and Firefox |
| [download](https://github.com/passtuck/download) | Desktop app for Windows, macOS and Linux |

## Contributing

Bug reports, ideas and pull requests are welcome. See [CONTRIBUTING.md](docs/CONTRIBUTING.md) and the [Code of Conduct](docs/CODE_OF_CONDUCT.md).

## Security

Please do not report vulnerabilities in public issues. See [SECURITY.md](docs/SECURITY.md) for how to report them privately.

## License

Copyright © 2026 Passtuck.

Passtuck is licensed under the [GNU Affero General Public License v3.0](LICENSE). You may use, study, change and share it, including running it as a service. If you run a modified version for other people over a network, you must offer them its source code under the same license.

"Passtuck" and the Passtuck logo are trademarks of the project and are not covered by the code license. A public fork or hosted service needs its own name.
