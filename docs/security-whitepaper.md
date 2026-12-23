# Passtuck security whitepaper

Version 1.0 · December 2026

This document describes how Passtuck protects data, what it protects against, and where its protection ends. It is written for security reviewers, auditors and technical customers. Every statement here can be checked against the source code:

- web client and cryptography: [passtuck/app](https://github.com/passtuck/app), mainly `src/core/`
- server: [passtuck/backend-go](https://github.com/passtuck/backend-go)
- browser extension: [passtuck/extension](https://github.com/passtuck/extension)
- desktop app: [passtuck/download](https://github.com/passtuck/download)

All of them are open source under AGPL-3.0.

## 1. Design goals

1. **The server cannot read vault contents.** Item names, logins, passwords, notes, 2FA secrets, folder and project names are encrypted on the user's device. The server stores and relays ciphertext.
2. **A database leak is not a vault leak.** A full copy of the database gives an attacker ciphertext plus a slow, salted verifier of a derived value, not of the master password itself.
3. **Access inside a team is enforced twice.** The server checks permissions on every request, and a member without the project key cannot decrypt the project even if a server check fails.
4. **No proprietary cryptography.** Only standard primitives from WebCrypto, `hash-wasm` (Argon2id) and `@noble/post-quantum` (ML-KEM).

## 2. Threat model

### In scope

| Adversary | What we guarantee |
|---|---|
| Attacker with a copy of the database or backups | No plaintext. Offline guessing of a master password costs one Argon2id evaluation (64 MiB, 3 passes) plus one scrypt evaluation per guess. With the optional secret key (section 5) guessing also requires 160 random bits the server never has, so a copy taken after it was enabled cannot be used for guessing. |
| Curious or compromised server operator **who does not change the code served to clients** | Sees metadata (section 7), never contents. |
| Network attacker | TLS everywhere. Ciphertexts are authenticated (AES-GCM with associated data), so tampering is detected, not silently accepted. |
| Another team member | Cannot read restricted projects, cannot grant themselves rights or roles stronger than their own, cannot approve their own changes when approval is required. |
| Former team member | Loses server access and project keys immediately on removal. |
| Online password guessing | Per-account and per-address lockout, rate limits, optional TOTP 2FA, teams can require 2FA. |

### Out of scope

- **Malware on the user's device.** Anything that can read the screen, memory or keystrokes of an unlocked client can read the vault. This is true of every password manager.
- **A server that serves malicious client code.** The web app and the Telegram Mini App load JavaScript from the server on every visit. Whoever controls that server can ship code that sends the master password elsewhere. This is the standard limit of browser-based end-to-end encryption. The desktop app and the browser extension ship their code inside the installed package and do not load it from the server; users who want to remove this exposure should use them.
- **Weak master passwords.** Argon2id slows guessing down; it does not make `qwerty123` safe. The client shows password strength at sign-up. The optional secret key removes offline guessing for database copies taken after it was enabled.
- **Data a member already decrypted.** Removing someone from a team cannot erase what they copied before. The client offers an offboarding view that lists every secret the person could see so they can be rotated.

## 3. Primitives

| Purpose | Algorithm | Parameters |
|---|---|---|
| Master password stretching | Argon2id | 64 MiB, 3 iterations, parallelism 1, 16-byte random salt, 32-byte output. Clients refuse parameters below 19 MiB / 2 iterations. Password is NFKC-normalized. |
| Subkey derivation | HKDF-SHA-256 | Distinct `info` labels per purpose |
| Symmetric encryption | AES-256-GCM | Random 96-bit IV per message, associated data binds every ciphertext to its role and object ID |
| Key agreement | ECDH P-256 + ML-KEM-768 (hybrid) | Combined through HKDF; both must be broken to recover a key |
| Server-side verifier | scrypt | N=16384, r=8, p=1, 16-byte salt |
| Passkeys | WebAuthn ES256, EdDSA, RS256 | User verification required |
| Sessions | HS256 JWT + server-side session record | Revocable, idle timeout |

Ciphertext format: `v1.<iv>.<ciphertext+tag>` (base64). Every encryption passes an associated-data string such as `item-secret|<itemId>` or `project-key|<projectId>|<userId>`, so a ciphertext copied into another field, item or user's record fails to decrypt instead of being accepted.

## 4. Key hierarchy

```
master password
  └─ Argon2id(salt) ─► master key (never leaves the device, wiped after use)
        ├─ HKDF "vault/enc/v1"  ─► encryption key ─► decrypts the user key
        └─ HKDF "vault/auth/v1" ─► auth hash      ─► sent to the server, stored as scrypt(auth hash)

user key (random 256-bit, AES)
  └─ encrypts the user's private key (ECDH P-256 + ML-KEM-768 seed)

user key pair
  └─ receives org keys and project keys sealed to it by teammates

org key (random 256-bit, one per team, sealed to every member)
  └─ encrypts team structure: client/folder names, project names, labels in the activity log

project key (random 256-bit, one per project, sealed only to members entitled to the project)
  └─ encrypts every item: metadata (name, URL, type) and secret fields separately
```

With the optional secret key enabled, both subkeys are derived from the master key and the secret key together:

```
HKDF(master key || secret key, "vault/enc/v2")  ─► encryption key
HKDF(master key || secret key, "vault/auth/v2") ─► auth hash
```

Changing the master password re-encrypts only the user key. Nothing else changes, so a password change is instant and does not touch shared data.

### Sealing a key to a recipient

To give a key to a user, the sender:

1. generates an ephemeral P-256 key pair and performs ECDH with the recipient's public key;
2. if the recipient has a hybrid key (all new accounts do), encapsulates a shared secret to the recipient's ML-KEM-768 public key;
3. derives an AES-256 key with HKDF-SHA-256 over both shared secrets, salted with the ephemeral public key and the ML-KEM ciphertext, with the associated data in `info`;
4. encrypts the key with AES-GCM under that key and the same associated data.

Format: `s2.<ephemeral>.<ml-kem ciphertext>.<iv>.<ciphertext>`. Older accounts with only a P-256 key use `s1` without the ML-KEM part and are upgraded to hybrid keys automatically on the next unlock.

The server never holds unwrapped org or project keys. It only stores which wrapped key belongs to which user, and refuses to store a project key for a user who is not entitled to the project.

## 5. Authentication

1. **Prelogin.** The client sends the email and receives the salt and KDF parameters. For unknown emails the server returns deterministic fake parameters with the same shape, so prelogin does not reveal whether an account exists (accounts with a secret key are the exception, see below).
2. **Login.** The client derives the auth hash and sends it. The server compares it with the stored scrypt verifier in constant time. The master password and the master key never leave the device.
3. **Second factor.** Optional TOTP (RFC 6238, SHA-1, 6 digits, ±1 step); a code is accepted once per time step. Users choose whether the code is asked on every sign-in or only from addresses they have not signed in from before. Teams can require 2FA from every member. Backup codes are stored hashed. The TOTP secret itself is encrypted in the database with AES-256-GCM under a server key that is kept outside the database (an environment variable) and bound to the user ID, so a database copy alone does not reveal it.
4. **Brute force.** Failed logins are counted per account and per source address, so an attacker cannot lock the owner out by guessing from elsewhere. Endpoints are rate-limited.
5. **Sessions.** A signed token plus a server-side record. Users see and revoke their sessions; sessions end after 30 minutes of inactivity; logout deletes the record.

### Secret key (optional)

A secret key is 20 random bytes generated on the user's device, shown as `SK-` followed by 32 characters. It is mixed into the key derivation (section 4) and is needed once on every new device.

- **What the server stores.** A 6-character identifier derived from the key with HKDF, used to catch typing mistakes, and the key encrypted with the user key, so that devices that are already signed in receive it without any typing. Neither helps to guess the master password.
- **Where it lives on a device.** In the local storage of the app, in plain form, until the account is removed from that device.
- **Downgrade.** If a device remembers a secret key and the server claims the account has none, the client sends nothing derived from the password until the user confirms that they turned the key off. The same applies to recovery.
- **Loss.** The recovery key still restores access and brings the secret key back. Enabling requires an existing recovery key.

Limits:

- The user key is re-wrapped, not replaced. A database copy taken **before** the secret key was enabled still allows guessing the old master password, and with it the user key.
- A device that has never seen the secret key cannot tell a malicious server that claims it is not needed. Signing in with the QR code avoids this.
- Prelogin returns the identifier, so it reveals that an account with a secret key exists.
- It does not protect against malware on the device or against a server that serves malicious code.

### Device unlock (PIN, passkey, "remember this device")

Device unlock is a split-key scheme. On enabling it, the client:

1. asks the server for a random device secret, stored server-side together with the method (PIN hash, passkey public key, or nothing);
2. encrypts the user key locally with a key derived from that secret (`HKDF`, salt `passtuck/unlock`, info = user ID) and keeps only this ciphertext on the device.

To unlock, the client proves the method to the server: the PIN, a WebAuthn assertion over a fresh single-use challenge (origin and RP ID checked, user verification required), or for "remember this device", the device secret itself. Only then does the server return the device secret. After three failed attempts the device is revoked and the master password is required. Neither the device alone nor the server alone can unlock the vault. With "remember this device", possession of the device's storage plus a reachable server is enough, which is why it is a separate, explicit option.

### Account recovery

A recovery key is 20 random bytes shown to the user once, encoded in a 32-character alphabet without ambiguous letters. From it the client derives, with HKDF, an encryption key that wraps a copy of the user key and a separate recovery verifier for the server. Recovery replaces the master password without the server ever learning the user key. Without the master password and without the recovery key, data cannot be recovered. Passtuck support cannot do it either.

## 6. Components

**Web app.** React single-page app, all cryptography in `src/core/` on WebCrypto. Decrypted data lives only in memory; the vault locks automatically after inactivity.

**Desktop app.** Electron, with the same web client bundled into the package rather than loaded from the server. Release builds are published from the public repository and update themselves. Offline mode keeps an encrypted copy of the entries the user can access, together with the encrypted user key, on the computer. Names, folder structure and entries are sealed once more with the user key, so the file shows only the account email, KDF parameters and the time of the last sync.

Opening the copy without a connection has weaker guarantees than signing in online, because no server takes part:

- the master password (and the secret key, if enabled) is the only check: no 2FA, no attempt limit. Someone who steals the file can guess offline at one Argon2id evaluation per guess;
- the secret key is stored on the same computer, so it does not protect against theft of that computer;
- a removed member keeps the last copy until their app next contacts the server. The offboarding report lists every entry in the folders they had access to for this reason;
- offline views are recorded locally and sent to the activity log on reconnect. A modified client can skip this. The log also records once a day that a member's app saved a copy.

The copy is view-only, the app refuses to open it after 30 days without contact with the server, and it can be turned off per computer.

**Browser extension.** Autofills credentials. To survive browser restarts without asking for the master password, it stores session state on disk encrypted with a random key, and that key is kept on the server, bound to the extension's session. The local file alone does not decrypt; revoking the session from any device makes it useless.

**Website passkeys.** The extension creates ES256 (P-256) passkeys for websites and stores the private key in the encrypted secret part of an item. The extension's background process takes the site address from the browser, not from the page, checks that the requested domain belongs to it, and signs only after a click in the extension's own window. An unlocked vault plus that click is reported to the site as user verification; there is no separate biometric check. Anyone who can view the item can sign in with its passkey.

**Telegram Mini App.** The vault button in the bot opens the regular web app inside Telegram's built-in browser. Decryption happens there, on the user's device. The bot receives only Telegram identifiers and support messages. Linking an account to Telegram is confirmed with the phone number in the bot. Telegram sign-in verifies Telegram's signed init data (HMAC-SHA-256 per Telegram's specification, at most 24 hours old) to identify the account instead of an email, then requires the master password and, if 2FA is on, the same TOTP check as a regular sign-in. The server-code exposure from section 2 applies to the Mini App.

**One-time secret links.** The secret is encrypted in the browser with a random key that is placed in the link after `#`. Browsers never send this part to the server. The server stores ciphertext with an expiry and deletes it on the first open.

**Password requests.** A team member creates a request link with a fresh key pair; the private key is encrypted with the project key. The person filling in the form seals the answer to the public key, so only team members with access to the project can read it.

**Breach check.** Uses a k-anonymity range query: only the first five characters of the password's SHA-1 hash leave the device.

## 7. What the server can see

The server cannot decrypt contents, but it does see:

- account emails, sign-in times and addresses, session devices;
- team membership, roles, permissions, and which projects exist (as IDs, not names);
- the number of items per project, their sizes, creation and update times;
- which items hold a 2FA key or website passkeys (a flag and a random tag, not the site or the account);
- the activity log: who opened, copied or changed which item ID and when (labels in the log are encrypted with the org key);
- for Telegram users: Telegram ID, name, username and phone number if shared.

Every team member who holds the org key can decrypt project and folder **names** of the team, including restricted projects they have no access to. Item contents of restricted projects stay encrypted with a project key they do not have.

## 8. Access control

Permissions are enforced by the server on every request through a single guard (`internal/access`), and cryptographically by key distribution:

- **Team permissions**: add/remove members, assign roles, manage roles, create folders, manage access, view the log, change settings, approve changes. The owner has all of them.
- **Resource permissions** on the whole team, a client folder or a project: view, create, edit, delete, manage.
- **Restricted** folders and projects are visible only to explicitly granted users or roles.
- A member can only grant roles and rights they hold themselves, cannot change their own role, and only an owner can create owners.
- With **change approval** on, edits, deletions and imports by members without the approve permission become pending changes that someone else must approve.
- **Temporary access**: grants can expire automatically.
- On **removal**, server access ends immediately and the member's wrapped project keys are deleted. Project keys are **not rotated**: a former member who kept a copy of a project key could decrypt that project's ciphertext if they ever obtained it again, which would require compromising the server or a database copy. Rotating keys and re-encrypting items on removal is planned; until then, change the secrets the person had access to (the offboarding view lists them).

## 9. Assurance

What exists today:

- **Open source.** All clients and the server are public under AGPL-3.0.
- **Automated tests** for the cryptographic core, importers, account recovery and the API, including an access-control matrix that checks plain members, partial admins, project-scoped editors and removed members against every team, project and item endpoint.
- **Property-based tests** (fast-check) for the client: authenticated encryption and key sealing must reject any single-character change and any foreign context; importers must turn any malformed file into a clean error.
- **Continuous fuzzing** of the server with ClusterFuzzLite (libFuzzer): Telegram init data, WebAuthn assertions, TOTP, session tokens and input validators, on every push and nightly.

What does **not** exist yet:

- **No independent security audit** has been performed. We will publish the full report of the first one, including findings.
- **No reproducible builds.** Desktop and extension sources are public, but a third party cannot yet reproduce the published builds byte for byte.
- **No key rotation on member removal**, see section 8.
- **No guaranteed code signing.** Desktop builds are signed only when signing certificates are configured for the release; unsigned Windows builds trigger a SmartScreen prompt.
- **No paid bug bounty.** Vulnerability reports are welcome through the process in `SECURITY.md` of each repository.

## 10. Reporting vulnerabilities

See `SECURITY.md` in any of the repositories. Please do not open public issues for vulnerabilities.

## Appendix: associated-data labels

| Label | Protects |
|---|---|
| `user/key/v1` | user key under the password-derived key |
| `user/key/recovery/v1` | user key under the recovery key |
| `user/secret-key/v1` | secret key under the user key |
| `user/private-key/v1` | user private key under the user key |
| `org-key\|<org>\|<user>` | org key sealed to a member |
| `project-key\|<project>\|<user>` | project key sealed to a member |
| `client\|<id>`, `project\|<id>` | folder and project names under the org key |
| `item-meta\|<id>`, `item-secret\|<id>` | item metadata and secret fields under the project key |
| `log-label\|<org>` | labels in the activity log |
| `request-key\|<id>`, `request\|<id>` | password request key pair and submissions |
| `device/unlock/v1` | user key under a device unlock key |
| `export/v1` | password-protected export files |
| `passtuck/extension-session/v1` | extension session state on disk |
