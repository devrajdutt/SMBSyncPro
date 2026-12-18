import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPersistentSnapshot,
  parsePersistentSnapshot,
  reconcileBackgroundRunSnapshot,
  shouldHydrateFromPersistentSnapshot,
} from './persistentStore';
import {
  encryptDrivesWithMasterKey,
  initializeCredentialVault,
  sanitizeVaultMetaForBackup,
} from './credentialVault';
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

test('buildPersistentSnapshot preserves keystoreBackgroundSync locally while sanitizeVaultMetaForBackup strips it', async () => {
  const { meta } = await initializeCredentialVault('482910');
  const metaWithKeystore = { ...meta, keystoreBackgroundSync: true };

  const localSnapshot = buildPersistentSnapshot({
    smbDrives: [],
    activeDriveId: '',
    vaultMeta: metaWithKeystore,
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

  assert.equal(localSnapshot.vaultMeta?.keystoreBackgroundSync, true);
  assert.equal(localSnapshot.lastWriter, 'ui');

  const portableMeta = sanitizeVaultMetaForBackup(metaWithKeystore);
  assert.equal(portableMeta?.keystoreBackgroundSync, undefined);
});

test('reconcileBackgroundRunSnapshot merges newer headless native runs without clobbering UI config', () => {
  const currentJob: SyncJob = {
    ...SAMPLE_JOB,
    name: 'User Renamed Job',
    lastRunTime: 1000,
    lastRunSummary: 'Old UI run',
    nextRunTime: 2000,
  };

  const bgJob: SyncJob = {
    ...SAMPLE_JOB,
    name: 'Nightly 2AM Backup',
    lastRunTime: 5000,
    lastRunStatus: 'success',
    lastRunSummary: 'Uploaded 4 verified file(s)',
    nextRunTime: 90000,
  };

  const nativeSnapshot = buildPersistentSnapshot({
    smbDrives: [],
    activeDriveId: '',
    vaultMeta: null,
    jobs: [bgJob],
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
    allLogs: [
      {
        id: 'bg_log_1',
        sessionId: 'bg_sess_1',
        timestamp: 5000,
        fileId: 'file_1',
        fileName: 'IMG_001.jpg',
        filePath: '/DCIM/Camera/IMG_001.jpg',
        fileSize: 1024,
        action: 'transferred',
        sourceChecksum: 'abc',
        destinationChecksum: 'abc',
        checksumVerified: true,
        retries: 0,
        durationMs: 120,
        status: 'success',
        jobName: 'Nightly 2AM Backup',
      },
    ],
    sessionHistory: [
      {
        id: 'bg_sess_1',
        startTime: 4800,
        endTime: 5000,
        mode: 'incremental',
        category: 'photos',
        status: 'completed',
        totalFiles: 1,
        transferredFiles: 1,
        verifiedFiles: 1,
        failedFiles: 0,
        deletedFiles: 0,
        totalBytes: 1024,
        transferredBytes: 1024,
        speedBytesPerSec: 1024,
        logs: [],
        smbHost: '100.88.42.19',
        smbShare: 'MobileBackups',
        intermittentErrorCount: 0,
        jobName: 'Nightly 2AM Backup',
      },
    ],
    localShaReceipts: {
      'path::/dcim/camera/img_001.jpg': {
        checksum: 'a'.repeat(64),
        size: 1024,
        modifiedAt: 4500,
        updatedAt: 5000,
      },
    },
  });
  nativeSnapshot.lastWriter = 'native_bg';
  nativeSnapshot.lastNativeBackgroundRunAt = 5000;

  const result = reconcileBackgroundRunSnapshot(
    {
      jobs: [currentJob],
      allLogs: [],
      sessionHistory: [],
      localShaReceipts: {},
    },
    nativeSnapshot,
    0
  );

  assert.equal(result.hasNewBackgroundData, true);
  assert.equal(result.bgMarkerTs, 5000);
  // Preserves user-edited job name while merging newer native run stats
  assert.equal(result.mergedJobs[0].name, 'User Renamed Job');
  assert.equal(result.mergedJobs[0].lastRunTime, 5000);
  assert.equal(result.mergedJobs[0].lastRunStatus, 'success');
  assert.equal(result.mergedJobs[0].nextRunTime, 90000);
  assert.equal(result.mergedLogs.length, 1);
  assert.equal(result.mergedSessions.length, 1);
  assert.ok(result.mergedShaReceipts['path::/dcim/camera/img_001.jpg']);

  // Calling again with updated bgMarkerTs does not re-apply
  const secondPass = reconcileBackgroundRunSnapshot(
    {
      jobs: result.mergedJobs,
      allLogs: result.mergedLogs,
      sessionHistory: result.mergedSessions,
      localShaReceipts: result.mergedShaReceipts,
    },
    nativeSnapshot,
    result.bgMarkerTs
  );
  assert.equal(secondPass.hasNewBackgroundData, false);
});

