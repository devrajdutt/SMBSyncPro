import test from 'node:test';
import assert from 'node:assert/strict';
import { FileItem } from '../types/sync';
import {
  classifyCleanupMediaType,
  filterSyncedCleanupCandidates,
  findVerifiedSyncedLocalFiles,
  isUnsafeMirrorDeleteCombo,
  parseExtensionFilters,
} from './syncedCleanup';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);
const HASH_D = 'd'.repeat(64);

function makeFile(overrides: Partial<FileItem>): FileItem {
  return {
    id: overrides.id || 'f1',
    name: overrides.name || 'photo.jpg',
    path: overrides.path || '/DCIM/Camera/photo.jpg',
    size: overrides.size ?? 1024,
    modifiedAt: overrides.modifiedAt ?? new Date(2026, 5, 15, 12, 0, 0).getTime(),
    category: overrides.category || 'photos',
    mimeType: overrides.mimeType || 'image/jpeg',
    checksum: overrides.checksum ?? HASH_A,
    ...overrides,
  };
}

test('classifyCleanupMediaType separates photos vs videos vs documents vs backup vs other', () => {
  assert.equal(
    classifyCleanupMediaType(makeFile({ name: 'IMG_01.HEIC', mimeType: 'image/heic', category: 'photos' })),
    'photos'
  );
  assert.equal(
    classifyCleanupMediaType(makeFile({ name: 'VID_01.mp4', mimeType: 'video/mp4', category: 'photos' })),
    'videos'
  );
  assert.equal(
    classifyCleanupMediaType(makeFile({ name: 'clip.mov', mimeType: 'application/octet-stream', category: 'photos' })),
    'videos'
  );
  assert.equal(
    classifyCleanupMediaType(makeFile({ name: 'tax_2025.pdf', mimeType: 'application/pdf', category: 'documents' })),
    'documents'
  );
  assert.equal(
    classifyCleanupMediaType(makeFile({ name: 'contacts.zip', mimeType: 'application/zip', category: 'backup' })),
    'backup'
  );
  assert.equal(
    classifyCleanupMediaType(makeFile({ name: 'firmware.bin', mimeType: 'application/octet-stream', category: 'other' })),
    'other'
  );
});

test('parseExtensionFilters normalizes dots, casing, wildcards, and separators', () => {
  assert.deepEqual(
    parseExtensionFilters('.JPG, *.mp4; pdf  heic .jpg'),
    ['jpg', 'mp4', 'pdf', 'heic']
  );
  assert.deepEqual(parseExtensionFilters(''), []);
});

test('findVerifiedSyncedLocalFiles strictly requires SHA-256 and size equivalence', () => {
  const localFiles: FileItem[] = [
    makeFile({ id: 'l1', name: 'IMG_1.jpg', path: '/DCIM/Camera/IMG_1.jpg', size: 2000, checksum: HASH_A }),
    makeFile({
      id: 'l2',
      name: 'VID_1.mp4',
      path: '/DCIM/Camera/VID_1.mp4',
      size: 5000,
      mimeType: 'video/mp4',
      checksum: HASH_B,
    }),
    // Changed checksum on SMB (corrupt / stale)
    makeFile({ id: 'l3', name: 'corrupt.jpg', path: '/DCIM/Camera/corrupt.jpg', size: 3000, checksum: HASH_C }),
    // Native pending hash (needs checksum computation before allowed to delete)
    makeFile({
      id: 'l4',
      name: 'pending.jpg',
      path: '/DCIM/Camera/pending.jpg',
      size: 4000,
      checksum: 'native_pending_1234',
      nativeUri: 'content://media/external/images/media/1234',
    }),
    // Local-only never uploaded
    makeFile({ id: 'l5', name: 'unsynced.pdf', path: '/Documents/unsynced.pdf', size: 1500, category: 'documents', mimeType: 'application/pdf', checksum: HASH_D }),
    // Already deleted on local
    makeFile({ id: 'l6', name: 'gone.jpg', path: '/DCIM/Camera/gone.jpg', size: 2000, checksum: HASH_A, isDeletedOnLocal: true }),
  ];

  const remoteFiles: FileItem[] = [
    makeFile({ id: 'r1', name: 'IMG_1.jpg', path: '/DCIM/Camera/IMG_1.jpg', size: 2000, checksum: HASH_A, smbVerifiedAt: 1000 }),
    // Full backup snapshot folder path mismatch but exact checksum+size+name
    makeFile({ id: 'r2', name: 'VID_1.mp4', path: '/Full_Backup_2026-06-15/DCIM/Camera/VID_1.mp4', size: 5000, mimeType: 'video/mp4', checksum: HASH_B, smbVerifiedAt: 1000 }),
    // Mismatched hash
    makeFile({ id: 'r3', name: 'corrupt.jpg', path: '/DCIM/Camera/corrupt.jpg', size: 3000, checksum: HASH_D, smbVerifiedAt: 1000 }),
    // Size+path match awaiting local SHA-256
    makeFile({ id: 'r4', name: 'pending.jpg', path: '/DCIM/Camera/pending.jpg', size: 4000, checksum: HASH_C, smbVerifiedAt: 1000 }),
  ];

  const analysis = findVerifiedSyncedLocalFiles(localFiles, remoteFiles);
  assert.deepEqual(
    analysis.verifiedCandidates.map(c => c.localFile.id).sort(),
    ['l1', 'l2']
  );
  assert.equal(analysis.needsChecksumVerification.length, 1);
  assert.equal(analysis.needsChecksumVerification[0].localFile.id, 'l4');
  assert.equal(analysis.needsChecksumVerification[0].needsLocalHash, true);
  assert.equal(analysis.needsChecksumVerification[0].needsRemoteHash, false);
  assert.equal(analysis.checksumMismatchCount, 1);
  assert.equal(analysis.unverifiedLocalOnlyCount, 1);
  assert.equal(analysis.totalVerifiedBytes, 7000);
});

test('filterSyncedCleanupCandidates filters by file types, date range, and extensions', () => {
  const jun10 = new Date(2026, 5, 10, 10, 0, 0).getTime();
  const jun15 = new Date(2026, 5, 15, 10, 0, 0).getTime();
  const jun20 = new Date(2026, 5, 20, 10, 0, 0).getTime();

  const localFiles: FileItem[] = [
    makeFile({ id: 'p_jpg', name: 'vacation.jpg', path: '/DCIM/vacation.jpg', size: 100, modifiedAt: jun10, mimeType: 'image/jpeg', checksum: HASH_A }),
    makeFile({ id: 'p_heic', name: 'portrait.heic', path: '/DCIM/portrait.heic', size: 200, modifiedAt: jun15, mimeType: 'image/heic', checksum: HASH_B }),
    makeFile({ id: 'v_mp4', name: 'clip.mp4', path: '/DCIM/clip.mp4', size: 300, modifiedAt: jun15, mimeType: 'video/mp4', checksum: HASH_C }),
    makeFile({ id: 'd_pdf', name: 'receipt.pdf', path: '/Documents/receipt.pdf', size: 400, modifiedAt: jun20, category: 'documents', mimeType: 'application/pdf', checksum: HASH_D }),
  ];
  const remoteFiles = localFiles.map(f => ({ ...f, id: `r_${f.id}`, smbVerifiedAt: Date.now() }));
  const { verifiedCandidates } = findVerifiedSyncedLocalFiles(localFiles, remoteFiles);

  // Filter videos only
  assert.deepEqual(
    filterSyncedCleanupCandidates(verifiedCandidates, { types: ['videos'] }).map(c => c.localFile.id),
    ['v_mp4']
  );

  // Filter photos + documents, extension .heic & .pdf
  assert.deepEqual(
    filterSyncedCleanupCandidates(verifiedCandidates, {
      types: ['photos', 'documents'],
      extensions: '.heic, .pdf',
    })
      .map(c => c.localFile.id)
      .sort(),
    ['d_pdf', 'p_heic']
  );

  // Filter date range inclusive 2026-06-12 to 2026-06-18 across all types
  assert.deepEqual(
    filterSyncedCleanupCandidates(verifiedCandidates, {
      types: ['photos', 'videos', 'documents', 'backup', 'other'],
      dateFrom: '2026-06-12',
      dateTo: '2026-06-18',
    })
      .map(c => c.localFile.id)
      .sort(),
    ['p_heic', 'v_mp4']
  );
});

test('isUnsafeMirrorDeleteCombo prevents mirror mode + delete originals', () => {
  assert.equal(isUnsafeMirrorDeleteCombo('mirror', true), true);
  assert.equal(isUnsafeMirrorDeleteCombo('mirror', false), false);
  assert.equal(isUnsafeMirrorDeleteCombo('incremental', true), false);
  assert.equal(isUnsafeMirrorDeleteCombo('full_backup', true), false);
});
