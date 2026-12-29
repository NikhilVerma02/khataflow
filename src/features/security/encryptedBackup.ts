/**
 * Password-encrypted backup files (.kfbak) using browser-native Web Crypto API.
 * - PBKDF2-SHA256 (100,000 iterations) with random 16-byte salt
 * - AES-256-GCM authenticated encryption with random 12-byte IV
 * - Tampering with a single byte or using the wrong password fails cleanly.
 * Zero external libraries, $0 cost, runs 100% offline.
 */

export interface EncryptedBackupEnvelope {
  format: 'khataflow-encrypted';
  version: 1;
  salt: string;
  iv: string;
  ciphertext: string;
  createdAt: string;
}

const PBKDF2_ITERATIONS = 100_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBackupJson(
  plainJson: string,
  password: string,
): Promise<string> {
  if (!password || password.length < 6) {
    throw new Error('Use a backup password of at least 6 characters.');
  }
  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  crypto.getRandomValues(salt);

  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  crypto.getRandomValues(iv);

  const key = await deriveAesKey(password, salt);
  const plaintext = new TextEncoder().encode(plainJson);
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext),
  );

  const envelope: EncryptedBackupEnvelope = {
    format: 'khataflow-encrypted',
    version: 1,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(encrypted),
    createdAt: new Date().toISOString(),
  };
  return JSON.stringify(envelope, null, 2);
}

export async function decryptBackupJson(
  envelopeText: string,
  password: string,
): Promise<string> {
  let parsed: Partial<EncryptedBackupEnvelope>;
  try {
    parsed = JSON.parse(envelopeText) as Partial<EncryptedBackupEnvelope>;
  } catch {
    throw new Error('Invalid encrypted backup file.');
  }
  if (
    parsed.format !== 'khataflow-encrypted' ||
    parsed.version !== 1 ||
    !parsed.salt ||
    !parsed.iv ||
    !parsed.ciphertext
  ) {
    throw new Error('Not a valid KhataFlow encrypted (.kfbak) backup.');
  }
  const salt = base64ToBytes(parsed.salt);
  const iv = base64ToBytes(parsed.iv);
  const ciphertext = base64ToBytes(parsed.ciphertext);

  const key = await deriveAesKey(password, salt);
  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext,
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    throw new Error('Wrong password or backup file was tampered with.');
  }
}

export function isEncryptedBackupContent(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as { format?: string };
    return parsed?.format === 'khataflow-encrypted';
  } catch {
    return false;
  }
}
