import {
  CleanupMediaType,
  FileItem,
  SMBDriveConfig,
  SyncMode,
  SyncedPhoneCleanupCriteria,
} from '../types/sync';
import { verifyIntegrity } from './checksum';
import { classifyFileEntry } from './fileClassification';
import { formatSmbUncPath, isHexSha256 } from './smbNative';

const VIDEO_EXTS = new Set([
  'mp4',
  'mov',
  'mkv',
  'avi',
  'webm',
  'm4v',
  '3gp',
  'wmv',
  'flv',
  'mts',
  'm2ts',
]);

const PHOTO_EXTS = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'heic',
  'heif',
  'raw',
  'dng',
  'cr2',
  'cr3',
  'nef',
  'arw',
  'bmp',
  'tiff',
  'tif',
  'svg',
  'avif',
]);

export interface VerifiedSyncedCandidate {
  localFile: FileItem;
  remoteFile: FileItem;
  mediaType: CleanupMediaType;
  extension: string;
  timestampMs: number;
  smbLocationLabel: string;
  verifiedAt: number;
}

export interface VerifiedSyncedAnalysis {
  verifiedCandidates: VerifiedSyncedCandidate[];
  /** Files that share path + size with a remote SMB entry, but one or both lack a computed SHA-256 hash yet */
  needsChecksumVerification: Array<{
    localFile: FileItem;
    remoteFile?: FileItem;
    needsLocalHash: boolean;
    needsRemoteHash: boolean;
  }>;
  unverifiedLocalOnlyCount: number;
  checksumMismatchCount: number;
  totalVerifiedBytes: number;
}

export function getFileExtension(fileName: string): string {
  const clean = (fileName || '').trim();
  const idx = clean.lastIndexOf('.');
  if (idx <= 0 || idx >= clean.length - 1) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function classifyCleanupMediaType(
  file: Pick<FileItem, 'name' | 'mimeType' | 'category'>
): CleanupMediaType {
  const mime = (file.mimeType || '').toLowerCase();
  const ext = getFileExtension(file.name);

  if (mime.startsWith('video/') || VIDEO_EXTS.has(ext)) {
    return 'videos';
  }
  if (mime.startsWith('image/') || PHOTO_EXTS.has(ext)) {
    return 'photos';
  }
  if (file.category === 'documents') return 'documents';
  if (file.category === 'backup') return 'backup';
  if (file.category === 'photos') return 'photos';

  const classified = classifyFileEntry(file.name, file.mimeType);
  if (classified.category === 'documents') return 'documents';
  if (classified.category === 'backup') return 'backup';
  if (classified.category === 'photos') return 'photos';
  return 'other';
}

export function parseExtensionFilters(input?: string | string[]): string[] {
  if (!input) return [];
  const rawList = Array.isArray(input) ? input : input.split(/[\s,;]+/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of rawList) {
    const cleaned = raw.trim().toLowerCase().replace(/^\*?\./, '').replace(/^\./, '');
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

export function isUnsafeMirrorDeleteCombo(
  mode: SyncMode,
  deleteOriginalsAfterSync?: boolean
): boolean {
  return mode === 'mirror' && Boolean(deleteOriginalsAfterSync);
}

function parseLocalDateBoundary(dateStr: string | undefined, endOfDay: boolean): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) return null;
  const [yStr, mStr, dStr] = dateStr.trim().split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  const dt = endOfDay
    ? new Date(y, m - 1, d, 23, 59, 59, 999)
    : new Date(y, m - 1, d, 0, 0, 0, 0);
  const ms = dt.getTime();
  return Number.isFinite(ms) ? ms : null;
}

function formatRemoteLocationLabel(
  remoteFile: FileItem,
  driveMap: Map<string, SMBDriveConfig>,
  defaultDrive?: SMBDriveConfig | null
): string {
  const drive = (remoteFile.smbDriveId && driveMap.get(remoteFile.smbDriveId)) || defaultDrive;
  if (drive) {
    return formatSmbUncPath(
      {
        host: drive.host,
        share: drive.share,
        folderPath: remoteFile.smbFullPath ? '/' : drive.folderPath,
      },
      remoteFile.smbFullPath || remoteFile.path
    );
  }
  return remoteFile.smbFullPath || remoteFile.path;
}

/**
 * Inspects active phone files against SMB remote entries and partitions them strictly by
 * SHA-256 cryptographic proof:
 * - Only files with valid 64-char hex SHA-256 matching an SMB remote copy of identical size
 *   enter `verifiedCandidates`.
 * - Path/size matches missing either checksum are flagged in `needsChecksumVerification`.
 * - Corrupt/changed files (same path, mismatched SHA-256 or size) and local-only files are
 *   never eligible for deletion.
 */
export function findVerifiedSyncedLocalFiles(
  localFiles: FileItem[],
  remoteFiles: FileItem[],
  smbDrives: SMBDriveConfig[] = [],
  defaultDrive?: SMBDriveConfig | null
): VerifiedSyncedAnalysis {
  const driveMap = new Map<string, SMBDriveConfig>(smbDrives.map(d => [d.id, d]));
  const remoteByPath = new Map<string, FileItem[]>();
  const remoteByHashAndSize = new Map<string, FileItem>();

  for (const rf of remoteFiles) {
    const pKey = (rf.path || '').trim().toLowerCase();
    if (pKey) {
      const existing = remoteByPath.get(pKey) || [];
      existing.push(rf);
      remoteByPath.set(pKey, existing);
    }
    if (isHexSha256(rf.checksum) && rf.size >= 0) {
      const hsKey = `${rf.size}::${rf.checksum.toLowerCase()}`;
      if (!remoteByHashAndSize.has(hsKey)) {
        remoteByHashAndSize.set(hsKey, rf);
      }
    }
  }

  const verifiedCandidates: VerifiedSyncedCandidate[] = [];
  const needsChecksumVerification: VerifiedSyncedAnalysis['needsChecksumVerification'] = [];
  let unverifiedLocalOnlyCount = 0;
  let checksumMismatchCount = 0;
  let totalVerifiedBytes = 0;

  for (const lf of localFiles) {
    if (lf.isDeletedOnLocal) continue;

    const pKey = (lf.path || '').trim().toLowerCase();
    const pathMatches = remoteByPath.get(pKey) || [];
    const localHasSha = isHexSha256(lf.checksum);

    let verifiedRemote: FileItem | undefined;

    // 1. Direct path + SHA-256 + size match (preferring SMB-verified entries)
    if (localHasSha) {
      verifiedRemote = pathMatches.find(
        rf =>
          rf.size === lf.size &&
          isHexSha256(rf.checksum) &&
          verifyIntegrity(lf.checksum, rf.checksum)
      );

      // 2. Fallback: exact same SHA-256 + size + filename (e.g. Full Backup snapshot subfolder)
      if (!verifiedRemote) {
        const hsMatch = remoteByHashAndSize.get(`${lf.size}::${lf.checksum.toLowerCase()}`);
        if (hsMatch && hsMatch.name.toLowerCase() === lf.name.toLowerCase()) {
          verifiedRemote = hsMatch;
        }
      }
    }

    if (verifiedRemote) {
      const timestampMs = lf.mediaMetadata?.takenAt || lf.modifiedAt || Date.now();
      verifiedCandidates.push({
        localFile: lf,
        remoteFile: verifiedRemote,
        mediaType: classifyCleanupMediaType(lf),
        extension: getFileExtension(lf.name),
        timestampMs,
        smbLocationLabel: formatRemoteLocationLabel(verifiedRemote, driveMap, defaultDrive),
        verifiedAt: verifiedRemote.smbVerifiedAt || verifiedRemote.modifiedAt || Date.now(),
      });
      totalVerifiedBytes += lf.size;
      continue;
    }

    // Check if there is a path+size match missing SHA-256 on one or both sides
    const samePathAndSize = pathMatches.find(rf => rf.size === lf.size);
    if (samePathAndSize) {
      const remoteHasSha = isHexSha256(samePathAndSize.checksum);
      if (localHasSha && remoteHasSha) {
        // Both had SHA-256, but did not match -> checksum mismatch
        checksumMismatchCount++;
      } else {
        needsChecksumVerification.push({
          localFile: lf,
          remoteFile: samePathAndSize,
          needsLocalHash: !localHasSha,
          needsRemoteHash: !remoteHasSha,
        });
      }
      continue;
    }

    // Same path exists remotely, different size -> mismatch / out-of-sync
    if (pathMatches.length > 0) {
      checksumMismatchCount++;
      continue;
    }

    unverifiedLocalOnlyCount++;
  }

  verifiedCandidates.sort((a, b) => b.timestampMs - a.timestampMs);

  return {
    verifiedCandidates,
    needsChecksumVerification,
    unverifiedLocalOnlyCount,
    checksumMismatchCount,
    totalVerifiedBytes,
  };
}

export function filterSyncedCleanupCandidates(
  candidates: VerifiedSyncedCandidate[],
  criteria: SyncedPhoneCleanupCriteria
): VerifiedSyncedCandidate[] {
  const allowedTypes = new Set<CleanupMediaType>(criteria.types || []);
  const fromMs = parseLocalDateBoundary(criteria.dateFrom, false);
  const toMs = parseLocalDateBoundary(criteria.dateTo, true);
  const extList = parseExtensionFilters(criteria.extensions);
  const extSet = new Set(extList);

  return candidates.filter(item => {
    if (!allowedTypes.has(item.mediaType)) {
      return false;
    }
    if (fromMs !== null && item.timestampMs < fromMs) {
      return false;
    }
    if (toMs !== null && item.timestampMs > toMs) {
      return false;
    }
    if (extSet.size > 0 && !extSet.has(item.extension)) {
      return false;
    }
    return true;
  });
}
