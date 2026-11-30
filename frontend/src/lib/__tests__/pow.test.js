// The app's sign-up puzzle solver agrees with the server's check.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { sha256, solveChallenge } from '../pow';

const require = createRequire(import.meta.url);
const nodeCrypto = require('node:crypto');

describe('sign-up puzzle', () => {
  it('hashes exactly like SHA-256', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    for (const s of ['', 'salt:12345', 'ğüşıöç', 'x'.repeat(200)]) {
      expect(sha256(s)).toBe(nodeCrypto.createHash('sha256').update(s).digest('hex'));
    }
  });

  it('a solved challenge passes the server’s check, once', async () => {
    process.env.POW_BITS = '10';
    const pow = require('../../../../backend/src/lib/pow');
    const { challenge } = pow.issue();
    const nonce = await solveChallenge(challenge);
    expect(pow.verify(challenge, nonce)).toBe(true);
    expect(pow.verify(challenge, nonce)).toBe(false); // used up
    delete process.env.POW_BITS;
  });
});
