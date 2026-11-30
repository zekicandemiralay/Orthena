// Default KVKK texts (Turkish first, English for reference). The admin fills in
// the data controller's details and may replace any text with the venue's own
// (Settings → Admin → KVKK); {{...}} placeholders are filled from those details.
//
// These are a careful starting point, NOT legal advice: have them reviewed for
// your practice (and check whether VERBİS registration applies to you).

const DEFAULT_REVISION = 1; // bump when the default texts below change: clients are asked again

const NOTICE_TR = `# Kişisel Verilerin Korunması Hakkında Aydınlatma Metni

**Veri sorumlusu:** {{controller}}
{{controllerContact}}

6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") uyarınca, Orthena uygulaması aracılığıyla işlenen kişisel verileriniz hakkında sizi bilgilendirmek isteriz.

## İşlenen kişisel veriler
- **Kimlik:** ad, soyad, doğum tarihi, cinsiyet, T.C. kimlik numarası (isteğe bağlı)
- **İletişim:** telefon, e-posta, adres (isteğe bağlı), acil durumda ulaşılacak kişi (isteğe bağlı)
- **Sağlık verileri (özel nitelikli):** randevular, tedavi planları, doktor notları, kan grubu, alerjiler, kronik hastalıklar, kullanılan ilaçlar
- **Finansal:** ödeme planları ve ödeme kayıtları
- **Görsel:** profil fotoğrafı (isteğe bağlı)
- **İşlem güvenliği:** kullanıcı adı, giriş kayıtları, kayıtlarınıza erişim ve değişiklik kayıtları, IP adresi

## İşleme amaçları
Randevuların planlanması ve hatırlatılması; muayene, teşhis, tedavi ve bakım hizmetlerinin yürütülmesi; tedavi ve ödeme planlarının takibi; sizinle iletişim; bilgi güvenliğinin sağlanması ve hukuki yükümlülüklerin yerine getirilmesi.

## Hukuki sebepler
Kimlik, iletişim, finansal ve işlem güvenliği verileriniz KVKK m.5/2 kapsamında sözleşmenin kurulması ve ifası, hukuki yükümlülük ve meşru menfaat sebeplerine dayanarak işlenir. Sağlık verileriniz KVKK m.6 kapsamında; tıbbi teşhis, tedavi ve bakım hizmetlerinin sır saklama yükümlülüğü altındaki kişilerce yürütülmesi amacıyla ve bu uygulamanın kullanımı için vereceğiniz **açık rızanıza** dayanarak işlenir.

## Aktarım
Verileriniz yalnızca tedavinizi yürüten ve sizin onayladığınız doktorlarla paylaşılır. Üçüncü kişilere, yasal zorunluluklar (ör. yetkili kamu kurumlarının talepleri) dışında aktarılmaz. Veriler veri sorumlusunun kendi sunucusunda saklanır; yurt dışına aktarılmaz. Hava durumu için konumunuz yalnızca cihazınızda kullanılır, sunucuya gönderilmez.

## Toplama yöntemi
Verileriniz bu uygulamaya sizin ve doktorunuzun girdiği bilgilerle elektronik ortamda toplanır.

## Saklama süresi
Verileriniz işleme amacının gerektirdiği süre ve sağlık mevzuatında öngörülen saklama süreleri boyunca saklanır; süre sonunda silinir, yok edilir veya anonim hale getirilir.

## Haklarınız (KVKK m.11)
Kişisel verilerinizin işlenip işlenmediğini öğrenme, bilgi talep etme, işlenme amacını öğrenme, aktarıldığı kişileri bilme, eksik veya yanlış işlenmişse düzeltilmesini, KVKK m.7 çerçevesinde silinmesini isteme, itiraz etme ve zarara uğramanız halinde zararın giderilmesini talep etme haklarına sahipsiniz. Uygulamadaki **Profil → Gizlilik** bölümünden verilerinizi indirebilir, kayıtlarınıza kimin eriştiğini görebilir, açık rızanızı geri alabilir ve silme talebinde bulunabilirsiniz. Diğer başvurularınızı veri sorumlusuna yukarıdaki iletişim bilgileriyle iletebilirsiniz.`;

const CONSENT_TR = `# Açık Rıza Metni

Aydınlatma Metni'ni okudum ve anladım. {{controller}} tarafından, Orthena uygulaması aracılığıyla; randevularımın, tedavi planlarımın, doktor notlarımın ve uygulamaya girdiğim sağlık bilgilerimin (kan grubu, alerjiler, kronik hastalıklar, ilaçlar) ve profil fotoğrafımın, Aydınlatma Metni'nde belirtilen amaçlarla işlenmesine ve tedavimi yürüten doktorlarla paylaşılmasına **açık rıza veriyorum**.

Bu uygulamanın kullanımı isteğe bağlıdır: rıza vermemem tedavimi etkilemez, randevularımı klinik aracılığıyla almaya devam edebilirim. Rızamı dilediğim zaman **Profil → Gizlilik** bölümünden geri alabilirim; geri alma, önceki işlemlerin hukuka uygunluğunu etkilemez.`;

const NOTICE_EN = `# Privacy Notice (KVKK)

**Data controller:** {{controller}}
{{controllerContact}}

Under Turkish Personal Data Protection Law No. 6698 ("KVKK"), we inform you about the personal data processed through the Orthena app.

## Data processed
- **Identity:** name, surname, date of birth, gender, T.C. ID number (optional)
- **Contact:** phone, e-mail, address (optional), emergency contact (optional)
- **Health data (special category):** appointments, plans, providers' notes, blood type, allergies, chronic conditions, medications
- **Financial:** payment plans and payment records
- **Image:** profile photo (optional)
- **Security:** username, sign-in records, records of access to and changes of your data, IP address

## Purposes
Scheduling and reminding appointments; carrying out examination, diagnosis, plan and care; following plan and payment plans; communicating with you; information security and legal obligations.

## Legal grounds
Identity, contact, financial and security data are processed under KVKK art. 5/2 (performance of a contract, legal obligation, legitimate interest). Health data is processed under KVKK art. 6 for medical diagnosis, plan and care by persons bound by confidentiality, and based on your **explicit consent** to use this app.

## Transfers
Your data is shared only with the providers treating you whom you have approved. It is not transferred to third parties except where required by law. It is stored on the data controller's own server and is not transferred abroad. Your location is used only on your device for the weather and is not sent to the server.

## How it is collected
Electronically, through the information you and your provider enter in this app.

## Retention
For as long as the purpose requires and the retention periods set by health legislation; afterwards it is deleted, destroyed or anonymised.

## Your rights (KVKK art. 11)
You may learn whether your data is processed, request information, learn the purpose and the recipients, have incomplete or wrong data corrected, request deletion under art. 7, object, and claim compensation. In the app, **Profile → Privacy** lets you download your data, see who accessed your records, withdraw your consent and request deletion. Send other requests to the data controller using the contact details above.`;

const CONSENT_EN = `# Explicit Consent

I have read and understood the Privacy Notice. I give my **explicit consent** to {{controller}} processing, through the Orthena app, my appointments, plans, providers' notes, the health information I enter (blood type, allergies, chronic conditions, medications) and my profile photo for the purposes in the Privacy Notice, and sharing them with the providers treating me.

Using this app is optional: not consenting does not affect my plan, and I can keep booking appointments through the venue. I can withdraw my consent at any time in **Profile → Privacy**; withdrawal does not affect processing done before it.`;

const DEFAULTS = { notice_tr: NOTICE_TR, notice_en: NOTICE_EN, consent_tr: CONSENT_TR, consent_en: CONSENT_EN };

function fill(text, controller) {
  const c = controller || {};
  const name = c.name?.trim() || 'Klinik / Venue';
  const contact = [c.address, c.phone, c.email, c.kep ? `KEP: ${c.kep}` : ''].filter((x) => x && String(x).trim()).join(' · ');
  return text.replace(/\{\{controller\}\}/g, name).replace(/\{\{controllerContact\}\}/g, contact);
}

module.exports = { DEFAULT_REVISION, DEFAULTS, fill };
