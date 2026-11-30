import { describe, it, expect } from 'vitest';
import { ageFrom, providerName, initials, isValidTckn, clientName, suggestUsername, USERNAME_RE } from '../people';
import { parseActivationQr } from '../../components/Qr';
import { conflicts, canClientCancel } from '../appt';
import { layoutDay } from '../layout';
import { compareVersions, downloadUrl } from '../updates';

describe('app updates', () => {
  it('compares versions numerically', () => {
    expect(compareVersions('1.0.10', '1.0.9')).toBe(1);
    expect(compareVersions('v1.2.0', '1.2.0')).toBe(0);
    expect(compareVersions('1.9.9', '2.0.0')).toBe(-1);
  });
  it('picks the APK for Android and the release page elsewhere', () => {
    const release = {
      html_url: 'https://github.com/x/y/releases/tag/v1.0.1',
      assets: [
        { name: 'Orthena-Android.apk', browser_download_url: 'https://dl/apk' },
        { name: 'Orthena_1.0.1_x64-setup.exe', browser_download_url: 'https://dl/exe' },
      ],
    };
    expect(downloadUrl(release, 'android')).toBe('https://dl/apk');
    expect(downloadUrl(release, 'web')).toBe(release.html_url);
  });
});

describe('T.C. Kimlik No', () => {
  it('accepts valid numbers', () => {
    expect(isValidTckn('10000000146')).toBe(true);
    expect(isValidTckn('12345678950')).toBe(true);
  });
  it('rejects typos, wrong length and a leading zero', () => {
    expect(isValidTckn('10000000147')).toBe(false);
    expect(isValidTckn('1000000014')).toBe(false);
    expect(isValidTckn('01234567890')).toBe(false);
    expect(isValidTckn('1234567895a')).toBe(false);
  });
});

describe('names and usernames', () => {
  it('suggests an ASCII username from a Turkish name', () => {
    expect(suggestUsername('Ayşe Nur', 'Yılmaz')).toBe('aysenur.yilmaz');
    expect(suggestUsername('İsmail', 'Güçlü')).toBe('ismail.guclu');
    expect(USERNAME_RE.test(suggestUsername('Çağrı', 'Öztürk'))).toBe(true);
  });
  it('formats names and initials', () => {
    expect(providerName({ title: 'Dr.', first_name: 'Ayşe', last_name: 'Kaya' })).toBe('Dr. Ayşe Kaya');
    expect(providerName({ title: 'Dr.' }, 'dr.x')).toBe('dr.x');
    expect(clientName(null, 'ali.veli')).toBe('ali.veli');
    expect(initials('Dr. Ayşe Kaya')).toBe('AK');
    expect(initials('ismail')).toBe('İ');
  });
  it('computes age', () => {
    expect(ageFrom('1990-05-17', new Date('2026-11-28'))).toBe(36);
    expect(ageFrom('', new Date())).toBeNull();
  });
});

describe('activation QR', () => {
  it('reads username and code from our link', () => {
    expect(parseActivationQr('https://quarcnet0.tail84500c.ts.net:4011/activate?u=ali.veli&c=482913')).toEqual({ username: 'ali.veli', code: '482913' });
  });
  it('ignores other QR codes', () => {
    expect(parseActivationQr('https://example.com/?u=a&c=123456')).toBeNull();
    expect(parseActivationQr('hello')).toBeNull();
    expect(parseActivationQr('https://x/activate?u=a&c=12')).toBeNull();
  });
});

describe('appointments', () => {
  const a = (id, s, e, status = 'scheduled') => ({ id, start: `2026-12-01T${s}:00.000Z`, end: `2026-12-01T${e}:00.000Z`, status });
  it('finds overlaps, ignoring cancelled ones and itself', () => {
    const list = [a('1', '09:00', '09:30'), a('2', '09:30', '10:00'), a('3', '09:15', '09:45', 'cancelled')];
    expect(conflicts(list, { id: 'x', start: '2026-12-01T09:20:00.000Z', end: '2026-12-01T09:40:00.000Z' }).map((c) => c.id)).toEqual(['1', '2']);
    expect(conflicts(list, { id: '1', start: '2026-12-01T09:00:00.000Z', end: '2026-12-01T09:30:00.000Z' })).toEqual([]);
  });
  it('a client can cancel only before the start', () => {
    expect(canClientCancel({ status: 'scheduled', start: '2026-12-01T09:00:00Z' }, Date.parse('2026-12-01T08:59:00Z'))).toBe(true);
    expect(canClientCancel({ status: 'scheduled', start: '2026-12-01T09:00:00Z' }, Date.parse('2026-12-01T09:01:00Z'))).toBe(false);
    expect(canClientCancel({ status: 'cancelled', start: '2026-12-01T09:00:00Z' }, 0)).toBe(false);
  });
  it('lays overlapping appointments side by side', () => {
    const day = new Date(2026, 11, 1);
    const at = (h, m) => new Date(2026, 11, 1, h, m).toISOString();
    const boxes = layoutDay(
      [
        { id: 'a', start: at(9, 0), end: at(10, 0) },
        { id: 'b', start: at(9, 30), end: at(10, 30) },
        { id: 'c', start: at(11, 0), end: at(11, 10) },
      ],
      day
    );
    const by = Object.fromEntries(boxes.map((b) => [b.a.id, b]));
    expect([by.a.col, by.a.cols, by.b.col, by.b.cols]).toEqual([0, 2, 1, 2]);
    expect(by.c.cols).toBe(1);
    expect(by.c.height).toBe(20); // short ones keep a tappable minimum
  });
});
