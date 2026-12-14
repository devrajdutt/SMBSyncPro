import {
  FileItem,
  SyncMode,
  ConflictPolicy,
  PlannedOperation,
  SyncCategory
} from '../types/sync';
import { isPlaceholderChecksum, verifyIntegrity } from './checksum';
import { isDownloadPath, isMessagingMediaPath } from './fileClassification';

export interface ConflictResolutionResult {
  action: 'overwrite_remote' | 'keep_remote' | 'rename_and_upload' | 'manual_prompt';
  targetFileName: string;
  reason: string;
}

/**
 * Resolves a collision where a file with the same relative path exists on both
 * the local phone storage and the remote SMB share, with different checksums or modified dates.
 */
export function resolveConflict(
  localFile: FileItem,
  remoteFile: FileItem,
  policy: ConflictPolicy
): ConflictResolutionResult {
  switch (policy) {
    case 'keep_local':
      return {
        action: 'overwrite_remote',
        targetFileName: localFile.name,
        reason: 'Policy "Keep Local": Local phone file forcefully overwrites SMB copy.',
      };

    case 'keep_remote':
      return {
        action: 'keep_remote',
        targetFileName: remoteFile.name,
        reason: 'Policy "Keep Remote": Remote SMB copy preserved, local transfer skipped.',
      };

    case 'keep_both': {
      const extDotIndex = localFile.name.lastIndexOf('.');
      const baseName = extDotIndex > -1 ? localFile.name.slice(0, extDotIndex) : localFile.name;
      const ext = extDotIndex > -1 ? localFile.name.slice(extDotIndex) : '';
      const dateTag = new Date(localFile.modifiedAt).toISOString().slice(0, 10).replace(/-/g, '');
      const renamed = `${baseName}_phone_conflict_${dateTag}${ext}`;
      return {
        action: 'rename_and_upload',
        targetFileName: renamed,
        reason: `Policy "Keep Both": Uploaded alongside remote as "${renamed}".`,
      };
    }

    case 'ask_user':
      return {
        action: 'manual_prompt',
        targetFileName: localFile.name,
        reason: 'Policy "Ask User": User prompted for manual conflict resolution.',
      };

    case 'keep_newer':
    default: {
      if (localFile.modifiedAt > remoteFile.modifiedAt) {
        return {
          action: 'overwrite_remote',
          targetFileName: localFile.name,
          reason: `Policy "Keep Newer": Local file is newer (${new Date(localFile.modifiedAt).toLocaleTimeString()} vs ${new Date(remoteFile.modifiedAt).toLocaleTimeString()}).`,
        };
      } else {
        return {
          action: 'keep_remote',
          targetFileName: remoteFile.name,
          reason: `Policy "Keep Newer": Remote file is newer or same age (${new Date(remoteFile.modifiedAt).toLocaleTimeString()}). Skipping upload.`,
        };
      }
    }
  }
}

export interface SyncScopeFilterOptions {
  includeMessagingMedia?: boolean;
  includeDownloadMediaInPhotos?: boolean;
  includeDownloadsInFullSync?: boolean;
}

/**
 * Shared category & scope filter used by both pre-sync hashing and sync planning
 * so downloaded files or messaging caches don't accidentally inflate Photos/Full Sync jobs.
 */
export function filterLocalFilesForSyncScope(
  localFiles: FileItem[],
  mode: SyncMode,
  options?: {
    category?: SyncCategory;
    selectiveIds?: string[];
  } & SyncScopeFilterOptions
): FileItem[] {
  const category = options?.category;
  const selectedSet = mode === 'selective' ? new Set(options?.selectiveIds || []) : null;
  const seenLowerPaths = new Set<string>();
  const filtered: FileItem[] = [];

  for (const f of localFiles) {
    if (f.isDeletedOnLocal) continue;
    if (selectedSet && !selectedSet.has(f.id)) continue;

    // Exclude messaging media folders when scope disallows them (unless manually hand-picked in selective mode)
    if (
      mode !== 'selective' &&
      options?.includeMessagingMedia === false &&
      isMessagingMediaPath(f.path)
    ) {
      continue;
    }

    if (category && category !== 'all' && category !== 'custom') {
      if (category === 'photos') {
        const isPhotoOrVid =
          f.category === 'photos' ||
          f.mimeType?.startsWith('image/') ||
          f.mimeType?.startsWith('video/');
        if (!isPhotoOrVid) continue;
        // Do not let /Download videos or saved memes silently inflate Photos & Videos jobs unless opted in
        if (
          mode !== 'selective' &&
          options?.includeDownloadMediaInPhotos === false &&
          isDownloadPath(f.path)
        ) {
          continue;
        }
      } else if (f.category !== category) {
        continue;
      }
    } else if (category === 'all' && mode !== 'selective') {
      // Do not sweep /Download installers/zips/videos in "All / Full Sync" unless explicitly opted in
      if (
        options?.includeDownloadsInFullSync === false &&
        isDownloadPath(f.path)
      ) {
        continue;
      }
    }

    const lowerPath = f.path.trim().toLowerCase();
    if (seenLowerPaths.has(lowerPath)) continue;
    seenLowerPaths.add(lowerPath);
    filtered.push(f);
  }

  return filtered;
}

/**
 * Plans operations for a sync job given local files and remote SMB files.
 */
export function planSyncOperations(
  localFiles: FileItem[],
  remoteFiles: FileItem[],
  mode: SyncMode,
  options?: {
    category?: SyncCategory;
    selectiveIds?: string[];
    backupFolderName?: string;
    requireStrictChecksums?: boolean;
  } & SyncScopeFilterOptions
): PlannedOperation[] {
  const operations: PlannedOperation[] = [];
  const remoteMap = new Map<string, FileItem>();
  const remoteLowerMap = new Map<string, FileItem>();
  for (const rf of remoteFiles) {
    remoteMap.set(rf.path, rf);
    remoteLowerMap.set(rf.path.toLowerCase(), rf);
  }

  const candidateLocalFiles = filterLocalFilesForSyncScope(localFiles, mode, options);

  // 1. Process Local Files
  for (const local of candidateLocalFiles) {
    if (local.isDeletedOnLocal) {
      continue;
    }

    if (mode === 'full_backup') {
      const folder = options?.backupFolderName || `Full_Backup_${new Date().toISOString().slice(0, 10)}`;
      operations.push({
        id: `op_${local.id}`,
        type: 'UPLOAD',
        file: local,
        reason: 'Full backup: creating clean immutable snapshot copy in dedicated backup folder.',
        targetPath: `/${folder}${local.path}`,
      });
      continue;
    }

    const remoteMatch =
      remoteMap.get(local.path) || remoteLowerMap.get(local.path.toLowerCase());

    if (!remoteMatch) {
      operations.push({
        id: `op_${local.id}`,
        type: 'UPLOAD',
        file: local,
        reason: 'New file: does not exist on remote SMB share.',
        targetPath: local.path,
      });
    } else {
      // Exists on both sides. Check exact size + checksum (or same-size placeholder when strict SHA proof isn't required)
      const sameSize = local.size === remoteMatch.size;
      const isIdentical = verifyIntegrity(local.checksum, remoteMatch.checksum);
      const canSkipWithSizePlaceholder =
        !options?.requireStrictChecksums &&
        sameSize &&
        local.size > 0 &&
        (isPlaceholderChecksum(local.checksum) || isPlaceholderChecksum(remoteMatch.checksum));

      if (sameSize && (isIdentical || canSkipWithSizePlaceholder)) {
        operations.push({
          id: `op_${local.id}`,
          type: 'SKIP',
          file: local,
          remoteMatch,
          reason: isIdentical
            ? 'Identical checksum and size already present on SMB share.'
            : 'Same path and exact byte size already present on SMB share (skipped without overwriting).',
          targetPath: local.path,
        });
      } else {
        operations.push({
          id: `op_${local.id}`,
          type: 'CONFLICT',
          file: local,
          remoteMatch,
          reason: 'Conflict: File exists on both sides with different contents or sizes.',
          targetPath: local.path,
        });
      }
    }
  }

  // 2. Mirror Mode: Detect files deleted on phone that exist on remote SMB
  if (mode === 'mirror') {
    const localActivePaths = new Set(
      localFiles.filter(f => !f.isDeletedOnLocal).map(f => f.path.toLowerCase())
    );

    for (const remote of remoteFiles) {
      // If file was deleted or never existed locally, mirror dictates deleting from remote
      if (!localActivePaths.has(remote.path.toLowerCase())) {
        operations.push({
          id: `op_del_${remote.id}`,
          type: 'DELETE_REMOTE',
          file: remote,
          remoteMatch: remote,
          reason: 'Mirror sync: File was removed from phone storage, removing from SMB share.',
          targetPath: remote.path,
        });
      }
    }
  }

  return operations;
}

/**
 * Format raw bytes into human readable binary units (KB, MB, GB, TB)
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

/**
 * Format transfer speed (Bytes/sec)
 */
export function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec <= 0) return '0 KB/s';
  return `${formatBytes(bytesPerSec)}/s`;
}

/**
 * Format duration in seconds/ms
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSecs = seconds % 60;
  return `${minutes}m ${remainingSecs}s`;
}

/**
 * Calculates the next epoch timestamp (ms) when a scheduled job should execute.
 */
export function calculateNextRunTime(
  schedule: import('../types/sync').JobSchedule,
  fromTime = Date.now()
): number {
  if (schedule.type === 'manual') {
    return 0; // Manual jobs don't have automatic next run times
  }

  if (schedule.type === 'interval') {
    const intervalMs = (schedule.intervalMinutes || 30) * 60 * 1000;
    return fromTime + intervalMs;
  }

  if (schedule.type === 'daily') {
    const [hoursStr, minsStr] = (schedule.timeOfDay || '02:00').split(':');
    const targetHours = parseInt(hoursStr, 10) || 0;
    const targetMins = parseInt(minsStr, 10) || 0;

    const targetDate = new Date(fromTime);
    targetDate.setHours(targetHours, targetMins, 0, 0);

    if (targetDate.getTime() <= fromTime) {
      targetDate.setDate(targetDate.getDate() + 1);
    }
    return targetDate.getTime();
  }

  if (schedule.type === 'weekly') {
    const days = schedule.daysOfWeek && schedule.daysOfWeek.length > 0 ? schedule.daysOfWeek : [0]; // default Sunday
    const [hoursStr, minsStr] = (schedule.timeOfDay || '02:00').split(':');
    const targetHours = parseInt(hoursStr, 10) || 0;
    const targetMins = parseInt(minsStr, 10) || 0;

    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      const candidate = new Date(fromTime);
      candidate.setDate(candidate.getDate() + dayOffset);
      candidate.setHours(targetHours, targetMins, 0, 0);

      if (days.includes(candidate.getDay())) {
        if (candidate.getTime() > fromTime) {
          return candidate.getTime();
        }
      }
    }
    // Fallback next week
    const candidate = new Date(fromTime + 7 * 24 * 60 * 60 * 1000);
    candidate.setHours(targetHours, targetMins, 0, 0);
    return candidate.getTime();
  }

  return fromTime + 30 * 60 * 1000;
}

/**
 * Returns human-readable string describing the job's schedule.
 */
export function formatScheduleDescription(schedule: import('../types/sync').JobSchedule): string {
  switch (schedule.type) {
    case 'manual':
      return 'Manual trigger only';
    case 'interval':
      if ((schedule.intervalMinutes || 30) >= 60) {
        const hours = (schedule.intervalMinutes || 30) / 60;
        return `Every ${hours} hour${hours > 1 ? 's' : ''}`;
      }
      return `Every ${schedule.intervalMinutes || 30} minutes`;
    case 'daily':
      return `Daily at ${schedule.timeOfDay || '02:00'}`;
    case 'weekly': {
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const days = (schedule.daysOfWeek || [0]).map(d => dayNames[d]).join(', ');
      return `Weekly on ${days} at ${schedule.timeOfDay || '02:00'}`;
    }
    default:
      return 'Custom schedule';
  }
}

/**
 * Check if a job is due for execution.
 */
export function isJobDue(job: import('../types/sync').SyncJob, currentTime = Date.now()): boolean {
  if (!job.enabled) return false;
  if (job.schedule.type === 'manual') return false;
  if (!job.nextRunTime) return false;
  return currentTime >= job.nextRunTime;
}

