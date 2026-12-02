// What a new password must not be. Length alone lets "12345678" through, which
// is among the first things anyone tries.

const COMMON = new Set(
  [
    'password', 'password1', 'password12', 'password123', 'passw0rd', 'p@ssw0rd', '12345678', '123456789', '1234567890', '123123123',
    '12341234', '11223344', '121212121', '147258369', '159753123', '987654321', 'qwerty12', 'qwerty123', 'qwertyui', 'qwertyuiop',
    '1q2w3e4r', '1q2w3e4r5t', 'q1w2e3r4', '123qwe123', 'qwe12345', 'asdfghjk', 'asdf1234', 'zxcvbnm1', 'abc12345', 'abcd1234',
    'abcdefgh', '123456ab', 'aa123456', 'a1234567', 'a12345678', 'iloveyou', 'sunshine', 'princess', 'football', 'baseball',
    'welcome1', 'monkey123', 'dragon123', 'letmein1', 'trustno1', 'superman', 'computer', 'internet', 'whatever', 'starwars',
    'admin123', 'admin1234', 'administrator', 'changeme', 'changeme1', 'orthena1', 'orthena12', 'orthena123', 'test1234', 'deneme123',
    'sifre123', 'sifre1234', 'şifre123', 'şifre1234', 'parola12', 'parola123', 'galatasaray', 'fenerbahce', 'fenerbahçe', 'besiktas1',
    'beşiktaş', 'trabzonspor', 'istanbul', 'istanbul34', 'istanbul1', 'ankara06', 'turkiye1', 'türkiye1', 'ataturk1', 'mustafa1',
  ].map((p) => p.toLowerCase())
);

const DIGITS = '01234567890123456789';
const BACKWARDS = [...DIGITS].reverse().join('');

/** { error, code } when a password may not be used, else null. */
function passwordProblem(password, { username = '', email = '' } = {}) {
  if (password.length < 8) return { error: 'Password must be at least 8 characters', code: 'short' };
  if (password.length > 200) return { error: 'Password is too long', code: 'too_long' };
  const forms = [password.toLowerCase(), password.toLocaleLowerCase('tr')];
  const own = [username, email, String(email).split('@')[0]].filter(Boolean).map((x) => String(x).toLowerCase());
  if (forms.some((p) => COMMON.has(p) || own.includes(p)) || /^(.)\1+$/.test(password) || DIGITS.includes(password) || BACKWARDS.includes(password)) {
    return { error: 'This password is too easy to guess', code: 'common_password' };
  }
  return null;
}

module.exports = { passwordProblem };
