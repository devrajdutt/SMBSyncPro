import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planSyncOperations,
  resolveConflict,
  formatBytes,
  formatSpeed,
  calculateNextRunTime,
  formatScheduleDescription,
  isJobDue,
} from './syncEngine';
import { verifyIntegrity, generateDeterministicHash, truncateHash } from './checksum';
import { FileItem } from '../types/sync';

test('checksum generation and verification', () => {
  const hash1 = generateDeterministicHash('file_sample_data_123');
  const hash2 = generateDeterministicHash('file_sample_data_123');
  const hash3 = generateDeterministicHash('different_content_456');

  assert.equal(hash1.length, 64);
  assert.equal(hash1, hash2, 'Identical seed should yield identical SHA-256 equivalent hash');
  assert.notEqual(hash1, hash3, 'Different content should produce different hash');
  assert.equal(verifyIntegrity(hash1, hash2), true);
  assert.equal(verifyIntegrity(hash1, hash3), false);

  const truncated = truncateHash('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(truncated.includes('...'), true);
});

test('syncEngine plans incremental sync correctly', () => {
  const localFiles: FileItem[] = [
    {
      id: 'f1',
      name: 'IMG_20261024_001.jpg',
      path: '/DCIM/Camera/IMG_20261024_001.jpg',
      size: 4500000,
      modifiedAt: 1000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'aaaa1111',
    },
    {
      id: 'f2',
      name: 'report.pdf',
      path: '/Documents/Work/report.pdf',
      size: 200000,
      modifiedAt: 2000,
      category: 'documents',
      mimeType: 'application/pdf',
      checksum: 'bbbb2222',
    },
  ];

  const remoteFiles: FileItem[] = [
    {
      id: 'rf1',
      name: 'IMG_20261024_001.jpg',
      path: '/DCIM/Camera/IMG_20261024_001.jpg',
      size: 4500000,
      modifiedAt: 1000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'aaaa1111', // matches
    },
  ];

  const ops = planSyncOperations(localFiles, remoteFiles, 'incremental');
  assert.equal(ops.length, 2);

  const skipOp = ops.find(o => o.file.id === 'f1');
  assert.equal(skipOp?.type, 'SKIP');

  const uploadOp = ops.find(o => o.file.id === 'f2');
  assert.equal(uploadOp?.type, 'UPLOAD');
});

test('syncEngine plans mirror mode deletions correctly', () => {
  const localFiles: FileItem[] = [
    {
      id: 'f1',
      name: 'file1.txt',
      path: '/Notes/file1.txt',
      size: 100,
      modifiedAt: 1000,
      category: 'documents',
      mimeType: 'text/plain',
      checksum: '1111',
    },
  ];

  const remoteFiles: FileItem[] = [
    {
      id: 'rf1',
      name: 'file1.txt',
      path: '/Notes/file1.txt',
      size: 100,
      modifiedAt: 1000,
      category: 'documents',
      mimeType: 'text/plain',
      checksum: '1111',
    },
    {
      id: 'rf_deleted_on_phone',
      name: 'old_deleted_note.txt',
      path: '/Notes/old_deleted_note.txt',
      size: 500,
      modifiedAt: 500,
      category: 'documents',
      mimeType: 'text/plain',
      checksum: '9999',
    },
  ];

  const ops = planSyncOperations(localFiles, remoteFiles, 'mirror');
  const deleteOps = ops.filter(o => o.type === 'DELETE_REMOTE');
  assert.equal(deleteOps.length, 1);
  assert.equal(deleteOps[0].file.name, 'old_deleted_note.txt');
});

test('syncEngine plans full backup into dedicated container folder', () => {
  const localFiles: FileItem[] = [
    {
      id: 'f1',
      name: 'family.jpg',
      path: '/DCIM/family.jpg',
      size: 2500000,
      modifiedAt: 1000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'abcd',
    },
  ];

  const ops = planSyncOperations(localFiles, [], 'full_backup', { backupFolderName: 'PhoneBackup_Test' });
  assert.equal(ops.length, 1);
  assert.equal(ops[0].type, 'UPLOAD');
  assert.equal(ops[0].targetPath, '/PhoneBackup_Test/DCIM/family.jpg');
});

test('syncEngine plans selective mode', () => {
  const localFiles: FileItem[] = [
    {
      id: 'f1',
      name: 'item1.jpg',
      path: '/item1.jpg',
      size: 100,
      modifiedAt: 100,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'c1',
    },
    {
      id: 'f2',
      name: 'item2.jpg',
      path: '/item2.jpg',
      size: 200,
      modifiedAt: 100,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'c2',
    },
  ];

  const ops = planSyncOperations(localFiles, [], 'selective', { selectiveIds: ['f2'] });
  assert.equal(ops.length, 1);
  assert.equal(ops[0].file.id, 'f2');
});

test('conflict resolution rules', () => {
  const local: FileItem = {
    id: 'l1',
    name: 'notes.docx',
    path: '/notes.docx',
    size: 5000,
    modifiedAt: 20000,
    category: 'documents',
    mimeType: 'application/docx',
    checksum: 'hash_local',
  };

  const remote: FileItem = {
    id: 'r1',
    name: 'notes.docx',
    path: '/notes.docx',
    size: 4000,
    modifiedAt: 10000,
    category: 'documents',
    mimeType: 'application/docx',
    checksum: 'hash_remote',
  };

  // Keep Local
  const resLocal = resolveConflict(local, remote, 'keep_local');
  assert.equal(resLocal.action, 'overwrite_remote');

  // Keep Remote
  const resRemote = resolveConflict(local, remote, 'keep_remote');
  assert.equal(resRemote.action, 'keep_remote');

  // Keep Newer (local is newer: 20000 > 10000)
  const resNewer = resolveConflict(local, remote, 'keep_newer');
  assert.equal(resNewer.action, 'overwrite_remote');

  // Keep Both
  const resBoth = resolveConflict(local, remote, 'keep_both');
  assert.equal(resBoth.action, 'rename_and_upload');
  assert.equal(resBoth.targetFileName.includes('phone_conflict'), true);

  // Ask User
  const resAsk = resolveConflict(local, remote, 'ask_user');
  assert.equal(resAsk.action, 'manual_prompt');
});

test('formatters output clean strings', () => {
  assert.equal(formatBytes(1024), '1 KB');
  assert.equal(formatBytes(1048576), '1 MB');
  assert.equal(formatSpeed(2097152), '2 MB/s');
});

test('schedule calculation and job due checks', () => {
  // Interval
  const nextInterval = calculateNextRunTime({ type: 'interval', intervalMinutes: 15 }, 100000);
  assert.equal(nextInterval, 100000 + 15 * 60 * 1000);

  // Manual
  const manualNext = calculateNextRunTime({ type: 'manual' }, 100000);
  assert.equal(manualNext, 0);

  // Descriptions
  assert.equal(formatScheduleDescription({ type: 'interval', intervalMinutes: 30 }), 'Every 30 minutes');
  assert.equal(formatScheduleDescription({ type: 'daily', timeOfDay: '03:30' }), 'Daily at 03:30');
  assert.equal(formatScheduleDescription({ type: 'manual' }), 'Manual trigger only');

  // isJobDue
  const mockJob: any = {
    id: 'j1',
    name: 'Nightly Photos',
    enabled: true,
    schedule: { type: 'interval', intervalMinutes: 30 },
    nextRunTime: 50000,
  };

  assert.equal(isJobDue(mockJob, 60000), true);
  assert.equal(isJobDue(mockJob, 40000), false);
  assert.equal(isJobDue({ ...mockJob, enabled: false }, 60000), false);
});

test('syncEngine supports documents, backup archives, and other arbitrary file types', () => {
  const localMixed: FileItem[] = [
    {
      id: 'p1',
      name: 'photo.jpg',
      path: '/DCIM/Camera/photo.jpg',
      size: 1000,
      modifiedAt: 1000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'h_photo',
      selected: true,
    },
    {
      id: 'd1',
      name: 'Spec.docx',
      path: '/Documents/Spec.docx',
      size: 2000,
      modifiedAt: 1000,
      category: 'documents',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      checksum: 'h_doc',
      selected: true,
    },
    {
      id: 'b1',
      name: 'phone_archive.zip',
      path: '/Backup/phone_archive.zip',
      size: 3000,
      modifiedAt: 1000,
      category: 'backup',
      mimeType: 'application/zip',
      checksum: 'h_zip',
      selected: true,
    },
    {
      id: 'o1',
      name: 'firmware.bin',
      path: '/Other/firmware.bin',
      size: 4000,
      modifiedAt: 1000,
      category: 'other',
      mimeType: 'application/octet-stream',
      checksum: 'h_bin',
      selected: true,
    },
  ];

  const docOps = planSyncOperations(localMixed, [], 'incremental', { category: 'documents' });
  assert.deepEqual(
    docOps.map(o => o.file.id),
    ['d1']
  );

  const backupOps = planSyncOperations(localMixed, [], 'incremental', { category: 'backup' });
  assert.deepEqual(
    backupOps.map(o => o.file.id),
    ['b1']
  );

  const fullOps = planSyncOperations(localMixed, [], 'full_backup', {
    category: 'all',
    backupFolderName: 'Snap_NonPhoto',
  });
  assert.deepEqual(
    fullOps.map(o => o.targetPath),
    [
      '/Snap_NonPhoto/DCIM/Camera/photo.jpg',
      '/Snap_NonPhoto/Documents/Spec.docx',
      '/Snap_NonPhoto/Backup/phone_archive.zip',
      '/Snap_NonPhoto/Other/firmware.bin',
    ]
  );

  const selectiveOther = planSyncOperations(localMixed, [], 'selective', {
    category: 'custom',
    selectiveIds: ['d1', 'o1'],
  });
  assert.deepEqual(
    selectiveOther.map(o => o.file.id),
    ['d1', 'o1']
  );
});

test('syncEngine skips large/uncached SMB files with matching path & exact size instead of falsely overwriting, while strict mode enforces real hashes', () => {
  const realLocalSha = 'a'.repeat(64);
  const largeLocalVideo: FileItem = {
    id: 'vid_big_1',
    nativeUri: 'content://media/external/video/media/77',
    name: 'VID_4K_60fps.mp4',
    path: '/DCIM/Camera/VID_4K_60fps.mp4',
    size: 2_684_354_560, // 2.5 GB (> 15 MB pre-sync remote hash cap)
    modifiedAt: 1_700_000_050_000,
    category: 'photos',
    mimeType: 'video/mp4',
    checksum: realLocalSha,
  };

  const remoteListingPlaceholder: FileItem = {
    id: 'rf_big_1',
    name: 'VID_4K_60fps.mp4',
    path: '/dcim/camera/VID_4K_60fps.mp4',
    size: 2_684_354_560,
    modifiedAt: 1_700_000_000_000, // older timestamp on SMB
    category: 'photos',
    mimeType: 'video/mp4',
    checksum: 'size-2684354560-1700000000000',
  };

  // Normal incremental backup: same path + exact same size with SMB listing placeholder -> SKIP (no overwrite/re-upload)
  const normalOps = planSyncOperations([largeLocalVideo], [remoteListingPlaceholder], 'incremental');
  assert.equal(normalOps.length, 1);
  assert.equal(normalOps[0].type, 'SKIP');

  // Modified file with different size STILL detects CONFLICT even with placeholder checksum
  const editedDifferentSize: FileItem = { ...largeLocalVideo, size: 2_684_354_999 };
  const diffSizeOps = planSyncOperations([editedDifferentSize], [remoteListingPlaceholder], 'incremental');
  assert.equal(diffSizeOps.length, 1);
  assert.equal(diffSizeOps[0].type, 'CONFLICT');

  // Both sides have real hashes and differ -> STILL detects CONFLICT
  const remoteDifferentRealSha: FileItem = {
    ...remoteListingPlaceholder,
    checksum: 'b'.repeat(64),
  };
  const diffHashOps = planSyncOperations([largeLocalVideo], [remoteDifferentRealSha], 'incremental');
  assert.equal(diffHashOps.length, 1);
  assert.equal(diffHashOps[0].type, 'CONFLICT');

  // When deleteOriginalsAfterSync / strict verification is requested, placeholders cannot auto-skip
  const strictOps = planSyncOperations([largeLocalVideo], [remoteListingPlaceholder], 'incremental', {
    requireStrictChecksums: true,
  });
  assert.equal(strictOps.length, 1);
  assert.equal(strictOps[0].type, 'CONFLICT');
});

