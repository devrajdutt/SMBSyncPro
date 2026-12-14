import assert from 'node:assert/strict';
import test from 'node:test';
import { FileItem } from '../types/sync';
import { deduplicateLocalFileItems } from './catalogPersistence';
import { buildPhoneIndexReport, buildSessionFolderBreakdown } from './indexingReport';
import { mergeLocalWithNativeDeviceFiles, NativeDeviceFileEntry } from './smbNative';
import { planSyncOperations } from './syncEngine';

test('deduplicates cross-source MediaStore content:// and raw filesystem entries at same canonical path', () => {
  const fsDuplicate: NativeDeviceFileEntry = {
    id: 'fs_1',
    name: 'clip.mp4',
    path: '/Download/clip.mp4',
    size: 500_000_000,
    modifiedAt: 1700000000000,
    category: 'photos',
    mimeType: 'video/mp4',
    nativeUri: '/storage/emulated/0/Download/clip.mp4',
  };

  const mediaStoreEntry: NativeDeviceFileEntry = {
    id: 'ms_1',
    name: 'clip.mp4',
    path: '/Download/clip.mp4',
    size: 500_000_000,
    modifiedAt: 1700000000000,
    category: 'photos',
    mimeType: 'video/mp4',
    nativeUri: 'content://media/external/video/media/42',
  };

  const merged = mergeLocalWithNativeDeviceFiles([], [fsDuplicate, mediaStoreEntry]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].nativeUri, 'content://media/external/video/media/42');

  const staleCombined: FileItem[] = [
    {
      id: 'legacy_fs',
      name: 'photo.jpg',
      path: '/DCIM/Camera/photo.jpg',
      size: 4_000_000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'a'.repeat(64),
      nativeUri: '/storage/emulated/0/DCIM/Camera/photo.jpg',
    },
    {
      id: 'new_ms',
      name: 'photo.jpg',
      path: '/dcim/camera/photo.jpg',
      size: 4_000_000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'native_pending_new_ms',
      nativeUri: 'content://media/external/images/media/99',
    },
  ];

  const deduped = deduplicateLocalFileItems(staleCombined);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].nativeUri, 'content://media/external/images/media/99');
  assert.equal(deduped[0].checksum, 'a'.repeat(64));
});

test('planSyncOperations excludes /Download and Messaging media unless explicitly enabled', () => {
  const localFiles: FileItem[] = [
    {
      id: 'cam_1',
      name: 'IMG_001.jpg',
      path: '/DCIM/Camera/IMG_001.jpg',
      size: 3_000_000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: '1'.repeat(64),
    },
    {
      id: 'dl_vid',
      name: 'movie_download.mp4',
      path: '/Download/movie_download.mp4',
      size: 1_500_000_000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'video/mp4',
      checksum: '2'.repeat(64),
    },
    {
      id: 'dl_zip',
      name: 'archive.zip',
      path: '/Download/archive.zip',
      size: 800_000_000,
      modifiedAt: 1700000000000,
      category: 'documents',
      mimeType: 'application/zip',
      checksum: '3'.repeat(64),
    },
    {
      id: 'wa_vid',
      name: 'VID-WA0001.mp4',
      path: '/Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Video/VID-WA0001.mp4',
      size: 900_000_000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'video/mp4',
      checksum: '4'.repeat(64),
    },
  ];

  const photosDefaultOps = planSyncOperations(localFiles, [], 'incremental', {
    category: 'photos',
    includeMessagingMedia: false,
    includeDownloadMediaInPhotos: false,
    includeDownloadsInFullSync: false,
  });
  assert.deepEqual(
    photosDefaultOps.map(o => o.file.id),
    ['cam_1']
  );

  const allDefaultOps = planSyncOperations(localFiles, [], 'incremental', {
    category: 'all',
    includeMessagingMedia: false,
    includeDownloadMediaInPhotos: false,
    includeDownloadsInFullSync: false,
  });
  assert.deepEqual(
    allDefaultOps.map(o => o.file.id),
    ['cam_1']
  );

  const optedInOps = planSyncOperations(localFiles, [], 'incremental', {
    category: 'all',
    includeMessagingMedia: true,
    includeDownloadMediaInPhotos: true,
    includeDownloadsInFullSync: true,
  });
  assert.equal(optedInOps.length, 4);
});

test('buildPhoneIndexReport and buildSessionFolderBreakdown report backed-up vs pending bytes accurately', () => {
  const localFiles: FileItem[] = [
    {
      id: 'cam_synced',
      name: 'PXL_1.jpg',
      path: '/DCIM/Camera/PXL_1.jpg',
      size: 4_000_000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'a'.repeat(64),
    },
    {
      id: 'cam_pending',
      name: 'PXL_2.mp4',
      path: '/DCIM/Camera/PXL_2.mp4',
      size: 120_000_000,
      modifiedAt: 1700000005000,
      category: 'photos',
      mimeType: 'video/mp4',
      checksum: 'b'.repeat(64),
    },
    {
      id: 'dl_big',
      name: 'ubuntu.iso',
      path: '/Download/ubuntu.iso',
      size: 2_000_000_000,
      modifiedAt: 1700000006000,
      category: 'documents',
      mimeType: 'application/octet-stream',
      checksum: 'c'.repeat(64),
    },
  ];

  const remoteFiles: FileItem[] = [
    {
      id: 'rem_1',
      name: 'PXL_1.jpg',
      path: '/DCIM/Camera/PXL_1.jpg',
      size: 4_000_000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'a'.repeat(64),
      smbVerifiedAt: 1700000001000,
    },
  ];

  const report = buildPhoneIndexReport(localFiles, remoteFiles, {
    includeMessagingMedia: false,
    includeDownloadMediaInPhotos: false,
    includeDownloadsInFullSync: false,
  });

  assert.equal(report.backedUpCount, 1);
  assert.equal(report.backedUpBytes, 4_000_000);
  assert.equal(report.pendingCount, 2);
  assert.equal(report.profileEstimates.photos.pendingFiles, 1);
  assert.equal(report.profileEstimates.photos.pendingBytes, 120_000_000);
  assert.equal(report.profileEstimates.fullSync.pendingFiles, 1);
  assert.equal(report.profileEstimates.fullSync.pendingBytes, 120_000_000);
  assert.equal(report.largestPendingFiles[0].id, 'dl_big');
  assert.equal(report.largestPendingFiles[0].includedInFullSync, false);

  const ops = planSyncOperations(localFiles, remoteFiles, 'incremental', {
    category: 'photos',
    includeMessagingMedia: false,
    includeDownloadMediaInPhotos: false,
    includeDownloadsInFullSync: false,
  });
  const outcomes = new Map<string, 'uploaded' | 'skipped' | 'failed'>([
    ['op_cam_synced', 'skipped'],
    ['op_cam_pending', 'uploaded'],
  ]);
  const breakdown = buildSessionFolderBreakdown(ops, outcomes);
  assert.equal(breakdown.length, 1);
  assert.equal(breakdown[0].folderGroup, 'camera');
  assert.equal(breakdown[0].uploadedCount, 1);
  assert.equal(breakdown[0].uploadedBytes, 120_000_000);
  assert.equal(breakdown[0].skippedCount, 1);
  assert.equal(breakdown[0].skippedBytes, 4_000_000);
});
