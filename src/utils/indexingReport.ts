import {
  FileItem,
  PlannedOperation,
  SyncMode,
  SyncSessionFolderBreakdown,
  SyncSettings,
} from '../types/sync';
import {
  classifyFolderGroup,
  isDownloadPath,
  isMessagingMediaPath,
  PhoneFolderGroup,
} from './fileClassification';
import { isPlaceholderChecksum, verifyIntegrity } from './checksum';
import { planSyncOperations } from './syncEngine';

export interface FolderIndexStat {
  group: PhoneFolderGroup;
  label: string;
  totalCount: number;
  totalBytes: number;
  backedUpCount: number;
  backedUpBytes: number;
  pendingCount: number;
  pendingBytes: number;
  excludedByDefault: boolean;
  exclusionNote?: string;
}

export interface LargestPendingFileInfo {
  id: string;
  name: string;
  path: string;
  size: number;
  category: FileItem['category'];
  folderLabel: string;
  includedInPhotosSync: boolean;
  includedInFullSync: boolean;
}

export interface ProfilePendingEstimate {
  totalFiles: number;
  totalBytes: number;
  pendingFiles: number;
  pendingBytes: number;
  alreadyBackedUpFiles: number;
  alreadyBackedUpBytes: number;
}

export interface PhoneIndexReport {
  totalIndexedFiles: number;
  totalIndexedBytes: number;
  backedUpCount: number;
  backedUpBytes: number;
  pendingCount: number;
  pendingBytes: number;
  folderBreakdown: FolderIndexStat[];
  largestPendingFiles: LargestPendingFileInfo[];
  profileEstimates: {
    photos: ProfilePendingEstimate;
    documents: ProfilePendingEstimate;
    fullSync: ProfilePendingEstimate;
  };
}

function isFileSyncedAgainstRemoteMap(
  local: FileItem,
  remoteByLowerPath: Map<string, FileItem>
): boolean {
  const remoteMatch = remoteByLowerPath.get(local.path.trim().toLowerCase());
  if (!remoteMatch || remoteMatch.size !== local.size) return false;
  if (verifyIntegrity(local.checksum, remoteMatch.checksum)) return true;
  if (
    local.size > 0 &&
    (isPlaceholderChecksum(local.checksum) || isPlaceholderChecksum(remoteMatch.checksum))
  ) {
    return true;
  }
  return false;
}

function computeProfileEstimate(
  localFiles: FileItem[],
  remoteFiles: FileItem[],
  mode: SyncMode,
  category: 'photos' | 'documents' | 'all',
  settings?: Partial<SyncSettings>
): ProfilePendingEstimate {
  const ops = planSyncOperations(localFiles, remoteFiles, mode, {
    category,
    includeMessagingMedia: Boolean(settings?.includeMessagingMedia),
    includeDownloadMediaInPhotos: Boolean(settings?.includeDownloadMediaInPhotos),
    includeDownloadsInFullSync: Boolean(settings?.includeDownloadsInFullSync),
  });

  let pendingFiles = 0;
  let pendingBytes = 0;
  let alreadyBackedUpFiles = 0;
  let alreadyBackedUpBytes = 0;

  for (const op of ops) {
    if (op.type === 'SKIP') {
      alreadyBackedUpFiles++;
      alreadyBackedUpBytes += op.file.size;
    } else if (op.type === 'UPLOAD' || op.type === 'CONFLICT') {
      pendingFiles++;
      pendingBytes += op.file.size;
    }
  }

  return {
    totalFiles: pendingFiles + alreadyBackedUpFiles,
    totalBytes: pendingBytes + alreadyBackedUpBytes,
    pendingFiles,
    pendingBytes,
    alreadyBackedUpFiles,
    alreadyBackedUpBytes,
  };
}

/**
 * Summarizes the indexed phone library by folder source, synced vs remaining bytes,
 * largest pending files, and realistic per-profile sync estimates.
 */
export function buildPhoneIndexReport(
  localFiles: FileItem[],
  remoteFiles: FileItem[],
  settings?: Partial<SyncSettings>
): PhoneIndexReport {
  const remoteByLowerPath = new Map<string, FileItem>();
  for (const rf of remoteFiles) {
    remoteByLowerPath.set(rf.path.trim().toLowerCase(), rf);
  }

  const folderMap = new Map<PhoneFolderGroup, FolderIndexStat>();
  const pendingCandidates: LargestPendingFileInfo[] = [];

  let totalIndexedFiles = 0;
  let totalIndexedBytes = 0;
  let backedUpCount = 0;
  let backedUpBytes = 0;
  let pendingCount = 0;
  let pendingBytes = 0;

  const includeMessaging = Boolean(settings?.includeMessagingMedia);
  const includeDlPhotos = Boolean(settings?.includeDownloadMediaInPhotos);
  const includeDlFull = Boolean(settings?.includeDownloadsInFullSync);

  for (const lf of localFiles) {
    if (lf.isDeletedOnLocal) continue;
    totalIndexedFiles++;
    totalIndexedBytes += lf.size;

    const desc = classifyFolderGroup(lf.path, lf.category);
    let stat = folderMap.get(desc.group);
    if (!stat) {
      let excludedByDefault = false;
      let exclusionNote: string | undefined;
      if (desc.group === 'downloads' && (!includeDlFull || !includeDlPhotos)) {
        excludedByDefault = true;
        exclusionNote = 'Excluded from Photos & Full Sync by default';
      } else if (desc.group === 'messaging' && !includeMessaging) {
        excludedByDefault = true;
        exclusionNote = 'Excluded from auto-sync by default';
      }
      stat = {
        group: desc.group,
        label: desc.label,
        totalCount: 0,
        totalBytes: 0,
        backedUpCount: 0,
        backedUpBytes: 0,
        pendingCount: 0,
        pendingBytes: 0,
        excludedByDefault,
        exclusionNote,
      };
      folderMap.set(desc.group, stat);
    }

    stat.totalCount++;
    stat.totalBytes += lf.size;

    const synced = isFileSyncedAgainstRemoteMap(lf, remoteByLowerPath);
    if (synced) {
      stat.backedUpCount++;
      stat.backedUpBytes += lf.size;
      backedUpCount++;
      backedUpBytes += lf.size;
    } else {
      stat.pendingCount++;
      stat.pendingBytes += lf.size;
      pendingCount++;
      pendingBytes += lf.size;

      const isMedia =
        lf.category === 'photos' ||
        lf.mimeType?.startsWith('image/') ||
        lf.mimeType?.startsWith('video/');
      const isDl = isDownloadPath(lf.path);
      const isMsg = isMessagingMediaPath(lf.path);

      pendingCandidates.push({
        id: lf.id,
        name: lf.name,
        path: lf.path,
        size: lf.size,
        category: lf.category,
        folderLabel: desc.label,
        includedInPhotosSync:
          isMedia && (!isMsg || includeMessaging) && (!isDl || includeDlPhotos),
        includedInFullSync: (!isMsg || includeMessaging) && (!isDl || includeDlFull),
      });
    }
  }

  pendingCandidates.sort((a, b) => b.size - a.size);
  const folderBreakdown = Array.from(folderMap.values()).sort(
    (a, b) => b.totalBytes - a.totalBytes
  );

  return {
    totalIndexedFiles,
    totalIndexedBytes,
    backedUpCount,
    backedUpBytes,
    pendingCount,
    pendingBytes,
    folderBreakdown,
    largestPendingFiles: pendingCandidates.slice(0, 8),
    profileEstimates: {
      photos: computeProfileEstimate(localFiles, remoteFiles, 'incremental', 'photos', settings),
      documents: computeProfileEstimate(
        localFiles,
        remoteFiles,
        'incremental',
        'documents',
        settings
      ),
      fullSync: computeProfileEstimate(localFiles, remoteFiles, 'incremental', 'all', settings),
    },
  };
}

/**
 * Builds a structured per-folder summary for a completed or cancelled sync session report.
 */
export function buildSessionFolderBreakdown(
  operations: PlannedOperation[],
  outcomesByOpId: Map<string, 'uploaded' | 'skipped' | 'failed'>
): SyncSessionFolderBreakdown[] {
  const map = new Map<string, SyncSessionFolderBreakdown>();

  for (const op of operations) {
    const desc = classifyFolderGroup(op.file.path, op.file.category);
    let entry = map.get(desc.group);
    if (!entry) {
      entry = {
        folderGroup: desc.group,
        label: desc.label,
        totalCount: 0,
        totalBytes: 0,
        uploadedCount: 0,
        uploadedBytes: 0,
        skippedCount: 0,
        skippedBytes: 0,
        failedCount: 0,
      };
      map.set(desc.group, entry);
    }

    entry.totalCount++;
    entry.totalBytes += op.file.size;

    const status = outcomesByOpId.get(op.id);
    if (status === 'uploaded') {
      entry.uploadedCount++;
      entry.uploadedBytes += op.file.size;
    } else if (status === 'skipped') {
      entry.skippedCount++;
      entry.skippedBytes += op.file.size;
    } else if (status === 'failed') {
      entry.failedCount++;
    }
  }

  return Array.from(map.values()).sort((a, b) => b.totalBytes - a.totalBytes);
}
