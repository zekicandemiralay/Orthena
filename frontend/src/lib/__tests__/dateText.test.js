import { describe, it, expect } from 'vitest';
import { isoToText, textToIso, typingDate, textToTime, typingTime, isValidIsoDate } from '../dateText';

describe('dates as dd.mm.yyyy', () => {
  it('shows ISO dates day first', () => {
    expect(isoToText('2026-11-28')).toBe('28.11.2026');
    expect(isoToText('')).toBe('');
    expect(isoToText('2026-02-30')).toBe('');
  });
  it('reads typed dates day first, never month first', () => {
    expect(textToIso('28.11.2026')).toBe('2026-11-28');
    expect(textToIso('5.3.2027')).toBe('2027-03-05');
    expect(textToIso('28/11/2026')).toBe('2026-11-28');
    expect(textToIso('28112026')).toBe('2026-11-28');
    expect(textToIso('2026-11-28')).toBe('2026-11-28');
    expect(textToIso('11.28.2026')).toBeNull(); // month 28 doesn't exist
    expect(textToIso('29.02.2027')).toBeNull();
    expect(textToIso('29.02.2028')).toBe('2028-02-29');
  });
  it('adds the dots while typing and lets them be deleted', () => {
    expect(typingDate('2')).toBe('2');
    expect(typingDate('28')).toBe('28.');
    expect(typingDate('28.1')).toBe('28.1');
    expect(typingDate('28.11')).toBe('28.11.');
    expect(typingDate('28.11.2026')).toBe('28.11.2026');
    expect(typingDate('281120261')).toBe('28.11.2026');
    expect(typingDate('28', '28.')).toBe('28'); // backspace over the dot
    expect(typingDate('1990-05-17')).toBe('17.05.1990'); // pasted / autofilled ISO
  });
  it('validates real calendar dates', () => {
    expect(isValidIsoDate('2026-12-31')).toBe(true);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
  });
});

describe('times as 24-hour hh:mm', () => {
  it('reads times', () => {
    expect(textToTime('10:30')).toBe('10:30');
    expect(textToTime('9:05')).toBe('09:05');
    expect(textToTime('0905')).toBe('09:05');
    expect(textToTime('14.15')).toBe('14:15');
    expect(textToTime('24:00')).toBeNull();
    expect(textToTime('10:60')).toBeNull();
  });
  it('adds the colon while typing', () => {
    expect(typingTime('10')).toBe('10:');
    expect(typingTime('1030')).toBe('10:30');
    expect(typingTime('9:0')).toBe('9:0');
    expect(typingTime('10', '10:')).toBe('10');
  });
});
