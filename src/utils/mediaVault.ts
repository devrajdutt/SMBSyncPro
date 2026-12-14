import {
  FileItem,
  MediaItemRecord,
  MediaLocationState,
  MediaMetadata,
  MediaVaultSummary,
} from '../types/sync';
import { isPlaceholderChecksum, verifyIntegrity } from './checksum';
export { isPlaceholderChecksum };

export function isMediaFile(file: FileItem): boolean {
  return (
    file.category === 'photos' ||
    file.mimeType.startsWith('image/') ||
    file.mimeType.startsWith('video/')
  );
}

export function getMediaType(file: FileItem): 'image' | 'video' {
  if (
    file.mimeType.startsWith('video/') ||
    /\.(mp4|mov|mkv|avi|webm|hevc|m4v)$/i.test(file.name)
  ) {
    return 'video';
  }
  return 'image';
}

export function inferSourceOrigin(
  file: FileItem,
  side: 'phone' | 'smb'
): { origin: NonNullable<MediaMetadata['sourceOrigin']>; label: string } {
  if (file.mediaMetadata?.sourceOrigin && file.mediaMetadata?.sourceLabel) {
    return {
      origin: file.mediaMetadata.sourceOrigin,
      label: file.mediaMetadata.sourceLabel,
    };
  }

  const lowerPath = file.path.toLowerCase();
  const cam = file.mediaMetadata?.cameraModel?.toLowerCase() || '';

  if (lowerPath.includes('screenshot') || lowerPath.includes('/screenshots')) {
    return { origin: 'phone_screenshots', label: 'Phone Screenshots' };
  }
  if (lowerPath.includes('drone') || lowerPath.includes('dji') || cam.includes('dji')) {
    return { origin: 'drone_cam', label: file.mediaMetadata?.cameraModel || 'DJI Drone' };
  }
  if (
    lowerPath.includes('dslr') ||
    lowerPath.includes('sony') ||
    lowerPath.includes('canon') ||
    lowerPath.includes('nikon') ||
    lowerPath.includes('fuji') ||
    lowerPath.includes('/cameras/') ||
    cam.includes('sony') ||
    cam.includes('canon') ||
    cam.includes('nikon') ||
    cam.includes('fuji')
  ) {
    return { origin: 'external_camera', label: file.mediaMetadata?.cameraModel || 'External Camera' };
  }
  if (
    lowerPath.includes('family') ||
    lowerPath.includes('shared') ||
    lowerPath.includes('archive') ||
    side === 'smb'
  ) {
    if (lowerPath.includes('/dcim/') || lowerPath.includes('/pictures/')) {
      return { origin: 'phone_camera', label: file.mediaMetadata?.cameraModel || 'Phone Camera' };
    }
    return { origin: 'shared_family', label: file.mediaMetadata?.cameraModel || 'Other SMB Source' };
  }

  return { origin: 'phone_camera', label: file.mediaMetadata?.cameraModel || 'Phone Camera' };
}

/**
 * Reconciles media files across local phone storage and the remote SMB drive.
 * Matches files by path first (case-insensitive for SMB compatibility), then falls back to SHA-256 checksum
 * (so a file moved into a different SMB folder or Full_Backup snapshot still counts as backed up).
 */
export function reconcileMediaLibrary(
  localFiles: FileItem[],
  remoteFiles: FileItem[]
): MediaItemRecord[] {
  const localMedia = localFiles.filter(f => !f.isDeletedOnLocal && isMediaFile(f));
  const remoteMedia = remoteFiles.filter(f => isMediaFile(f));

  const remoteByPath = new Map<string, FileItem[]>();
  const remoteByChecksum = new Map<string, FileItem[]>();
  const matchedRemoteIds = new Set<string>();

  for (const rf of remoteMedia) {
    const pKey = (rf.path || '').trim().toLowerCase();
    const byPath = remoteByPath.get(pKey) || [];
    byPath.push(rf);
    remoteByPath.set(pKey, byPath);

    if (rf.checksum && !isPlaceholderChecksum(rf.checksum)) {
      const hKey = rf.checksum.trim().toLowerCase();
      const byHash = remoteByChecksum.get(hKey) || [];
      byHash.push(rf);
      remoteByChecksum.set(hKey, byHash);
    }
  }

  const records: MediaItemRecord[] = [];

  for (const lf of localMedia) {
    const lfPathKey = (lf.path || '').trim().toLowerCase();
    const pathMatches = remoteByPath.get(lfPathKey) || [];
    const hashMatches =
      lf.checksum && !isPlaceholderChecksum(lf.checksum) && lf.size > 0
        ? (remoteByChecksum.get(lf.checksum.trim().toLowerCase()) || []).filter(
            c => c.size === lf.size
          )
        : [];

    let rf: FileItem | undefined =
      pathMatches.find(m => verifyIntegrity(lf.checksum, m.checksum) && m.size === lf.size) ||
      pathMatches.find(
        m =>
          m.size === lf.size &&
          (isPlaceholderChecksum(lf.checksum) || isPlaceholderChecksum(m.checksum))
      ) ||
      pathMatches[0];
    if (!rf && hashMatches.length > 0) {
      rf = hashMatches.find(m => !matchedRemoteIds.has(m.id)) || hashMatches[0];
    }

    let locationState: MediaLocationState = 'phone_only';
    if (rf) {
      for (const m of pathMatches) matchedRemoteIds.add(m.id);
      for (const m of hashMatches) matchedRemoteIds.add(m.id);
      matchedRemoteIds.add(rf.id);
      const sameChecksum = verifyIntegrity(lf.checksum, rf.checksum);
      const bothSameSizeWithPlaceholder =
        lf.size === rf.size &&
        (isPlaceholderChecksum(lf.checksum) || isPlaceholderChecksum(rf.checksum));
      locationState =
        lf.size === rf.size && (sameChecksum || bothSameSizeWithPlaceholder)
          ? 'backed_up'
          : 'conflict';
    }

    const mergedMeta: MediaMetadata = {
      ...(rf?.mediaMetadata || {}),
      ...(lf.mediaMetadata || {}),
    };
    const inferred = inferSourceOrigin(lf, 'phone');

    records.push({
      id: `media_${lf.id}`,
      key: lf.path,
      name: lf.name,
      mediaType: getMediaType(lf),
      mimeType: lf.mimeType,
      size: lf.size,
      modifiedAt: Math.max(lf.modifiedAt, rf?.modifiedAt || 0),
      takenAt: mergedMeta.takenAt || lf.modifiedAt,
      locationState,
      phoneFile: lf,
      smbFile: rf,
      phonePath: lf.path,
      smbPath: rf?.path,
      thumbnailUrl: lf.thumbnailUrl || rf?.thumbnailUrl,
      checksumPhone: lf.checksum,
      checksumSmb: rf?.checksum,
      metadata: mergedMeta,
      sourceOrigin: inferred.origin,
      sourceLabel: inferred.label,
    });
  }

  for (const rf of remoteMedia) {
    if (matchedRemoteIds.has(rf.id)) continue;

    const mergedMeta: MediaMetadata = { ...(rf.mediaMetadata || {}) };
    const inferred = inferSourceOrigin(rf, 'smb');

    records.push({
      id: `media_${rf.id}`,
      key: rf.path,
      name: rf.name,
      mediaType: getMediaType(rf),
      mimeType: rf.mimeType,
      size: rf.size,
      modifiedAt: rf.modifiedAt,
      takenAt: mergedMeta.takenAt || rf.modifiedAt,
      locationState: 'smb_only',
      phoneFile: undefined,
      smbFile: rf,
      phonePath: undefined,
      smbPath: rf.path,
      thumbnailUrl: rf.thumbnailUrl,
      checksumPhone: undefined,
      checksumSmb: rf.checksum,
      metadata: mergedMeta,
      sourceOrigin: inferred.origin,
      sourceLabel: inferred.label,
    });
  }

  return records.sort((a, b) => b.takenAt - a.takenAt);
}

export function computeMediaVaultSummary(records: MediaItemRecord[]): MediaVaultSummary {
  let backedUpCount = 0;
  let phoneOnlyCount = 0;
  let smbOnlyCount = 0;
  let conflictCount = 0;
  let photosCount = 0;
  let videosCount = 0;
  let phoneOnlyBytes = 0;
  let backedUpBytes = 0;
  let smbOnlyBytes = 0;

  const sourceCounter = new Map<string, { origin: string; label: string; count: number }>();

  for (const r of records) {
    if (r.mediaType === 'video') videosCount++;
    else photosCount++;

    switch (r.locationState) {
      case 'backed_up':
        backedUpCount++;
        backedUpBytes += r.size;
        break;
      case 'phone_only':
        phoneOnlyCount++;
        phoneOnlyBytes += r.size;
        break;
      case 'smb_only':
        smbOnlyCount++;
        smbOnlyBytes += r.size;
        break;
      case 'conflict':
        conflictCount++;
        phoneOnlyBytes += r.size;
        break;
    }

    const existing = sourceCounter.get(r.sourceOrigin);
    if (existing) {
      existing.count++;
    } else {
      sourceCounter.set(r.sourceOrigin, {
        origin: r.sourceOrigin,
        label: r.sourceLabel,
        count: 1,
      });
    }
  }

  const totalPhoneCount = backedUpCount + phoneOnlyCount + conflictCount;
  const totalSmbCount = backedUpCount + smbOnlyCount + conflictCount;
  const backupCoveragePercent =
    totalPhoneCount === 0
      ? 100
      : Math.round((backedUpCount / totalPhoneCount) * 100);

  return {
    totalItems: records.length,
    backedUpCount,
    phoneOnlyCount,
    smbOnlyCount,
    conflictCount,
    totalPhoneCount,
    totalSmbCount,
    photosCount,
    videosCount,
    phoneOnlyBytes,
    backedUpBytes,
    smbOnlyBytes,
    allPhoneBackedUp: totalPhoneCount > 0 && phoneOnlyCount === 0 && conflictCount === 0,
    backupCoveragePercent,
    sources: Array.from(sourceCounter.values()).sort((a, b) => b.count - a.count),
  };
}

export type MediaSortOption = 'newest' | 'oldest' | 'largest' | 'name';

export interface MediaFilterOptions {
  location: 'all' | MediaLocationState;
  mediaType: 'all' | 'image' | 'video';
  sourceOrigin: string;
  query: string;
  sortBy: MediaSortOption;
}

export function filterAndSortMedia(
  records: MediaItemRecord[],
  filters: MediaFilterOptions
): MediaItemRecord[] {
  const q = filters.query.trim().toLowerCase();

  const filtered = records.filter(r => {
    if (filters.location !== 'all' && r.locationState !== filters.location) {
      return false;
    }
    if (filters.mediaType !== 'all' && r.mediaType !== filters.mediaType) {
      return false;
    }
    if (filters.sourceOrigin !== 'all' && r.sourceOrigin !== filters.sourceOrigin) {
      return false;
    }
    if (q) {
      const haystack = [
        r.name,
        r.phonePath || '',
        r.smbPath || '',
        r.metadata.cameraModel || '',
        r.metadata.lens || '',
        r.metadata.locationName || '',
        r.sourceLabel,
        r.checksumPhone || '',
        r.checksumSmb || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (filters.sortBy) {
      case 'oldest':
        return a.takenAt - b.takenAt;
      case 'largest':
        return b.size - a.size;
      case 'name':
        return a.name.localeCompare(b.name);
      case 'newest':
      default:
        return b.takenAt - a.takenAt;
    }
  });
}

export function formatDurationSeconds(seconds?: number): string {
  if (seconds === undefined || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs > 0) {
    return `${hrs}:${remMins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatResolution(width?: number, height?: number): string {
  if (!width || !height) return 'Unknown res';
  const mp = (width * height) / 1_000_000;
  if (mp >= 1) {
    return `${width}×${height} (${mp.toFixed(1)} MP)`;
  }
  return `${width}×${height}`;
}
