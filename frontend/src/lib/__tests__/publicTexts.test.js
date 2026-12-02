// The server renders /support and /delete-account as plain HTML from its own copy
// of the texts (backend/src/lib/publicTexts.js). That copy must say exactly what
// the in-app pages say (i18n/{tr,en}.json): change a text in one place and this
// fails until the other follows. Regenerate the backend file from the JSON.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import en from '../../i18n/en.json';
import tr from '../../i18n/tr.json';

const require = createRequire(import.meta.url);
const TEXTS = require(path.resolve(__dirname, '../../../../backend/src/lib/publicTexts.js'));

describe.each([
  ['tr', tr],
  ['en', en],
])('server-rendered public texts (%s)', (lang, locale) => {
  it('public.* is identical to the app translation', () => {
    expect(TEXTS[lang].public).toEqual(locale.public);
  });
  it('the notice and terms titles are identical to the app translation', () => {
    expect(TEXTS[lang].consent).toEqual({ noticeTitle: locale.consent.noticeTitle, termsTitle: locale.consent.termsTitle });
  });
});
