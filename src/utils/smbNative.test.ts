import assert from 'node:assert/strict';
import test from 'node:test';
import { FileItem, SMBDriveConfig } from '../types/sync';
import {
  buildShareRelativePath,
  connectNativeTailscale,
  filterRemoteFilesForTarget,
  formatSmbUncPath,
  invokeAndroidAsync,
  isHexSha256,
  isRemoteFileInTargetSubfolder,
  mergeLocalWithNativeDeviceFiles,
  mergeRemoteFilesForTarget,
  normalizeSmbCredentials,
  normalizeSmbSubfolder,
  reconcileRemoteListingWithScan,
  scanNativeDeviceCatalog,
  toLogicalVaultPath,
} from './smbNative';
import { planSyncOperations } from './syncEngine';

const sampleDrive: SMBDriveConfig = {
  id: 'drv_1',
  name: 'Tailscale NAS',
  host: '100.104.145.50',
  share: 'PhoneBackups',
  folderPath: '/MobileSync',
  port: 445,
  domain: 'WORKGROUP',
  username: 'nasuser',
  isGuest: false,
  smbDialect: 'SMB 3.1.1',
  connected: true,
  latencyMs: 14,
  totalSpaceBytes: 2_000_000_000,
  freeSpaceBytes: 1_000_000_000,
};

test('normalizeSmbSubfolder trims slashes and backslashes', () => {
  assert.equal(normalizeSmbSubfolder('/MobileSync/'), 'MobileSync');
  assert.equal(normalizeSmbSubfolder('\\MobileSync\\Photos\\'), 'MobileSync/Photos');
  assert.equal(normalizeSmbSubfolder('/'), '');
  assert.equal(normalizeSmbSubfolder(''), '');
});

test('buildShareRelativePath joins folderPath and file path cleanly without duplicating prefix', () => {
  assert.equal(
    buildShareRelativePath('/MobileSync', '/DCIM/Camera/IMG_001.jpg'),
    'MobileSync/DCIM/Camera/IMG_001.jpg'
  );
  assert.equal(
    buildShareRelativePath('/MobileSync', '/MobileSync/DCIM/Camera/IMG_001.jpg'),
    'MobileSync/DCIM/Camera/IMG_001.jpg'
  );
  assert.equal(
    buildShareRelativePath('/', '/DCIM/Camera/IMG_001.jpg'),
    'DCIM/Camera/IMG_001.jpg'
  );
});

test('toLogicalVaultPath maps SMB share path back to phone-relative logical path', () => {
  assert.equal(
    toLogicalVaultPath('/MobileSync', 'MobileSync\\DCIM\\Camera\\IMG_001.jpg'),
    '/DCIM/Camera/IMG_001.jpg'
  );
  assert.equal(
    toLogicalVaultPath('/', 'DCIM/Camera/IMG_001.jpg'),
    '/DCIM/Camera/IMG_001.jpg'
  );
});

test('formatSmbUncPath formats full SMB destination including subfolder', () => {
  assert.equal(
    formatSmbUncPath(sampleDrive),
    '\\\\100.104.145.50\\PhoneBackups\\MobileSync'
  );
  assert.equal(
    formatSmbUncPath(sampleDrive, '/DCIM/Camera/IMG_001.jpg'),
    '\\\\100.104.145.50\\PhoneBackups\\MobileSync\\DCIM\\Camera\\IMG_001.jpg'
  );
});

test('reconcileRemoteListingWithScan removes phantom remote entries when real SMB folder is empty', () => {
  const phantomRemote: FileItem[] = [
    {
      id: 'fake_1',
      name: 'IMG_001.jpg',
      path: '/DCIM/Camera/IMG_001.jpg',
      size: 2048000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'abc123',
    },
  ];
  const local: FileItem[] = [
    {
      id: 'loc_1',
      name: 'IMG_001.jpg',
      path: '/DCIM/Camera/IMG_001.jpg',
      size: 2048000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'abc123',
    },
  ];

  const reconciledEmpty = reconcileRemoteListingWithScan(sampleDrive, [], phantomRemote, local);
  assert.equal(reconciledEmpty.length, 0);

  const reconciledPresent = reconcileRemoteListingWithScan(
    sampleDrive,
    [
      {
        name: 'IMG_001.jpg',
        path: 'MobileSync/DCIM/Camera/IMG_001.jpg',
        smbPath: 'MobileSync\\DCIM\\Camera\\IMG_001.jpg',
        size: 2048000,
        modifiedAt: 1700000000000,
        isDirectory: false,
      },
    ],
    phantomRemote,
    local
  );
  assert.equal(reconciledPresent.length, 1);
  assert.equal(reconciledPresent[0].path, '/DCIM/Camera/IMG_001.jpg');
  assert.equal(reconciledPresent[0].checksum, 'abc123');
  assert.ok(typeof reconciledPresent[0].smbVerifiedAt === 'number');
});

test('reconcileRemoteListingWithScan preserves categories and MIME types for non-photo SMB files', () => {
  const reconciled = reconcileRemoteListingWithScan(
    sampleDrive,
    [
      {
        name: 'Tax_2026.pdf',
        path: 'MobileSync/Documents/Tax_2026.pdf',
        smbPath: 'MobileSync\\Documents\\Tax_2026.pdf',
        size: 12345,
        modifiedAt: 1700000000000,
        isDirectory: false,
      },
      {
        name: 'Contacts.vcf',
        path: 'MobileSync/Backup/Contacts.vcf',
        smbPath: 'MobileSync\\Backup\\Contacts.vcf',
        size: 5432,
        modifiedAt: 1700000000000,
        isDirectory: false,
      },
      {
        name: 'raw_payload.bin',
        path: 'MobileSync/Other/raw_payload.bin',
        smbPath: 'MobileSync\\Other\\raw_payload.bin',
        size: 999,
        modifiedAt: 1700000000000,
        isDirectory: false,
      },
    ],
    [],
    []
  );

  assert.equal(reconciled.length, 3);
  assert.equal(reconciled[0].category, 'documents');
  assert.equal(reconciled[0].mimeType, 'application/pdf');
  assert.equal(reconciled[1].category, 'backup');
  assert.equal(reconciled[1].mimeType, 'text/vcard');
  assert.equal(reconciled[2].category, 'other');
  assert.equal(reconciled[2].mimeType, 'application/octet-stream');
});

test('normalizeSmbCredentials preserves empty domain and splits DOMAIN\\username', () => {
  assert.deepEqual(
    normalizeSmbCredentials('devraj.dutt@gmail.com', ''),
    { username: 'devraj.dutt@gmail.com', domain: '' }
  );
  assert.deepEqual(
    normalizeSmbCredentials('MicrosoftAccount\\devraj.dutt@gmail.com', ''),
    { username: 'devraj.dutt@gmail.com', domain: 'MicrosoftAccount' }
  );
  assert.deepEqual(
    normalizeSmbCredentials('nasuser', 'CORP'),
    { username: 'nasuser', domain: 'CORP' }
  );
  assert.deepEqual(
    normalizeSmbCredentials('anyone', 'WORKGROUP', true),
    { username: 'guest', domain: '' }
  );
});

test('subfolder scoping isolates /PhoneBackup jobs from photos already synced to /PhoneSync', () => {
  const localPhoto: FileItem = {
    id: 'loc_photo_1',
    name: 'PXL_20261206.jpg',
    path: '/DCIM/Camera/PXL_20261206.jpg',
    size: 3_500_000,
    modifiedAt: 1700000000000,
    category: 'photos',
    mimeType: 'image/jpeg',
    checksum: 'deadbeef01',
  };

  const remoteInPhoneSync: FileItem = {
    ...localPhoto,
    id: 'rem_phonesync_1',
    smbDriveId: 'drv_home',
    smbFullPath: 'PhoneSync/DCIM/Camera/PXL_20261206.jpg',
  };

  const remoteInOtherDrive: FileItem = {
    ...localPhoto,
    id: 'rem_other_drv',
    smbDriveId: 'drv_secondary',
    smbFullPath: 'PhoneBackup/DCIM/Camera/PXL_20261206.jpg',
  };

  const legacyUnpathedRemote: FileItem = {
    ...localPhoto,
    id: 'rem_legacy',
  };

  const allRemote = [remoteInPhoneSync, remoteInOtherDrive, legacyUnpathedRemote];

  // Should match /PhoneSync, not /PhoneBackup or root /
  assert.equal(
    isRemoteFileInTargetSubfolder(remoteInPhoneSync, 'drv_home', '/PhoneSync', '/PhoneSync'),
    true
  );
  assert.equal(
    isRemoteFileInTargetSubfolder(remoteInPhoneSync, 'drv_home', '/PhoneBackup', '/PhoneSync'),
    false
  );
  assert.equal(
    isRemoteFileInTargetSubfolder(remoteInPhoneSync, 'drv_home', '/', '/PhoneSync'),
    false
  );
  assert.equal(
    isRemoteFileInTargetSubfolder(remoteInOtherDrive, 'drv_home', '/PhoneBackup', '/PhoneSync'),
    false
  );
  assert.equal(
    isRemoteFileInTargetSubfolder(legacyUnpathedRemote, 'drv_home', '/PhoneBackup', '/PhoneSync'),
    false
  );

  // Planning a job targeting /PhoneBackup queues UPLOAD rather than false SKIP
  const scopedForPhoneBackup = filterRemoteFilesForTarget(
    allRemote,
    'drv_home',
    '/PhoneBackup',
    '/PhoneSync'
  );
  assert.equal(scopedForPhoneBackup.length, 0);

  const ops = planSyncOperations([localPhoto], scopedForPhoneBackup, 'incremental', {
    category: 'photos',
  });
  assert.equal(ops.length, 1);
  assert.equal(ops[0].type, 'UPLOAD');
  assert.equal(ops[0].targetPath, '/DCIM/Camera/PXL_20261206.jpg');

  // Merging /PhoneBackup upload result keeps /PhoneSync and drv_secondary untouched
  const uploadedToPhoneBackup: FileItem = {
    ...localPhoto,
    id: 'rem_phonebackup_1',
    smbDriveId: 'drv_home',
    smbFullPath: 'PhoneBackup/DCIM/Camera/PXL_20261206.jpg',
  };
  const merged = mergeRemoteFilesForTarget(
    allRemote,
    [uploadedToPhoneBackup],
    'drv_home',
    '/PhoneBackup',
    '/PhoneSync'
  );
  assert.equal(merged.some(r => r.id === 'rem_phonebackup_1'), true);
  assert.equal(merged.some(r => r.id === 'rem_phonesync_1'), true);
  assert.equal(merged.some(r => r.id === 'rem_other_drv'), true);
});

test('mergeLocalWithNativeDeviceFiles discovers new camera photos while preserving existing hashes and manual imports', () => {
  const validSha = 'a'.repeat(64);
  const existingCatalog: FileItem[] = [
    {
      id: 'native_img_100',
      nativeUri: 'content://media/external/images/media/100',
      name: 'IMG_existing.jpg',
      path: '/DCIM/Camera/IMG_existing.jpg',
      size: 2_000_000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: validSha,
      selected: true,
    },
    {
      id: 'manual_doc_1',
      name: 'Manual_Notes.pdf',
      path: '/Documents/Manual_Notes.pdf',
      size: 51200,
      modifiedAt: 1700000000000,
      category: 'documents',
      mimeType: 'application/pdf',
      checksum: 'b'.repeat(64),
    },
    {
      id: 'native_img_deleted',
      nativeUri: 'content://media/external/images/media/999',
      name: 'IMG_deleted_on_phone.jpg',
      path: '/DCIM/Camera/IMG_deleted_on_phone.jpg',
      size: 1_500_000,
      modifiedAt: 1700000000000,
      category: 'photos',
      mimeType: 'image/jpeg',
      checksum: 'c'.repeat(64),
    },
  ];

  const scanned = [
    {
      id: 'native_img_100',
      nativeUri: 'content://media/external/images/media/100',
      name: 'IMG_existing.jpg',
      path: '/DCIM/Camera/IMG_existing.jpg',
      size: 2_000_000,
      modifiedAt: 1700000000000,
      mimeType: 'image/jpeg',
      category: 'photos',
      width: 4032,
      height: 3024,
    },
    {
      id: 'native_img_202',
      nativeUri: 'content://media/external/images/media/202',
      name: 'PXL_just_clicked.jpg',
      path: '/DCIM/Camera/PXL_just_clicked.jpg',
      size: 4_250_000,
      modifiedAt: 1700005000000,
      mimeType: 'image/jpeg',
      category: 'photos',
      width: 4080,
      height: 3072,
    },
  ];

  const merged = mergeLocalWithNativeDeviceFiles(existingCatalog, scanned, {
    removeMissingNative: true,
  });

  // New camera photo discovered with nativeUri and photos category
  const newPhoto = merged.find(f => f.name === 'PXL_just_clicked.jpg');
  assert.ok(newPhoto);
  assert.equal(newPhoto.nativeUri, 'content://media/external/images/media/202');
  assert.equal(newPhoto.category, 'photos');
  assert.equal(isHexSha256(newPhoto.checksum), false);

  // Unchanged existing native photo preserves real SHA-256 and selection state
  const existingPhoto = merged.find(f => f.name === 'IMG_existing.jpg');
  assert.ok(existingPhoto);
  assert.equal(existingPhoto.checksum, validSha);
  assert.equal(isHexSha256(existingPhoto.checksum), true);
  assert.equal(existingPhoto.selected, true);

  // Manual IndexedDB file without nativeUri stays intact; deleted native photo is dropped
  assert.equal(merged.some(f => f.id === 'manual_doc_1'), true);
  assert.equal(merged.some(f => f.id === 'native_img_deleted'), false);
});

test('mergeLocalWithNativeDeviceFiles restores SHA-256 from cachedReceipts when existing state is empty, enabling clean SKIP', () => {
  const validSha = '9'.repeat(64);
  const scanned = [
    {
      id: 'native_img_505',
      nativeUri: 'content://media/external/images/media/505',
      name: 'PXL_synced_earlier.jpg',
      path: '/DCIM/Camera/PXL_synced_earlier.jpg',
      size: 5_000_000,
      modifiedAt: 1700005000000,
      mimeType: 'image/jpeg',
      category: 'photos',
    },
  ];

  const merged = mergeLocalWithNativeDeviceFiles([], scanned, {
    removeMissingNative: true,
    cachedReceipts: {
      'uri::content://media/external/images/media/505': {
        checksum: validSha,
        size: 5_000_000,
        modifiedAt: 1700005000000,
      },
    },
  });

  assert.equal(merged.length, 1);
  assert.equal(merged[0].checksum, validSha);

  const ops = planSyncOperations(
    merged,
    [
      {
        id: 'rf_505',
        name: 'PXL_synced_earlier.jpg',
        path: '/dcim/camera/PXL_synced_earlier.jpg',
        size: 5_000_000,
        modifiedAt: 1700005000000,
        category: 'photos',
        mimeType: 'image/jpeg',
        checksum: validSha,
      },
    ],
    'incremental'
  );
  assert.equal(ops.length, 1);
  assert.equal(ops[0].type, 'SKIP');
});

test('invokeAndroidAsync dispatches via AndroidBridge.invokeAsync and resolves via __handleAndroidAsyncResult', async () => {
  const prevWindow = (globalThis as any).window;
  const dispatched: Array<{ callId: string; method: string; argsJson: string }> = [];
  const winObj: any = {
    AndroidBridge: {
      isNativeAndroid: () => true,
      invokeAsync: (callId: string, method: string, argsJson: string) => {
        dispatched.push({ callId, method, argsJson });
        queueMicrotask(() => {
          winObj.__handleAndroidAsyncResult(
            callId,
            JSON.stringify({
              ok: true,
              raw: JSON.stringify({
                success: true,
                permissionGranted: true,
                files: [
                  {
                    id: 'native_img_1',
                    nativeUri: 'content://media/external/images/media/1',
                    name: 'PXL_async.jpg',
                    path: '/DCIM/Camera/PXL_async.jpg',
                    size: 12345,
                    modifiedAt: 1700000000000,
                    mimeType: 'image/jpeg',
                    category: 'photos',
                  },
                ],
              }),
            })
          );
        });
      },
    },
  };
  (globalThis as any).window = winObj;

  try {
    const scanRes = await scanNativeDeviceCatalog('all', 100);
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].method, 'scanNativeDeviceMedia');
    assert.deepEqual(JSON.parse(dispatched[0].argsJson), ['all', 100]);
    assert.equal(scanRes.success, true);
    assert.equal(scanRes.permissionGranted, true);
    assert.equal(scanRes.files.length, 1);
    assert.equal(scanRes.files[0].name, 'PXL_async.jpg');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = prevWindow;
    }
  }
});

test('invokeAndroidAsync rejects on Java error envelope and times out cleanly when unanswered', async () => {
  const prevWindow = (globalThis as any).window;
  const winObj: any = {
    AndroidBridge: {
      isNativeAndroid: () => true,
      invokeAsync: (callId: string, method: string) => {
        if (method === 'failMethod') {
          queueMicrotask(() => {
            winObj.__handleAndroidAsyncResult(
              callId,
              JSON.stringify({ ok: false, error: 'Simulated Java exception' })
            );
          });
        }
      },
    },
  };
  (globalThis as any).window = winObj;

  try {
    await assert.rejects(
      () => invokeAndroidAsync('failMethod', []),
      /Simulated Java exception/
    );
    await assert.rejects(
      () => invokeAndroidAsync('hangMethod', [], undefined, 25),
      /timed out/
    );
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = prevWindow;
    }
  }
});

test('async wrappers fall back cleanly to synchronous AndroidBridge methods when invokeAsync is absent', async () => {
  const prevWindow = (globalThis as any).window;
  (globalThis as any).window = {
    AndroidBridge: {
      isNativeAndroid: () => true,
      connectTailscale: (host: string, port: number) =>
        JSON.stringify({
          success: true,
          installed: true,
          alreadyActive: true,
          startedIntent: false,
          tunnelActive: true,
          hostReachable: true,
          tailscaleIp: '100.64.0.42',
          waitedMs: 12,
          echo: `${host}:${port}`,
        }),
    },
  };

  try {
    const res = await connectNativeTailscale('100.104.145.50', 445, 5000);
    assert.equal(res.success, true);
    assert.equal(res.alreadyActive, true);
    assert.equal(res.tailscaleIp, '100.64.0.42');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = prevWindow;
    }
  }
});




