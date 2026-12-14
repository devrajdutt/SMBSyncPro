import assert from 'node:assert/strict';
import test from 'node:test';
import { FileItem, SyncSettings } from '../types/sync';
import {
  applySha256ReceiptsToLocalFiles,
  extractLocalShaReceipts,
  mergeLocalCatalogRecords,
  mergeRemoteCatalogRecords,
  sanitizeFileItemsForLocalStorage,
  sanitizeFileItemsForPersistence,
} from './catalogPersistence';
import { buildPersistentSnapshot, parsePersistentSnapshot } from './persistentStore';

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

const makeLocalFile = (overrides: Partial<FileItem>): FileItem => ({
  id: 'native_img_1',
  nativeUri: 'content://media/external/images/media/1',
  name: 'PXL_20261208.jpg',
  path: '/DCIM/Camera/PXL_20261208.jpg',
  size: 4_500_000,
  modifiedAt: 1_700_000_000_000,
  category: 'photos',
  mimeType: 'image/jpeg',
  checksum: 'a'.repeat(64),
  ...overrides,
});

test('extractLocalShaReceipts & applySha256ReceiptsToLocalFiles restore verified hashes across fresh MediaStore rescans', () => {
  const verifiedSha = 'f'.repeat(64);
  const syncedFile = makeLocalFile({ checksum: verifiedSha });
  const receipts = extractLocalShaReceipts([syncedFile]);

  const freshlyScannedPending = makeLocalFile({
    checksum: 'native_pending_native_img_1_4500000_1700000000000',
  });
  const modifiedDifferentSize = makeLocalFile({
    id: 'native_img_2',
    nativeUri: 'content://media/external/images/media/2',
    path: '/DCIM/Camera/Edited.jpg',
    size: 4_800_000,
    checksum: 'native_pending_2',
  });

  const hydrated = applySha256ReceiptsToLocalFiles(
    [freshlyScannedPending, modifiedDifferentSize],
    receipts
  );
  assert.equal(hydrated.hydratedCount, 1);
  assert.equal(hydrated.files[0].checksum, verifiedSha);
  assert.equal(hydrated.files[1].checksum, 'native_pending_2');
});

test('mergeRemoteCatalogRecords upgrades size placeholders using persisted verified SMB records', () => {
  const verifiedRemote: FileItem = {
    id: 'rf_1',
    name: 'Video_2.5GB.mp4',
    path: '/DCIM/Camera/Video_2.5GB.mp4',
    size: 2_500_000_000,
    modifiedAt: 1_700_000_000_000,
    category: 'photos',
    mimeType: 'video/mp4',
    checksum: 'e'.repeat(64),
    smbDriveId: 'drv_1',
    smbFullPath: 'PhoneSync/DCIM/Camera/Video_2.5GB.mp4',
    smbVerifiedAt: 1_700_000_100_000,
  };

  const scannedPlaceholderRemote: FileItem = {
    ...verifiedRemote,
    id: 'smb_scanned_1',
    checksum: 'size-2500000000-1700000000000',
  };

  const merged = mergeRemoteCatalogRecords([scannedPlaceholderRemote], [verifiedRemote]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].checksum, 'e'.repeat(64));
});

test('sanitizeFileItemsForPersistence strips volatile blob URLs while keeping verified metadata', () => {
  const cleaned = sanitizeFileItemsForPersistence([
    makeLocalFile({ thumbnailUrl: 'blob:http://localhost/abc-123' }),
  ]);
  assert.equal(cleaned[0].thumbnailUrl, undefined);
  assert.equal(cleaned[0].checksum, 'a'.repeat(64));
});

test('buildPersistentSnapshot compacts session logs while preserving remoteFiles and SHA receipts', () => {
  const verifiedSha = 'c'.repeat(64);
  const receipts = extractLocalShaReceipts([makeLocalFile({ checksum: verifiedSha })]);
  const remoteFile: FileItem = {
    id: 'rf_persist_1',
    name: 'PXL_20261208.jpg',
    path: '/DCIM/Camera/PXL_20261208.jpg',
    size: 4_500_000,
    modifiedAt: 1_700_000_000_000,
    category: 'photos',
    mimeType: 'image/jpeg',
    checksum: verifiedSha,
    smbDriveId: 'drv_1',
    smbFullPath: 'PhoneSync/DCIM/Camera/PXL_20261208.jpg',
    smbVerifiedAt: 1_700_000_005_000,
  };

  const snapshot = buildPersistentSnapshot({
    smbDrives: [],
    activeDriveId: '',
    vaultMeta: null,
    jobs: [],
    settings: DEFAULT_SETTINGS,
    deviceStorage: {
      totalBytes: 128e9,
      freeBytes: 30e9,
      usedBytes: 98e9,
      isRealDevice: true,
      source: 'android_native',
    },
    backgroundDaemonActive: true,
    isDemoMode: false,
    allLogs: [],
    sessionHistory: [
      {
        id: 'sess_1',
        startTime: 1000,
        endTime: 2000,
        mode: 'incremental',
        category: 'all',
        status: 'completed',
        totalFiles: 1,
        transferredFiles: 1,
        verifiedFiles: 1,
        failedFiles: 0,
        deletedFiles: 0,
        totalBytes: 4_500_000,
        transferredBytes: 4_500_000,
        speedBytesPerSec: 10_000_000,
        logs: [
          {
            id: 'log_1',
            sessionId: 'sess_1',
            timestamp: 1500,
            fileId: 'native_img_1',
            fileName: 'PXL_20261208.jpg',
            filePath: '/DCIM/Camera/PXL_20261208.jpg',
            fileSize: 4_500_000,
            action: 'transferred',
            sourceChecksum: verifiedSha,
            destinationChecksum: verifiedSha,
            checksumVerified: true,
            retries: 0,
            durationMs: 250,
            status: 'success',
          },
        ],
        smbHost: '100.64.0.1',
        smbShare: 'Backups',
        intermittentErrorCount: 0,
        currentFileChecksumStatus: 'idle',
      },
    ],
    remoteFiles: [remoteFile],
    localShaReceipts: receipts,
  });

  assert.equal(snapshot.sessionHistory[0].logs.length, 0);
  const roundTripped = parsePersistentSnapshot(JSON.stringify(snapshot));
  assert.ok(roundTripped);
  assert.equal(roundTripped?.remoteFiles?.length, 1);
  assert.equal(roundTripped?.remoteFiles?.[0].checksum, verifiedSha);
  assert.ok(roundTripped?.localShaReceipts?.['uri::content://media/external/images/media/1']);
});

test('sanitizeFileItemsForLocalStorage caps synchronous localStorage mirror to keep WebView responsive', () => {
  const many = Array.from({ length: 600 }, (_, i) =>
    makeLocalFile({
      id: `native_img_${i}`,
      nativeUri: `content://media/external/images/media/${i}`,
      path: `/DCIM/Camera/IMG_${i}.jpg`,
      thumbnailUrl: i % 2 === 0 ? `blob:http://localhost/${i}` : undefined,
    })
  );
  const capped = sanitizeFileItemsForLocalStorage(many);
  assert.equal(capped.length, 250);
  assert.equal(capped[0].thumbnailUrl, undefined);
});

test('mergeLocalCatalogRecords merges full IndexedDB catalog with startup preview without duplicates', () => {
  const verifiedSha = 'd'.repeat(64);
  const currentPreview = [
    makeLocalFile({
      id: 'native_img_1',
      checksum: 'native_pending_1',
    }),
  ];
  const persistedCatalog = [
    makeLocalFile({
      id: 'native_img_1',
      checksum: verifiedSha,
    }),
    makeLocalFile({
      id: 'native_img_2',
      nativeUri: 'content://media/external/images/media/2',
      name: 'IMG_2.jpg',
      path: '/DCIM/Camera/IMG_2.jpg',
      checksum: verifiedSha,
    }),
  ];

  const merged = mergeLocalCatalogRecords(currentPreview, persistedCatalog);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].checksum, verifiedSha);
  assert.equal(merged[1].id, 'native_img_2');
});

