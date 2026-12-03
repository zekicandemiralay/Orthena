// Default KVKK texts (Turkish first, English alongside). The admin fills in the
// operator's details and may replace any text (Settings → Administration →
// KVKK); {{controller}} and {{controllerContact}} are filled from those details.
//
//   notice  the privacy notice (aydınlatma metni) everyone acknowledges
//   terms   the provider terms businesses accept when they start
//
// A careful starting point, NOT legal advice: have them reviewed (and check
// whether VERBİS registration applies to you).
//
// "Transfers" and "Retention" describe the real deployment (server and backups in
// Turkey, email, push, weather, update checks, 30 days of backups). KEEP THEM TRUE:
// when any of that changes, change the texts and bump DEFAULT_REVISION. Never claim
// a safeguard (such as a standard contract) that is not actually in place.

const DEFAULT_REVISION = 2; // bump when the default texts below change: everyone is asked again

const NOTICE_TR = `# Kişisel Verilerin Korunması Hakkında Aydınlatma Metni

**Veri sorumlusu:** {{controller}}
{{controllerContact}}

Orthena, işletmelerin ve serbest çalışanların (hizmet verenler) müşterileriyle randevularını, notlarını, planlarını ve ödemelerini düzenlediği bir uygulamadır. 6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") uyarınca sizi bilgilendirmek isteriz.

## Kim neden sorumlu?
- **Hesabınız** (ad, e-posta, kullanıcı adı, giriş kayıtları) için veri sorumlusu yukarıda adı geçen işletmecidir.
- **Bir hizmet verenin sizinle ilgili tuttuğu kayıtlar** (randevular, notlar, planlar, ödemeler) için veri sorumlusu o hizmet verendir. Orthena bu kayıtları yalnızca hizmet veren adına ve hizmetin sunulması için işler (veri işleyen).

## İşlenen kişisel veriler
- **Kimlik:** ad, soyad, kullanıcı adı
- **İletişim:** e-posta, telefon, adres (isteğe bağlı)
- **Hizmet kayıtları:** randevular, randevu notları, planlar, ödeme planları ve ödeme kayıtları
- **Görsel:** profil fotoğrafı (isteğe bağlı)
- **İşlem güvenliği:** şifrenizin özeti (şifrenin kendisi saklanmaz), giriş kayıtları, cihaz bilgisi, IP adresi, kayıtlarınıza kimin eriştiğine ilişkin kayıtlar

Orthena sağlık verisi gibi özel nitelikli kişisel veriler için tasarlanmamıştır; hizmet verenlerin bu tür verileri uygulamaya girmemesi gerekir. Hava durumunu göstermek için, izin verirseniz cihazınızın yaklaşık konumu (yaklaşık 1 km hassasiyetle) cihazınızdan doğrudan hava durumu servisine (Open-Meteo) ve yer adı için OpenStreetMap'e gönderilir; Orthena sunucusuna gönderilmez ve saklanmaz. Konum yerine bir şehir de seçebilirsiniz.

## İşleme amaçları ve hukuki sebepler
Hesabınızın açılması ve yönetimi, randevuların planlanması ve hatırlatılması, bildirimlerin iletilmesi, hesabınızla ilgili e-postaların (doğrulama, şifre sıfırlama) gönderilmesi, bilgi güvenliğinin sağlanması ve hukuki yükümlülüklerin yerine getirilmesi. Hukuki sebepler: sözleşmenin kurulması ve ifası (KVKK m.5/2-c), hukuki yükümlülük (m.5/2-ç) ve meşru menfaat (m.5/2-f; örneğin güvenlik kayıtları).

## Aktarım
Verileriniz yalnızca bağlı olduğunuz hizmet verenlerle (sizi ilgilendiren kısmı), hizmetin çalışması için gereken hizmet sağlayıcılarla ve yasal zorunluluk hâlinde yetkili kurumlarla paylaşılır. Verileriniz satılmaz ve reklam için kullanılmaz.

**Türkiye'de kalanlar:** Veritabanı Türkiye'deki bir sunucuda tutulur; şifreli yedekleri bu sunucuda ve işletmecinin yine Türkiye'deki ikinci bir sunucusunda saklanır. Doğrulama ve şifre sıfırlama e-postaları Türkiye'deki bir e-posta gönderim hizmetiyle gönderilir.

**Yurt dışına gidebilenler:**
- İletişim veya destek adresimize e-posta yazarsanız adınız, e-posta adresiniz ve yazdıklarınız yurt dışındaki e-posta hizmetlerinden (ör. Google, Porkbun) geçer ve orada saklanabilir.
- Web tarayıcısında bildirimleri açarsanız bildirimler tarayıcınızın bildirim hizmetinden (Google, Apple, Mozilla veya Microsoft) geçer. İçerik şifrelidir, bu hizmetler okuyamaz; cihazınızın bildirim adresini ve gönderim zamanını görürler.
- Telefonunuza Apple veya Google bildirim servisiyle gönderilen anlık bildirimler isim, saat ya da metin içermez: yalnızca cihazınızın bildirim adresi ve “Yeni bir bildiriminiz var” iletilir; ayrıntılar uygulamayı açtığınızda doğrudan sunucumuzdan gelir.
- Hava durumunu kullanırsanız yukarıda anlatılan bilgiler cihazınızdan Open-Meteo ve OpenStreetMap'e gider.
- Mağaza dışından kurulan uygulamalar (indirilen APK, bilgisayar uygulaması) yeni sürüm olup olmadığını GitHub'a sorar; GitHub IP adresiniz gibi bağlantı bilgilerini görür.

## Toplama yöntemi
Veriler, sizin veya hizmet verenin uygulamaya girdiği bilgilerle elektronik ortamda toplanır.

## Saklama süresi
Hesabınız açık olduğu sürece saklanır. Hesabınızı uygulamadan silebilirsiniz (Profil → Gizlilik → Hesabımı sil): profiliniz ve giriş bilgileriniz silinir. Hizmet verenlerin sizinle ilgili tuttuğu kayıtlar, onların kendi yükümlülükleri çerçevesinde onlar tarafından saklanır. Güvenlik kayıtları en fazla iki yıl tutulur. Silinen bilgiler, şifreli yedeklerde yaklaşık 30 gün daha kalır ve sonra yedeklerle birlikte silinir.

## Haklarınız (KVKK m.11)
Kişisel verilerinizin işlenip işlenmediğini öğrenme, bilgi talep etme, amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme, aktarıldığı üçüncü kişileri bilme, eksik veya yanlış işlenmişse düzeltilmesini, silinmesini veya yok edilmesini isteme, bu işlemlerin aktarılan kişilere bildirilmesini isteme, otomatik analiz sonucu aleyhinize bir sonuca itiraz etme ve kanuna aykırı işleme nedeniyle zarara uğramanız hâlinde zararın giderilmesini talep etme haklarına sahipsiniz.

Uygulamada: Profil → Gizlilik bölümünden verilerinizi indirebilir, kayıtlarınıza kimin eriştiğini görebilir ve hesabınızı silebilirsiniz. Bir hizmet verenin tuttuğu kayıtlarla ilgili taleplerinizi o hizmet verene, hesabınızla ilgili diğer taleplerinizi yukarıdaki iletişim bilgilerine iletebilirsiniz.
`;

const NOTICE_EN = `# Privacy Notice

**Data controller:** {{controller}}
{{controllerContact}}

Orthena is an app in which businesses and freelancers (providers) organise appointments, notes, plans and payments with their clients. Under the Turkish Personal Data Protection Law No. 6698 ("KVKK") we inform you as follows.

## Who is responsible for what
- **Your account** (name, email, username, sign-in records): the operator named above is the data controller.
- **Records a provider keeps about you** (appointments, notes, plans, payments): that provider is the data controller. Orthena processes these records only on the provider's behalf, to provide the service (data processor).

## Personal data processed
- **Identity:** first and last name, username
- **Contact:** email, phone, address (optional)
- **Service records:** appointments, appointment notes, plans, payment plans and payments
- **Visual:** profile photo (optional)
- **Security:** a hash of your password (never the password itself), sign-in records, device information, IP address, records of who accessed your data

Orthena is not designed for special categories of personal data such as health data; providers must not enter such data. To show the weather, if you allow it, your device's approximate location (to about 1 km) is sent from your device directly to the weather service (Open-Meteo) and, for the place name, to OpenStreetMap; it is never sent to or stored by the Orthena server. You can also pick a city instead.

## Purposes and legal grounds
Creating and running your account, scheduling appointments and reminders, delivering notifications, sending account emails (verification, password reset), keeping the service secure and meeting legal obligations. Legal grounds: entering into and performing a contract (KVKK art. 5/2-c), legal obligations (art. 5/2-ç) and legitimate interest (art. 5/2-f, e.g. security records).

## Transfers
Your data is shared only with the providers you are connected to (what concerns you), with the service providers needed to run the service, and with authorities where the law requires it. Your data is never sold or used for advertising.

**What stays in Turkey:** the database is on a server in Turkey; its encrypted backups are kept on that server and on a second server of the operator, also in Turkey. Verification and password-reset emails are sent through an email sending service in Turkey.

**What can go abroad:**
- If you email our contact or support address, your name, email address and message pass through, and may be stored by, email services abroad (e.g. Google, Porkbun).
- If you turn on notifications in a web browser, they pass through your browser's notification service (Google, Apple, Mozilla or Microsoft). The content is encrypted and those services cannot read it; they see your device's push address and when something was sent.
- Instant notifications sent to your phone through Apple's or Google's notification service contain no names, times or texts: only your device's push address and “You have a new update”; the details come straight from our server when you open the app.
- If you use the weather, the information described above goes from your device to Open-Meteo and OpenStreetMap.
- Apps installed outside the stores (downloaded APK, desktop app) ask GitHub whether there is a new version; GitHub sees connection details such as your IP address.

## How it is collected
Electronically, from what you or a provider enter into the app.

## Retention
For as long as your account exists. You can delete your account in the app (Profile → Privacy → Delete my account): your profile and sign-in data are deleted. Records a provider keeps about you are kept by that provider under their own obligations. Security records are kept for at most two years. Deleted information stays in encrypted backups for about 30 more days and is then deleted with them.

## Your rights (KVKK art. 11)
You may ask whether your data is processed, request information about it and its purpose, learn who it was transferred to, have it corrected, deleted or destroyed, have those steps reported to recipients, object to a result against you from automated analysis, and claim compensation for unlawful processing.

In the app, Profile → Privacy lets you download your data, see who accessed your records and delete your account. Send requests about a provider's records to that provider, and other requests about your account to the contact details above.
`;

const TERMS_TR = `# Hizmet Veren Koşulları

Orthena Pro'yu müşterilerinizle randevularınızı, notlarınızı, planlarınızı ve ödemelerinizi düzenlemek için kullanırsınız. Başlamadan önce lütfen okuyun.

## Müşteri verileri ve KVKK
- Müşterileriniz hakkında uygulamaya girdiğiniz kayıtlar için **veri sorumlusu sizsiniz**. Müşterilerinizi bilgilendirmek ve yalnızca hizmet için gereken bilgileri girmek sizin sorumluluğunuzdadır.
- **Orthena'ya sağlık verisi veya başka özel nitelikli kişisel veri girmeyin** (KVKK m.6). Uygulama bu tür veriler için tasarlanmamıştır.
- {{controller}}, müşteri verilerinizi yalnızca sizin adınıza ve hizmeti sunmak için işler (veri işleyen); başka amaçla kullanmaz, satmaz, reklam için kullanmaz. Veriler şifreli bağlantıyla iletilir, yedekler şifrelenir ve kayıtlara kimin eriştiği kayıt altına alınır. Hizmetin çalışması için gereken alt hizmet sağlayıcılar (sunucu barındırma, e-posta, bildirim servisleri) kullanılabilir.

## Kullanım kuralları
Orthena'yı istenmeyen mesaj göndermek, başkaları adına hesap açmak veya hukuka aykırı amaçlarla kullanamazsınız. Kötüye kullanılan hesaplar kapatılabilir.

## Hizmet
Hizmet olduğu gibi sunulur; geliştirilebilir, değiştirilebilir veya sona erdirilebilir. Koşullar değişirse uygulama sizden yeni hâlini onaylamanızı ister.

## Hesabın silinmesi
Hesabınızı uygulamadan silebilirsiniz (Ayarlar → Gizlilik). İşletmenize ait tüm kayıtlar (konumlar, randevular, notlar, planlar, ödemeler) silinir; müşterilerinizin kendi hesapları açık kalır.

İletişim: {{controllerContact}}
`;

const TERMS_EN = `# Provider Terms

You use Orthena Pro to organise appointments, notes, plans and payments with your clients. Please read this before you start.

## Client data and KVKK
- **You are the data controller** for the records you enter about your clients. Informing your clients and entering only what the service needs is your responsibility.
- **Do not enter health data or any other special category of personal data** (KVKK art. 6). The app is not designed for such data.
- {{controller}} processes your clients' data only on your behalf and only to provide the service (data processor): never for other purposes, never sold, never used for advertising. Data travels over encrypted connections, backups are encrypted, and access to records is logged. Sub-processors needed to run the service (hosting, email, notification services) may be used.

## Acceptable use
You may not use Orthena for spam, to create accounts in other people's names, or for anything unlawful. Accounts that are misused may be closed.

## The service
The service is provided as is and may be improved, changed or discontinued. If these terms change, the app asks you to accept the new version.

## Deleting your account
You can delete your account in the app (Settings → Privacy). All records of your business (locations, appointments, notes, plans, payments) are deleted; your clients' own accounts stay open.

Contact: {{controllerContact}}
`;

const DEFAULTS = { notice_tr: NOTICE_TR, notice_en: NOTICE_EN, terms_tr: TERMS_TR, terms_en: TERMS_EN };

/** Fills {{controller}} / {{controllerContact}} from the admin's details. */
function fill(text, c = {}) {
  const contact = [c.address, c.phone, c.email, c.kep && `KEP: ${c.kep}`].filter(Boolean).join(' · ');
  return text.replace(/\{\{controller\}\}/g, c.name || 'Orthena').replace(/\{\{controllerContact\}\}/g, contact);
}

module.exports = { DEFAULT_REVISION, DEFAULTS, fill };
