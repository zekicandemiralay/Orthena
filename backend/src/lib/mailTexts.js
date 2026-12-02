// The two emails Orthena sends, in Turkish (default) and English.
//
// No name in them: anyone can sign up with someone else's address, and whatever
// they typed as a name (a link, a threat) would arrive from our own address.

const T = {
  tr: {
    verify: {
      subject: 'Orthena doğrulama kodunuz: {code}',
      text: 'Merhaba,\n\nE-posta adresinizi doğrulamak için bu kodu uygulamaya girin:\n\n    {code}\n\nKod {minutes} dakika geçerlidir.\n\nBu hesabı siz açmadıysanız bu e-postayı yok sayabilirsiniz.\n\nOrthena',
    },
    reset: {
      subject: 'Orthena şifre sıfırlama kodunuz: {code}',
      text: 'Merhaba,\n\nŞifrenizi sıfırlamak için bu kodu uygulamaya girin:\n\n    {code}\n\nKod {minutes} dakika geçerlidir. Şifre sıfırlamayı siz istemediyseniz bu e-postayı yok sayın; şifreniz değişmez.\n\nOrthena',
    },
  },
  en: {
    verify: {
      subject: 'Your Orthena verification code: {code}',
      text: 'Hello,\n\nEnter this code in the app to confirm your email address:\n\n    {code}\n\nThe code is valid for {minutes} minutes.\n\nIf you didn\'t create this account, you can ignore this email.\n\nOrthena',
    },
    reset: {
      subject: 'Your Orthena password reset code: {code}',
      text: 'Hello,\n\nEnter this code in the app to reset your password:\n\n    {code}\n\nThe code is valid for {minutes} minutes. If you didn\'t ask for a reset, ignore this email; your password stays the same.\n\nOrthena',
    },
  },
};

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k])));

/** { subject, text } for one email. */
function mailText(kind, lang, vars) {
  const t = (T[lang] || T.tr)[kind];
  return { subject: fill(t.subject, vars), text: fill(t.text, vars) };
}

module.exports = { mailText };
