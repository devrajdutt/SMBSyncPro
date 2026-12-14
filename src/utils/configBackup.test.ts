import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encryptAppConfig,
  decryptAppConfig,
  parseEncryptedEnvelope,
  sanitizeFilesForBackup,
  summarizeBackupPayload,
  mergeImportedConfig,
  AppConfigPayload,
  MergeableAppState,
} from './configBackup';
import { FileItem, SMBDriveConfig, SyncJob, SyncSettings } from '../types/sync';

const DEFAULT_SETTINGS: SyncSettings = {
  mode: 'incremental',
  category: 'all',
  conflictPolicy: 'keep_newer',
  checksumAlgorithm: 'SHA-256',
  autoRetryOnDisconnect: true,
  maxRetries: 3,
  retryDelaySeconds: 2,
  syncOnWifiOnly: true,
  wifiSsid: '',
  syncOnChargingOnly: false,
  backgroundSyncEnabled: true,
  backgroundIntervalMinutes: 30,
  bandwidthLimitKbps: 0,
  deleteToTrashFirst: true,
  notifyOnComplete: true,
  simulateIntermittentNetwork: false,
};

const sampleDrive: SMBDriveConfig = {
  id: 'drv_nas_1',
  name: 'TrueNAS Home',
  host: '100.64.12.8',
  share: 'Backups',
  folderPath: '/PhoneSync',
  port: 445,
  domain: 'WORKGROUP',
  username: 'devraj',
  password: 'SuperSecretSmbPassword!99',
  isGuest: false,
  smbDialect: 'SMB 3.1.1',
  connected: true,
  latencyMs: 18,
  totalSpaceBytes: 4_000_000_000_000,
  freeSpaceBytes: 2_500_000_000_000,
};

const sampleJob: SyncJob = {
  id: 'job_nightly',
  name: 'Nightly 2AM Photo Backup',
  enabled: true,
  category: 'photos',
  mode: 'incremental',
  targetDriveId: 'drv_nas_1',
  targetSubfolder: '/CameraRoll',
  conflictPolicy: 'keep_newer',
  schedule: { type: 'daily', timeOfDay: '02:00' },
  wifiOnly: true,
  chargingOnly: false,
};

const sampleLocalFile: FileItem = {
  id: 'lf_photo_1',
  name: 'IMG_20261114_101500.jpg',
  path: '/DCIM/Camera/IMG_20261114_101500.jpg',
  size: 4_200_000,
  modifiedAt: 1794670000000,
  category: 'photos',
  mimeType: 'image/jpeg',
  checksum: 'abcd1234ef567890abcd1234ef567890abcd1234ef567890abcd1234ef567890',
  thumbnailUrl: 'blob:https://localhost:3000/ephemeral-id',
  mediaMetadata: {
    width: 4032,
    height: 3024,
    cameraModel: 'Pixel 9 Pro',
    sourceOrigin: 'phone_camera',
    sourceLabel: 'Phone Camera',
  },
};

function makePayload(): AppConfigPayload {
  return {
    schemaVersion: 1,
    appVersion: '2.4.0',
    exportedAt: 1794675000000,
    includedSections: {
      includeDrives: true,
      includeJobs: true,
      includeSettings: true,
      includeMediaMetadata: true,
      includeDeviceAndLogs: true,
    },
    smbDrives: [sampleDrive],
    activeDriveId: 'drv_nas_1',
    jobs: [sampleJob],
    settings: { ...DEFAULT_SETTINGS, mode: 'mirror', backgroundIntervalMinutes: 60 },
    deviceStorage: {
      totalBytes: 256 * 1024 ** 3,
      freeBytes: 84 * 1024 ** 3,
      usedBytes: 172 * 1024 ** 3,
      isRealDevice: false,
      source: 'user_configured',
    },
    backgroundDaemonActive: true,
    isDemoMode: false,
    localFiles: sanitizeFilesForBackup([sampleLocalFile]),
    remoteFiles: [],
    allLogs: [],
    sessionHistory: [],
  };
}

test('encryptAppConfig + decryptAppConfig round-trips drives, credentials, jobs, settings, and metadata', async () => {
  const payload = makePayload();
  const envelope = await encryptAppConfig(payload, 'VaultPass#2026');
  const serialized = JSON.stringify(envelope, null, 2);

  // Ciphertext must not leak sensitive plaintext fields
  assert.equal(serialized.includes('SuperSecretSmbPassword!99'), false);
  assert.equal(serialized.includes('100.64.12.8'), false);
  assert.equal(serialized.includes('Nightly 2AM Photo Backup'), false);

  const parsedEnvelope = parseEncryptedEnvelope(serialized);
  assert.equal(parsedEnvelope.cipher, 'AES-256-GCM');
  assert.equal(parsedEnvelope.kdf, 'PBKDF2-SHA256');

  const decrypted = await decryptAppConfig(serialized, 'VaultPass#2026');
  assert.equal(decrypted.smbDrives?.length, 1);
  assert.equal(decrypted.smbDrives?.[0].password, 'SuperSecretSmbPassword!99');
  assert.equal(decrypted.smbDrives?.[0].host, '100.64.12.8');
  assert.equal(decrypted.jobs?.[0].name, 'Nightly 2AM Photo Backup');
  assert.equal(decrypted.settings?.mode, 'mirror');
  assert.equal(decrypted.localFiles?.[0].mediaMetadata?.cameraModel, 'Pixel 9 Pro');
  assert.equal(decrypted.localFiles?.[0].thumbnailUrl, undefined);

  const summary = summarizeBackupPayload(decrypted);
  assert.equal(summary.drivesCount, 1);
  assert.equal(summary.jobsCount, 1);
  assert.equal(summary.localFilesCount, 1);
  assert.equal(summary.hasSettings, true);
});

test('decryptAppConfig rejects wrong passwords and tampered ciphertext', async () => {
  const envelope = await encryptAppConfig(makePayload(), 'CorrectHorseBattery');
  const serialized = JSON.stringify(envelope);

  await assert.rejects(
    () => decryptAppConfig(serialized, 'WrongPassword'),
    /incorrect password|modified/i
  );

  const tampered = {
    ...envelope,
    ciphertext:
      (envelope.ciphertext[0] === 'A' ? 'B' : 'A') + envelope.ciphertext.slice(1),
  };
  await assert.rejects(
    () => decryptAppConfig(JSON.stringify(tampered), 'CorrectHorseBattery'),
    /incorrect password|modified/i
  );
});

test('encryptAppConfig enforces minimum password length and parseEncryptedEnvelope rejects invalid files', async () => {
  await assert.rejects(
    () => encryptAppConfig(makePayload(), '123'),
    /at least 6 characters/i
  );

  assert.throws(
    () => parseEncryptedEnvelope('not json'),
    /not valid JSON/i
  );

  assert.throws(
    () => parseEncryptedEnvelope(JSON.stringify({ format: 'other-app', version: 1 })),
    /Unsupported backup file format/i
  );
});

test('sanitizeFilesForBackup removes blob URLs while keeping bundled asset URLs intact', () => {
  const cleaned = sanitizeFilesForBackup([
    sampleLocalFile,
    { ...sampleLocalFile, id: 'lf_static', thumbnailUrl: '/assets/sample_alpine.jpg' },
  ]);

  assert.equal(cleaned[0].thumbnailUrl, undefined);
  assert.equal(cleaned[1].thumbnailUrl, '/assets/sample_alpine.jpg');
});

test('mergeImportedConfig handles replace and merge strategies cleanly without duplicates', () => {
  const existingDrive: SMBDriveConfig = {
    ...sampleDrive,
    id: 'drv_existing',
    name: 'Office NAS',
    host: '192.168.10.20',
    share: 'Docs',
  };

  const current: MergeableAppState = {
    smbDrives: [existingDrive],
    activeDriveId: 'drv_existing',
    jobs: [
      {
        ...sampleJob,
        id: 'job_existing',
        name: 'Existing Docs Job',
        targetDriveId: 'drv_existing',
      },
    ],
    settings: DEFAULT_SETTINGS,
    deviceStorage: {
      totalBytes: 128 * 1024 ** 3,
      freeBytes: 27 * 1024 ** 3,
      usedBytes: 101 * 1024 ** 3,
      isRealDevice: false,
      source: 'user_configured',
    },
    backgroundDaemonActive: true,
    isDemoMode: false,
    localFiles: [],
    remoteFiles: [],
    allLogs: [],
    sessionHistory: [],
  };

  const incoming = makePayload();

  // Merge strategy keeps both drives & both jobs without overwriting existing ones
  const merged = mergeImportedConfig(current, incoming, 'merge');
  assert.equal(merged.smbDrives.length, 2);
  assert.equal(merged.jobs.length, 2);
  assert.equal(merged.activeDriveId, 'drv_existing');
  assert.equal(merged.settings.mode, 'mirror');

  // Re-merging identical incoming drive should deduplicate by host|share|folderPath
  const mergedAgain = mergeImportedConfig(merged, incoming, 'merge');
  assert.equal(mergedAgain.smbDrives.length, 2);
  assert.equal(mergedAgain.jobs.length, 2);

  // Replace strategy substitutes incoming sections completely
  const replaced = mergeImportedConfig(current, incoming, 'replace');
  assert.equal(replaced.smbDrives.length, 1);
  assert.equal(replaced.smbDrives[0].id, 'drv_nas_1');
  assert.equal(replaced.activeDriveId, 'drv_nas_1');
  assert.equal(replaced.jobs.length, 1);
  assert.equal(replaced.jobs[0].id, 'job_nightly');
  assert.equal(replaced.localFiles.length, 1);
});
