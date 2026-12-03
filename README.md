# Orthena

Appointments between businesses and their clients, for any kind of service: a hairdresser, a
tutor, a coach, a repair shop, a studio. Two apps on one server:

- **Orthena** (clients): your appointments, plans, payments and notes from the businesses you use.
- **Orthena Pro** (businesses, called *providers* in the code): clients, calendar, plans,
  payment plans with monthly instalments, notes, and instant alerts.

Both run on Android, iPhone and the web; Orthena Pro also as a desktop app (Windows, macOS,
Linux). They **work offline** and sync across devices. Turkish by default, English selectable.

Stand-alone: its own accounts, server, database and Docker project. It shares nothing with the
Quarc apps on the same machine (own port 4011, own cookie `orthena_session`, own `APP_SECRET`).

**For businesses (Orthena Pro)**
- Sign up with an email address (a confirmation code is mailed), or be created by an admin.
- **Your link and QR code** (Clients → *Your link and QR code*): print it, or share it on
  WhatsApp / Instagram / your website. Clients who open it sign up (or sign in) and are added to
  your list. *Renew the link* stops old links and printed codes.
- Or **create a client's account** yourself: the app shows a QR code + 6-digit code to hand over.
  Or add a client who already has an account by username: they approve it in their app.
- Calendar (month / week / day / list) with the weather forecast; tap a free slot to book. The
  booking form shows that day beside it. Appointment types you used before are one tap away.
- Per client: contact details, appointments, notes (private unless shared), **plans** with
  steps, **payment plans** (total, initial payment, months → instalments and due dates; mark paid,
  overdue highlighted).
- **Locations** (shop, branch, office, online…) with colours.
- An **alert** the moment a client cancels; reminders before appointments; a **morning summary**.
- Admins (Settings → Administration): provider accounts, clients' password resets, the
  **audit log**, the privacy texts.

**For clients (Orthena)**
- Sign up with an email, open a business's link / QR code, or use the code a business gave you.
- Home: the next appointment (with the weather then), payments due, plan progress.
- Notes on appointments (both sides see them), **cancel** with a reason before it starts.
- Records: plans, payments and shared notes — read only.
- Privacy: the notice, **who accessed my records**, **download my data**, **delete my account**.

Only contact details are asked (name, phone, email, address, city, photo). No ID numbers, no
dates of birth, no health data: the terms tell providers not to enter special-category data.

---

## Part 1 — The servers

Two environments, each with its own database:

- **QuarcNet** — your private test server, only inside Tailscale (never opened to the internet).
  Set up as below.
- **Production** — a small cloud server in Turkey that real users and the store apps talk to,
  `https://app.orthena.app`. One script sets it up: `sudo bash cloud/setup.sh app.orthena.app
  you@example.com` (details in [PUBLISHING.md](PUBLISHING.md) §1). Its encrypted backups are
  copied to QuarcNet every night by [cloud/pull-backups.sh](cloud/pull-backups.sh), which
  connects out from QuarcNet.

### QuarcNet (testing)

Docker + the Tailscale certificate, like the other Quarc apps, but its own project, volume and
network. HTTPS on port **4011**.

```bash
git clone https://github.com/zekicandemiralay/Orthena.git
cd Orthena
cp .env.example .env
nano .env
#   APP_SECRET=      ← openssl rand -hex 32   (its own; never the Quarc JWT_SECRET)
#   ADMIN_PASSWORD=  ← or leave empty and read it from the logs once
#   ADMIN_EMAIL=     ← lets the admin sign in with it and reset the password by email
#   BACKUP_KEY=      ← openssl rand -base64 32   (once; never change it)
#   VAPID keys       ← cd backend && npx web-push generate-vapid-keys   (optional, web push)
bash deploy.sh
bash check.sh
```

Open `https://quarcnet0.tail84500c.ts.net:4011`, choose **Provider**, sign in as `admin`, read and
accept the texts, set up the profile and first location. Then **Settings → Administration →
KVKK**: fill in the data controller (you, as the one running the service). It appears in the
privacy notice everyone accepts.

No `ADMIN_PASSWORD`? It is printed once: `docker compose logs backend | grep -A3 "first admin"`.

**Email.** Without `SMTP_HOST` nobody receives the sign-up and reset codes; they are written to
the backend's log instead, which is fine for testing:

```bash
docker compose logs backend | grep -A6 "\[mail\]"
```

For real users set up any SMTP service (Brevo, Amazon SES, Resend, Mailgun, Zoho…) with a sender
on a domain you own (`MAIL_FROM`), and add the SPF/DKIM records the service gives you.

All settings are explained in [.env.example](.env.example). The ones you are most likely to touch:

| Variable | Default | Purpose |
|---|---|---|
| `APP_SECRET` | — (required) | Signs the sessions. Changing it signs everyone out. |
| `PUBLIC_URL` | `https://quarcnet0…:4011` | The address in QR codes, join links and emails |
| `HTTPS_PORT`, `TLS_CERT_DIR`, `TLS_CERT_NAME` | `4011`, Tailscale's | Where nginx listens and which certificate it uses |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_EMAIL` | `admin` / random / — | The first admin, created only when there is none |
| `SMTP_*`, `MAIL_FROM` | — | Sending the codes by email |
| `POW_BITS`, `SIGNUPS_PER_HOUR`, `CLIENTS_PER_DAY`, `EMAILS_PER_DAY`, `UNCONFIRMED_DAYS` | 17, 8, 100, 10, 7 | Spam protection for open sign-up |
| `VAPID_*` | — | Web Push (browsers, desktop) |
| `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID` | — | iPhone push (see PUBLISHING.md) |
| `FCM_SERVICE_ACCOUNT` | — | Android push through Firebase (optional) |
| `MIN_APP_VERSION` | — | Older installed apps show **Update required** |
| `BACKUP_KEY`, `BACKUP_HOUR_UTC`, `BACKUP_KEEP_DAYS` | —, 1, 30 | Nightly encrypted backups |
| `AUDIT_KEEP_DAYS` | 730 | How long the audit log is kept |

**Spam protection** for open sign-up: a small proof-of-work puzzle the app solves before sending
the form (bots pay for every attempt, people don't notice), a hidden field only bots fill in,
sign-ups per hour per address, emails per account per day, and accounts that never confirm their
email are removed after `UNCONFIRMED_DAYS`. Until confirmed, an account can look around but cannot
add clients, share a link or connect to a business.

### Updating, backup, restore

```bash
bash deploy.sh                 # git pull + rebuild (or: deploy.sh frontend|backend)
bash backup.sh                 # → backups/manual-YYYYMMDD-HHMMSS.db.enc (encrypted)
bash restore.sh backups/nightly-2026-12-01.db.enc
bash check.sh                  # containers, HTTPS + HTTP/2, API, sign-up check, email, push, backups
```

Backups run every night (`backups/nightly-YYYY-MM-DD.db.enc`), encrypted with
`BACKUP_KEY`. Nightly and manual ones are deleted after 30 days (`BACKUP_KEEP_DAYS`;
the newest always stays). Copy `backups/` anywhere; keep `.env` (the key) **somewhere else**, e.g. a
password manager — without it no backup can be opened. After a restore, devices notice the
database changed and download everything again by themselves.

**Housekeeping** (daily): old sessions and notifications, unconfirmed sign-ups, the audit log
after `AUDIT_KEEP_DAYS`.

---

## Part 2 — Getting people started

**Testing on QuarcNet** (Tailscale on): open the address in a browser, or install the Android
**test apps**: GitHub → Actions → **Test build** → *Run workflow*, then on the phone open
[releases/tag/test-build](https://github.com/zekicandemiralay/Orthena/releases/tag/test-build)
and install `Orthena-Test-Android.apk` / `Orthena-Pro-Test-Android.apk`. "Orthena Test" and
"Orthena Pro Test" are separate apps that talk to QuarcNet; they install next to the real ones.

**The real apps** talk to the production server (the repository variable `SERVER_URL`).
Downloads are on the [latest release](https://github.com/zekicandemiralay/Orthena/releases/latest):

| | Orthena (clients) | Orthena Pro (businesses) |
|---|---|---|
| Android | `Orthena-Android.apk` | `Orthena-Pro-Android.apk` |
| Windows / macOS / Linux | — | `Orthena.Pro_<version>_x64-setup.exe`, `.dmg`, `.deb`, `.AppImage` |
| iPhone | TestFlight (see PUBLISHING.md), or Safari → Share → **Add to Home Screen** | same |
| Any browser | the server's address | the server's address |

The web address serves both: the sign-in screen has a Client / Provider switch. Each phone app
is for one side only, and tells you to use the other app if you sign in with the wrong account.

The GitHub APKs update themselves (an **Update available** bar → *Install*). Store builds are
updated by the store. When a server change breaks older apps, set `MIN_APP_VERSION` in `.env`
and `docker compose up -d backend`: older apps show **Update required**.

**Notifications.** Allow them when asked. iPhone apps get them through Apple's push service when
`APNS_*` are set; Android apps through Firebase when it is configured, otherwise the app checks
in the background about every 15 minutes (and instantly while open); browsers and the desktop
app get Web Push / native notifications instantly. What goes through Apple and Google is only
"Orthena — You have a new update": no names, times or texts; the app shows the details from
this server when it opens.

---

## Part 3 — Publishing to Google Play and the App Store

See **[PUBLISHING.md](PUBLISHING.md)**: accounts, the public server the reviewers need, push
keys, signing, store listings (Turkish and English texts ready to paste), the privacy forms, and
the review notes.

---

## Part 4 — How it works

```
backend/    Express + SQLite. Accounts, field-level sync, SSE, Web Push / APNs / FCM, email codes
frontend/   React 18 + Vite + Tailwind + Dexie (IndexedDB) + zustand + i18next (tr/en) + date-fns
mobile/     Capacitor 8: Android (flavors client|pro × github|play) and iOS (one project, two apps)
desktop/    Tauri 2: Orthena Pro on Windows/macOS/Linux (loads the server, tray, notifications)
branding/   The icons (SVG → every PNG), store graphics
tests/      Browser end-to-end test (real backend + production build + headless Chrome)
```

**Accounts.** Accounts belong to this app only (cookie `orthena_session`, signed with
`APP_SECRET`). Anyone can sign up with an email; a business can also create a client's account
(QR + 6-digit code; 6 wrong codes kill it; codes expire). A business sees a client's data only
through an *active* link: made by creating the account, by the client opening the business's
link, or approved by the client. Once a client has signed in, only the client (by email) or an
admin can reset the password — never the business.

**Privacy (KVKK).** Everyone acknowledges the privacy notice (businesses also accept the provider
terms) before anything is served; changing the texts asks everyone again. Every view and change
of a client's records by someone else goes to the audit log, which the client can read. Account
deletion: a client's profile and sign-in are erased (the businesses keep their own business
records); a business's records are erased. Deleted rows reach every device as empty tombstones.

**Offline-first sync.** Each device keeps what its account may see in IndexedDB and works on that
copy; edits go to an outbox and upload when possible (and immediately when the server says
something changed, over SSE). Merging is **per field, last write wins by the time of the edit**,
corrected for each device's clock error. The server checks every field against the role (a
client can only cancel, only before the start; only the business marks payments paid…).

**Notifications.** Created by the server as a side effect of a change (a cancellation → the
business, high priority; new / moved / cancelled appointment, note, payment → the client; a
client joined through the link → the business), then delivered in the app, by Web Push, APNs,
FCM, and the Android background check.

**Weather.** Straight from Open-Meteo on the device, with the position rounded to about 1 km;
the place name from OpenStreetMap. Nothing about the location reaches the Orthena server.

### Development

```bash
cd backend  && npm install && PORT=3911 APP_SECRET=dev SECURE_COOKIE=false ADMIN_PASSWORD=admin-pass npm start
cd frontend && npm install && npm run dev      # proxies /api → :3911
```

Without SMTP the codes appear in the backend's terminal (`[mail] …`).

### Tests

```bash
cd backend  && npm test     # 39 API tests: sign-up and email codes, join links, roles, resets, field merge,
                            #   redaction, KVKK, audit, deletion, native push (fake APNs/FCM), backups…
cd frontend && npm test     # 49 tests: payment maths, money, i18n (incl. every server error code),
                            #   the sign-up puzzle, sync engine against the real backend
cd frontend && npm run build && cd ../tests && npm ci && npm test
                            # 30 browser checks: a business and clients side by side, sign-up with the
                            #   emailed code, join link, password reset, account deletion, a business
                            #   on a 360 px phone, the desktop app; screenshots in tests/out
STORE_SHOTS=1 npm test      # also the store screenshots (TR + EN, both apps, Play + App Store sizes)
```

CI (`.github/workflows/tests.yml`) runs all of them, builds both Docker images and checks them
together, and builds both Android apps.

### Android

```bash
cd mobile && npm ci
node scripts/build-web.cjs client github     # client|pro × github|play|staging; SERVER_URL=… for another server
npx cap sync android
cd android && ./gradlew assembleClientGithubDebug    # JAVA_HOME = Android Studio's jbr
```

Release builds are signed with `mobile/orthena.keystore` (alias `orthena`, password in
`mobile/keystore-password.txt`; both git-ignored, and stored as the repository secrets
`KEYSTORE_BASE64` / `KEYSTORE_PASSWORD`). It is the **upload key** for Google Play and the
signing key of the GitHub APKs. **Never lose or regenerate it** — keep a copy outside this folder.

### iPhone

`mobile/ios` is a regular Capacitor project; the release workflow builds it on a Mac runner
(no Mac needed here). One Xcode project makes both apps: Orthena Pro gets its bundle id
(`com.orthena.pro`), name and icon swapped in at build time.

### Desktop (Orthena Pro)

```bash
cd desktop && npm ci && SERVER_URL=https://… node scripts/configure.cjs && npm run build   # needs Rust
```

The window opens the server's address; only that address may use the notification and shell
plugins. Closing hides to the tray.

### Releases

Tag `vX.Y.Z` and push. `.github/workflows/release.yml` runs every test first, then builds the
desktop installers, both Android apps (APK for GitHub + AAB for Google Play) and both iPhone apps
(uploaded to TestFlight when the Apple secrets are set), and publishes one GitHub release.
Version names and codes come from the tag. The apps talk to the repository variable
`SERVER_URL` (default: the QuarcNet test server).

```bash
git tag v1.0.0 && git push origin v1.0.0
```

### Icons

Drawn as SVG in `branding/icons.mjs` and rendered to every size the apps and stores need:
`cd tests && npm ci && cd .. && node branding/icons.mjs` (`--store` for only the store images).
