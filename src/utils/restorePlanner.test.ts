import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRestoreCandidates,
  discoverBackupContainers,
  mapRemotePathToPhoneTarget,
  parsePhoneSystemSnapshotText,
  sanitizePhoneRelativePath,
} from './restorePlanner';
import { NativeSmbRemoteEntry } from './smbNative';

const sampleEntries: NativeSmbRemoteEntry[] = [
  {
    name: 'IMG_001.jpg',
    path: 'PhoneSync/DCIM/Camera/IMG_001.jpg',
    smbPath: 'PhoneSync\\DCIM\\Camera\\IMG_001.jpg',
    size: 2048000,
    modifiedAt: 1700000000000,
    isDirectory: false,
  },
  {
    name: 'Tax_Return.pdf',
    path: 'PhoneSync/Documents/Tax_Return.pdf',
    smbPath: 'PhoneSync\\Documents\\Tax_Return.pdf',
    size: 420000,
    modifiedAt: 1700000100000,
    isDirectory: false,
  },
  {
    name: 'IMG_002.jpg',
    path: 'PhoneSync/Full_Backup_2026-12-14_1234/DCIM/Camera/IMG_002.jpg',
    smbPath: 'PhoneSync\\Full_Backup_2026-12-14_1234\\DCIM\\Camera\\IMG_002.jpg',
    size: 3145728,
    modifiedAt: 1734160000000,
    isDirectory: false,
  },
  {
    name: 'Phone_System_Snapshot.json',
    path: 'PhoneSync/Full_Backup_2026-12-14_1234/System_Snapshot/Phone_System_Snapshot.json',
    smbPath: 'PhoneSync\\Full_Backup_2026-12-14_1234\\System_Snapshot\\Phone_System_Snapshot.json',
    size: 51200,
    modifiedAt: 1734160050000,
    isDirectory: false,
  },
];

test('sanitizePhoneRelativePath strips leading slashes and blocks path traversal', () => {
  assert.equal(sanitizePhoneRelativePath('/DCIM/Camera/a.jpg'), 'DCIM/Camera/a.jpg');
  assert.equal(sanitizePhoneRelativePath('..\\..\\etc\\passwd'), '');
  assert.equal(sanitizePhoneRelativePath('DCIM/../secret'), '');
});

test('discoverBackupContainers separates Full_Backup snapshots from drive root', () => {
  const containers = discoverBackupContainers(sampleEntries, '/PhoneSync');
  assert.equal(containers.length, 2);
  assert.equal(containers[0].prefix, 'Full_Backup_2026-12-14_1234');
  assert.equal(containers[0].isFullBackupSnapshot, true);
  assert.equal(
    containers[0].snapshotJsonSharePath,
    'PhoneSync/Full_Backup_2026-12-14_1234/System_Snapshot/Phone_System_Snapshot.json'
  );
  assert.equal(containers[0].fileCount, 1);
  assert.equal(containers[1].prefix, '');
  assert.equal(containers[1].fileCount, 2);
});

test('mapRemotePathToPhoneTarget strips snapshot container and supports restored_folder mode', () => {
  const orig = mapRemotePathToPhoneTarget(
    'PhoneSync/Full_Backup_2026-12-14_1234/DCIM/Camera/IMG_002.jpg',
    '/PhoneSync',
    'Full_Backup_2026-12-14_1234',
    'original_paths'
  );
  assert.ok(orig);
  assert.equal(orig.targetPhoneRelPath, 'DCIM/Camera/IMG_002.jpg');
  assert.equal(orig.isSystemSnapshotMeta, false);

  const safeFolder = mapRemotePathToPhoneTarget(
    'PhoneSync/Full_Backup_2026-12-14_1234/DCIM/Camera/IMG_002.jpg',
    '/PhoneSync',
    'Full_Backup_2026-12-14_1234',
    'restored_folder'
  );
  assert.ok(safeFolder);
  assert.equal(safeFolder.targetPhoneRelPath, 'Download/SMBSyncPro_Restored/DCIM/Camera/IMG_002.jpg');
});

test('buildRestoreCandidates excludes snapshot metadata json and filters categories', () => {
  const snapItems = buildRestoreCandidates(
    sampleEntries,
    '/PhoneSync',
    'Full_Backup_2026-12-14_1234',
    'original_paths',
    'all'
  );
  assert.equal(snapItems.length, 1);
  assert.equal(snapItems[0].name, 'IMG_002.jpg');

  const rootDocs = buildRestoreCandidates(sampleEntries, '/PhoneSync', '', 'original_paths', 'documents');
  assert.equal(rootDocs.length, 1);
  assert.equal(rootDocs[0].name, 'Tax_Return.pdf');
});

test('parsePhoneSystemSnapshotText parses real snapshot payload and counts safely', () => {
  const summary = parsePhoneSystemSnapshotText(
    JSON.stringify({
      schema: 'smbsyncpro.phone_snapshot.v1',
      exportedAt: 1734160050000,
      deviceModel: 'Google Pixel 9',
      androidVersion: '15',
      sdkInt: 35,
      contacts: [{ displayName: 'Alice' }],
      smsMessages: [{ address: '+123', body: 'hi' }, { address: '+123', body: 'ok' }],
      callLogs: [{ number: '+123', type: 1 }],
      installedApps: [{ appName: 'Tailscale', packageName: 'com.tailscale.ipn' }],
      systemSettings: { systemPreferences: { screen_off_timeout: '60000' } },
    })
  );
  assert.ok(summary);
  assert.equal(summary.deviceModel, 'Google Pixel 9');
  assert.equal(summary.counts.contacts, 1);
  assert.equal(summary.counts.smsMessages, 2);
  assert.equal(summary.counts.callLogs, 1);
  assert.equal(summary.counts.installedApps, 1);
  assert.equal(summary.counts.systemSettingsKeys, 1);
});
