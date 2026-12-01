import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const PREFIX = 'enc:v1:';

let ephemeralFallbackKey: Buffer | null = null;

function resolveEncryptionKey(explicitKey?: string): Buffer {
  const source = explicitKey ?? process.env.ENCRYPTION_KEY;
  if (source && source.trim().length > 0) {
    return crypto.createHash('sha256').update(source.trim(), 'utf8').digest();
  }
  if (!ephemeralFallbackKey) {
    ephemeralFallbackKey = crypto.randomBytes(32);
  }
  return ephemeralFallbackKey;
}

export function encryptSecret(plaintext: string, explicitKey?: string): string {
  if (!plaintext) return '';
  const key = resolveEncryptionKey(explicitKey);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(stored: string | null | undefined, explicitKey?: string): string {
  if (!stored) return '';
  if (!stored.startsWith(PREFIX)) {
    return stored;
  }
  const payload = stored.slice(PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) {
    return '';
  }
  const [ivHex, tagHex, dataHex] = parts;
  try {
    const key = resolveEncryptionKey(explicitKey);
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(dataHex, 'hex');
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(plaintext: string): string {
  if (!plaintext) return '';
  if (plaintext.length <= 8) return '****';
  return `${plaintext.slice(0, 4)}...${plaintext.slice(-4)}`;
}
