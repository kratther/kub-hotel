import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';

export const nodeCrypto = {
  bytes: (n) => randomBytes(n),
  sha256: (s) => createHash('sha256').update(s).digest('hex'),
  hashPassword(pw) {
    const salt = randomBytes(16);
    return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 32).toString('hex')}`;
  },
  verifyPassword(pw, stored) {
    const [, salt, hash] = stored.split('$');
    return timingSafeEqual(scryptSync(pw, Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
  },
};
