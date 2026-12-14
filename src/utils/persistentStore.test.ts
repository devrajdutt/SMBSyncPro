import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPersistentSnapshot,
  parsePersistentSnapshot,
  shouldHydrateFromPersistentSnapshot,
} from './persistentStore';
import { encryptDrivesWithMasterKey, initializeCredentialVault } from './credentialVault';
import { SMBDriveConfig, SyncJob, SyncSettings } from '../types/sync';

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

const SAMPLE_DRIVE: SMBDriveConfig = {
  id: 'drv_1',
  name: 'TrueNAS Storage',
  host: '100.88.42.19',
  share: 'MobileBackups',
  folderPath: '/Pixel9',
  port: 445,
  domain: 'WORKGROUP',
  username: 'alex',
  password: 'TopSecretDrivePassword!',
  isGuest: false,
  smbDialect: 'SMB 3.1.1',
  connected: true,
  latencyMs: 14,
  totalSpaceBytes: 4e12,
  freeSpaceBytes: 2e12,
};

const SAMPLE_JOB: SyncJob = {
  id: 'job_nightly',
  name: 'Nightly 2AM Backup',
  enabled: true,
  category: 'photos',
  mode: 'incremental',
  targetDriveId: 'drv_1',
  targetSubfolder: '/Camera',
  conflictPolicy: 'keep_newer',
  schedule: { type: 'daily', timeOfDay: '02:00' },
  wifiOnly: true,
  chargingOnly: false,
};

test('buildPersistentSnapshot strips plaintext passwords when vault is active and round-trips safely', async () => {
  const { meta, masterKeyBytes } = await initializeCredentialVault('482910');
  const encryptedDrives = await encryptDrivesWithMasterKey([SAMPLE_DRIVE], masterKeyBytes);

  const snapshot = buildPersistentSnapshot({
    smbDrives: encryptedDrives,
    activeDriveId: 'drv_1',
    vaultMeta: meta,
    jobs: [SAMPLE_JOB],
    settings: DEFAULT_SETTINGS,
    deviceStorage: {
      totalBytes: 128e9,
      freeBytes: 27e9,
      usedBytes: 101e9,
      isRealDevice: true,
      source: 'android_native',
    },
    backgroundDaemonActive: true,
    isDemoMode: false,
    allLogs: [],
    sessionHistory: [],
  });

  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes('TopSecretDrivePassword!'), false);

  const parsed = parsePersistentSnapshot(serialized);
  assert.ok(parsed);
  assert.equal(parsed?.smbDrives.length, 1);
  assert.equal(parsed?.smbDrives[0].host, '100.88.42.19');
  assert.ok(parsed?.smbDrives[0].encryptedPassword?.ciphertext);
  assert.equal(parsed?.jobs.length, 1);
  assert.equal(parsed?.vaultMeta?.authMethod, 'pin');
});

test('parsePersistentSnapshot rejects invalid or corrupt strings cleanly', () => {
  assert.equal(parsePersistentSnapshot(null), null);
  assert.equal(parsePersistentSnapshot(''), null);
  assert.equal(parsePersistentSnapshot('not valid json'), null);
  assert.equal(parsePersistentSnapshot(JSON.stringify({ schemaVersion: 99 })), null);
});

test('shouldHydrateFromPersistentSnapshot hydrates empty WebView storage after APK update without clobbering existing local state', async () => {
  const { meta, masterKeyBytes } = await initializeCredentialVault('482910');
  const encryptedDrives = await encryptDrivesWithMasterKey([SAMPLE_DRIVE], masterKeyBytes);

  const snapshot = buildPersistentSnapshot({
    smbDrives: encryptedDrives,
    activeDriveId: 'drv_1',
    vaultMeta: meta,
    jobs: [SAMPLE_JOB],
    settings: DEFAULT_SETTINGS,
    deviceStorage: {
      totalBytes: 128e9,
      freeBytes: 27e9,
      usedBytes: 101e9,
      isRealDevice: false,
      source: 'user_configured',
    },
    backgroundDaemonActive: true,
    isDemoMode: false,
    allLogs: [],
    sessionHistory: [],
  });

  // Empty local state (fresh WebView after APK reinstall/update) -> MUST hydrate
  assert.equal(shouldHydrateFromPersistentSnapshot(false, snapshot), true);
  // Existing local state already present -> do NOT overwrite
  assert.equal(shouldHydrateFromPersistentSnapshot(true, snapshot), false);
  // Empty snapshot -> do NOT hydrate
  const emptySnapshot = buildPersistentSnapshot({
    smbDrives: [],
    activeDriveId: '',
    vaultMeta: null,
    jobs: [],
    settings: DEFAULT_SETTINGS,
    deviceStorage: {
      totalBytes: 128e9,
      freeBytes: 27e9,
      usedBytes: 101e9,
      isRealDevice: false,
      source: 'user_configured',
    },
    backgroundDaemonActive: true,
    isDemoMode: false,
    allLogs: [],
    sessionHistory: [],
  });
  assert.equal(shouldHydrateFromPersistentSnapshot(false, emptySnapshot), false);
});
