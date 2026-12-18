import { FileItem, SMBDriveConfig } from '../types/sync';
import { readBlobChunkBase64 } from './localBlobStore';
import { classifyFileEntry } from './fileClassification';

export interface NativeSmbTestResult {
  success: boolean;
  message: string;
  latencyMs: number;
  negotiatedDialect?: string;
  totalSpaceBytes?: number;
  freeSpaceBytes?: number;
  folderExists?: boolean;
}

export interface NativeSmbUploadResult {
  success: boolean;
  verified: boolean;
  remoteChecksum?: string;
  remoteSize?: number;
  smbPath?: string;
  folderCreated?: string;
  error?: string;
}

export interface NativeSmbRemoteEntry {
  name: string;
  path: string;
  smbPath: string;
  size: number;
  modifiedAt: number;
  isDirectory: boolean;
}

export interface NativeSmbListResult {
  success: boolean;
  folderExists: boolean;
  files: NativeSmbRemoteEntry[];
  error?: string;
}

export interface NativeSmbDeleteResult {
  success: boolean;
  error?: string;
}

const UPLOAD_CHUNK_BYTES = 256 * 1024; // 256 KB per WebView <-> Java bridge call

function getBridge(): any {
  return typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
}

type PendingAsyncResolver = {
  resolve: (raw: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const pendingAsyncCalls = new Map<string, PendingAsyncResolver>();
let asyncCallSeq = 0;

function ensureAndroidAsyncCallback(): void {
  if (typeof window === 'undefined') return;
  const w = window as any;
  if (typeof w.__handleAndroidAsyncResult === 'function') return;
  w.__handleAndroidAsyncResult = (callId: string, payloadJson: string) => {
    const entry = pendingAsyncCalls.get(callId);
    if (!entry) return;
    pendingAsyncCalls.delete(callId);
    clearTimeout(entry.timer);
    try {
      const envelope = JSON.parse(payloadJson || '{}');
      if (envelope && envelope.ok) {
        entry.resolve(
          typeof envelope.raw === 'string'
            ? envelope.raw
            : JSON.stringify(envelope.raw ?? '')
        );
      } else {
        entry.reject(
          new Error((envelope && envelope.error) || 'Native Android async operation failed.')
        );
      }
    } catch (err) {
      entry.reject(err instanceof Error ? err : new Error('Malformed Android async response.'));
    }
  };
}

export function hasAsyncAndroidBridge(): boolean {
  const bridge = getBridge();
  return Boolean(bridge && typeof bridge.invokeAsync === 'function');
}

export function invokeAndroidAsync(
  method: string,
  args: unknown[] = [],
  syncFallback?: () => string,
  timeoutMs = 120000
): Promise<string> {
  const bridge = getBridge();
  if (bridge && typeof bridge.invokeAsync === 'function') {
    ensureAndroidAsyncCallback();
    const callId = `ac_${Date.now()}_${++asyncCallSeq}`;
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pendingAsyncCalls.has(callId)) {
          pendingAsyncCalls.delete(callId);
          reject(
            new Error(`Android bridge "${method}" timed out after ${Math.round(timeoutMs / 1000)}s.`)
          );
        }
      }, timeoutMs);
      pendingAsyncCalls.set(callId, { resolve, reject, timer });
      try {
        bridge.invokeAsync(callId, method, JSON.stringify(args));
      } catch (err) {
        pendingAsyncCalls.delete(callId);
        clearTimeout(timer);
        reject(
          err instanceof Error ? err : new Error(`Failed dispatching "${method}" to Android bridge.`)
        );
      }
    });
  }

  if (syncFallback) {
    try {
      return Promise.resolve(syncFallback());
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error(`Native "${method}" failed.`));
    }
  }

  return Promise.reject(new Error(`Android bridge method "${method}" is unavailable.`));
}

export function isRealSmbBridgeAvailable(): boolean {
  const bridge = getBridge();
  return Boolean(
    bridge &&
      bridge.isNativeAndroid?.() &&
      typeof bridge.testSmbShare === 'function' &&
      typeof bridge.smbBeginUpload === 'function' &&
      typeof bridge.smbAppendUploadChunk === 'function' &&
      typeof bridge.smbCommitUpload === 'function'
  );
}

/**
 * Normalizes a drive subfolder such as "/MobileSync/" into "MobileSync" (empty string for share root).
 */
export function normalizeSmbSubfolder(folderPath?: string): string {
  if (!folderPath) return '';
  return folderPath
    .trim()
    .replace(/\\+/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

/**
 * Joins the drive's base folderPath (e.g. "/MobileSync") with a file path (e.g. "/DCIM/Camera/IMG_1.jpg")
 * without duplicating the base prefix or adding leading slashes.
 * Returns forward-slash relative path inside the SMB share: "MobileSync/DCIM/Camera/IMG_1.jpg".
 */
export function buildShareRelativePath(driveFolderPath: string | undefined, filePath: string): string {
  const cleanBase = normalizeSmbSubfolder(driveFolderPath);
  const cleanFile = filePath
    .trim()
    .replace(/\\+/g, '/')
    .replace(/^\/+/, '');

  if (!cleanBase) return cleanFile;
  if (!cleanFile) return cleanBase;
  if (
    cleanFile.toLowerCase() === cleanBase.toLowerCase() ||
    cleanFile.toLowerCase().startsWith(`${cleanBase.toLowerCase()}/`)
  ) {
    return cleanFile;
  }
  return `${cleanBase}/${cleanFile}`;
}

/**
 * Strips the configured drive base folderPath from a remote share path so it aligns with local FileItem.path
 * (e.g., "MobileSync/DCIM/Camera/IMG_1.jpg" -> "/DCIM/Camera/IMG_1.jpg").
 */
export function toLogicalVaultPath(driveFolderPath: string | undefined, shareRelativePath: string): string {
  const cleanBase = normalizeSmbSubfolder(driveFolderPath);
  const cleanRel = shareRelativePath
    .trim()
    .replace(/\\+/g, '/')
    .replace(/^\/+/, '');

  if (cleanBase && cleanRel.toLowerCase().startsWith(`${cleanBase.toLowerCase()}/`)) {
    const trimmed = cleanRel.slice(cleanBase.length);
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  }
  return cleanRel.startsWith('/') ? cleanRel : `/${cleanRel}`;
}

export function formatSmbUncPath(drive: Pick<SMBDriveConfig, 'host' | 'share' | 'folderPath'>, filePath?: string): string {
  const cleanBase = normalizeSmbSubfolder(drive.folderPath);
  const cleanSub = filePath ? buildShareRelativePath(drive.folderPath, filePath) : cleanBase;
  const suffix = cleanSub ? `\\${cleanSub.replace(/\//g, '\\')}` : '';
  return `\\\\${drive.host}\\${drive.share}${suffix}`;
}

export function normalizeSmbCredentials(
  rawUsername: string,
  rawDomain: string,
  isGuest = false
): { username: string; domain: string } {
  if (isGuest) {
    return { username: 'guest', domain: '' };
  }
  const trimmedUser = (rawUsername || '').trim();
  const trimmedDomain = (rawDomain || '').trim();
  const slashIdx = trimmedUser.indexOf('\\');
  if (!trimmedDomain && slashIdx > 0 && slashIdx < trimmedUser.length - 1) {
    return {
      domain: trimmedUser.slice(0, slashIdx).trim(),
      username: trimmedUser.slice(slashIdx + 1).trim(),
    };
  }
  return {
    username: trimmedUser,
    domain: trimmedDomain,
  };
}

function serializeDrivePayload(drive: SMBDriveConfig, resolvedPassword: string | null): string {
  const normalized = normalizeSmbCredentials(drive.username || '', drive.domain || '', Boolean(drive.isGuest));
  return JSON.stringify({
    host: drive.host,
    port: drive.port || 445,
    share: drive.share,
    folderPath: drive.folderPath || '/',
    domain: normalized.domain,
    username: normalized.username,
    password: drive.isGuest ? '' : resolvedPassword || '',
    isGuest: Boolean(drive.isGuest),
    smbDialect: drive.smbDialect || 'SMB 3.1.1',
  });
}

export async function testNativeSmbConnection(
  drive: SMBDriveConfig,
  resolvedPassword: string | null
): Promise<NativeSmbTestResult> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.testSmbShare !== 'function' && !hasAsyncAndroidBridge())) {
    return {
      success: false,
      message: 'Native Android SMB bridge is not available in this environment.',
      latencyMs: 0,
    };
  }

  try {
    const payload = serializeDrivePayload(drive, resolvedPassword);
    const raw = await invokeAndroidAsync(
      'testSmbShare',
      [payload],
      () => bridge.testSmbShare(payload),
      60000
    );
    const parsed = JSON.parse(raw);
    const latencyMs = Number(parsed.latencyMs) || 0;
    const success = Boolean(parsed.success);
    if (!success) {
      return {
        success: false,
        message: parsed.error || `Could not connect or authenticate to \\\\${drive.host}\\${drive.share}.`,
        latencyMs,
      };
    }

    const folderNote = parsed.folderExists
      ? `Target folder "${drive.folderPath || '/'}" verified.`
      : `Target folder "${drive.folderPath || '/'}" will be created automatically on first sync.`;

    return {
      success: true,
      message: `Authenticated & mounted \\\\${drive.host}\\${drive.share} (${parsed.negotiatedDialect || drive.smbDialect}, ${latencyMs}ms). ${folderNote}`,
      latencyMs,
      negotiatedDialect: parsed.negotiatedDialect,
      totalSpaceBytes: typeof parsed.totalSpaceBytes === 'number' && parsed.totalSpaceBytes > 0 ? parsed.totalSpaceBytes : undefined,
      freeSpaceBytes: typeof parsed.freeSpaceBytes === 'number' && parsed.freeSpaceBytes >= 0 ? parsed.freeSpaceBytes : undefined,
      folderExists: Boolean(parsed.folderExists),
    };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Native SMB share test failed.',
      latencyMs: 0,
    };
  }
}

export async function uploadBlobToNativeSmb(
  drive: SMBDriveConfig,
  resolvedPassword: string | null,
  logicalFilePath: string,
  blob: Blob,
  expectedSha256: string,
  onProgress?: (percent: number) => void
): Promise<NativeSmbUploadResult> {
  const bridge = getBridge();
  if (!isRealSmbBridgeAvailable()) {
    return {
      success: false,
      verified: false,
      error: 'Native Android SMB bridge is unavailable.',
    };
  }

  const shareRelPath = buildShareRelativePath(drive.folderPath, logicalFilePath);
  const uploadId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  try {
    const beginRaw = await invokeAndroidAsync(
      'smbBeginUpload',
      [uploadId, blob.size],
      () => bridge.smbBeginUpload(uploadId, blob.size),
      30000
    );
    const beginParsed = JSON.parse(beginRaw || '{}');
    if (!beginParsed.success) {
      return {
        success: false,
        verified: false,
        error: beginParsed.error || 'Failed to initialize SMB upload staging.',
      };
    }

    let offset = 0;
    const total = blob.size;
    while (offset < total) {
      const chunkBase64 = await readBlobChunkBase64(blob, offset, UPLOAD_CHUNK_BYTES);
      const chunkRaw = await invokeAndroidAsync(
        'smbAppendUploadChunk',
        [uploadId, chunkBase64],
        () => bridge.smbAppendUploadChunk(uploadId, chunkBase64),
        60000
      );
      const chunkRes = JSON.parse(chunkRaw || '{}');
      if (!chunkRes.success) {
        try {
          bridge.smbCancelUpload?.(uploadId);
        } catch {}
        return {
          success: false,
          verified: false,
          error: chunkRes.error || 'Failed staging chunk for SMB transfer.',
        };
      }
      offset = Math.min(offset + UPLOAD_CHUNK_BYTES, total);
      if (onProgress && total > 0) {
        onProgress(Math.round((offset / total) * 55) + 15);
      }
    }

    const drivePayload = serializeDrivePayload(drive, resolvedPassword);
    const commitRaw = await invokeAndroidAsync(
      'smbCommitUpload',
      [uploadId, drivePayload, shareRelPath, expectedSha256],
      () => bridge.smbCommitUpload(uploadId, drivePayload, shareRelPath, expectedSha256),
      300000
    );
    const commitRes = JSON.parse(commitRaw || '{}');

    return {
      success: Boolean(commitRes.success),
      verified: Boolean(commitRes.verified),
      remoteChecksum: commitRes.remoteChecksum,
      remoteSize: typeof commitRes.remoteSize === 'number' ? commitRes.remoteSize : undefined,
      smbPath: commitRes.smbPath || shareRelPath,
      folderCreated: commitRes.folderCreated,
      error: commitRes.error,
    };
  } catch (err) {
    try {
      bridge.smbCancelUpload?.(uploadId);
    } catch {}
    return {
      success: false,
      verified: false,
      error: err instanceof Error ? err.message : 'Unexpected SMB upload failure.',
    };
  }
}

export async function listNativeSmbDirectory(
  drive: SMBDriveConfig,
  resolvedPassword: string | null,
  subPath?: string,
  maxDepth = 5
): Promise<NativeSmbListResult> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.smbListRemoteFiles !== 'function' && !hasAsyncAndroidBridge())) {
    return {
      success: false,
      folderExists: false,
      files: [],
      error: 'Native Android SMB listing bridge is unavailable.',
    };
  }

  try {
    const targetSub = subPath !== undefined ? subPath : drive.folderPath || '/';
    const payload = serializeDrivePayload(drive, resolvedPassword);
    const raw = await invokeAndroidAsync(
      'smbListRemoteFiles',
      [payload, targetSub, maxDepth],
      () => bridge.smbListRemoteFiles(payload, targetSub, maxDepth),
      180000
    );
    const parsed = JSON.parse(raw || '{}');
    if (!parsed.success) {
      return {
        success: false,
        folderExists: Boolean(parsed.folderExists),
        files: [],
        error: parsed.error || 'Failed to list files on SMB share.',
      };
    }

    return {
      success: true,
      folderExists: Boolean(parsed.folderExists),
      files: Array.isArray(parsed.files) ? parsed.files : [],
    };
  } catch (err) {
    return {
      success: false,
      folderExists: false,
      files: [],
      error: err instanceof Error ? err.message : 'Failed to query SMB share directory.',
    };
  }
}

export async function deleteNativeSmbFile(
  drive: SMBDriveConfig,
  resolvedPassword: string | null,
  fileOrSharePath: string,
  alreadyShareRelative = false
): Promise<NativeSmbDeleteResult> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.smbDeleteRemoteFile !== 'function' && !hasAsyncAndroidBridge())) {
    return { success: false, error: 'Native Android SMB delete bridge is unavailable.' };
  }

  try {
    const shareRelPath = alreadyShareRelative
      ? fileOrSharePath.replace(/^\/+/, '')
      : buildShareRelativePath(drive.folderPath, fileOrSharePath);
    const payload = serializeDrivePayload(drive, resolvedPassword);
    const raw = await invokeAndroidAsync(
      'smbDeleteRemoteFile',
      [payload, shareRelPath],
      () => bridge.smbDeleteRemoteFile(payload, shareRelPath),
      45000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'SMB file deletion failed.',
    };
  }
}

export async function downloadNativeSmbFile(
  drive: SMBDriveConfig,
  resolvedPassword: string | null,
  fileOrSharePath: string,
  alreadyShareRelative = false
): Promise<{ success: boolean; base64?: string; checksum?: string; size?: number; error?: string }> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.smbDownloadRemoteFile !== 'function' && !hasAsyncAndroidBridge())) {
    return { success: false, error: 'Native Android SMB download bridge is unavailable.' };
  }

  try {
    const shareRelPath = alreadyShareRelative
      ? fileOrSharePath.replace(/^\/+/, '')
      : buildShareRelativePath(drive.folderPath, fileOrSharePath);
    const payload = serializeDrivePayload(drive, resolvedPassword);
    const maxBytes = 25 * 1024 * 1024;
    const raw = await invokeAndroidAsync(
      'smbDownloadRemoteFile',
      [payload, shareRelPath, maxBytes],
      () => bridge.smbDownloadRemoteFile(payload, shareRelPath, maxBytes),
      180000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      base64: parsed.base64,
      checksum: parsed.checksum,
      size: typeof parsed.size === 'number' ? parsed.size : undefined,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to read file from SMB share.',
    };
  }
}

/**
 * Reconciles existing local/remote file lists against the real directory listing returned by the SMB server.
 * Removes phantom remote entries that no longer exist on the SMB share while preserving checksum/metadata for verified files.
 */
export function reconcileRemoteListingWithScan(
  drive: SMBDriveConfig,
  scannedEntries: NativeSmbRemoteEntry[],
  previousRemoteFiles: FileItem[],
  localFiles: FileItem[]
): FileItem[] {
  const prevBySharePath = new Map<string, FileItem>();
  const prevByLogicalPath = new Map<string, FileItem>();
  for (const prev of previousRemoteFiles) {
    if (prev.smbFullPath) {
      prevBySharePath.set(prev.smbFullPath.toLowerCase(), prev);
    }
    prevByLogicalPath.set(prev.path.toLowerCase(), prev);
  }

  const localByPath = new Map<string, FileItem>();
  for (const lf of localFiles) {
    if (!lf.isDeletedOnLocal) {
      localByPath.set(lf.path.toLowerCase(), lf);
    }
  }

  const now = Date.now();
  const nextRemote: FileItem[] = [];

  for (const entry of scannedEntries) {
    if (entry.isDirectory) continue;
    const logicalPath = toLogicalVaultPath(drive.folderPath, entry.path);
    const existingRemote =
      prevBySharePath.get(entry.path.toLowerCase()) ||
      prevByLogicalPath.get(logicalPath.toLowerCase());
    const localMatch = localByPath.get(logicalPath.toLowerCase());

    const classified = classifyFileEntry(entry.name, localMatch?.mimeType);

    const sizeMatchesLocal = Boolean(localMatch && localMatch.size === entry.size);
    const localHasRealChecksum = Boolean(
      localMatch?.checksum && !localMatch.checksum.startsWith('native_pending_')
    );
    const checksum =
      existingRemote && existingRemote.size === entry.size && existingRemote.checksum
        ? existingRemote.checksum
        : sizeMatchesLocal && localHasRealChecksum && localMatch?.checksum
        ? localMatch.checksum
        : `size-${entry.size}-${entry.modifiedAt}`;

    nextRemote.push({
      id: existingRemote?.id || `smb_${drive.id}_${entry.path.replace(/[^a-zA-Z0-9]/g, '_')}`,
      name: entry.name,
      path: logicalPath,
      size: entry.size,
      modifiedAt: entry.modifiedAt || now,
      category: classified.category,
      mimeType:
        existingRemote?.mimeType ||
        localMatch?.mimeType ||
        classified.inferredMimeType,
      checksum,
      thumbnailUrl: existingRemote?.thumbnailUrl || localMatch?.thumbnailUrl,
      mediaMetadata: existingRemote?.mediaMetadata || localMatch?.mediaMetadata,
      smbVerifiedAt: now,
      smbDriveId: drive.id,
      smbFullPath: entry.path,
    });
  }

  return nextRemote;
}

/**
 * Checks whether a remote FileItem belongs strictly to (targetDriveId, targetFolderPath).
 * Prevents backups stored in one subfolder (e.g. /PhoneSync) from causing false SKIPs or
 * unintended mirror deletions in a separate job subfolder (e.g. /PhoneBackup).
 */
export function isRemoteFileInTargetSubfolder(
  rf: FileItem,
  targetDriveId: string,
  targetFolderPath?: string,
  defaultDriveFolderPath?: string
): boolean {
  if (rf.smbDriveId && rf.smbDriveId !== targetDriveId) {
    return false;
  }

  if (rf.smbFullPath && rf.smbFullPath.trim().length > 0) {
    const normActual = normalizeSmbSubfolder(rf.smbFullPath).toLowerCase();
    const expectedRel = normalizeSmbSubfolder(
      buildShareRelativePath(targetFolderPath, rf.path)
    ).toLowerCase();
    return normActual === expectedRel;
  }

  // Legacy entries lacking smbFullPath only match the drive's default folder
  if (defaultDriveFolderPath !== undefined) {
    return (
      normalizeSmbSubfolder(targetFolderPath).toLowerCase() ===
      normalizeSmbSubfolder(defaultDriveFolderPath).toLowerCase()
    );
  }

  return !rf.smbDriveId || rf.smbDriveId === targetDriveId;
}

/**
 * Filters cached remoteFiles to only records belonging to the target SMB drive + subfolder.
 */
export function filterRemoteFilesForTarget(
  remoteFiles: FileItem[],
  targetDriveId: string,
  targetFolderPath?: string,
  defaultDriveFolderPath?: string
): FileItem[] {
  return remoteFiles.filter(rf =>
    isRemoteFileInTargetSubfolder(rf, targetDriveId, targetFolderPath, defaultDriveFolderPath)
  );
}

/**
 * Replaces remote file records for (targetDriveId, targetFolderPath) with updatedTargetFiles
 * while preserving verified records belonging to other drives or other subfolders.
 */
export function mergeRemoteFilesForTarget(
  allRemoteFiles: FileItem[],
  updatedTargetFiles: FileItem[],
  targetDriveId: string,
  targetFolderPath?: string,
  defaultDriveFolderPath?: string
): FileItem[] {
  const preservedOthers = allRemoteFiles.filter(
    rf => !isRemoteFileInTargetSubfolder(rf, targetDriveId, targetFolderPath, defaultDriveFolderPath)
  );

  const seenKeys = new Set<string>();
  const combined: FileItem[] = [];

  for (const item of [...updatedTargetFiles, ...preservedOthers]) {
    const key = `${item.smbDriveId || targetDriveId}::${normalizeSmbSubfolder(
      item.smbFullPath || item.path
    ).toLowerCase()}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      combined.push(item);
    }
  }

  return combined;
}

export interface NativeDeviceFileEntry {
  id: string;
  nativeUri: string;
  name: string;
  path: string;
  size: number;
  modifiedAt: number;
  takenAt?: number;
  mimeType: string;
  category?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
}

export interface NativeMediaPermissionStatus {
  isNative: boolean;
  granted: boolean;
  sdkInt: number;
}

export interface NativeDeviceScanStats {
  rawCandidates: number;
  duplicatePathsRemoved: number;
  excludedCacheOrTrashCount: number;
  excludedMessagingCount: number;
  excludedMessagingBytes: number;
  includeMessagingMedia: boolean;
}

export interface NativeDeviceScanResult {
  success: boolean;
  permissionGranted: boolean;
  files: NativeDeviceFileEntry[];
  stats?: NativeDeviceScanStats;
  error?: string;
}

export interface NativeSmbNativeUploadResult extends NativeSmbUploadResult {
  sourceChecksum?: string;
}

export function isHexSha256(checksum?: string): boolean {
  return typeof checksum === 'string' && /^[0-9a-f]{64}$/i.test(checksum.trim());
}

export function getNativeMediaPermissionStatus(): NativeMediaPermissionStatus {
  const bridge = getBridge();
  if (!bridge || !bridge.isNativeAndroid?.()) {
    return { isNative: false, granted: true, sdkInt: 0 };
  }
  if (typeof bridge.getMediaPermissionStatus !== 'function') {
    return { isNative: true, granted: false, sdkInt: 0 };
  }
  try {
    const raw = bridge.getMediaPermissionStatus();
    const parsed = JSON.parse(raw || '{}');
    return {
      isNative: true,
      granted: Boolean(parsed.granted),
      sdkInt: Number(parsed.sdkInt) || 0,
    };
  } catch {
    return { isNative: true, granted: false, sdkInt: 0 };
  }
}

export function requestNativeMediaPermission(): void {
  const bridge = getBridge();
  try {
    if (bridge && typeof bridge.requestMediaPermission === 'function') {
      bridge.requestMediaPermission();
    } else if (bridge && typeof bridge.requestStoragePermission === 'function') {
      bridge.requestStoragePermission();
    }
  } catch {}
}

export async function scanNativeDeviceCatalog(
  categoryFilter = 'all',
  maxItems = 1200,
  options?: { includeMessagingMedia?: boolean }
): Promise<NativeDeviceScanResult> {
  const bridge = getBridge();
  const useScoped = Boolean(options?.includeMessagingMedia);
  if (
    !bridge ||
    (typeof bridge.scanNativeDeviceMedia !== 'function' &&
      typeof bridge.scanNativeDeviceMediaScoped !== 'function' &&
      !hasAsyncAndroidBridge())
  ) {
    return {
      success: false,
      permissionGranted: true,
      files: [],
      error: 'Native Android device media scanner is unavailable.',
    };
  }

  try {
    const raw = useScoped
      ? await invokeAndroidAsync(
          'scanNativeDeviceMediaScoped',
          [categoryFilter, maxItems, true],
          () =>
            typeof bridge.scanNativeDeviceMediaScoped === 'function'
              ? bridge.scanNativeDeviceMediaScoped(categoryFilter, maxItems, true)
              : bridge.scanNativeDeviceMedia(categoryFilter, maxItems),
          45000
        )
      : await invokeAndroidAsync(
          'scanNativeDeviceMedia',
          [categoryFilter, maxItems],
          () => bridge.scanNativeDeviceMedia(categoryFilter, maxItems),
          45000
        );
    const parsed = JSON.parse(raw || '{}');
    const rawStats = parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : undefined;
    return {
      success: Boolean(parsed.success),
      permissionGranted: Boolean(parsed.permissionGranted),
      files: Array.isArray(parsed.files) ? parsed.files : [],
      stats: rawStats
        ? {
            rawCandidates: Number(rawStats.rawCandidates) || 0,
            duplicatePathsRemoved: Number(rawStats.duplicatePathsRemoved) || 0,
            excludedCacheOrTrashCount: Number(rawStats.excludedCacheOrTrashCount) || 0,
            excludedMessagingCount: Number(rawStats.excludedMessagingCount) || 0,
            excludedMessagingBytes: Number(rawStats.excludedMessagingBytes) || 0,
            includeMessagingMedia: Boolean(rawStats.includeMessagingMedia),
          }
        : undefined,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      permissionGranted: false,
      files: [],
      error: err instanceof Error ? err.message : 'Native device media scan failed.',
    };
  }
}

export async function computeNativeFileSha256(sourceRef: string): Promise<{
  success: boolean;
  checksum?: string;
  size?: number;
  error?: string;
}> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.computeNativeFileSha256 !== 'function' && !hasAsyncAndroidBridge())) {
    return { success: false, error: 'Native SHA-256 bridge is unavailable.' };
  }

  try {
    const raw = await invokeAndroidAsync(
      'computeNativeFileSha256',
      [sourceRef],
      () => bridge.computeNativeFileSha256(sourceRef),
      300000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      checksum: typeof parsed.checksum === 'string' ? parsed.checksum : undefined,
      size: typeof parsed.size === 'number' ? parsed.size : undefined,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed hashing native device file.',
    };
  }
}

export async function uploadNativeFileToSmb(
  drive: SMBDriveConfig,
  resolvedPassword: string | null,
  logicalFilePath: string,
  sourceRef: string,
  expectedSha256?: string
): Promise<NativeSmbNativeUploadResult> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.smbUploadNativeFile !== 'function' && !hasAsyncAndroidBridge())) {
    return {
      success: false,
      verified: false,
      error: 'Native Android streaming SMB upload bridge is unavailable.',
    };
  }

  const shareRelPath = buildShareRelativePath(drive.folderPath, logicalFilePath);
  try {
    const drivePayload = serializeDrivePayload(drive, resolvedPassword);
    const expected = expectedSha256 || '';
    const raw = await invokeAndroidAsync(
      'smbUploadNativeFile',
      [drivePayload, sourceRef, shareRelPath, expected],
      () => bridge.smbUploadNativeFile(drivePayload, sourceRef, shareRelPath, expected),
      300000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      verified: Boolean(parsed.verified),
      sourceChecksum: typeof parsed.sourceChecksum === 'string' ? parsed.sourceChecksum : undefined,
      remoteChecksum: typeof parsed.remoteChecksum === 'string' ? parsed.remoteChecksum : undefined,
      remoteSize: typeof parsed.remoteSize === 'number' ? parsed.remoteSize : undefined,
      smbPath: parsed.smbPath || shareRelPath,
      folderCreated: parsed.folderCreated,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      verified: false,
      error: err instanceof Error ? err.message : 'Native SMB file upload failed.',
    };
  }
}

function inferNativeMediaSource(logicalPath: string): {
  sourceOrigin: 'phone_camera' | 'phone_screenshots';
  sourceLabel: string;
} {
  const lower = logicalPath.toLowerCase();
  if (lower.includes('/screenshots/') || lower.includes('screenshot')) {
    return { sourceOrigin: 'phone_screenshots', sourceLabel: 'Screenshots' };
  }
  if (lower.startsWith('/download/') || lower.startsWith('/downloads/')) {
    return { sourceOrigin: 'phone_camera', sourceLabel: 'Downloads' };
  }
  if (
    lower.includes('/android/media/') ||
    lower.includes('/whatsapp/') ||
    lower.includes('/telegram/') ||
    lower.includes('/signal/') ||
    lower.includes('/viber/')
  ) {
    return { sourceOrigin: 'phone_camera', sourceLabel: 'Messaging Apps' };
  }
  if (lower.startsWith('/movies/')) {
    return { sourceOrigin: 'phone_camera', sourceLabel: 'Movies & Screen Rec' };
  }
  return { sourceOrigin: 'phone_camera', sourceLabel: 'Phone Camera' };
}

/**
 * Merges freshly discovered native Android MediaStore/filesystem files into the local catalog
 * while deduplicating canonical logical paths across MediaStore and filesystem sources,
 * preserving manually imported IndexedDB items, verified SHA-256 hashes, and selection state.
 */
export function mergeLocalWithNativeDeviceFiles(
  existingLocalFiles: FileItem[],
  scannedNativeEntries: NativeDeviceFileEntry[],
  options?: {
    removeMissingNative?: boolean;
    cachedReceipts?: Record<string, { checksum: string; size: number; modifiedAt: number }>;
  }
): FileItem[] {
  const byUri = new Map<string, FileItem>();
  const byId = new Map<string, FileItem>();
  const byPath = new Map<string, FileItem>();

  for (const lf of existingLocalFiles) {
    if (lf.nativeUri) {
      byUri.set(lf.nativeUri, lf);
    }
    byId.set(lf.id, lf);
    const lowerPath = lf.path.trim().toLowerCase();
    const prevByPath = byPath.get(lowerPath);
    if (!prevByPath || (lf.nativeUri?.startsWith('content://') && !prevByPath.nativeUri?.startsWith('content://'))) {
      byPath.set(lowerPath, lf);
    }
  }

  // Deduplicate incoming scannedNativeEntries by canonical lowercase path before merging,
  // preferring content:// MediaStore items over duplicate raw filesystem entries.
  const dedupedScanned: NativeDeviceFileEntry[] = [];
  const scannedPathToIndex = new Map<string, number>();
  const scannedUrisSeen = new Set<string>();

  for (const entry of scannedNativeEntries) {
    if (!entry || !entry.nativeUri || !entry.name || !entry.path) continue;
    const normalizedPath = entry.path.startsWith('/') ? entry.path : `/${entry.path}`;
    const lowerPath = normalizedPath.toLowerCase();
    if (scannedUrisSeen.has(entry.nativeUri)) continue;

    const existingIdx = scannedPathToIndex.get(lowerPath);
    if (existingIdx !== undefined) {
      const prevEntry = dedupedScanned[existingIdx];
      const entryIsContent = entry.nativeUri.startsWith('content://');
      const prevIsContent = prevEntry.nativeUri.startsWith('content://');
      if (entryIsContent && !prevIsContent) {
        dedupedScanned[existingIdx] = { ...entry, path: normalizedPath };
        scannedUrisSeen.add(entry.nativeUri);
      }
      continue;
    }

    scannedUrisSeen.add(entry.nativeUri);
    scannedPathToIndex.set(lowerPath, dedupedScanned.length);
    dedupedScanned.push({ ...entry, path: normalizedPath });
  }

  const mergedNative: FileItem[] = [];
  const consumedIds = new Set<string>();
  const consumedPaths = new Set<string>();
  const consumedUris = new Set<string>();

  for (const entry of dedupedScanned) {
    const normalizedPath = entry.path;
    const lowerPath = normalizedPath.toLowerCase();
    const existing =
      byUri.get(entry.nativeUri) ||
      byId.get(entry.id) ||
      byPath.get(lowerPath);

    if (existing) {
      consumedIds.add(existing.id);
      if (existing.nativeUri) consumedUris.add(existing.nativeUri);
      consumedPaths.add(existing.path.trim().toLowerCase());
    }
    consumedUris.add(entry.nativeUri);
    consumedPaths.add(lowerPath);

    const classified = classifyFileEntry(entry.name, entry.mimeType);
    const resolvedCategory =
      entry.category === 'photos' ? 'photos' : classified.category;

    const modifiedMs = entry.modifiedAt || Date.now();
    const sameFileUnchanged = Boolean(
      existing &&
        existing.size === entry.size &&
        Math.abs((existing.modifiedAt || 0) - modifiedMs) <= 2000
    );

    let resolvedChecksum =
      sameFileUnchanged && isHexSha256(existing?.checksum) ? existing!.checksum : '';

    if (!resolvedChecksum && options?.cachedReceipts) {
      const candidates = [
        options.cachedReceipts[`uri::${entry.nativeUri}`],
        options.cachedReceipts[`path::${lowerPath}`],
      ];
      for (const rec of candidates) {
        if (
          rec &&
          isHexSha256(rec.checksum) &&
          rec.size === entry.size &&
          (!rec.modifiedAt || Math.abs(rec.modifiedAt - modifiedMs) <= 2000)
        ) {
          resolvedChecksum = rec.checksum;
          break;
        }
      }
    }

    const checksum =
      resolvedChecksum || `native_pending_${entry.id}_${entry.size}_${modifiedMs}`;

    const isVisualMedia =
      resolvedCategory === 'photos' ||
      (entry.mimeType || '').startsWith('image/') ||
      (entry.mimeType || '').startsWith('video/');

    const srcMeta = inferNativeMediaSource(normalizedPath);

    mergedNative.push({
      id: existing?.id && !existing.nativeUri ? entry.id : existing?.id || entry.id,
      nativeUri: entry.nativeUri,
      name: entry.name,
      path: normalizedPath,
      size: entry.size,
      modifiedAt: modifiedMs,
      category: resolvedCategory,
      mimeType: entry.mimeType || classified.inferredMimeType,
      checksum,
      thumbnailUrl: existing?.thumbnailUrl,
      selected: existing?.selected ?? false,
      isDeletedOnLocal: sameFileUnchanged ? existing?.isDeletedOnLocal : false,
      mediaMetadata: isVisualMedia
        ? {
            ...(existing?.mediaMetadata || {}),
            ...(entry.width ? { width: entry.width } : {}),
            ...(entry.height ? { height: entry.height } : {}),
            ...(entry.durationSeconds ? { durationSeconds: entry.durationSeconds } : {}),
            takenAt: entry.takenAt || existing?.mediaMetadata?.takenAt || modifiedMs,
            sourceOrigin: srcMeta.sourceOrigin,
            sourceLabel: srcMeta.sourceLabel,
          }
        : existing?.mediaMetadata,
    });
  }

  const seenPreservedPaths = new Set<string>(consumedPaths);
  const preservedExisting = existingLocalFiles.filter(lf => {
    if (consumedIds.has(lf.id)) return false;
    if (lf.nativeUri && consumedUris.has(lf.nativeUri)) return false;
    const lowerPath = lf.path.trim().toLowerCase();
    if (seenPreservedPaths.has(lowerPath)) return false;
    // Keep manually imported IndexedDB items unless replaced above
    if (!lf.nativeUri) {
      seenPreservedPaths.add(lowerPath);
      return true;
    }
    // If doing a full scan cleanly, drop native entries that no longer exist on the phone
    if (options?.removeMissingNative) {
      return false;
    }
    seenPreservedPaths.add(lowerPath);
    return true;
  });

  return [...mergedNative, ...preservedExisting];
}

export async function deleteNativeDeviceFile(sourceRef: string): Promise<{
  success: boolean;
  needsAllFilesAccess?: boolean;
  method?: string;
  error?: string;
}> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.deleteNativeDeviceFile !== 'function' && !hasAsyncAndroidBridge())) {
    return {
      success: false,
      error: 'Native Android file deletion bridge is unavailable.',
    };
  }

  try {
    const raw = await invokeAndroidAsync(
      'deleteNativeDeviceFile',
      [sourceRef],
      () => bridge.deleteNativeDeviceFile(sourceRef),
      45000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      needsAllFilesAccess: Boolean(parsed.needsAllFilesAccess),
      method: parsed.method,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Native Android deletion failed.',
    };
  }
}

export function getAllFilesAccessStatus(): {
  isNative: boolean;
  granted: boolean;
  sdkInt: number;
} {
  const bridge = getBridge();
  if (!bridge || !bridge.isNativeAndroid?.()) {
    return { isNative: false, granted: true, sdkInt: 0 };
  }
  if (typeof bridge.getAllFilesAccessStatus !== 'function') {
    return { isNative: true, granted: false, sdkInt: 0 };
  }
  try {
    const raw = bridge.getAllFilesAccessStatus();
    const parsed = JSON.parse(raw || '{}');
    return {
      isNative: true,
      granted: Boolean(parsed.granted),
      sdkInt: Number(parsed.sdkInt) || 0,
    };
  } catch {
    return { isNative: true, granted: false, sdkInt: 0 };
  }
}

export function requestAllFilesAccessPermission(): boolean {
  const bridge = getBridge();
  if (!bridge || typeof bridge.requestAllFilesAccessPermission !== 'function') {
    return false;
  }
  try {
    return Boolean(bridge.requestAllFilesAccessPermission());
  } catch {
    return false;
  }
}

export async function computeRemoteSmbFileSha256(
  drive: SMBDriveConfig,
  resolvedPassword: string | null,
  fileOrSharePath: string,
  alreadyShareRelative = false
): Promise<{ success: boolean; checksum?: string; size?: number; error?: string }> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.smbComputeRemoteFileSha256 !== 'function' && !hasAsyncAndroidBridge())) {
    return {
      success: false,
      error: 'Native Android SMB checksum streaming bridge is unavailable.',
    };
  }

  try {
    const shareRelPath = alreadyShareRelative
      ? fileOrSharePath.replace(/^\/+/, '')
      : buildShareRelativePath(drive.folderPath, fileOrSharePath);
    const payload = serializeDrivePayload(drive, resolvedPassword);
    const raw = await invokeAndroidAsync(
      'smbComputeRemoteFileSha256',
      [payload, shareRelPath],
      () => bridge.smbComputeRemoteFileSha256(payload, shareRelPath),
      300000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      checksum: typeof parsed.checksum === 'string' ? parsed.checksum : undefined,
      size: typeof parsed.size === 'number' ? parsed.size : undefined,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed hashing remote SMB file.',
    };
  }
}

export interface TailscaleNativeStatus {
  isNative: boolean;
  installed: boolean;
  tunnelActive: boolean;
  vpnActive?: boolean;
  tailscaleCgnatActive?: boolean;
  tailscaleIp?: string;
}

export interface TailscaleConnectResult {
  success: boolean;
  isNative: boolean;
  installed: boolean;
  alreadyActive: boolean;
  startedIntent: boolean;
  tunnelActive: boolean;
  hostReachable?: boolean;
  tailscaleIp?: string;
  waitedMs?: number;
  error?: string;
}

export function getNativeTailscaleStatus(): TailscaleNativeStatus {
  const bridge = getBridge();
  if (!bridge || !bridge.isNativeAndroid?.() || typeof bridge.getTailscaleStatus !== 'function') {
    return {
      isNative: false,
      installed: false,
      tunnelActive: false,
    };
  }
  try {
    const parsed = JSON.parse(bridge.getTailscaleStatus() || '{}');
    return {
      isNative: true,
      installed: Boolean(parsed.installed),
      tunnelActive: Boolean(parsed.tunnelActive),
      vpnActive: Boolean(parsed.vpnActive),
      tailscaleCgnatActive: Boolean(parsed.tailscaleCgnatActive),
      tailscaleIp: typeof parsed.tailscaleIp === 'string' && parsed.tailscaleIp ? parsed.tailscaleIp : undefined,
    };
  } catch {
    return {
      isNative: true,
      installed: false,
      tunnelActive: false,
    };
  }
}

export async function connectNativeTailscale(
  probeHost = '',
  probePort = 445,
  timeoutMs = 15000
): Promise<TailscaleConnectResult> {
  const bridge = getBridge();
  if (
    !bridge ||
    !bridge.isNativeAndroid?.() ||
    (typeof bridge.connectTailscale !== 'function' && !hasAsyncAndroidBridge())
  ) {
    return {
      success: false,
      isNative: false,
      installed: false,
      alreadyActive: false,
      startedIntent: false,
      tunnelActive: false,
      error: 'Native Android Tailscale bridge is unavailable in browser preview.',
    };
  }
  try {
    const raw = await invokeAndroidAsync(
      'connectTailscale',
      [probeHost || '', probePort || 445, timeoutMs],
      () => bridge.connectTailscale(probeHost || '', probePort || 445, timeoutMs),
      Math.max(30000, timeoutMs + 10000)
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      isNative: true,
      installed: Boolean(parsed.installed),
      alreadyActive: Boolean(parsed.alreadyActive),
      startedIntent: Boolean(parsed.startedIntent),
      tunnelActive: Boolean(parsed.tunnelActive),
      hostReachable: parsed.hostReachable !== undefined ? Boolean(parsed.hostReachable) : undefined,
      tailscaleIp: typeof parsed.tailscaleIp === 'string' && parsed.tailscaleIp ? parsed.tailscaleIp : undefined,
      waitedMs: typeof parsed.waitedMs === 'number' ? parsed.waitedMs : undefined,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      isNative: true,
      installed: false,
      alreadyActive: false,
      startedIntent: false,
      tunnelActive: false,
      error: err instanceof Error ? err.message : 'Failed invoking Tailscale connect broadcast.',
    };
  }
}

export async function disconnectNativeTailscale(): Promise<{
  success: boolean;
  isNative: boolean;
  installed: boolean;
  tunnelActive?: boolean;
  error?: string;
}> {
  const bridge = getBridge();
  if (
    !bridge ||
    !bridge.isNativeAndroid?.() ||
    (typeof bridge.disconnectTailscale !== 'function' && !hasAsyncAndroidBridge())
  ) {
    return {
      success: false,
      isNative: false,
      installed: false,
      error: 'Native Android Tailscale bridge is unavailable in browser preview.',
    };
  }
  try {
    const raw = await invokeAndroidAsync(
      'disconnectTailscale',
      [],
      () => bridge.disconnectTailscale(),
      15000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      isNative: true,
      installed: Boolean(parsed.installed),
      tunnelActive: parsed.tunnelActive !== undefined ? Boolean(parsed.tunnelActive) : undefined,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      isNative: true,
      installed: false,
      error: err instanceof Error ? err.message : 'Failed invoking Tailscale disconnect broadcast.',
    };
  }
}

export async function probeNativeHostReachability(
  host: string,
  port = 445
): Promise<{ reachable: boolean; latencyMs: number; error?: string }> {
  const bridge = getBridge();
  if (
    !bridge ||
    (typeof bridge.probeHostReachability !== 'function' && !hasAsyncAndroidBridge())
  ) {
    return {
      reachable: false,
      latencyMs: 0,
      error: 'Native host probe bridge unavailable.',
    };
  }
  try {
    const raw = await invokeAndroidAsync(
      'probeHostReachability',
      [host, port],
      () => bridge.probeHostReachability(host, port),
      15000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      reachable: Boolean(parsed.reachable),
      latencyMs: Number(parsed.latencyMs) || 0,
      error: parsed.error,
    };
  } catch (err) {
    return {
      reachable: false,
      latencyMs: 0,
      error: err instanceof Error ? err.message : 'Host reachability probe failed.',
    };
  }
}

export interface NativeNotificationStatus {
  isNative: boolean;
  sdkInt: number;
  permissionRequired: boolean;
  permissionGranted: boolean;
  systemNotificationsEnabled: boolean;
}

export function getNativeNotificationStatus(): NativeNotificationStatus {
  const bridge = getBridge();
  if (
    bridge &&
    bridge.isNativeAndroid?.() &&
    typeof bridge.getNotificationPermissionStatus === 'function'
  ) {
    try {
      const parsed = JSON.parse(bridge.getNotificationPermissionStatus() || '{}');
      return {
        isNative: true,
        sdkInt: Number(parsed.sdkInt) || 0,
        permissionRequired: Boolean(parsed.permissionRequired),
        permissionGranted: Boolean(parsed.permissionGranted),
        systemNotificationsEnabled: parsed.systemNotificationsEnabled !== false,
      };
    } catch {
      return {
        isNative: true,
        sdkInt: 0,
        permissionRequired: false,
        permissionGranted: false,
        systemNotificationsEnabled: true,
      };
    }
  }

  const webGranted =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    window.Notification.permission === 'granted';
  return {
    isNative: false,
    sdkInt: 0,
    permissionRequired: typeof window !== 'undefined' && 'Notification' in window,
    permissionGranted: webGranted,
    systemNotificationsEnabled: true,
  };
}

export async function requestNativeNotificationPermission(): Promise<NativeNotificationStatus> {
  const bridge = getBridge();
  if (
    bridge &&
    bridge.isNativeAndroid?.() &&
    typeof bridge.requestNotificationPermission === 'function'
  ) {
    try {
      bridge.requestNotificationPermission();
      await new Promise((r) => setTimeout(r, 400));
    } catch {
      // ignore and re-read status
    }
    return getNativeNotificationStatus();
  }

  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    typeof window.Notification.requestPermission === 'function'
  ) {
    try {
      await window.Notification.requestPermission();
    } catch {
      // ignore
    }
  }
  return getNativeNotificationStatus();
}

export function openNativeNotificationSettings(): boolean {
  const bridge = getBridge();
  if (
    bridge &&
    bridge.isNativeAndroid?.() &&
    typeof bridge.openNotificationSettings === 'function'
  ) {
    try {
      return Boolean(bridge.openNotificationSettings());
    } catch {
      return false;
    }
  }
  return false;
}

export async function postNativeSyncNotification(payload: {
  title: string;
  body: string;
  channelId?: string;
  notificationId?: number;
  tag?: string;
}): Promise<{ success: boolean; method: 'android' | 'web' | 'none'; error?: string }> {
  const bridge = getBridge();
  if (
    bridge &&
    bridge.isNativeAndroid?.() &&
    (typeof bridge.postSyncNotification === 'function' || hasAsyncAndroidBridge())
  ) {
    try {
      const jsonArg = JSON.stringify(payload);
      const raw = hasAsyncAndroidBridge()
        ? await invokeAndroidAsync(
            'postSyncNotification',
            [jsonArg],
            () => bridge.postSyncNotification(jsonArg),
            10000
          )
        : bridge.postSyncNotification(jsonArg);
      const parsed = JSON.parse(raw || '{}');
      return {
        success: Boolean(parsed.success),
        method: 'android',
        error: parsed.error,
      };
    } catch (err) {
      return {
        success: false,
        method: 'android',
        error: err instanceof Error ? err.message : 'Failed posting Android notification.',
      };
    }
  }

  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    window.Notification.permission === 'granted'
  ) {
    try {
      new window.Notification(payload.title, {
        body: payload.body,
        tag: payload.tag,
      });
      return { success: true, method: 'web' };
    } catch (err) {
      return {
        success: false,
        method: 'web',
        error: err instanceof Error ? err.message : 'Failed showing browser notification.',
      };
    }
  }

  return {
    success: false,
    method: 'none',
    error: 'Notifications are available in the installed Android APK or when browser notifications are enabled.',
  };
}

export function getPhoneBackupPermissionStatusNative(): import('../types/sync').PhoneBackupPermissionStatus {
  const bridge = getBridge();
  if (bridge && bridge.isNativeAndroid?.() && typeof bridge.getPhoneBackupPermissionStatus === 'function') {
    try {
      const raw = JSON.parse(bridge.getPhoneBackupPermissionStatus() || '{}');
      return {
        isNative: Boolean(raw.isNative),
        sdkInt: typeof raw.sdkInt === 'number' ? raw.sdkInt : undefined,
        contactsGranted: Boolean(raw.contactsGranted),
        contactsReadGranted: Boolean(raw.contactsReadGranted),
        contactsWriteGranted: Boolean(raw.contactsWriteGranted),
        callLogGranted: Boolean(raw.callLogGranted),
        callLogReadGranted: Boolean(raw.callLogReadGranted),
        callLogWriteGranted: Boolean(raw.callLogWriteGranted),
        smsReadGranted: Boolean(raw.smsReadGranted),
        writeSettingsGranted: Boolean(raw.writeSettingsGranted),
        allFilesAccessGranted: Boolean(raw.allFilesAccessGranted),
        isDefaultSmsApp: Boolean(raw.isDefaultSmsApp),
      };
    } catch {
      // Fallback below
    }
  }
  return {
    isNative: false,
    contactsGranted: false,
    contactsReadGranted: false,
    contactsWriteGranted: false,
    callLogGranted: false,
    callLogReadGranted: false,
    callLogWriteGranted: false,
    smsReadGranted: false,
    writeSettingsGranted: false,
    allFilesAccessGranted: false,
    isDefaultSmsApp: false,
  };
}

export function requestPhoneBackupPermissionsNative(): boolean {
  const bridge = getBridge();
  if (bridge && typeof bridge.requestPhoneBackupPermissions === 'function') {
    try {
      bridge.requestPhoneBackupPermissions();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function openWriteSystemSettingsNative(): boolean {
  const bridge = getBridge();
  if (bridge && typeof bridge.openWriteSystemSettings === 'function') {
    try {
      return Boolean(bridge.openWriteSystemSettings());
    } catch {
      return false;
    }
  }
  return false;
}

export async function exportPhoneSystemSnapshotNative(
  drive: SMBDriveConfig,
  resolvedPassword: string | null,
  remoteDirPath: string,
  options: Partial<import('../types/sync').PhoneBackupOptions>
): Promise<{
  success: boolean;
  snapshotPath?: string;
  snapshotSha256?: string;
  snapshotBytes?: number;
  vcfPath?: string;
  vcfSha256?: string;
  vcfBytes?: number;
  apksExported?: number;
  counts?: import('../types/sync').PhoneSnapshotCounts;
  error?: string;
}> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.exportPhoneSystemSnapshotToSmb !== 'function' && !hasAsyncAndroidBridge())) {
    return {
      success: false,
      error: 'Phone snapshot export requires the installed Android APK.',
    };
  }
  try {
    const drivePayload = serializeDrivePayload(drive, resolvedPassword);
    const optsPayload = JSON.stringify(options || {});
    const shareRelDir = buildShareRelativePath(drive.folderPath, remoteDirPath);
    const raw = await invokeAndroidAsync(
      'exportPhoneSystemSnapshotToSmb',
      [drivePayload, shareRelDir, optsPayload],
      () => bridge.exportPhoneSystemSnapshotToSmb(drivePayload, shareRelDir, optsPayload),
      240000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      snapshotPath: parsed.snapshotPath,
      snapshotSha256: parsed.snapshotSha256,
      snapshotBytes: typeof parsed.snapshotBytes === 'number' ? parsed.snapshotBytes : undefined,
      vcfPath: parsed.vcfPath,
      vcfSha256: parsed.vcfSha256,
      vcfBytes: typeof parsed.vcfBytes === 'number' ? parsed.vcfBytes : undefined,
      apksExported: typeof parsed.apksExported === 'number' ? parsed.apksExported : 0,
      counts: parsed.counts,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed exporting Android system snapshot.',
    };
  }
}

export async function readRemoteTextFileNative(
  drive: SMBDriveConfig,
  resolvedPassword: string | null,
  shareRelPath: string,
  maxBytes = 50 * 1024 * 1024
): Promise<{ success: boolean; text?: string; checksum?: string; size?: number; error?: string }> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.smbReadRemoteTextFile !== 'function' && !hasAsyncAndroidBridge())) {
    return {
      success: false,
      error: 'Reading SMB files requires the installed Android APK.',
    };
  }
  try {
    const drivePayload = serializeDrivePayload(drive, resolvedPassword);
    const cleanShareRel = shareRelPath.replace(/^\/+/, '');
    const raw = await invokeAndroidAsync(
      'smbReadRemoteTextFile',
      [drivePayload, cleanShareRel, maxBytes],
      () => bridge.smbReadRemoteTextFile(drivePayload, cleanShareRel, maxBytes),
      120000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      text: parsed.text,
      checksum: parsed.checksum,
      size: typeof parsed.size === 'number' ? parsed.size : undefined,
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed reading remote SMB file.',
    };
  }
}

export async function restoreSmbFileToPhoneNative(
  drive: SMBDriveConfig,
  resolvedPassword: string | null,
  shareRelPath: string,
  targetLocalRelPath: string,
  conflictPolicy: import('../types/sync').RestoreConflictPolicy = 'skip',
  expectedSha256 = ''
): Promise<{
  success: boolean;
  action?: 'restored' | 'skipped';
  localPath?: string;
  size?: number;
  checksum?: string;
  verified?: boolean;
  needsAllFilesAccess?: boolean;
  error?: string;
}> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.smbRestoreFileToPhone !== 'function' && !hasAsyncAndroidBridge())) {
    return {
      success: false,
      error: 'Streaming SMB restore requires the installed Android APK.',
    };
  }
  try {
    const drivePayload = serializeDrivePayload(drive, resolvedPassword);
    const cleanShareRel = shareRelPath.replace(/^\/+/, '');
    const cleanLocalRel = targetLocalRelPath.replace(/^\/+/, '');
    const raw = await invokeAndroidAsync(
      'smbRestoreFileToPhone',
      [drivePayload, cleanShareRel, cleanLocalRel, conflictPolicy, expectedSha256],
      () =>
        bridge.smbRestoreFileToPhone(
          drivePayload,
          cleanShareRel,
          cleanLocalRel,
          conflictPolicy,
          expectedSha256
        ),
      600000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      action: parsed.action,
      localPath: parsed.localPath,
      size: typeof parsed.size === 'number' ? parsed.size : undefined,
      checksum: parsed.checksum,
      verified: Boolean(parsed.verified),
      needsAllFilesAccess: Boolean(parsed.needsAllFilesAccess),
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed restoring file from SMB share.',
    };
  }
}

export async function restorePhoneSystemSnapshotNative(
  drive: SMBDriveConfig,
  resolvedPassword: string | null,
  snapshotShareRelPath: string,
  options: {
    restoreContacts: boolean;
    restoreCallLogs: boolean;
    restoreSystemSettings: boolean;
    exportSmsArchive: boolean;
  }
): Promise<import('../types/sync').PhoneSystemSnapshotRestoreResult> {
  const bridge = getBridge();
  if (!bridge || (typeof bridge.restorePhoneSystemSnapshotFromSmb !== 'function' && !hasAsyncAndroidBridge())) {
    return {
      success: false,
      contactsRestored: 0,
      contactsSkipped: 0,
      callLogsRestored: 0,
      callLogsSkipped: 0,
      settingsApplied: 0,
      smsSavedCount: 0,
      warnings: [],
      error: 'Restoring Android phone snapshots requires the installed Android APK.',
    };
  }
  try {
    const drivePayload = serializeDrivePayload(drive, resolvedPassword);
    const cleanShareRel = snapshotShareRelPath.replace(/^\/+/, '');
    const optsJson = JSON.stringify(options);
    const raw = await invokeAndroidAsync(
      'restorePhoneSystemSnapshotFromSmb',
      [drivePayload, cleanShareRel, optsJson],
      () => bridge.restorePhoneSystemSnapshotFromSmb(drivePayload, cleanShareRel, optsJson),
      240000
    );
    const parsed = JSON.parse(raw || '{}');
    return {
      success: Boolean(parsed.success),
      contactsRestored: Number(parsed.contactsRestored) || 0,
      contactsSkipped: Number(parsed.contactsSkipped) || 0,
      callLogsRestored: Number(parsed.callLogsRestored) || 0,
      callLogsSkipped: Number(parsed.callLogsSkipped) || 0,
      settingsApplied: Number(parsed.settingsApplied) || 0,
      smsSavedCount: Number(parsed.smsSavedCount) || 0,
      smsSavedPath: parsed.smsSavedPath || '',
      warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
      error: parsed.error,
    };
  } catch (err) {
    return {
      success: false,
      contactsRestored: 0,
      contactsSkipped: 0,
      callLogsRestored: 0,
      callLogsSkipped: 0,
      settingsApplied: 0,
      smsSavedCount: 0,
      warnings: [],
      error: err instanceof Error ? err.message : 'Failed restoring phone snapshot.',
    };
  }
}

export interface NativeBackgroundSchedulerStatus {
  isNative: boolean;
  alarmScheduled: boolean;
  nextAlarmAt: number;
  nextJobName: string;
  usingExactAlarm: boolean;
  canScheduleExactAlarms: boolean;
  ignoringBatteryOptimizations: boolean;
  jobSchedulerActive: boolean;
  lastNativeRunAt: number;
  lastNativeRunStatus: string;
  lastNativeRunSummary: string;
}

export function getNativeBackgroundSchedulerStatus(): NativeBackgroundSchedulerStatus {
  const bridge = getBridge();
  if (
    bridge &&
    bridge.isNativeAndroid?.() &&
    typeof bridge.getBackgroundSchedulerStatus === 'function'
  ) {
    try {
      const parsed = JSON.parse(bridge.getBackgroundSchedulerStatus() || '{}');
      return {
        isNative: true,
        alarmScheduled: Boolean(parsed.alarmScheduled),
        nextAlarmAt: Number(parsed.nextAlarmAt) || 0,
        nextJobName: typeof parsed.nextJobName === 'string' ? parsed.nextJobName : '',
        usingExactAlarm: Boolean(parsed.usingExactAlarm),
        canScheduleExactAlarms: parsed.canScheduleExactAlarms !== false,
        ignoringBatteryOptimizations: Boolean(parsed.ignoringBatteryOptimizations),
        jobSchedulerActive: Boolean(parsed.jobSchedulerActive),
        lastNativeRunAt: Number(parsed.lastNativeRunAt) || 0,
        lastNativeRunStatus: typeof parsed.lastNativeRunStatus === 'string' ? parsed.lastNativeRunStatus : '',
        lastNativeRunSummary: typeof parsed.lastNativeRunSummary === 'string' ? parsed.lastNativeRunSummary : '',
      };
    } catch {
      // Fallback below
    }
  }
  return {
    isNative: false,
    alarmScheduled: false,
    nextAlarmAt: 0,
    nextJobName: '',
    usingExactAlarm: false,
    canScheduleExactAlarms: true,
    ignoringBatteryOptimizations: true,
    jobSchedulerActive: false,
    lastNativeRunAt: 0,
    lastNativeRunStatus: '',
    lastNativeRunSummary: '',
  };
}

export function rescheduleNativeBackgroundSync(): NativeBackgroundSchedulerStatus {
  const bridge = getBridge();
  if (
    bridge &&
    bridge.isNativeAndroid?.() &&
    typeof bridge.rescheduleBackgroundSync === 'function'
  ) {
    try {
      bridge.rescheduleBackgroundSync();
    } catch {
      // Ignore
    }
  }
  return getNativeBackgroundSchedulerStatus();
}

export function openNativeBatteryOptimizationSettings(): boolean {
  const bridge = getBridge();
  if (
    bridge &&
    bridge.isNativeAndroid?.() &&
    typeof bridge.openBatteryOptimizationSettings === 'function'
  ) {
    try {
      return Boolean(bridge.openBatteryOptimizationSettings());
    } catch {
      return false;
    }
  }
  return false;
}

export function openNativeExactAlarmSettings(): boolean {
  const bridge = getBridge();
  if (
    bridge &&
    bridge.isNativeAndroid?.() &&
    typeof bridge.openExactAlarmSettings === 'function'
  ) {
    try {
      return Boolean(bridge.openExactAlarmSettings());
    } catch {
      return false;
    }
  }
  return false;
}
