# Publishing Orthena and Orthena Pro

Google Play and the App Store, with **personal** developer accounts. Four store entries in the
end: Orthena and Orthena Pro on each store. Everything the build side needs is already in this
repository; what is left are the accounts, a few keys, and filling in the store forms.

Store rules change now and then. The steps below were right in late 2026; if a screen looks
different, the idea is the same — and the consoles explain each field.

| | Google Play | App Store |
|---|---|---|
| Account | Personal, **$25 once** | Individual, **$99 a year** |
| Your name on the store | the developer name you choose | your legal name (seller) |
| Before the public release | a closed test: **12 testers, 14 days in a row**, per app | none (TestFlight is optional) |
| Review | a few hours to a few days | usually 1–2 days |
| App ids | `com.orthena.app`, `com.orthena.pro` (permanent) | the same bundle ids |

**Order that saves time:**
1. The production server in Turkey (reviewers and users can't reach QuarcNet) — step 1.
2. Open both developer accounts (identity checks can take days) — steps 2 and 5.
3. Push notification keys — steps 3 and 6.
4. Tag a release; upload; start Google's 14-day test early, it's the longest wait.

---

## 1. The production server (a cloud server in Turkey)

Two separate environments, each with its own database:

| | QuarcNet | Production |
|---|---|---|
| What for | your own testing | real users, store reviewers |
| Reachable | only inside Tailscale — **never public** | from the internet |
| Address | `https://quarcnet0.tail84500c.ts.net:4011` | `https://app.orthena.app` |
| Used by | the web app in your browser, test builds | the store apps, GitHub releases, the desktop app |

Production runs on a small Linux server rented in Turkey, with exactly the same Docker setup as
QuarcNet. Keeping the database in Turkey keeps KVKK simple: the data is not transferred abroad.

**What to rent** (any Turkish provider; compare a few, e.g. Natro, Turhost, Radore,
Netinternet, Veridyen, Bulutistan):
- a **VPS / cloud server** (KVM), **Ubuntu 24.04**, in an **Istanbul / Turkey data centre**
- **2 vCPU, 4 GB RAM, 40 GB+ SSD**, one public **IPv4** address
- root or sudo SSH access; **snapshots / automatic backups** offered (nice to have)
- ask for their **KVKK data-processing agreement** (veri işleyen sözleşmesi): the provider stores
  your users' data on your behalf. Reputable Turkish hosts have one ready.

**Steps:**
1. **Domain:** buy `orthena.app` (any registrar; `.app` always uses HTTPS, which suits us). In its
   DNS, add an **A record**: `app` → the server's IPv4 address. Don't add an AAAA (IPv6) record.
2. **On the server** (SSH in as your user):
   ```bash
   sudo apt-get install -y git
   git clone https://github.com/zekicandemiralay/Orthena.git ~/Orthena
   cd ~/Orthena
   sudo bash cloud/setup.sh app.orthena.app you@example.com
   ```
   [cloud/setup.sh](cloud/setup.sh) installs updates (and automatic security updates), Docker, a
   firewall (only SSH, 80, 443), fail2ban, a free Let's Encrypt certificate that renews itself,
   creates `.env` with fresh secrets, starts Orthena and runs `check.sh`. It prints the admin's
   one-time password at the end.
3. **Copy `.env`** into your password manager (it holds the keys that open the backups).
4. **Email** — sign-up and password-reset codes. Options, in KVKK order:
   - your hosting provider's own **email / SMTP service** (stays in Turkey), or
   - **Brevo** (France; 300 emails a day free) — a transfer abroad, see the note below.

   Put `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and
   `MAIL_FROM="Orthena <no-reply@orthena.app>"` into `.env`, add the SPF/DKIM DNS records the
   service gives you, then `docker compose up -d backend`. A mailbox like `support@orthena.app`
   for the store listings usually comes from the same provider.
5. **Backups on QuarcNet:** the server keeps nightly encrypted backups; QuarcNet fetches a copy
   every night by connecting *out* to the server (QuarcNet stays closed). See
   [cloud/pull-backups.sh](cloud/pull-backups.sh) for the two one-time commands and the cron line.
6. **GitHub** → repository → **Settings → Secrets and variables → Actions → Variables** →
   `SERVER_URL` = `https://app.orthena.app`. Every release built after this talks to production.
7. Open `https://app.orthena.app`, sign in as the admin, accept the texts, set up the profile.
   **Settings → Administration** first asks you to set up two-step sign-in with an authenticator app
   (keep the recovery codes in the password manager). Then in the **KVKK** tab fill in the data
   controller (you). Never give a demo account or a store reviewer administrator rights.

**Day to day:** `cd ~/Orthena && bash deploy.sh` after an update, `bash check.sh` to look
around, `bash backup.sh` for an extra backup. The server installs security updates by itself;
reboot it now and then when `/var/run/reboot-required` exists (Orthena starts again by itself).

**Notes from the first real server (SistemDC TR-S, Istanbul, Dec 2026)** — useful for the next one:
- Providers hand over **root only** and often with a password. Before `cloud/setup.sh`: create a
  normal user (`adduser --disabled-password`, `usermod -aG sudo`, a `NOPASSWD` sudoers line, copy
  your public key into its `~/.ssh/authorized_keys`), test that login, *then* put
  `PermitRootLogin no`, `PasswordAuthentication no`, `KbdInteractiveAuthentication no` into
  `/etc/ssh/sshd_config.d/00-orthena.conf` (it must sort before the provider's `50-*.conf`: the first
  value wins) and `systemctl reload ssh`. Keep the other session open until the new login works.
- This provider's Ubuntu image remembered `/dev/vda` as its boot disk but the disk is `/dev/sda`
  (GPT without a BIOS-boot partition), so the grub-pc upgrade in step 1 of `setup.sh` failed and
  stopped the script ("`/dev/vda does not exist, so cannot grub-install to it`"). It still boots
  fine, so don't reinstall the boot loader: `echo 'grub-pc grub-pc/install_devices multiselect' |
  sudo debconf-set-selections; echo 'grub-pc grub-pc/install_devices_empty boolean true' | sudo
  debconf-set-selections; sudo dpkg --configure -a`, reboot once to prove it starts, then run
  `setup.sh` again (it is safe to repeat).
- The first failed logins right after fail2ban is installed can block your own IP for ten minutes.
- The provider does **not renew automatically**: an unpaid server is suspended, then deleted. Put the
  due date in a calendar and consider paying for 12 months (cheaper) once it runs well.

**KVKK and services abroad.** The database and its backups stay in Turkey (the production server,
and QuarcNet's copies, kept 30 days). The privacy notice (`backend/src/lib/privacyTexts.js`) lists
what can leave Turkey: mail written to the contact or support address (Porkbun forwarding, Gmail),
browser push (encrypted content), generic phone pushes through Apple or Google, the weather
requests and GitHub update checks of apps installed outside the stores. Report emails to the
operator carry no personal data. **Keep the notice true:** when hosting, email, push, backups or
any outside service changes, change the text and bump `DEFAULT_REVISION`. Naming a transfer does
not make it lawful: KVKK art. 9 asks for a safeguard such as the Board's standard contract with
the provider (notified within 5 working days) — or use a Turkish service instead. A talk with a
KVKK lawyer before launch is worth it.

---

## 2. Google Play account (personal)

1. <https://play.google.com/console/signup> with the Google account that will own the apps →
   **Yourself** (personal) → pay $25.
2. Verify your identity (ID document), phone and email. Google also asks you to confirm access
   to a real Android phone with the **Play Console** app — install it and sign in.
3. The developer name you pick is shown on the store (it can be "Orthena"). Your **legal name and
   country** are shown there too (and your full address if you charge money); the login Gmail is
   never shown. Give a public **developer email** such as `support@orthena.app`.

## 3. Android push (Firebase, optional but recommended)

Without it Android phones check for news about every 15 minutes; with it alerts arrive at once.

1. <https://console.firebase.google.com> → **Add project** "Orthena" (Analytics: off).
2. **Add app → Android**, package `com.orthena.app`; again for `com.orthena.pro`.
3. Download `google-services.json` (after adding both, one file holds both apps). In GitHub
   secrets: `GOOGLE_SERVICES_JSON` = its base64 (`base64 -w0 google-services.json`).
4. Project settings → **Service accounts → Generate new private key**. On the production server's `.env`:
   `FCM_SERVICE_ACCOUNT=` its base64, then `docker compose up -d backend`.

## 4. Google Play: each app

Do this twice: **Orthena** (`com.orthena.app`, file `Orthena-Play.aab`) and **Orthena Pro**
(`com.orthena.pro`, file `Orthena-Pro-Play.aab`). The `.aab` files are on every GitHub release.

1. Play Console → **Create app**: name, default language **Turkish (tr-TR)**, App, Free.
2. **Test and release → Setup → App signing**: keep *Google-managed* (default). The first
   `.aab` you upload makes our key (`mobile/orthena.keystore`) the **upload key**; Google signs
   what users download. (So Play installs and the GitHub APK can't update each other — testers
   should uninstall the APK before installing from Play.)
3. **Closed testing** → create a track → add testers (a Google Group or an email list of at
   least **12 people** — the same friends can test both apps) → upload the `.aab` → release.
   Send them the opt-in link. They must stay opted in for **14 days**; ask them to really use
   the app (Google asks what you learned). Then **Apply for production** and answer the
   questions.
4. **Grow → Store presence → Main store listing**: texts from section 8 (Turkish, then
   **Add translation → English**), the icon `branding/store/<app>-icon-512.png`, the feature
   graphic `branding/store/<app>-feature-<tr|en>.png`, and phone screenshots (section 9).
5. **Policy → App content** (every item must be green):
   - **Privacy policy**: `https://app.orthena.app/privacy` (plain HTML, Turkish; for an English
     store listing give `https://app.orthena.app/privacy?lang=en`)
   - **App access**: *All or some functionality is restricted* → add the demo accounts (section 10).
   - **Ads**: No ads.
   - **Content rating**: category *Utility, Productivity, Communication, or Other*; users can
     exchange content (notes) → yes; nothing else applies.
   - **Target audience**: **18 and over** only.
   - **Data safety**: section 11.
   - **Account deletion**: in the app (Settings → Privacy and account → Delete my account) and on
     the web: `https://app.orthena.app/delete-account` (`?lang=en` for English).
   - **Government app**: no. **Financial features**: none (the app records payments; it doesn't
     move money). **Health**: none. **News**: no.
   - **EU Digital Services Act**: whether you are a *trader*. If you will make money from the
     app you are one, and your address and phone are shown on the store page. If you don't want
     that yet, answer honestly and/or leave the EU countries out of *Countries / regions*.
6. **Store settings**: category *Orthena* → Lifestyle (or Productivity); *Orthena Pro* →
   Business. Contact email (shown publicly).

---

## 5. Apple Developer account (individual)

1. Enroll at <https://developer.apple.com/programs/enroll/> (or in the **Apple Developer** app on
   an iPhone) as an **Individual**, with an Apple Account that has two-factor authentication.
   $99 a year. The seller name on the store is your legal name.
2. When it is active, note the **Team ID** (Membership details).

## 6. Apple: identifiers, push key, API key

1. <https://developer.apple.com/account/resources/identifiers> → **+ → App IDs → App**:
   explicit bundle id `com.orthena.app`, capability **Push Notifications**. Again for
   `com.orthena.pro`.
2. **Keys → +** → name "Orthena push", enable **Apple Push Notifications service (APNs)**
   (environment: Sandbox & Production) → Download `AuthKey_XXXXXXXXXX.p8` (only once!). On
   the production server's `.env`: `APNS_KEY=` its base64 (`base64 -w0 AuthKey_….p8`), `APNS_KEY_ID=` the
   10-character key id, `APNS_TEAM_ID=` your Team ID, `APNS_ENV=production`; then
   `docker compose up -d backend`. One key serves both apps.
3. <https://appstoreconnect.apple.com> → **Apps → + → New App** (twice):
   - iOS, name **Orthena**, primary language **Turkish**, bundle id `com.orthena.app`, SKU `orthena`
   - iOS, name **Orthena Pro**, Turkish, `com.orthena.pro`, SKU `orthena-pro`
   (The name must be free on the App Store; if taken, e.g. "Orthena Randevu".)
4. **Users and Access → Integrations → App Store Connect API → Team Keys → +**, role
   **Admin** (needed so the build can make its own signing certificates). Download the `.p8`
   (once). GitHub secrets:
   - `APP_STORE_CONNECT_KEY` = base64 of that `.p8`
   - `APP_STORE_CONNECT_KEY_ID` = its Key ID
   - `APP_STORE_CONNECT_ISSUER_ID` = the Issuer ID shown above the keys
   - `APPLE_TEAM_ID` = your Team ID

From now on every release tag also builds both iPhone apps on GitHub's Mac machines and uploads
them to App Store Connect (no Mac needed here).

## 7. Apple: TestFlight, then the App Store

1. Tag a release (`git tag v1.0.0 && git push origin v1.0.0`). After ~20–40 minutes the builds
   appear under each app's **TestFlight** tab (encryption question: already answered by the app).
2. **TestFlight → External testing** → a group with a **public link** → the first build goes
   through a short Beta App Review → share the link; testers install *TestFlight* and open it.
3. For the App Store, on each app's version page: texts (section 8), screenshots (section 9:
   the 6.9" set is enough, the app is iPhone-only), **Support URL**
   `https://app.orthena.app/support`, **Privacy Policy URL** `https://app.orthena.app/privacy`,
   category (*Orthena*: Lifestyle / Productivity; *Orthena Pro*: Business / Productivity),
   **Age rating** questionnaire (no objectionable content; users can message each other through
   notes), **App Privacy** (section 11), price Free, **App Review Information** with the demo
   accounts and notes (section 10). Pick the build, **Add for Review**, **Submit**.
4. **Trader status** (EU, App Store Connect → Business): same as for Google — a trader's
   address, phone and email are shown; otherwise exclude the EU countries in *Availability*.

Things App Review checks that are already handled: reporting, blocking and disconnecting where
people share content (1.2; reports arrive in Administration → Reports and by email — answer them
within a day); account deletion inside the app
(5.1.1(v)); the privacy policy reachable inside the app and on the web; no tracking, so no
tracking prompt; sign-in is with the app's own accounts, so *Sign in with Apple* is not required
(it **will be** once a Google sign-in is added — then Sign in with Apple must be offered too).
The two apps serve different people (clients / businesses), as with many service apps; say so
in the review notes so they aren't taken for duplicates.

---

## 8. Store texts

Limits — Google: name 30, short description 80, full description 4000. Apple: name 30,
subtitle 30, promotional text 170, keywords 100 (comma-separated, no spaces needed),
description 4000.

### Orthena — Türkçe

**Kısa açıklama (Play):** Randevularınızı, planlarınızı ve ödemelerinizi tek yerden takip edin.

**Alt başlık (App Store):** Randevu ve ödeme takibi

**Tanıtım metni (App Store):** Kuaförünüz, öğretmeniniz, antrenörünüz… Hizmet aldığınız tüm işletmelerle randevularınız, planlarınız ve ödemeleriniz tek uygulamada.

**Anahtar kelimeler (App Store):** randevu,takvim,hatırlatma,ajanda,ödeme,taksit,plan,ders,kuaför,seans,rezervasyon

**Açıklama:**

```
Orthena, hizmet aldığınız işletmelerle olan randevularınızı tek yerde toplar: kuaförünüz, özel ders öğretmeniniz, antrenörünüz, danışmanınız, atölyeniz.

• Sıradaki randevunuz ana ekranda, o saatin hava durumuyla
• Randevudan önce hatırlatma (1 gün, 3 saat, 1 saat, 30 dakika…)
• Randevulara not yazın; işletme de aynı yerden yanıtlasın
• Gerekirse randevuyu, başlamadan önce gerekçesiyle iptal edin
• Planlarınızın ilerlemesini adım adım görün
• Taksitli ödemelerinizi takip edin: ne zaman, ne kadar, ne ödendi
• Birden çok işletmeyle çalışın, hepsi aynı uygulamada
• İnternet yokken de çalışır, bağlanınca eşitlenir
• Türkçe ve İngilizce, açık ve koyu tema

Nasıl başlarım?
İşletmenin paylaştığı QR kodu ya da bağlantıyı açın, e-postanızla hesap oluşturun ve tek dokunuşla bağlanın. Hesabınızı işletme oluşturduysa size verilen kodla ilk girişinizi yapın.

Gizliliğiniz
Yalnızca iletişim bilgileriniz istenir; kimlik numarası, doğum tarihi ya da sağlık bilgisi istenmez. Kayıtlarınızı kimin görüntülediğini görebilir, verilerinizi indirebilir ve hesabınızı uygulamadan silebilirsiniz.

İşletmeniz mi var? Orthena Pro ile müşterilerinizi, randevularınızı ve ödemelerinizi yönetin.
```

### Orthena — English

**Short description (Play):** Follow your appointments, plans and payments with the businesses you use.

**Subtitle (App Store):** Appointments & payments

**Promotional text (App Store):** Your hairdresser, tutor, coach… All your appointments, plans and payments with the businesses you use, in one app.

**Keywords (App Store):** appointment,calendar,reminder,booking,schedule,payments,instalments,lessons,salon,tutor

**Description:**

```
Orthena brings your appointments with the businesses you use into one place: your hairdresser, tutor, coach, consultant or studio.

• Your next appointment on the home screen, with the weather for that hour
• Reminders before each appointment (1 day, 3 hours, 1 hour, 30 minutes…)
• Write notes on appointments; the business answers in the same place
• Cancel with a reason if you need to, before it starts
• See the progress of your plans step by step
• Keep track of instalment payments: when, how much, what's paid
• Work with several businesses, all in the same app
• Works offline and syncs when you're back online
• Turkish and English, light and dark theme

How do I start?
Open the QR code or link a business shared, create an account with your email and connect with one tap. If a business created your account, use the code they gave you to sign in the first time.

Your privacy
Only your contact details are asked: no ID numbers, dates of birth or health information. You can see who viewed your records, download your data and delete your account in the app.

Running a business? Manage your clients, appointments and payments with Orthena Pro.
```

### Orthena Pro — Türkçe

**Kısa açıklama (Play):** Müşteriler, randevular, planlar ve taksitli ödemeler tek uygulamada.

**Alt başlık (App Store):** Müşteri ve randevu yönetimi

**Tanıtım metni (App Store):** Kuaför, eğitmen, danışman, stüdyo ya da serbest çalışan: müşterilerinizi, randevularınızı ve taksitli ödemelerinizi tek yerden yönetin.

**Anahtar kelimeler (App Store):** randevu,ajanda,müşteri,takvim,işletme,ödeme,taksit,kuaför,eğitmen,danışman,stüdyo,serbest

**Açıklama:**

```
Orthena Pro, müşterileriyle randevuyla çalışan herkes için: kuaförler, eğitmenler, danışmanlar, antrenörler, atölyeler, stüdyolar ve serbest çalışanlar.

• Takvim: ay, hafta, gün ve liste görünümü; boş saate dokunup randevu verin
• Randevu verirken o günün programı yanınızda, çakışma uyarısıyla
• Size özel bağlantı ve QR kod: müşterileriniz tek dokunuşla size bağlanır
• Ya da müşterinin hesabını siz açın, QR kodu verin
• Müşteri kartı: iletişim bilgileri, randevular, notlar (isterseniz müşteriyle paylaşın)
• Planlar: işi adım adım planlayın, tamamlananları işaretleyin
• Ödeme planları: toplam tutar, peşinat ve ay sayısını girin; taksitler ve vadeler hesaplansın, gecikenler öne çıksın
• Birden çok konum: şube, ofis, online…
• Müşteri iptal ettiğinde anında uyarı, randevu öncesi hatırlatma, sabah günün özeti
• İnternet yokken de çalışır; telefon, tablet ve bilgisayar uygulaması birlikte
• Türkçe ve İngilizce

Müşterileriniz randevularını, planlarını ve ödemelerini Orthena uygulamasında görür, not yazar ve gerekirse iptal eder.

Gizlilik: Müşteri kayıtları yalnızca sizinle ve müşterinin kendisiyle paylaşılır. Her görüntüleme kayıt altına alınır ve müşteri bunu görebilir.
```

### Orthena Pro — English

**Short description (Play):** Clients, appointments, plans and instalment payments in one app.

**Subtitle (App Store):** Clients, bookings, payments

**Promotional text (App Store):** Hairdresser, tutor, consultant, studio or freelancer: manage your clients, appointments and instalment payments in one place.

**Keywords (App Store):** appointments,scheduler,clients,booking,calendar,business,payments,salon,tutor,coach,studio

**Description:**

```
Orthena Pro is for everyone who works with clients by appointment: hairdressers, tutors, consultants, coaches, workshops, studios and freelancers.

• Calendar: month, week, day and list; tap a free slot to book
• The day's schedule next to the booking form, with overlap warnings
• Your own link and QR code: clients connect to you with one tap
• Or open a client's account yourself and hand them a QR code
• Client card: contact details, appointments, notes (share them with the client if you like)
• Plans: plan the work step by step and tick off what's done
• Payment plans: enter the total, initial payment and number of months; instalments and due dates are calculated, overdue ones stand out
• Several locations: branches, office, online…
• An alert the moment a client cancels, reminders before appointments, a morning summary of your day
• Works offline; phone, tablet and the desktop app together
• Turkish and English

Your clients see their appointments, plans and payments in the Orthena app, write notes and cancel if they need to.

Privacy: client records are shared only with you and the client. Every view is logged, and the client can see it.
```

---

## 9. Screenshots and graphics

Made by the browser test with demo data, in both languages and both stores' sizes:

```bash
cd frontend && npm run build && cd ../tests && npm ci
STORE_SHOTS=1 E2E_OUT=../store-screenshots npm test
```

→ `store-screenshots/store/play/<app>-<lang>/` (1080×1920, Google Play phone) and
`store-screenshots/store/appstore/<app>-<lang>/` (1320×2868, Apple's 6.9" iPhone size). The
folder is git-ignored. Run it in the daytime: the screens show the time of day (greeting, the
calendar scrolled to "now").

Graphics in `branding/store/`: `orthena-icon-512.png`, `orthena-pro-icon-512.png` (Play icons)
and `<app>-feature-<tr|en>.png` (Play feature graphics, 1024×500). The App Store takes its icon
from the app itself.

---

## 10. Demo accounts for the reviewers

Both stores need to get past the sign-in, so they get two connected demo accounts on the
public server: a business `demo.pro` (Orthena Pro, "Demo Music Studio") and its client
`demo.client` ("Deniz Demo", Orthena), with three more made-up clients, twelve weeks of
appointments, a shared note, a plan with steps and a payment plan. They sign in with a username
(no email), so nothing needs a mailbox. `cloud/seed-demo.mjs` makes all of it through the public
API; from any computer with Node 18+:

1. **Once:** sign in as the admin → **Administration → Providers** → add the username `demo.pro`
   (first name Demo, last name Studio, business name Demo Music Studio) → note the 6-digit code.
2. Run it (choose two passwords, 8+ characters, keep them in the password manager):
   ```bash
   DEMO_PRO_PASSWORD='…' DEMO_CLIENT_PASSWORD='…' DEMO_PRO_CODE=123456 \
     node cloud/seed-demo.mjs https://app.orthena.app
   ```
3. **Before every submission** (store review or a new version) run it again **without** the code:
   it only adds what is missing, so the calendar always has upcoming appointments. (The payment
   plan's first instalment falls due about ten days after the first run and then shows as overdue;
   that is fine for a demo.)

Each store entry is a separate app, so each gets its OWN review notes with only the account that
works in that app (Play: *App access*, one instruction entry per app; App Store: *App Review
Information*). Paste with the real passwords; the sign-in field takes a username or an email.

**Orthena (client):**
```
Orthena is the app for clients of a business that uses Orthena Pro. Please sign in with this demo client: a demo business has already added "Deniz Demo" and shared appointments, a plan and a payment plan.

Username: demo.client
Password: …

The app opens in Turkish; English: Profile → Language → English.
Sign-up needs an email confirmation code, so please use the demo account.
Report or block a business: Home → My providers → ⋮ (please don't disconnect the demo business).
Account deletion: Profile → Privacy and account → Delete my account.
The app does not process payments; it only shows the payment plans a business agrees with a client.
```

**Orthena Pro (business):**
```
Orthena Pro is for businesses that manage appointments, notes, plans and payments with their clients (clients use the separate app "Orthena"). Please sign in with this demo business, which already has clients and appointments.

Username: demo.pro
Password: …

The app opens in Turkish; English: Settings → Language → English.
Sign-up needs an email confirmation code, so please use the demo account.
Report or remove a client: Clients → a client → Manage.
Account deletion: Settings → Privacy and account → Delete my account.
The app does not process payments; it records the payment plans a business agrees with a client.
```

**Google Play's "other information" box takes only 500 characters**; the sign-in name and
password go into their own fields, so the text can be short (472 and 441 characters):

Orthena:
```
Orthena is the client app of a business using Orthena Pro. Sign in with the demo client in the fields above; it is linked to a demo business with appointments, a plan and payments. The app opens in Turkish (English: Profile > Language). Sign-up needs an emailed code, so please use the demo account. Report or block: Home > My providers > ⋮ (please don't disconnect the demo). Account deletion: Profile > Privacy and account > Delete my account. No payments are processed.
```

Orthena Pro:
```
Orthena Pro is for businesses managing appointments, notes, plans and payments with clients (who use the app Orthena). Sign in with the demo business in the fields above; it has clients and appointments. Opens in Turkish (English: Settings > Language). Sign-up needs an emailed code, so please use the demo account. Report or remove a client: Clients > a client > Manage. Account deletion: Settings > Privacy and account > Delete my account.
```

Reviewers may delete the demo accounts while testing deletion: check before each submission and
create them again if needed.

---

## 11. Privacy forms

What the apps store or send, for both apps (the same server):

| Data | Why | Notes |
|---|---|---|
| Name, email | account, sign-in, reset codes | required |
| Phone, address, city | contact details a client or business enters | optional |
| Profile photo | shown to the other side | optional |
| Notes, plans, payment records, appointments | the service itself | user content |
| User id, username | the account | |
| Push token / device token | notifications | |
| Approximate location (~1 km) | weather only; sent from the phone straight to Open-Meteo / OpenStreetMap, never to the Orthena server | optional |

No ads, no analytics, no tracking, nothing sold. Encrypted in transit (HTTPS). Users can delete
their account in the app and at `/delete-account`.

**Google Play → Data safety:**
- Collects data: **Yes**. Shares data: **No** (hosting, email and push services act on our behalf).
- Encrypted in transit: **Yes**. Users can request deletion: **Yes**.
- Personal info → **Name**, **Email address** (required); **Phone number**, **Address** (optional).
  **User IDs** (required). Purpose: *App functionality*, *Account management*.
- Photos and videos → **Photos** (optional, profile picture). *App functionality*.
- Financial info → **Other financial info** (payment records; optional). *App functionality*.
- Messages → **Other in-app messages** (appointment notes; optional). *App functionality*.
- App activity → **Other user-generated content** (plans, notes; optional). *App functionality*.
- Location → **Approximate location** (optional, *processed ephemerally*). *App functionality*.
- Device or other IDs → **Device or other IDs** (push tokens). *App functionality*.

**App Store → App Privacy:** "Yes, we collect data". For each, *App Functionality*, **not**
used for tracking:
- Contact Info: Name, Email Address, Phone Number, Physical Address — linked to the user
- User Content: Photos, Other User Content — linked
- Financial Info: Other Financial Info — linked
- Identifiers: User ID — linked
- Location: Coarse Location — **not** linked to the user

---

## 12. Before charging money or showing ads

Not built yet (pricing, subscriptions, ads, Google / Apple sign-in). When the time comes:

- Paid features inside the apps must use Google Play Billing and Apple In-App Purchase
  (the stores take 15% for small developers). A separate price per app is fine.
- Ads need consent screens (EU/UK), a different *Data safety* / *App Privacy* answer and the
  *Contains ads* flag.
- The weather comes from Open-Meteo's **free API, which is for non-commercial use**: a
  commercial app needs their paid API (an API key; small change in
  `frontend/src/lib/weather/provider.js`). OpenStreetMap's place-name service also asks heavy
  users to run their own or use a paid one.
- Earning from the apps makes you a *trader* under the EU rules (address and phone shown).
- Google sign-in on iOS requires Sign in with Apple as well.
