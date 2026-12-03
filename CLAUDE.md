# Orthena — notes for Claude sessions

A general (non-health) appointment app for any business and its clients. Two apps on one server:
**Orthena** (clients) and **Orthena Pro** (businesses; "provider" in code). Started from Quarc Appointment's code
(Express + better-sqlite3, React + Vite + Tailwind + Dexie + zustand + i18next tr/en, nginx, Capacitor 8 Android + iOS,
Tauri 2 desktop = Orthena Pro). Port **4011** (backend 3011, dev 3911, e2e 39921/44184). Repo
`zekicandemiralay/Orthena`. README.md = features and commands; PUBLISHING.md = the store steps and texts.

## Decisions made with the owner (don't re-litigate)

- **General, no specific business.** Words: Hizmet veren / Müşteri / Konum (EN: provider / client / location;
  code: provider / client / venue). No health fields, **no T.C. number**, no date of birth — only contact details
  (`client_profiles`: first/last name, phone, email, address, city, photo). Providers must not enter special-category
  data (terms). Because of this, KVKK needs only the privacy notice (+ provider terms), no explicit consent.
- **Two separate apps** (separate store listings, pricing and ads later), not a role switch on the sign-in page:
  `VITE_APP_ROLE=client|pro` (`lib/appRole.js`); the web build serves both with a Client / Provider switch; the
  desktop app is always Pro. Wrong-kind sign-in → "use the other app".
- **Open sign-up for anyone, with spam protection**: proof-of-work puzzle (`lib/pow.js`, `POW_BITS`), honeypot field,
  per-IP sign-up limit, per-account email limit, unconfirmed accounts deleted after `UNCONFIRMED_DAYS`. Until the
  email is confirmed an account is not `trusted` (`accounts.js isTrusted`): can't add clients, share a link, or join.
  **Accounts created by someone else** (`created_by`) and admins are trusted without any email: an email is
  optional for them (a dismissible hint, `AppShell.jsx EmailHint`, once per account per device; Settings keeps the
  action) but once added it must be confirmed. `accounts.email_confirmed_once` is set the first time an address is
  confirmed and never cleared: changing the address resets `email_verified_at`, but such an account stays trusted
  and is never removed as an "unconfirmed sign-up" (it used to be, at the next daily prune).
  Google / Apple sign-in: later (then Sign in with Apple is mandatory on iOS).
- **Recovery by email code** (`/api/auth/reset/*`). Accounts without a confirmed email (created by a provider):
  admins reset them, like before. **Once a client has signed in, a provider can never reset their password**
  (`provider.js mayIssueCode`: non-admins only while `activated_at` is null) — account takeover.
- **Ending, blocking, reporting** (stores require it; `routes/safety.js`, `components/Connection.jsx`): either side
  ends a link (`status = 'ended'`, `ended_by`, `blocked_by`). The client's devices drop that business's rows
  (`lib/sync.js dropEndedConnections`), the business keeps its history, nothing is auto-cancelled, and nothing it
  does afterwards is announced to the ex-client (`engine.js notify`). Block: 'client' → the business can't send a
  request; 'provider' → the join link is dead for them until the business asks again. Reports (`reports` table)
  notify admins and email the KVKK contact / `SUPPORT_EMAIL`; Administration → Reports can disable accounts.
- **Protections** (2026-12 security review; `backend/test/security.test.js`): state-changing requests with a foreign
  `Origin` are refused (`index.js`); **administrators need two-step sign-in** (`lib/totp.js`; `req.user.is_admin`
  means "may act as admin now"; `admin_2fa` setup/verify/ok; `ADMIN_2FA=off` only for a private test server; lost
  phone → `tools/disable2fa.js`, or another admin renews the sign-in code); a business edits a client's profile only
  until the client's first sign-in (admins excepted); sign-in errors never say whether an account exists; common
  passwords refused (`lib/passwords.js`); per-account guess, storage, change-burst, lookup and link-request limits;
  emails contain no user-typed text. The server image runs as `node` (use `exec -u node` for commands that write).
- **Clients connect through the business's link / QR** (`/j/<token>`, `routes/join.js`, `client.js POST /join`,
  `links.via_link`), or the provider creates the account (QR + 6-digit code), or adds an existing client by
  username (client approves: `pending` → `active`). **Clients don't book themselves** in the first version.
- **Account deletion in the app** (store rule) — `lib/deletion.js`: client → profile blanked, links `removed`,
  sign-in gone; provider → all their records blanked + tombstoned. Last admin can't delete. Public
  `/delete-account`, `/privacy`, `/terms`, `/support` pages for the stores.
- **Separate from the Quarc apps**: own cookie `orthena_session` (never `token`), own `APP_SECRET`, own Docker
  project/volume/network. Don't touch `Quarc_Store` or the other Quarc folders.
- **Turkish is the default language**; English only when chosen (`settings.language === 'en'`).
- Personal developer accounts on both stores.
- **QuarcNet is private test only — never opened to the internet** (no tunnel, no port forwarding). Production runs on a
  **VPS in Turkey** (KVKK: data stays in Turkey), set up by `cloud/setup.sh` (Docker, ufw, fail2ban, Let's Encrypt via
  certbot standalone + deploy hook → `/etc/orthena/certs`, nginx unchanged). Backups reach QuarcNet by
  `cloud/pull-backups.sh` (QuarcNet connects OUT over SSH; QuarcNet is in Turkey too, owner 2026-12-03). Repo variable `SERVER_URL` = production for releases.
- **The privacy notice must stay true** (`lib/privacyTexts.js` "Transfers" / "Retention"): a new outside service,
  location or retention period means new text + `DEFAULT_REVISION`; never claim a safeguard that isn't in place.
  Emails to the operator carry no personal data. All backups age out after `BACKUP_KEEP_DAYS` (30).
- **Generic native pushes**: APNs / FCM carry only "Orthena(/Pro): Yeni bir bildiriminiz var." (`messages.js generic`) —
  never names, times or texts; details come from our server when the app opens. Web Push (end-to-end encrypted),
  SSE and the Android feed poll (our own server) may carry the full text. The test checks nothing leaks.

## How it works (the parts that are easy to break)

- **The table spec is the contract**: `backend/src/sync/tables.js` defines every synced table (scope / server /
  fields), who receives which rows (`pull`), what each role may change (`writable`, `deletable`, `validate`),
  tombstoning (`redact`), side effects (`afterWrite` → notifications, `touch` to re-send rows whose visibility
  changed). The DB schema is generated from it (`db.js`). The client mirrors table names / scope columns in
  `frontend/src/lib/db.js`. Deleted rows go out as bare tombstones (`engine.js outRow`).
- **Field-level LWW**: mutations carry `fields` + `fts` (per-field edit times). Server keeps `fts` per row, clamps
  future timestamps, answers `ok|stale|forbidden|invalid|error` with its row. `seq` is one global counter = the
  pull cursor. `meta.epoch` changes on a fresh DB → clients reset (`sync.js`).
- **Visibility changes must bump seq** (`ctx.touch`, `lib/links.js revealLinked`): a new active link re-sends
  profile/venues/records. Providers still pull `removed` links' client profiles so the tombstone reaches them.
- Client cancel: only `scheduled → cancelled`, only if the **status field's edit time** is before the start.
- **First-run setup**: `useSetupStore` decides the /setup redirect: client → `client_profiles.completed_at`,
  provider → `provider_profiles.completed_at` (so a self-signed-up business is asked for its first location).
- **Consent gate**: `requireConsent` on /api/sync etc. for both kinds → 403 `consent_required` → /consent. Sign-up
  records the consent with the account. Texts: `lib/privacyTexts.js` (bump `DEFAULT_REVISION` = everyone asked
  again); admin's own controller details / texts in `app_settings`.
- **Email**: `lib/mailer.js` (nodemailer; no SMTP → the mail is printed `[mail] (no SMTP configured) to …` and kept in
  `outbox` — tests read the codes from there), `lib/emailCodes.js` (cooldown, daily cap, 6 attempts).
- **Public pages as plain HTML**: `/privacy /terms /support /delete-account` are rendered by the backend
  (`routes/pages.js` → `GET /pages/:slug`, `lib/publicPages.js`) and nginx maps exactly those four paths to it
  (regex location in `frontend/nginx.conf`; backend down → the app shell). Reason: the app is a JS shell, store
  reviewers / crawlers read these URLs without scripts. Turkish by default, `?lang=en` for English. Inside the apps
  (Capacitor, client-side navigation) the same routes are still React pages (`pages/Public.jsx`). The support /
  delete-account wording lives TWICE: i18n `public.*` and `lib/publicTexts.js` (generated copy) — the frontend test
  `publicTexts.test.js` fails when they drift; change the JSON, then copy the `public` / `consent.*Title` keys over.
  Contact address: admin's KVKK email, else `SUPPORT_EMAIL` (.env). The notice/terms text itself is shared
  (`/api/privacy/texts` ↔ `P.textsOf`). CI's docker job checks the pages through nginx.
- **Store-review demo accounts**: `cloud/seed-demo.mjs` (public API only; run against production, re-run before each
  submission so upcoming appointments exist). Never write production's DB from a second process: `db.js nextSeq()` is an
  in-memory counter, only the server process may hand out `seq`. The admin creates `demo.pro` in Administration; the script
  does the rest. Passwords live in the owner's password manager, not in the repo.
- **Push**: SSE live; Web Push (VAPID); native `lib/push.js` APNs (ES256 JWT, http2) + FCM v1 (service account),
  tokens via `POST /api/notify/push-token` (`push_tokens`); Android also polls `/api/notify/feed` (WorkManager).
- **Audit log** (`lib/audit.js`): synced changes (table + field NAMES), record views, sign-ins, resets, consent,
  sign-ups, deletions, joins. New action → add `audit.action.*` (the i18n test scans the backend).
- **Errors carry a `code`** (`errors.*` in i18n); never show the server's English `error`. New code → add
  `errors.<code>` (the i18n test scans the backend for `code: '...'`).
- **Clock skew**: use `serverNow()/serverIso()` for synced timestamps, never `new Date().toISOString()`.
- Weather: Open-Meteo + OpenStreetMap from the device, coordinates rounded to 2 decimals (the store privacy forms
  say "approximate location", the notice says so too — keep them in step).
- Per-IP limits rely on Docker passing the client's IPv4 address: production has no AAAA record (IPv6 visitors would
  arrive through docker-proxy as one internal address). nginx trusts no forwarded-IP headers.

## Gotchas

- **Never `window.confirm`/`alert`** — `ask()` from `store/uiStore.js`. Every dialog is the `Modal` from `ui.jsx`
  (Android Back closes the top one).
- "Today" in a component: `useToday()`. Phone toasts are at the TOP.
- Tailwind arbitrary values can't contain spaces: safe areas are `var(--safe-area-inset-X, env(safe-area-inset-X, 0px))`
  (Capacitor 8 SystemBars `insetsHandling: css` sets the variables on Android).
- Python/heredoc edits from the Bash tool can turn `\\` into `\`: write scripts to a file with the Write tool first.
- Proton Drive may create `File (# Name clash … #)` copies when a write races its sync — check after big edits.
  Build Android / desktop in a copy outside Proton Drive (scratchpad), `sdk.dir` with forward slashes.
- e2e: `waitUntil: 'load'` (never `networkidle0`, SSE never idles); `waitText` is case-insensitive; `click()` waits
  for sliding sheets to stand still. Turkish `ı/İ` don't round-trip through `toLowerCase`.
- iOS icon must have no alpha (`branding/icons.mjs` writes it as RGB PNG).

## Tests

`cd backend && npm test` (39) · `cd frontend && npm test` (49) · `cd frontend && npm run build && cd ../tests &&
npm test` (30 browser checks; `STORE_SHOTS=1` adds the store screenshots; `E2E_DEBUG=1` shows server output).
CI `tests.yml`: unit + e2e, both Docker images together, both Android apps built. `release.yml` runs it first.

## Mobile, desktop, releases

- `mobile/`: Capacitor 8.6.3 (target SDK 36). `scripts/build-web.cjs <client|pro> <github|play|appstore>` builds the
  web app into `www/` for `SERVER_URL`. Android flavors app (client `com.orthena.app` / pro `com.orthena.pro`) ×
  channel (github: self-updater + REQUEST_INSTALL_PACKAGES; play: none; staging: "Orthena (Pro) Test", id suffix `.test`,
  no updater, for QuarcNet — built by `test-build.yml` into the `test-build` pre-release). No exact alarms (Play policy).
- iOS: one project; Pro = `PRODUCT_BUNDLE_IDENTIFIER=com.orthena.pro ORTHENA_DISPLAY_NAME="Orthena Pro"` + icon/splash
  from `branding/ios-pro` at build time (release.yml). Entitlement aps-environment production; iPhone only.
- Signing key: `mobile/orthena.keystore` (alias `orthena`), password `mobile/keystore-password.txt`, both
  git-ignored; secrets `KEYSTORE_BASE64` / `KEYSTORE_PASSWORD`. It is the Play **upload key**. Never regenerate it.
  Never print or commit the password.
- `desktop/` (Tauri 2, Orthena Pro) opens the server's page; `scripts/configure.cjs` writes the URL and the
  capability scope from `SERVER_URL`. Close = hide to tray.
- Release = push a `v*` tag: tests → desktop (4 targets) + Android APK/AAB per app + iOS (TestFlight upload when the
  App Store Connect secrets exist) → one GitHub release. Repo variable `SERVER_URL` = the server the apps use.
- Updates: GitHub builds update themselves (`lib/updates.js`); store builds don't (`CHANNEL`). "Update required"
  from this server's `MIN_APP_VERSION`.

## Not done / next

- Google / Apple sign-in; pricing, subscriptions, ads (PUBLISHING.md §12: Open-Meteo's free API is non-commercial).
- Client self-booking (free slots, requests).
- App Links / Universal Links so `/j/<token>` opens the installed app (needs the public domain).
- Desktop autostart; a location's own place for the weather.
