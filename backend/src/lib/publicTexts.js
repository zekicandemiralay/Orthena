// The texts of the public pages (/privacy /terms /support /delete-account) as the
// server renders them. "public" and "consent" are COPIES of the same keys in
// frontend/src/i18n/{tr,en}.json (the in-app pages use those); a frontend test
// (publicTexts.test.js) fails when they drift apart. "page" exists only here.
// The privacy notice and terms themselves come from lib/privacyTexts.js / the
// admin's own texts, not from here.

module.exports = {
  "tr": {
    "public": {
      "privacy": "Gizlilik",
      "terms": "Hizmet veren koşulları",
      "support": "Destek",
      "deleteAccount": "Hesap silme",
      "supportIntro": "Orthena, hizmet verenlerin müşterileriyle randevularını, notlarını, planlarını ve ödemelerini düzenlediği bir uygulamadır. Sık sorulanlar:",
      "faqForgot": "Şifremi unuttum",
      "faqForgotText": "Giriş ekranında \"Şifremi unuttum\"a dokunun ve hesabınızın e-posta adresini girin; size bir kod gönderilir. Hesabınızı bir hizmet veren oluşturduysa ve e-posta eklemediyseniz ondan yeni bir giriş kodu isteyin.",
      "faqJoin": "Bir hizmet verene nasıl bağlanırım?",
      "faqJoinText": "Hizmet vereninizin QR kodunu Orthena uygulamasında tarayın ya da paylaştığı bağlantıyı açın.",
      "faqDelete": "Hesabımı nasıl silerim?",
      "faqDeleteText": "Uygulamada Profil (Orthena Pro'da Ayarlar) → Gizlilik ve hesap → Hesabımı sil.",
      "contact": "İletişim",
      "contactInApp": "Uygulamadaki gizlilik bildiriminde yer alan iletişim bilgilerini kullanın.",
      "deleteIntro": "Orthena veya Orthena Pro hesabınızı uygulamanın içinden, istediğiniz zaman silebilirsiniz:",
      "deleteStep1": "Uygulamayı açın ve giriş yapın.",
      "deleteStep2": "Profil'e (Orthena Pro'da Ayarlar'a) gidin → Gizlilik ve hesap → Hesabımı sil.",
      "deleteStep3": "Şifrenizle onaylayın.",
      "deleteWhat": "Neler silinir?",
      "deleteWhatClient": "Müşteri hesabı: profiliniz, giriş bilgileriniz ve randevulara yazdığınız notlar hemen silinir.",
      "deleteWhatPro": "Hizmet veren hesabı: konumlarınız, randevularınız, notlarınız, planlarınız ve ödeme kayıtlarınız hemen silinir.",
      "deleteKept": "Bir hizmet verenin sizinle ilgili tuttuğu kayıtlar (randevular, ödemeler) o hizmet verenin işinin kaydıdır ve onun tarafından saklanır. Güvenlik kayıtları (kim ne zaman giriş yaptı) en fazla iki yıl tutulur; şifreli yedekler 30 gün içinde yenilenir.",
      "deleteNoApp": "Uygulamaya giremiyor musunuz?",
      "deleteNoAppText": "Hesabınızın e-posta adresinden bize yazın; hesabınızı sileriz:"
    },
    "consent": {
      "noticeTitle": "Gizlilik Bildirimi (Aydınlatma Metni)",
      "termsTitle": "Hizmet Veren Koşulları"
    },
    "page": {
      "openApp": "Uygulamayı aç",
      "otherLang": "English",
      "desc": {
        "privacy": "Orthena gizlilik bildirimi (KVKK aydınlatma metni).",
        "terms": "Orthena hizmet veren koşulları.",
        "support": "Orthena yardım ve iletişim.",
        "delete-account": "Orthena veya Orthena Pro hesabınızı nasıl silersiniz."
      }
    }
  },
  "en": {
    "public": {
      "privacy": "Privacy",
      "terms": "Provider terms",
      "support": "Support",
      "deleteAccount": "Delete your account",
      "supportIntro": "Orthena is an app in which providers organise appointments, notes, plans and payments with their clients. Frequently asked:",
      "faqForgot": "I forgot my password",
      "faqForgotText": "Tap \"Forgot password?\" on the sign-in screen and enter your account's email address: we send you a code. If a provider created your account and you never added an email, ask them for a new sign-in code.",
      "faqJoin": "How do I connect to a provider?",
      "faqJoinText": "Scan your provider's QR code in the Orthena app, or open the link they shared.",
      "faqDelete": "How do I delete my account?",
      "faqDeleteText": "In the app: Profile (Settings in Orthena Pro) → Privacy and account → Delete my account.",
      "contact": "Contact",
      "contactInApp": "Use the contact details in the privacy notice in the app.",
      "deleteIntro": "You can delete your Orthena or Orthena Pro account from inside the app at any time:",
      "deleteStep1": "Open the app and sign in.",
      "deleteStep2": "Go to Profile (Settings in Orthena Pro) → Privacy and account → Delete my account.",
      "deleteStep3": "Confirm with your password.",
      "deleteWhat": "What is deleted?",
      "deleteWhatClient": "Client account: your profile, your sign-in and the notes you wrote on appointments are deleted at once.",
      "deleteWhatPro": "Provider account: your locations, appointments, notes, plans and payment records are deleted at once.",
      "deleteKept": "Records a provider keeps about you (appointments, payments) are that provider's business records and are kept by them. Security records (who signed in when) are kept for at most two years; encrypted backups are replaced within 30 days.",
      "deleteNoApp": "Can't open the app?",
      "deleteNoAppText": "Write to us from your account's email address and we'll delete it:"
    },
    "consent": {
      "noticeTitle": "Privacy Notice",
      "termsTitle": "Provider Terms"
    },
    "page": {
      "openApp": "Open the app",
      "otherLang": "Türkçe",
      "desc": {
        "privacy": "Orthena privacy notice.",
        "terms": "Orthena provider terms.",
        "support": "Orthena help and contact.",
        "delete-account": "How to delete your Orthena or Orthena Pro account."
      }
    }
  }
};
