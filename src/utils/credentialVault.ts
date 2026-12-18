import {
  CredentialVaultMetadata,
  EncryptedSecretEnvelope,
  SMBDriveConfig,
} from '../types/sync';

export const VAULT_KDF_ITERATIONS = 250_000;
export const MIN_VAULT_PIN_LENGTH = 6;
export const MAX_VAULT_PIN_LENGTH = 10;
const VAULT_PIN_REGEX = /^\d{6,10}$/;

const VAULT_PW_WRAP_AAD = 'SMB_VAULT_PW_SLOT_V1';
const VAULT_KEYCHECK_AAD = 'SMB_VAULT_KEYCHECK_V1';
const VAULT_KEYCHECK_PLAINTEXT = 'SMB_SYNCPRO_VAULT_VERIFIED_V1';

export function validateVaultPin(pin: string): string | null {
  if (!pin || !VAULT_PIN_REGEX.test(pin)) {
    return `Vault PIN must be ${MIN_VAULT_PIN_LENGTH} to ${MAX_VAULT_PIN_LENGTH} numeric digits (0-9).`;
  }
  return null;
}

function getSubtleCrypto(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('Web Crypto API (AES-256-GCM / PBKDF2) is unavailable in this environment.');
  }
  return c.subtle;
}

function getRandomBytes(length: number): Uint8Array {
  const arr = new Uint8Array(length);
  globalThis.crypto.getRandomValues(arr);
  return arr;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveKeyFromPin(
  pin: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const pinBytes = new TextEncoder().encode(pin);
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(pinBytes),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

async function importRawAesKey(rawBytes: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  if (rawBytes.length !== 32) {
    throw new Error('Invalid vault master key length.');
  }
  const subtle = getSubtleCrypto();
  return subtle.importKey(
    'raw',
    toArrayBuffer(rawBytes),
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

async function aesGcmEncrypt(
  key: CryptoKey,
  plaintextBytes: Uint8Array,
  aadText: string
): Promise<{ iv: string; ciphertext: string }> {
  const subtle = getSubtleCrypto();
  const iv = getRandomBytes(12);
  const aad = new TextEncoder().encode(aadText);
  const encrypted = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
    },
    key,
    toArrayBuffer(plaintextBytes)
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

async function aesGcmDecrypt(
  key: CryptoKey,
  ivBase64: string,
  ciphertextBase64: string,
  aadText: string
): Promise<Uint8Array> {
  const subtle = getSubtleCrypto();
  const iv = base64ToBytes(ivBase64);
  const ciphertext = base64ToBytes(ciphertextBase64);
  if (iv.length !== 12 || ciphertext.length < 16) {
    throw new Error('Malformed encrypted payload.');
  }
  const aad = new TextEncoder().encode(aadText);
  const decrypted = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
    },
    key,
    toArrayBuffer(ciphertext)
  );
  return new Uint8Array(decrypted);
}

export async function verifyMasterKeyAgainstVault(
  meta: CredentialVaultMetadata,
  masterKeyBytes: Uint8Array
): Promise<boolean> {
  try {
    const key = await importRawAesKey(masterKeyBytes, ['decrypt']);
    const plain = await aesGcmDecrypt(
      key,
      meta.keyCheck.iv,
      meta.keyCheck.ciphertext,
      VAULT_KEYCHECK_AAD
    );
    return new TextDecoder().decode(plain) === VAULT_KEYCHECK_PLAINTEXT;
  } catch {
    return false;
  }
}

export async function initializeCredentialVault(
  pin: string,
  autoLockMinutes: number = 5
): Promise<{ meta: CredentialVaultMetadata; masterKeyBytes: Uint8Array }> {
  const pinErr = validateVaultPin(pin);
  if (pinErr) {
    throw new Error(pinErr);
  }

  const now = Date.now();
  const masterKeyBytes = getRandomBytes(32);
  const salt = getRandomBytes(16);
  const pinKey = await deriveKeyFromPin(pin, salt, VAULT_KDF_ITERATIONS, ['encrypt']);
  const wrapped = await aesGcmEncrypt(pinKey, masterKeyBytes, VAULT_PW_WRAP_AAD);

  const masterCryptoKey = await importRawAesKey(masterKeyBytes, ['encrypt']);
  const keyCheckEnc = await aesGcmEncrypt(
    masterCryptoKey,
    new TextEncoder().encode(VAULT_KEYCHECK_PLAINTEXT),
    VAULT_KEYCHECK_AAD
  );

  const meta: CredentialVaultMetadata = {
    version: 1,
    authMethod: 'pin',
    createdAt: now,
    updatedAt: now,
    autoLockMinutes,
    passwordSlot: {
      kdf: 'PBKDF2-SHA256',
      iterations: VAULT_KDF_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: wrapped.iv,
      wrappedKey: wrapped.ciphertext,
    },
    keyCheck: {
      v: 1,
      alg: 'AES-256-GCM',
      iv: keyCheckEnc.iv,
      ciphertext: keyCheckEnc.ciphertext,
    },
  };

  return { meta, masterKeyBytes };
}

export async function unlockCredentialVaultWithPin(
  meta: CredentialVaultMetadata,
  pin: string
): Promise<Uint8Array> {
  if (!pin) {
    throw new Error('Enter your 6-10 digit Vault PIN to unlock.');
  }

  const salt = base64ToBytes(meta.passwordSlot.salt);
  const pinKey = await deriveKeyFromPin(
    pin,
    salt,
    meta.passwordSlot.iterations || VAULT_KDF_ITERATIONS,
    ['decrypt']
  );

  let masterKeyBytes: Uint8Array;
  try {
    masterKeyBytes = await aesGcmDecrypt(
      pinKey,
      meta.passwordSlot.iv,
      meta.passwordSlot.wrappedKey,
      VAULT_PW_WRAP_AAD
    );
  } catch {
    throw new Error('Incorrect Vault PIN.');
  }

  const valid = await verifyMasterKeyAgainstVault(meta, masterKeyBytes);
  if (!valid) {
    throw new Error('Incorrect Vault PIN or corrupted vault metadata.');
  }
  return masterKeyBytes;
}

export async function changeCredentialVaultPin(
  meta: CredentialVaultMetadata,
  currentPin: string,
  newPin: string
): Promise<CredentialVaultMetadata> {
  const pinErr = validateVaultPin(newPin);
  if (pinErr) {
    throw new Error(pinErr);
  }

  const masterKeyBytes = await unlockCredentialVaultWithPin(meta, currentPin);
  const salt = getRandomBytes(16);
  const newPinKey = await deriveKeyFromPin(newPin, salt, VAULT_KDF_ITERATIONS, ['encrypt']);
  const wrapped = await aesGcmEncrypt(newPinKey, masterKeyBytes, VAULT_PW_WRAP_AAD);

  return {
    ...meta,
    authMethod: 'pin',
    updatedAt: Date.now(),
    passwordSlot: {
      kdf: 'PBKDF2-SHA256',
      iterations: VAULT_KDF_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: wrapped.iv,
      wrappedKey: wrapped.ciphertext,
    },
  };
}

export async function encryptDrivePassword(
  plaintext: string,
  masterKeyBytes: Uint8Array,
  driveId: string
): Promise<EncryptedSecretEnvelope> {
  const key = await importRawAesKey(masterKeyBytes, ['encrypt']);
  const encrypted = await aesGcmEncrypt(
    key,
    new TextEncoder().encode(plaintext),
    `SMB_DRIVE_CRED:${driveId}`
  );
  return {
    v: 1,
    alg: 'AES-256-GCM',
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
  };
}

export async function decryptDrivePassword(
  envelope: EncryptedSecretEnvelope,
  masterKeyBytes: Uint8Array,
  driveId: string
): Promise<string> {
  if (!envelope || envelope.alg !== 'AES-256-GCM' || envelope.v !== 1) {
    throw new Error('Unsupported encrypted credential format.');
  }
  const key = await importRawAesKey(masterKeyBytes, ['decrypt']);
  const plainBytes = await aesGcmDecrypt(
    key,
    envelope.iv,
    envelope.ciphertext,
    `SMB_DRIVE_CRED:${driveId}`
  );
  return new TextDecoder().decode(plainBytes);
}

/**
 * Strips plaintext SMB passwords before writing drives to localStorage or persistent files
 * whenever vault encryption is active or the drive already carries an encryptedPassword envelope.
 */
export function stripPlaintextPasswordsForStorage(
  drives: SMBDriveConfig[],
  vaultActive: boolean
): SMBDriveConfig[] {
  return drives.map(drive => {
    const hasEncrypted = Boolean(drive.encryptedPassword);
    const hasPw = Boolean(drive.hasPassword || hasEncrypted || (drive.password && drive.password.length > 0));
    if (vaultActive || hasEncrypted) {
      const { password: _omitted, ...rest } = drive;
      return {
        ...rest,
        hasPassword: drive.isGuest ? false : hasPw,
      };
    }
    return {
      ...drive,
      hasPassword: drive.isGuest ? false : hasPw,
    };
  });
}

export function countUnencryptedDrivePasswords(drives: SMBDriveConfig[]): number {
  return drives.filter(
    d => !d.isGuest && !d.encryptedPassword && Boolean(d.password && d.password.length > 0)
  ).length;
}

export async function encryptDrivesWithMasterKey(
  drives: SMBDriveConfig[],
  masterKeyBytes: Uint8Array,
  plaintextOverrides?: Record<string, string>
): Promise<SMBDriveConfig[]> {
  const updated: SMBDriveConfig[] = [];
  for (const drive of drives) {
    if (drive.isGuest) {
      const { password: _omitted, encryptedPassword: _enc, ...rest } = drive;
      updated.push({ ...rest, hasPassword: false });
      continue;
    }

    const candidatePlain =
      plaintextOverrides && drive.id in plaintextOverrides
        ? plaintextOverrides[drive.id]
        : drive.password;

    if (typeof candidatePlain === 'string' && candidatePlain.length > 0) {
      const encryptedPassword = await encryptDrivePassword(candidatePlain, masterKeyBytes, drive.id);
      const { password: _omitted, ...rest } = drive;
      updated.push({
        ...rest,
        hasPassword: true,
        encryptedPassword,
      });
    } else if (
      typeof candidatePlain === 'string' &&
      candidatePlain.length === 0 &&
      plaintextOverrides &&
      drive.id in plaintextOverrides
    ) {
      const { password: _omitted, encryptedPassword: _enc, ...rest } = drive;
      updated.push({
        ...rest,
        hasPassword: false,
      });
    } else {
      const { password: _omitted, ...rest } = drive;
      updated.push({
        ...rest,
        hasPassword: Boolean(rest.encryptedPassword || rest.hasPassword),
      });
    }
  }
  return updated;
}

export async function decryptDrivePasswordsMap(
  drives: SMBDriveConfig[],
  masterKeyBytes: Uint8Array
): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const drive of drives) {
    if (drive.isGuest) continue;
    if (drive.encryptedPassword) {
      try {
        map[drive.id] = await decryptDrivePassword(drive.encryptedPassword, masterKeyBytes, drive.id);
      } catch {
        // Leave unreadable if tampered
      }
    } else if (drive.password) {
      map[drive.id] = drive.password;
    }
  }
  return map;
}

export function sanitizeVaultMetaForBackup(
  meta: CredentialVaultMetadata | null
): CredentialVaultMetadata | undefined {
  if (!meta) return undefined;
  const cleaned = {
    ...(meta as CredentialVaultMetadata & { biometricSlot?: unknown }),
  };
  delete cleaned.biometricSlot;
  delete cleaned.keystoreBackgroundSync;
  return cleaned;
}

export function sanitizeVaultMetaForLocalDevice(
  meta: CredentialVaultMetadata | null
): CredentialVaultMetadata | undefined {
  if (!meta) return undefined;
  const cleaned = {
    ...(meta as CredentialVaultMetadata & { biometricSlot?: unknown }),
  };
  delete cleaned.biometricSlot;
  return cleaned;
}

export interface AndroidKeystoreStatus {
  available: boolean;
  supported: boolean;
  enrolled: boolean;
  hardwareBacked: boolean;
  sealedAt?: number;
}

function getKeystoreBridge(): any {
  return typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
}

export function getAndroidKeystoreStatus(): AndroidKeystoreStatus {
  const bridge = getKeystoreBridge();
  if (
    !bridge ||
    !bridge.isNativeAndroid?.() ||
    typeof bridge.getAndroidKeystoreStatus !== 'function'
  ) {
    return {
      available: false,
      supported: false,
      enrolled: false,
      hardwareBacked: false,
    };
  }

  try {
    const parsed = JSON.parse(bridge.getAndroidKeystoreStatus() || '{}');
    return {
      available: true,
      supported: Boolean(parsed.supported),
      enrolled: Boolean(parsed.enrolled),
      hardwareBacked: Boolean(parsed.hardwareBacked),
      sealedAt: typeof parsed.sealedAt === 'number' && parsed.sealedAt > 0 ? parsed.sealedAt : undefined,
    };
  } catch {
    return {
      available: true,
      supported: false,
      enrolled: false,
      hardwareBacked: false,
    };
  }
}

export function sealMasterKeyWithAndroidKeystore(masterKeyBytes: Uint8Array): {
  success: boolean;
  hardwareBacked?: boolean;
  sealedAt?: number;
  error?: string;
} {
  if (!masterKeyBytes || masterKeyBytes.length !== 32) {
    return { success: false, error: 'Invalid vault master key length.' };
  }
  const bridge = getKeystoreBridge();
  if (!bridge || typeof bridge.keystoreSealMasterKey !== 'function') {
    return {
      success: false,
      error: 'Android Keystore hardware encryption is only available inside the installed Android APK.',
    };
  }

  try {
    const b64 = bytesToBase64(masterKeyBytes);
    const parsed = JSON.parse(bridge.keystoreSealMasterKey(b64) || '{}');
    return {
      success: Boolean(parsed.success),
      hardwareBacked: Boolean(parsed.hardwareBacked),
      sealedAt: typeof parsed.sealedAt === 'number' ? parsed.sealedAt : undefined,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed sealing vault key into Android Keystore.',
    };
  }
}

export function unsealMasterKeyWithAndroidKeystore(): {
  success: boolean;
  masterKeyBytes?: Uint8Array;
  hardwareBacked?: boolean;
  error?: string;
} {
  const bridge = getKeystoreBridge();
  if (!bridge || typeof bridge.keystoreUnsealMasterKey !== 'function') {
    return {
      success: false,
      error: 'Android Keystore bridge is unavailable.',
    };
  }

  try {
    const parsed = JSON.parse(bridge.keystoreUnsealMasterKey() || '{}');
    if (!parsed.success || typeof parsed.masterKeyBase64 !== 'string') {
      return {
        success: false,
        error: parsed.error || 'Could not unseal vault master key from Android Keystore.',
      };
    }
    const raw = base64ToBytes(parsed.masterKeyBase64);
    if (raw.length !== 32) {
      raw.fill(0);
      return {
        success: false,
        error: 'Unsealed Android Keystore key has invalid length.',
      };
    }
    return {
      success: true,
      masterKeyBytes: raw,
      hardwareBacked: Boolean(parsed.hardwareBacked),
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed unsealing vault key from Android Keystore.',
    };
  }
}

export function clearAndroidKeystoreKey(): { success: boolean; error?: string } {
  const bridge = getKeystoreBridge();
  if (!bridge || typeof bridge.keystoreClearMasterKey !== 'function') {
    return { success: true };
  }
  try {
    const parsed = JSON.parse(bridge.keystoreClearMasterKey() || '{}');
    return {
      success: Boolean(parsed.success),
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed clearing Android Keystore key.',
    };
  }
}

/**
 * Unseals the vault master key strictly inside volatile memory for a single unattended
 * background/scheduled SMB sync run while keeping the UI Vault PIN-locked, then zeroes the buffer.
 */
export async function decryptDriveWithSealedMasterKey(
  drive: SMBDriveConfig,
  vaultMeta: CredentialVaultMetadata | null,
  unsealMasterKey: () => {
    success: boolean;
    masterKeyBytes?: Uint8Array;
    error?: string;
  }
): Promise<
  | { ok: true; password: string | null; usedKeystore: boolean }
  | { ok: false; error: string }
> {
  if (drive.isGuest) {
    return { ok: true, password: null, usedKeystore: false };
  }

  if (!drive.encryptedPassword && !drive.hasPassword) {
    return { ok: true, password: drive.password ?? null, usedKeystore: false };
  }

  if (!vaultMeta?.keystoreBackgroundSync) {
    return {
      ok: false,
      error:
        'Credential Vault is locked. Enable Android Keystore unattended sync or enter your 6-10 digit Vault PIN before connecting or syncing.',
    };
  }

  if (!drive.encryptedPassword) {
    return {
      ok: false,
      error: 'SMB drive password ciphertext is missing. Re-save the drive while Vault is unlocked.',
    };
  }

  const unsealed = unsealMasterKey();
  if (!unsealed.success || !unsealed.masterKeyBytes) {
    return {
      ok: false,
      error:
        unsealed.error ||
        'Android Keystore sealed key is unavailable. Unlock once with your 6-10 digit Vault PIN and re-enable Android Keystore sync.',
    };
  }

  try {
    const valid = await verifyMasterKeyAgainstVault(vaultMeta, unsealed.masterKeyBytes);
    if (!valid) {
      return {
        ok: false,
        error:
          'Android Keystore sealed key does not match the current Vault metadata. Re-enable Android Keystore sync after unlocking with your PIN.',
      };
    }
    const password = await decryptDrivePassword(
      drive.encryptedPassword,
      unsealed.masterKeyBytes,
      drive.id
    );
    return { ok: true, password, usedKeystore: true };
  } catch {
    return {
      ok: false,
      error: 'Failed decrypting SMB drive password using Android Keystore sealed key.',
    };
  } finally {
    unsealed.masterKeyBytes.fill(0);
  }
}

