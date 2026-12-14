import test from 'node:test';
import assert from 'node:assert/strict';
import { SMBDriveConfig } from '../types/sync';
import {
  changeCredentialVaultPin,
  countUnencryptedDrivePasswords,
  decryptDrivePassword,
  decryptDrivePasswordsMap,
  decryptDriveWithSealedMasterKey,
  encryptDrivePassword,
  encryptDrivesWithMasterKey,
  initializeCredentialVault,
  sanitizeVaultMetaForBackup,
  stripPlaintextPasswordsForStorage,
  unlockCredentialVaultWithPin,
  validateVaultPin,
} from './credentialVault';

const SAMPLE_DRIVES: SMBDriveConfig[] = [
  {
    id: 'smb-1',
    name: 'Home Synology NAS',
    host: '192.168.1.150',
    share: 'FamilyShare',
    folderPath: '/PhoneSync',
    port: 445,
    domain: 'WORKGROUP',
    username: 'nas_admin',
    password: 'SuperSecretSmbPassword#42',
    isGuest: false,
    smbDialect: 'SMB 3.1.1',
    connected: true,
    latencyMs: 12,
    totalSpaceBytes: 4e12,
    freeSpaceBytes: 2e12,
  },
  {
    id: 'smb-guest',
    name: 'Public Drop',
    host: 'nas.local',
    share: 'PublicDrop',
    folderPath: '/Drop',
    port: 445,
    domain: 'WORKGROUP',
    username: 'guest',
    isGuest: true,
    smbDialect: 'SMB 3.0',
    connected: false,
    latencyMs: 25,
    totalSpaceBytes: 2e12,
    freeSpaceBytes: 1e12,
  },
];

test('validateVaultPin enforces strictly 6 to 10 numeric digits', () => {
  assert.ok(validateVaultPin(''));
  assert.ok(validateVaultPin('12345')); // 5 digits too short
  assert.ok(validateVaultPin('12345678901')); // 11 digits too long
  assert.ok(validateVaultPin('12345a')); // non-digit rejected
  assert.ok(validateVaultPin('12-34-56')); // punctuation rejected

  assert.equal(validateVaultPin('482910'), null);
  assert.equal(validateVaultPin('000000'), null);
  assert.equal(validateVaultPin('73910428'), null);
  assert.equal(validateVaultPin('1234567890'), null);
});

test('initializeCredentialVault enforces 6-10 digit PIN and unlocks only with matching PIN', async () => {
  await assert.rejects(() => initializeCredentialVault('12345'), /6 to 10 numeric digits/i);
  await assert.rejects(() => initializeCredentialVault('12345678901'), /6 to 10 numeric digits/i);
  await assert.rejects(() => initializeCredentialVault('abc123'), /6 to 10 numeric digits/i);

  const { meta, masterKeyBytes } = await initializeCredentialVault('482910', 5);
  assert.equal(meta.authMethod, 'pin');
  assert.equal(meta.passwordSlot.kdf, 'PBKDF2-SHA256');
  assert.equal(meta.passwordSlot.iterations, 250_000);
  assert.equal(masterKeyBytes.length, 32);

  const unlocked = await unlockCredentialVaultWithPin(meta, '482910');
  assert.deepEqual(unlocked, masterKeyBytes);

  await assert.rejects(
    () => unlockCredentialVaultWithPin(meta, '999999'),
    /Incorrect Vault PIN/i
  );
});

test('encryptDrivePassword + decryptDrivePassword protect SMB credentials with AAD drive binding', async () => {
  const { masterKeyBytes } = await initializeCredentialVault('482910');
  const envelope = await encryptDrivePassword('SmbPass!77', masterKeyBytes, 'smb-1');

  assert.equal(envelope.alg, 'AES-256-GCM');
  assert.ok(!JSON.stringify(envelope).includes('SmbPass!77'));

  const decrypted = await decryptDrivePassword(envelope, masterKeyBytes, 'smb-1');
  assert.equal(decrypted, 'SmbPass!77');

  // Cannot replay ciphertext onto another drive ID (AAD binding)
  await assert.rejects(() => decryptDrivePassword(envelope, masterKeyBytes, 'smb-other'));
});

test('encryptDrivesWithMasterKey + stripPlaintextPasswordsForStorage keep zero plaintext in storage', async () => {
  assert.equal(countUnencryptedDrivePasswords(SAMPLE_DRIVES), 1);

  const { masterKeyBytes } = await initializeCredentialVault('482910');
  const encryptedDrives = await encryptDrivesWithMasterKey(SAMPLE_DRIVES, masterKeyBytes);

  assert.equal(countUnencryptedDrivePasswords(encryptedDrives), 0);
  assert.equal(encryptedDrives[0].hasPassword, true);
  assert.equal(encryptedDrives[0].password, undefined);
  assert.ok(encryptedDrives[0].encryptedPassword?.ciphertext);
  assert.equal(encryptedDrives[1].hasPassword, false);
  assert.equal(encryptedDrives[1].encryptedPassword, undefined);

  const storageSafe = stripPlaintextPasswordsForStorage(encryptedDrives, true);
  const serialized = JSON.stringify(storageSafe);
  assert.ok(!serialized.includes('SuperSecretSmbPassword#42'));

  const decryptedMap = await decryptDrivePasswordsMap(storageSafe, masterKeyBytes);
  assert.equal(decryptedMap['smb-1'], 'SuperSecretSmbPassword#42');
});

test('changeCredentialVaultPin enforces 6-10 digits and re-wraps master key cleanly', async () => {
  const { meta, masterKeyBytes } = await initializeCredentialVault('482910');
  const encryptedDrives = await encryptDrivesWithMasterKey(SAMPLE_DRIVES, masterKeyBytes);

  await assert.rejects(
    () => changeCredentialVaultPin(meta, '000000', '73910428'),
    /Incorrect Vault PIN/i
  );

  await assert.rejects(
    () => changeCredentialVaultPin(meta, '482910', '12345'),
    /6 to 10 numeric digits/i
  );

  const updatedMeta = await changeCredentialVaultPin(meta, '482910', '73910428');

  await assert.rejects(
    () => unlockCredentialVaultWithPin(updatedMeta, '482910'),
    /Incorrect Vault PIN/i
  );

  const newKey = await unlockCredentialVaultWithPin(updatedMeta, '73910428');
  const map = await decryptDrivePasswordsMap(encryptedDrives, newKey);
  assert.equal(map['smb-1'], 'SuperSecretSmbPassword#42');
});

test('sanitizeVaultMetaForBackup strips legacy biometric fields and keystoreBackgroundSync flag', async () => {
  const { meta } = await initializeCredentialVault('482910');
  const legacyMeta = {
    ...meta,
    biometricSlot: { enabled: true },
    keystoreBackgroundSync: true,
  } as any;

  const sanitized = sanitizeVaultMetaForBackup(legacyMeta);
  assert.ok(sanitized);
  assert.equal((sanitized as any).biometricSlot, undefined);
  assert.equal((sanitized as any).keystoreBackgroundSync, undefined);
  assert.equal(sanitized?.passwordSlot.wrappedKey, meta.passwordSlot.wrappedKey);
});

test('decryptDriveWithSealedMasterKey unseals password only when enabled, verifies vault, and zeroes key buffer', async () => {
  const { meta, masterKeyBytes } = await initializeCredentialVault('482910');
  const encryptedDrives = await encryptDrivesWithMasterKey(SAMPLE_DRIVES, masterKeyBytes);
  const protectedDrive = encryptedDrives[0];
  const guestDrive = encryptedDrives[1];

  const metaWithKeystore = { ...meta, keystoreBackgroundSync: true };

  // Guest drives should not touch Keystore
  let guestCalled = false;
  const guestRes = await decryptDriveWithSealedMasterKey(guestDrive, metaWithKeystore, () => {
    guestCalled = true;
    return { success: true, masterKeyBytes: new Uint8Array(masterKeyBytes) };
  });
  assert.equal(guestRes.ok, true);
  assert.equal(guestRes.password, null);
  assert.equal(guestRes.usedKeystore, false);
  assert.equal(guestCalled, false);

  // Disabled keystoreBackgroundSync must refuse cleanly
  let disabledCalled = false;
  const disabledRes = await decryptDriveWithSealedMasterKey(
    protectedDrive,
    { ...meta, keystoreBackgroundSync: false },
    () => {
      disabledCalled = true;
      return { success: true, masterKeyBytes: new Uint8Array(masterKeyBytes) };
    }
  );
  assert.equal(disabledRes.ok, false);
  assert.equal(disabledCalled, false);

  // Valid sealed master key decrypts drive password and zeroes returned buffer
  const sealedCopy = new Uint8Array(masterKeyBytes);
  const validRes = await decryptDriveWithSealedMasterKey(protectedDrive, metaWithKeystore, () => ({
    success: true,
    masterKeyBytes: sealedCopy,
  }));
  assert.equal(validRes.ok, true);
  assert.equal(validRes.password, 'SuperSecretSmbPassword#42');
  assert.equal(validRes.usedKeystore, true);
  assert.ok(sealedCopy.every((b) => b === 0), 'unsealed master key bytes must be wiped immediately');

  // Wrong/tampered unsealed key fails verification and still zeroes buffer
  const wrongKey = new Uint8Array(32).fill(0xab);
  const wrongRes = await decryptDriveWithSealedMasterKey(protectedDrive, metaWithKeystore, () => ({
    success: true,
    masterKeyBytes: wrongKey,
  }));
  assert.equal(wrongRes.ok, false);
  assert.ok(wrongKey.every((b) => b === 0), 'failed unsealed master key buffer must also be wiped');

  // Keystore bridge failure propagates friendly error
  const bridgeErrRes = await decryptDriveWithSealedMasterKey(protectedDrive, metaWithKeystore, () => ({
    success: false,
    error: 'Keystore invalidated',
  }));
  assert.equal(bridgeErrRes.ok, false);
  assert.match(bridgeErrRes.error || '', /Keystore invalidated/i);
});

