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
1. A public address for the server (reviewers can't use Tailscale) — step 1.
2. Open both developer accounts (identity checks can take days) — steps 2 and 5.
3. Push notification keys — steps 3 and 6.
4. Tag a release; upload; start Google's 14-day test early, it's the longest wait.

---

## 1. A public server address

The phone apps have the server address built in, and store reviewers (and real users) must
reach it from the internet. The QuarcNet address works only inside Tailscale, so the store
builds need a public one. The simplest way that keeps the server on QuarcNet:

**A domain + Cloudflare Tunnel** (free; no ports opened on the home network):

1. Buy a domain at any registrar. When checked (Nov 2026) `orthena.app`, `orthena.io`,
   `getorthena.com` and `orthena.com.tr` were free; `orthena.com` was taken.
2. Add the domain to Cloudflare (free plan) and switch the registrar's name servers to the two
   Cloudflare gives you.
3. Cloudflare dashboard → **Zero Trust → Networks → Tunnels → Create a tunnel** (cloudflared),
   name it `orthena`, and run the install command it shows **on QuarcNet**
   (`sudo cloudflared service install <token>`).
4. In the tunnel, **Public hostname**: subdomain `app`, domain `orthena.app`, service
   **HTTPS** `localhost:4011`. Under *Additional application settings → TLS*, set
   **Origin Server Name** to `quarcnet0.tail84500c.ts.net` (so the Tailscale certificate is
   accepted).
5. On QuarcNet, in `Orthena/.env`: `PUBLIC_URL=https://app.orthena.app`, then
   `docker compose up -d backend`. (nginx already takes the visitor's real address from the
   tunnel, so the per-visitor sign-up limits keep working.)
6. GitHub → the repository → **Settings → Secrets and variables → Actions → Variables** →
   `SERVER_URL` = `https://app.orthena.app`. Every release built after this talks to it.

Also set up **email** now (`SMTP_*` and `MAIL_FROM` in `.env`, see the README): real people
can't confirm their sign-up or reset a password without it. With your own domain, the SMTP
service gives you DNS records (SPF, DKIM) to add in Cloudflare so the mails don't land in spam.

Check: `bash check.sh`, then open `https://app.orthena.app` from a phone **without** Tailscale.

> If QuarcNet is off, the apps can't sync (they keep working offline and catch up later). For
> a service people rely on, a small VPS (e.g. Hetzner, ~€5/month) with the same Docker setup is
> the sturdier home; the steps stay the same, with a real certificate instead of the tunnel.

---

## 2. Google Play account (personal)

1. <https://play.google.com/console/signup> with the Google account that will own the apps →
   **Yourself** (personal) → pay $25.
2. Verify your identity (ID document), phone and email. Google also asks you to confirm access
   to a real Android phone with the **Play Console** app — install it and sign in.
3. The developer name you pick is shown on the store (it can be "Orthena").

## 3. Android push (Firebase, optional but recommended)

Without it Android phones check for news about every 15 minutes; with it alerts arrive at once.

1. <https://console.firebase.google.com> → **Add project** "Orthena" (Analytics: off).
2. **Add app → Android**, package `com.orthena.app`; again for `com.orthena.pro`.
3. Download `google-services.json` (after adding both, one file holds both apps). In GitHub
   secrets: `GOOGLE_SERVICES_JSON` = its base64 (`base64 -w0 google-services.json`).
4. Project settings → **Service accounts → Generate new private key**. On QuarcNet `.env`:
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
   - **Privacy policy**: `https://app.orthena.app/privacy`
   - **App access**: *All or some functionality is restricted* → add the demo accounts (section 10).
   - **Ads**: No ads.
   - **Content rating**: category *Utility, Productivity, Communication, or Other*; users can
     exchange content (notes) → yes; nothing else applies.
   - **Target audience**: **18 and over** only.
   - **Data safety**: section 11.
   - **Account deletion**: in the app (Settings → Privacy and account → Delete my account) and on
     the web: `https://app.orthena.app/delete-account`.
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
   QuarcNet `.env`: `APNS_KEY=` its base64 (`base64 -w0 AuthKey_….p8`), `APNS_KEY_ID=` the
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

Things App Review checks that are already handled: account deletion inside the app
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

Both stores need to get past the sign-in. On the public server, once:

1. Sign up a business in Orthena Pro with an email you own (e.g. `demo.pro@…`), confirm it, set
   up the profile and a location.
2. In Orthena Pro: **Add client** (e.g. "Deniz Demo") → note the username and code → sign in with
   them in Orthena, set a password, accept, fill in the profile.
3. As the business: a few appointments (some this week), a plan with steps, a payment plan, a
   shared note.

Review notes (paste, with the real sign-in names and passwords; the sign-in field takes an email
or a username):

```
Orthena is for clients; Orthena Pro is for the businesses they book with. Both use the same server.

Demo business (Orthena Pro):  email: …            password: …
Demo client (Orthena):        username: …         password: …
The two demo accounts are connected, so changes on one side appear on the other.

Sign-up needs an email confirmation code; please use the demo accounts.
Account deletion: Settings → Privacy and account → Delete my account.
The app does not process payments; it records the payment plans a business agrees with a client.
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
