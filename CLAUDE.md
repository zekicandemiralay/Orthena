# Orthena — notes for Claude sessions

Provider ↔ client appointments, plan and payment plans. Quarc suite conventions (Express + better-sqlite3,
React + Vite + Tailwind + Dexie + zustand + i18next en/tr, nginx with the Tailscale cert, Capacitor 6 Android, Tauri 2 desktop),
port **4011** (backend 3011, dev 3911, e2e 39921/44184). See README.md for features and commands.

## Decisions made with the owner (don't re-litigate)

- **Fully separate logins.** Own accounts for providers AND clients — no quarc-auth, no Quarc Store SSO, no
  `quarcnet-shared` network. Cookie is `orthena_session` (never `token`: that is the shared Quarc cookie on the same
  host, and cookies don't separate by port). Secret is `APP_SECRET`, never the Quarc `JWT_SECRET`.
- **First sign-in = username + 6-digit code** (QR carries both). Provider creates clients, admin provider creates
  providers. Same flow resets a forgotten password. 6 wrong codes kill a code.
- **Once a client has signed in, ONLY admins reset their password** — not even the creator provider (account
  takeover). `provider.js mayIssueCode`: non-admins only while `activated_at` is null; admins via
  `/api/admin/clients/:id/activation` (Administration → Clients) or the client page.
- **KVKK**: clients consent to the notice + explicit consent before any record is served (`requireConsent` on
  /api/sync and /api/client → 403 `consent_required` → app shows /consent). Texts in `lib/privacyTexts.js`
  (bump `DEFAULT_REVISION` when changing them = everyone is asked again); admin's controller details / own texts
  in `app_settings`. Withdrawing wipes the device's copy. Deletion is a *request* to admins (legal retention).
- **Notifications without Google**: SSE live, Web Push (VAPID), Android WorkManager poll of `/api/notify/feed`
  with a device token (~15 min). Firebase only if/when going to Google Play.
- **Adding an existing client requires the client's approval** (link `pending` → `active`).
- **Turkish is the default language**; English only when chosen (`settings.language === 'en'`, anything else → tr). Server-rendered push texts default to tr too (`accounts.lang`).
- Stand-alone: weather is copied from Quarc Calendar (`lib/weather/provider.js`, `codes.js`, `WeatherIcon.jsx`),
  not shared. Adding the app to Quarc Store / MIGRATION.md is the owner's step — leave `Quarc_Store` alone.

## How it works (the parts that are easy to break)

- **The table spec is the contract**: `backend/src/sync/tables.js` defines every synced table (scope / server /
  fields), who receives which rows (`pull`), what each role may change (`writable`, `deletable`, `validate`),
  tombstoning for rows a user may know of but not see (`redact`), and side effects (`afterWrite` → notifications,
  `touch` to re-send rows whose visibility changed). The DB schema is generated from it (`db.js`). The client
  mirrors table names / scope columns in `frontend/src/lib/db.js`.
- **Field-level LWW**: mutations carry `fields` + `fts` (per-field edit times). Server keeps `fts` per row, clamps
  future timestamps, answers `ok|stale|forbidden|invalid|error` with its row. `seq` is one global counter = the
  pull cursor. `meta.epoch` changes on a fresh DB → clients reset (`sync.js`).
- **Visibility changes must bump seq** (`ctx.touch`): accepting a link re-sends profile/venues/records; toggling
  a plan's `shared` re-sends its items (`plan_shared` copy). A pull query can't see "newly visible but old" rows.
- Client cancel: only `scheduled → cancelled`, only if the **status field's edit time** is before the start
  (offline cancels count). `cancelled_by/at` are server-set in `beforeSave`.
- Outbox is ordered by `n` (creation order) so parents (payment plan) push before children (payments).
- `useSetupStore` (not a per-route live query) decides the /setup redirect: `<Protected>` is reused across
  routes, so a per-instance query was stale for a moment after saving and bounced the user back to /setup.
- SSE: `lib/sync.js startEvents` closes the stream on `pagehide` (bfcache kept old streams open → 6-connection
  HTTP/1.1 limit → page loads hung). nginx serves HTTP/2 (`http2 on;`) for the same reason.

- **Audit log** (`lib/audit.js`): every synced change (table + field NAMES, never values) from `engine.js
  auditChange`, record views reported by the app (`lib/auditViews.js` queue → `/api/audit/views`, only for
  active-link clients), sign-ins, resets, consent, admin actions. Clients see others' entries (Privacy →
  "who accessed my records"). New action → add its text to `audit.action.*` (the i18n test scans the backend).
- **Errors carry a `code`** (`errors.*` in i18n, `lib/errors.js errorText`); never show the server's English
  `error`. New code → add `errors.<code>` (the i18n test scans the backend for `code: '...'`).
- **Clock skew**: pull/push answers carry `now`; `lib/clock.js` keeps the offset; `data.js stamp()` and other
  synced timestamps use `serverNow()/serverIso()` — don't write `new Date().toISOString()` into synced rows.
- **Background jobs** (`index.js`, only when run as main): `lib/maintenance.js prune` daily (sessions,
  orphan tokens, notifications → tombstones, audit > AUDIT_KEEP_DAYS), `lib/jobs.js` providers' morning summary
  (`accounts.summary_time`, default 07:30, tz from prefs), `lib/backup.js` nightly AES-256-GCM backups with
  `BACKUP_KEY` ("QAB1" format; `src/tools/backupTool.js` backup/restore/decrypt). No key = no nightly backup.
- Providers' before-appointment reminders: `settings.providerReminders` (device), same code path as clients'
  (`notifications.js upcoming()` by role).

## Gotchas

- **Never `window.confirm`/`alert`** — use `ask()` from `store/uiStore.js` (ConfirmDialog; supports a text input).
- Every dialog must be the `Modal` from `ui.jsx`: it registers in a stack so Android's back button closes the
  top one (`closeTopModal`). A hand-made overlay would be skipped by Back.
- "Today" in a component: `useToday()` (hooks.js) — the desktop app runs for days; a `useMemo` date goes stale.
- Python/heredoc edits from the Bash tool can turn `\\` into `\` (a regex `\b` became a backspace once):
  write scripts to a file with the Write tool first.
- Grids that hold the weather card's hour strip need `grid-cols-1` / `minmax(0,…)` columns, or the page scrolls
  sideways on phones (the e2e `noSideways` check catches it).
- Phone toasts are at the TOP (bottom ones covered the note box of an open sheet).
- Proton Drive may create `File (# Name clash … #)` copies when a write races its sync — check after big edits.
- e2e: `waitUntil: 'load'` (never `networkidle0` — the SSE stream never idles); `waitText` is case-insensitive
  (CSS uppercase) — but Turkish `ı/İ` don't round-trip through `toLowerCase`, so match non-uppercased text.

## Tests

`cd backend && npm test` (32) · `cd frontend && npm test` (50) · `cd frontend && npm run build && cd ../tests &&
npm test` (24 browser checks incl. a provider on a 360 px phone; screenshots in `tests/out` or `$E2E_OUT`;
`E2E_DEBUG=1` shows server output). CI also builds both Docker images and runs them together (`tests.yml`
job `docker`); `release.yml` runs `tests.yml` first (workflow_call). Dockerfiles use `npm ci` (lockfiles).

## Not done / next

- Desktop autostart with the system (tauri-plugin-autostart), so the tray app is always there for alerts.
- iOS native app; Android App Links (the QR's https link opening the installed app directly) — needs a real
  domain on port 443 for assetlinks. Today the in-app scanner reads the QR.
- Venue location for the weather (it uses the device's / chosen place).
- Firebase push for instant Android notifications when going to Google Play.

## Desktop and releases

- `desktop/` (Tauri 2) opens the SERVER's page (like Quarc Calendar), not a bundled copy. `capabilities/default.json`
  grants `notification:default` + `shell:allow-open` to `https://quarcnet0.tail84500c.ts.net:4011/*` only. Close =
  hide to tray (`main.rs` `CloseRequested` → `prevent_close`); single-instance plugin brings it forward.
  The page detects it via `window.__TAURI__` (`lib/native.js desktop()`, `openExternal`); notifications go through
  `__TAURI__.notification` (no Web Push in WebView2). Local builds: put `CARGO_TARGET_DIR` outside Proton Drive.
- Android signing key: `mobile/orthena.keystore`, password `mobile/keystore-password.txt` (git-ignored),
  repo secrets `KEYSTORE_BASE64` / `KEYSTORE_PASSWORD`. Never regenerate it.
- **Updates** (`lib/updates.js`, `components/Updates.jsx`): banner + Settings section from GitHub releases/latest (Android: `UpdaterPlugin.java` downloads the APK and opens the installer; desktop: opens the installer/release page). "Update required" comes from this app's OWN server (`GET /api/app` → `MIN_APP_VERSION`), not from Quarc Store — the app stays standalone; fails open when offline.
- Release = push a `v*` tag; `release.yml` runs all tests, then builds desktop (4 targets) + APK into one release.
- Backups / server move: `backup.sh` / `restore.sh <file.db.enc>` (also old `backup_*/` folders); MIGRATION.md
  Step 9c (the owner asked for it there). `.env` must travel separately — it holds `BACKUP_KEY`.
