import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reconcileMediaLibrary,
  computeMediaVaultSummary,
  filterAndSortMedia,
  formatDurationSeconds,
  formatResolution,
} from './mediaVault';
import { FileItem } from '../types/sync';

const makeFile = (overrides: Partial<FileItem>): FileItem => ({
  id: 'f1',
  name: 'IMG_001.jpg',
  path: '/DCIM/Camera/IMG_001.jpg',
  size: 4000000,
  modifiedAt: 1700000000000,
  category: 'photos',
  mimeType: 'image/jpeg',
  checksum: 'hash_001',
  ...overrides,
});

test('reconcileMediaLibrary classifies phone_only, backed_up, smb_only, and conflict accurately', () => {
  const local: FileItem[] = [
    makeFile({ id: 'l1', name: 'Both.jpg', path: '/DCIM/Camera/Both.jpg', checksum: 'same_hash', size: 1000 }),
    makeFile({ id: 'l2', name: 'PhoneOnly.jpg', path: '/DCIM/Camera/PhoneOnly.jpg', checksum: 'phone_hash', size: 2000 }),
    makeFile({ id: 'l3', name: 'Edited.jpg', path: '/DCIM/Camera/Edited.jpg', checksum: 'new_hash', size: 3000 }),
    makeFile({ id: 'l4', name: 'DeletedLocal.jpg', path: '/DCIM/Camera/DeletedLocal.jpg', isDeletedOnLocal: true }),
    makeFile({ id: 'doc1', name: 'Notes.pdf', path: '/Documents/Notes.pdf', category: 'documents', mimeType: 'application/pdf' }),
  ];

  const remote: FileItem[] = [
    makeFile({ id: 'r1', name: 'Both.jpg', path: '/DCIM/Camera/Both.jpg', checksum: 'same_hash', size: 1000 }),
    makeFile({ id: 'r2', name: 'Edited.jpg', path: '/DCIM/Camera/Edited.jpg', checksum: 'old_hash', size: 3000 }),
    makeFile({
      id: 'r3',
      name: 'Sony_DSC001.jpg',
      path: '/Cameras/Sony_A7IV/Sony_DSC001.jpg',
      checksum: 'sony_hash',
      size: 15000000,
      mediaMetadata: { cameraModel: 'Sony A7 IV', sourceOrigin: 'external_camera', sourceLabel: 'Sony A7 IV' },
    }),
  ];

  const records = reconcileMediaLibrary(local, remote);
  assert.equal(records.length, 4); // Deleted local + pdf excluded

  const byName = Object.fromEntries(records.map(r => [r.name, r]));
  assert.equal(byName['Both.jpg'].locationState, 'backed_up');
  assert.equal(byName['PhoneOnly.jpg'].locationState, 'phone_only');
  assert.equal(byName['Edited.jpg'].locationState, 'conflict');
  assert.equal(byName['Sony_DSC001.jpg'].locationState, 'smb_only');
  assert.equal(byName['Sony_DSC001.jpg'].sourceOrigin, 'external_camera');
});

test('reconcileMediaLibrary matches checksum even if moved into another SMB folder', () => {
  const local = [
    makeFile({ id: 'l1', name: 'Trip.mp4', path: '/DCIM/Camera/Trip.mp4', mimeType: 'video/mp4', checksum: 'vid_sha', size: 50000 }),
  ];
  const remote = [
    makeFile({ id: 'r1', name: 'Trip.mp4', path: '/Archive/2026/Trip.mp4', mimeType: 'video/mp4', checksum: 'vid_sha', size: 50000 }),
  ];

  const records = reconcileMediaLibrary(local, remote);
  assert.equal(records.length, 1);
  assert.equal(records[0].locationState, 'backed_up');
  assert.equal(records[0].mediaType, 'video');
  assert.equal(records[0].smbPath, '/Archive/2026/Trip.mp4');
});

test('reconcileMediaLibrary avoids duplicate cards when photo is backed up to multiple SMB subfolders', () => {
  const local = [
    makeFile({ id: 'l1', name: 'PXL_01.png', path: '/DCIM/Camera/PXL_01.png', checksum: 'sha_pxl01', size: 1200 }),
  ];
  const remote = [
    makeFile({
      id: 'rf_1',
      name: 'PXL_01.png',
      path: '/DCIM/Camera/PXL_01.png',
      checksum: 'sha_pxl01',
      size: 1200,
      smbDriveId: 'drv_1',
      smbFullPath: 'PhoneSync/DCIM/Camera/PXL_01.png',
    }),
    makeFile({
      id: 'rf_2',
      name: 'PXL_01.png',
      path: '/DCIM/Camera/PXL_01.png',
      checksum: 'sha_pxl01',
      size: 1200,
      smbDriveId: 'drv_1',
      smbFullPath: 'PhoneBackup/DCIM/Camera/PXL_01.png',
    }),
  ];

  const records = reconcileMediaLibrary(local, remote);
  assert.equal(records.length, 1);
  assert.equal(records[0].locationState, 'backed_up');
});

test('computeMediaVaultSummary calculates coverage and allPhoneBackedUp accurately', () => {
  const records = reconcileMediaLibrary(
    [
      makeFile({ id: 'l1', name: 'A.jpg', path: '/DCIM/A.jpg', checksum: 'a', size: 100 }),
      makeFile({ id: 'l2', name: 'B.jpg', path: '/DCIM/B.jpg', checksum: 'b', size: 250 }),
    ],
    [
      makeFile({ id: 'r1', name: 'A.jpg', path: '/DCIM/A.jpg', checksum: 'a', size: 100 }),
      makeFile({ id: 'r2', name: 'C.mp4', path: '/Drone/C.mp4', mimeType: 'video/mp4', checksum: 'c', size: 900 }),
    ]
  );

  const summary = computeMediaVaultSummary(records);
  assert.equal(summary.totalItems, 3);
  assert.equal(summary.backedUpCount, 1);
  assert.equal(summary.phoneOnlyCount, 1);
  assert.equal(summary.smbOnlyCount, 1);
  assert.equal(summary.totalPhoneCount, 2);
  assert.equal(summary.totalSmbCount, 2);
  assert.equal(summary.backupCoveragePercent, 50);
  assert.equal(summary.allPhoneBackedUp, false);
  assert.equal(summary.phoneOnlyBytes, 250);
  assert.equal(summary.videosCount, 1);
  assert.equal(summary.photosCount, 2);
});

test('filterAndSortMedia filters by location, mediaType, source, query and sorts cleanly', () => {
  const records = reconcileMediaLibrary(
    [
      makeFile({
        id: 'l1',
        name: 'Sunset.jpg',
        path: '/DCIM/Sunset.jpg',
        checksum: 'hash_sunset',
        size: 1000,
        modifiedAt: 200,
        mediaMetadata: { locationName: 'Big Sur, CA', cameraModel: 'Pixel 9 Pro', takenAt: 200 },
      }),
    ],
    [
      makeFile({
        id: 'r1',
        name: 'Cliffs.mp4',
        path: '/Drone/Cliffs.mp4',
        checksum: 'hash_cliffs',
        mimeType: 'video/mp4',
        size: 50000,
        modifiedAt: 500,
        mediaMetadata: { cameraModel: 'DJI Mini 4 Pro', sourceOrigin: 'drone_cam', takenAt: 500 },
      }),
    ]
  );

  const byQuery = filterAndSortMedia(records, {
    location: 'all',
    mediaType: 'all',
    sourceOrigin: 'all',
    query: 'big sur',
    sortBy: 'newest',
  });
  assert.equal(byQuery.length, 1);
  assert.equal(byQuery[0].name, 'Sunset.jpg');

  const smbOnlyVideos = filterAndSortMedia(records, {
    location: 'smb_only',
    mediaType: 'video',
    sourceOrigin: 'drone_cam',
    query: '',
    sortBy: 'largest',
  });
  assert.equal(smbOnlyVideos.length, 1);
  assert.equal(smbOnlyVideos[0].name, 'Cliffs.mp4');
});

test('formatters produce clean video duration and resolution text', () => {
  assert.equal(formatDurationSeconds(83), '1:23');
  assert.equal(formatDurationSeconds(3665), '1:01:05');
  assert.equal(formatResolution(4032, 3024), '4032×3024 (12.2 MP)');
});

test('reconcileMediaLibrary treats same-path & same-size placeholder hashes and folder case differences as backed up without false pending bytes', () => {
  const local: FileItem[] = [
    makeFile({
      id: 'l_pending',
      name: 'PXL_25GB.mp4',
      path: '/DCIM/Camera/PXL_25GB.mp4',
      mimeType: 'video/mp4',
      size: 2_684_354_560, // 2.5 GB
      checksum: 'native_pending_vid_1_2684354560_1700000000000',
    }),
  ];
  const remote: FileItem[] = [
    makeFile({
      id: 'r_scanned',
      name: 'PXL_25GB.mp4',
      path: '/dcim/camera/PXL_25GB.mp4',
      mimeType: 'video/mp4',
      size: 2_684_354_560,
      checksum: 'size-2684354560-1700000000000',
    }),
  ];

  const records = reconcileMediaLibrary(local, remote);
  assert.equal(records.length, 1);
  assert.equal(records[0].locationState, 'backed_up');

  const summary = computeMediaVaultSummary(records);
  assert.equal(summary.phoneOnlyBytes, 0);
  assert.equal(summary.conflictCount, 0);
  assert.equal(summary.allPhoneBackedUp, true);
});

