# Orthena

Appointments between providers and their clients: an appointment calendar, plans,
payment plans with monthly installments, client notes, and instant notifications — on the
web, Android, and as a home-screen app on iPhone. **Works offline** and syncs across devices.

Part of the Quarc suite, but **stand-alone**: it has its own accounts (providers and clients
are not Quarc users) and its own weather. It needs no other Quarc app.

**For providers**
- Create a client account by choosing a username → the app shows a **QR code + 6-digit code**
  to hand over (print, share, or show on screen). Re-show it (or make a new one) until the client
  signs in. After that, a forgotten password is reset **only by an admin** — not even by the
  client's own provider, so no provider can take over a client's account.
- Add a client who already has an account (from another provider) by username — the client
  **approves** the request in their app.
- Calendar (month / week / day / list) with the weather forecast; tap a free slot to book. The
  booking form shows that day's schedule beside it (tap a free time to pick it, ‹ › for other days).
  Overlap warning, venue colours, completed / no-show.
- Per client: profile and health information, appointments, **client notes** (private unless
  shared), **plans** with steps, **payment plans**: total, initial payment, number of
  months → monthly amount and due dates calculated; mark each payment paid (date, method),
  overdue ones highlighted, uneven amounts re-spread with one tap.
- **Venues** list (name, address, phone, colour) — clients pick from it where they are treated.
- An **important notification** the moment a client cancels (red banner, push, Android
  high-priority notification).
- **Reminders**: before each appointment (5 min – 1 h, chosen per device) and a **morning summary**
  of the day at a chosen time (sent by the server, so it reaches every device).
- Admins (Settings → Administration): provider accounts (add, reset, disable, make admin), clients'
  password resets, the **audit log** (who viewed or changed which record, sign-ins, resets,
  consent) and the **KVKK texts** (data controller details, own texts if wanted).

**For clients**
- First sign-in: scan the QR code (or type username + code), see the username, set a password
  twice (with "show password").
- Fill in personal information (photo recommended; T.C. Kimlik No checked for typos, optional),
  health information and emergency contact; see **which provider created the account**; pick the
  venue from the provider's list.
- Home: today's weather where you are, the next appointment (with the forecast for that hour),
  payments due, plan progress, your providers — and a provider switcher when you have several.
- Calendar of your appointments, notes on each appointment (both sides), **cancel** with a reason
  (stays in the calendar as cancelled, with its notes).
- Records: plan, payments and shared notes — read only.
- Reminders before appointments (1 day / 3 h / 2 h / 1 h / 30 min).
- **KVKK**: before anything else, the information notice (aydınlatma metni) and explicit consent
  (açık rıza) — asked again when the texts change. Profile → Privacy: the texts, withdraw consent,
  **who accessed my records** (every view and change by others), **download my data** (a JSON
  file), ask for deletion (goes to the venue's admins; medical records have legal retention
  periods).

Türkçe by default, English selectable (Settings → Language, or the button on the sign-in screen); light / dark / system theme.

---

## Part 1 — Server setup

Same pattern as the other Quarc apps: Docker + Tailscale with HTTPS certificates. Public port
**4011** (backend 3011 inside Docker). It does **not** use the shared `quarc-auth` service or the
`quarcnet-shared` network.

```bash
git clone https://github.com/zekicandemiralay/Orthena.git
cd Orthena
cp .env.example .env
#   APP_SECRET=$(openssl rand -hex 32)       ← its own secret, NOT the Quarc JWT_SECRET
#   ADMIN_PASSWORD=…                          ← or leave empty and read it from the logs
#   BACKUP_KEY=$(openssl rand -base64 32)    ← encrypts the backups; keep a copy of .env elsewhere
#   VAPID keys (optional, for web push):  cd backend && npx web-push generate-vapid-keys
bash deploy.sh
bash check.sh
```

Open `https://quarcnet0.tail84500c.ts.net:4011`, choose **Provider**, sign in as `admin` and set up
your profile and first venue. Then **Settings → Administration → KVKK**: fill in the data
controller (the venue or provider running the app) — it appears in the notice clients accept.
Add other providers under Administration → Providers.

No `ADMIN_PASSWORD`? It is printed once: `docker compose logs backend | grep -A3 "first admin"`.

| Variable | Default | Purpose |
|---|---|---|
| `APP_SECRET` | — (required) | Signs this app's sessions. Changing it signs everyone out. |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | `admin` / random | First admin provider, created only when no admin exists |
| `PUBLIC_URL` | `https://quarcnet0…:4011` | Address in the QR codes |
| `SECURE_COOKIE` | `true` | HTTPS-only cookies (needed for the Android app) |
| `SESSION_LIFETIME_DAYS` | `365` | Sign-in lifetime, renewed while used |
| `ACTIVATION_DAYS` | `14` | How long a first-sign-in / reset code is valid |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | empty | Web Push; without them notifications still work in the app and on Android |
| `CORS_ORIGINS` | empty | Extra origins allowed to call the API with the session (the app's own address and the Android app are always allowed) |
| `MIN_APP_VERSION` | empty | Oldest Android / desktop version that still works with the server (e.g. `1.2.0`); older apps show **Update required** |
| `BACKUP_KEY` | empty | Encrypts the backups (AES-256-GCM). Empty = no nightly backups. **Never change it** (old backups need it) |
| `BACKUP_HOUR_UTC` / `BACKUP_KEEP_DAYS` | `1` / `30` | Nightly backup after this hour (UTC), newest N kept |
| `AUDIT_KEEP_DAYS` | `730` | How long the audit log is kept |

### Updating, backup, restore

```bash
bash deploy.sh                 # git pull + rebuild (or: deploy.sh frontend|backend)
bash backup.sh                 # → backups/manual-YYYYMMDD-HHMMSS.db.enc (encrypted)
bash restore.sh backups/nightly-2026-12-01.db.enc
bash check.sh                  # containers, HTTPS + HTTP/2, API, sign-in, backups
```

**Backups run by themselves** every night (`backups/nightly-YYYY-MM-DD.db.enc`, 30 kept), encrypted
with `BACKUP_KEY`. The files are unreadable without the key, so copy `backups/` anywhere (another
disk, cloud storage) — but keep `.env` (the key) **somewhere else**, e.g. a password manager.
Without `.env` no backup can be opened. After a restore, devices notice the database changed and
download everything again by themselves. Server move: see `../MIGRATION.md` (Step 9c).

**Housekeeping** (daily, automatic): signed-out sessions after 30 days, read notifications after
90 days (any after a year), the audit log after `AUDIT_KEEP_DAYS`.

---

## Part 2 — Getting people started

Everyone needs to reach the server (Tailscale connected, for now).

Downloads are on the [latest release](https://github.com/zekicandemiralay/Orthena/releases/latest):

- **Android**: `Orthena-Android.apk`.
- **Windows**: `Orthena_<version>_x64-setup.exe` (installs for the current user, no admin prompt).
- **macOS**: `…_aarch64.dmg` (Apple silicon) or `…_x64.dmg` (Intel); the first time, right-click → Open.
- **Linux**: `.deb` or `.AppImage`.
- **iPhone**: open the address in Safari → Share → **Add to Home Screen** (needed for notifications).
- **Any browser** also works: open the address.

The desktop app shows the app from the server (so it is always the current version) and **keeps
running in the tray when its window is closed**, so a provider still gets a cancellation pop-up.
Quit it from the tray icon's menu.

**A new client**: Clients → **Add client** → type the name (a username is suggested; change it
if you like) → **Create and show QR**. The client opens the app → **Scan QR code** (or **Enter
code**: username, then the 6 digits) → sets a password → fills in their information.

**A client of another provider**: Clients → Add client → **Has an account** → their username.
They accept in their app; until then you see only the username.

**Forgotten password**: an admin opens Settings → Administration → **Clients**, finds the client
→ **Reset password** → gives the new QR/code to the client themself. (Before a client's first
sign-in, their provider can show or renew the code from the client's page.)

**Updates**: the Android and desktop apps check the latest GitHub release on start (and every 6 h) and show an **Update available** bar; **Install** downloads the APK and opens Android's installer, or downloads the Windows installer (Mac/Linux: the download page). Settings → Updates shows the installed and latest version. When a server change breaks older apps, set `MIN_APP_VERSION` in `.env` and run `docker compose up -d backend`: older apps then show **Update required** until updated. The web version is always current.

**Notifications**: allow them when asked (Settings → Notifications). On Android the app checks in
the background about every 15 minutes (and instantly while open); the desktop app shows them
instantly while it runs (also from the tray); browsers and the iPhone home-screen app get Web Push
instantly when VAPID keys are set.

---

## Part 3 — How it works

```
backend/    Express + SQLite. Own accounts, field-level sync, SSE live updates, Web Push, Android feed
frontend/   React 18 + Vite + Tailwind + Dexie (IndexedDB) + zustand + i18next (en/tr) + date-fns
mobile/     Capacitor 6 Android wrapper (bundles the web build) + OrthenaNotify plugin (WorkManager)
desktop/    Tauri 2 (Windows/macOS/Linux): loads the server, tray, native notifications
tests/      Browser end-to-end test (real backend + production build + headless Chrome)
```

**Accounts.** Providers and clients are accounts of this app only (cookie `orthena_session`, signed with
`APP_SECRET`). Nobody signs up: a provider creates a client (an admin creates a provider) and gets an
activation code; 6 wrong codes kill it; codes expire. Clients' data is visible to a provider only
through an *active* link (created with the account, or approved by the client). Once a client
has signed in, only an admin can issue a new code (= password reset).

**KVKK.** The server serves a client's records only after consent to the current version of the
texts (`/api/privacy`; the app shows the consent screen). Every view of a record (reported by the
app, also offline — queued and sent later) and every change (which table and which fields, never
the values) goes to the audit log, which clients see as "who accessed my records".

**Clock.** Sync answers carry the server's time; the app corrects its edit times by the difference,
so a phone with a wrong clock doesn't win or lose merges (or have a valid cancel refused).

**Offline-first sync.** Each device keeps everything its account may see in IndexedDB and works
on that copy; edits go to an outbox and upload when possible (start, ~0.5 s after an edit, focus,
coming online, every 60 s, and immediately when the server says something changed over SSE).
Merging is **per field, last write wins by the time of the edit** — a provider moving an appointment
and the client cancelling it at the same moment both survive. The server checks every field
against the role (a client can only cancel, only before the start; only the provider marks
payments paid…) and the client undoes anything refused. Things a client may not see (private
notes, unshared plans) reach their devices as tombstones, so un-sharing also removes them there.

**Notifications.** Created by the server as a side effect of a change (cancellation → the provider,
high priority; new / moved / cancelled appointment, note, payment → the client), then delivered
in the app (live), by Web Push, and by the Android background check. Server errors carry a `code`
that the app shows in its own language (never the server's English text).

**Weather.** Straight from Open-Meteo on the device (the same approach as Quarc Calendar, copied,
not shared) — current conditions on the home screen, the forecast in the calendar and for each
appointment's hour. Cached for offline use.

### Development

```bash
cd backend  && npm install && PORT=3911 APP_SECRET=dev SECURE_COOKIE=false ADMIN_PASSWORD=admin-pass npm start
cd frontend && npm install && npm run dev      # proxies /api → :3911
```

### Tests

```bash
cd backend  && npm test     # 32 API tests: activation, roles, admin-only resets, field merge, redaction,
                            #   paging, feed, CORS, KVKK consent/export, audit, housekeeping, backups, summary
cd frontend && npm test     # 50 tests: payment maths, money, T.C. no, i18n (incl. every server error code),
                            #   sync engine vs real backend (consent, clock skew)
cd frontend && npm run build && cd ../tests && npm install && npm test
                            # 24 browser checks, provider + client side by side, a provider on a 360 px phone;
                            #   screenshots in tests/out
```

### Android

```bash
cd frontend && VITE_API_URL=https://quarcnet0.tail84500c.ts.net:4011 npm run build
cd ../mobile && npm install && node scripts/copy-web.cjs && npx cap sync android
cd android && ./gradlew assembleDebug        # JAVA_HOME = Android Studio's jbr
```

The signing key is `mobile/orthena.keystore` (alias `orthena`, password in
`mobile/keystore-password.txt`; both git-ignored, and stored as the repository secrets
`KEYSTORE_BASE64` / `KEYSTORE_PASSWORD`). **Never regenerate or lose it**: Android only installs
updates signed with the same key.

### Desktop

```bash
cd desktop && npm install && npm run build    # needs Rust (rustup.rs); WebView2 is built into Windows 10/11
```

The window opens `https://quarcnet0.tail84500c.ts.net:4011`; `capabilities/default.json` lets that
address (and only it) use the notification and shell plugins. Closing hides to the tray.

### Releases

Bump nothing by hand: tag `vX.Y.Z` and push. `.github/workflows/release.yml` builds the Windows,
macOS (both chips) and Linux installers and the signed APK, attaches them to one release and
publishes it (version and Android versionCode come from the tag). All tests (and the Docker build)
run first: a failing build never becomes a release.

```bash
git tag v1.0.1 && git push origin v1.0.1
```

### Logo

The master is `QuarcNet/logos/appointment.svg` (the shared Quarc icon style); `logos/adaptive/
appointment-maskable.svg` is the full-bleed variant. `frontend/public/logo.png` (512 px),
`logo-maskable.png` and `mobile/resources/icon.png` (1024 px) are renders of them; after a change
run `cd mobile && npm run icons`.
