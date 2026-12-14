import { PhoneSystemSnapshotSummary, RestoreTargetMode } from '../types/sync';
import { NativeSmbRemoteEntry, normalizeSmbSubfolder } from './smbNative';
import { classifyFileEntry } from './fileClassification';

export interface DiscoveredBackupContainer {
  id: string;
  label: string;
  prefix: string; // e.g., '' for drive root or 'Full_Backup_2026-12-14_1234' (relative to drive folderPath)
  isFullBackupSnapshot: boolean;
  snapshotJsonSharePath?: string;
  fileCount: number;
  totalBytes: number;
  newestModifiedAt: number;
}

export interface RestoreCandidateItem {
  id: string;
  name: string;
  shareRelPath: string; // full share path to pass to smbRestoreFileToPhone
  logicalRelPath: string; // path inside selected backup container (e.g. DCIM/Camera/IMG_1.jpg)
  targetPhoneRelPath: string; // computed destination relative to /storage/emulated/0
  category: 'photos' | 'documents' | 'backup' | 'other';
  size: number;
  modifiedAt: number;
}

export function sanitizePhoneRelativePath(rawPath: string): string {
  const normalized = (rawPath || '').replace(/\\/g, '/').trim().replace(/^\/+/, '');
  if (!normalized) return '';
  const parts = normalized.split('/');
  const safe: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..' || part.includes('\0')) {
      return '';
    }
    safe.push(part);
  }
  return safe.join('/');
}

function stripDriveFolderPrefix(sharePath: string, driveFolderPath: string): string {
  const cleanEntry = sharePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const cleanDrive = normalizeSmbSubfolder(driveFolderPath || '');
  if (!cleanDrive) return cleanEntry;
  const prefix = `${cleanDrive.toLowerCase()}/`;
  if (cleanEntry.toLowerCase().startsWith(prefix)) {
    return cleanEntry.slice(prefix.length);
  }
  return cleanEntry;
}

export function discoverBackupContainers(
  entries: NativeSmbRemoteEntry[],
  driveFolderPath: string
): DiscoveredBackupContainer[] {
  const map = new Map<string, DiscoveredBackupContainer>();

  const ensureGroup = (prefix: string, isSnapshot: boolean): DiscoveredBackupContainer => {
    const existing = map.get(prefix);
    if (existing) return existing;
    const created: DiscoveredBackupContainer = {
      id: prefix || '__root__',
      label: prefix || 'All Synced Files (Drive Root)',
      prefix,
      isFullBackupSnapshot: isSnapshot,
      fileCount: 0,
      totalBytes: 0,
      newestModifiedAt: 0,
    };
    map.set(prefix, created);
    return created;
  };

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const rel = stripDriveFolderPrefix(entry.path || entry.smbPath, driveFolderPath);
    if (!rel) continue;
    const parts = rel.split('/').filter(Boolean);
    const first = parts[0] || '';
    const isFullBackup = /^Full_Backup_/i.test(first);
    const isSnapshotFile = /System_Snapshot\/Phone_System_Snapshot\.json$/i.test(rel);

    const containerPrefix = isFullBackup ? first : '';
    const group = ensureGroup(containerPrefix, isFullBackup);
    if (isSnapshotFile) {
      group.snapshotJsonSharePath = (entry.path || entry.smbPath).replace(/\\/g, '/').replace(/^\/+/, '');
      group.isFullBackupSnapshot = true;
    } else {
      group.fileCount += 1;
      group.totalBytes += Number(entry.size) || 0;
    }
    if ((entry.modifiedAt || 0) > group.newestModifiedAt) {
      group.newestModifiedAt = entry.modifiedAt || 0;
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    // Prefer Full_Backup snapshots newest first, followed by drive root
    if (a.prefix === '' && b.prefix !== '') return 1;
    if (b.prefix === '' && a.prefix !== '') return -1;
    return b.newestModifiedAt - a.newestModifiedAt || b.label.localeCompare(a.label);
  });
}

export function mapRemotePathToPhoneTarget(
  sharePath: string,
  driveFolderPath: string,
  backupPrefix: string,
  targetMode: RestoreTargetMode
): { logicalRelPath: string; targetPhoneRelPath: string; isSystemSnapshotMeta: boolean } | null {
  const relUnderDrive = stripDriveFolderPrefix(sharePath, driveFolderPath);
  if (!relUnderDrive) return null;

  let insideContainer = relUnderDrive;
  if (backupPrefix) {
    const expectedPrefix = `${backupPrefix.replace(/^\/+|\/+$/g, '')}/`;
    if (!insideContainer.toLowerCase().startsWith(expectedPrefix.toLowerCase())) {
      return null;
    }
    insideContainer = insideContainer.slice(expectedPrefix.length);
  } else if (/^Full_Backup_[^/]+\//i.test(insideContainer)) {
    // When restoring from Drive Root ("All Synced Files"), skip nested Full_Backup_ containers
    // unless the user selects that specific snapshot container
    return null;
  }

  const sanitized = sanitizePhoneRelativePath(insideContainer);
  if (!sanitized) return null;

  const isSystemSnapshotMeta =
    /^System_Snapshot\/Phone_System_Snapshot\.json$/i.test(sanitized) ||
    /^System_Snapshot\/Contacts\.vcf$/i.test(sanitized);

  const targetPhoneRelPath =
    targetMode === 'restored_folder'
      ? `Download/SMBSyncPro_Restored/${sanitized}`
      : sanitized;

  return {
    logicalRelPath: sanitized,
    targetPhoneRelPath,
    isSystemSnapshotMeta,
  };
}

export function buildRestoreCandidates(
  entries: NativeSmbRemoteEntry[],
  driveFolderPath: string,
  backupPrefix: string,
  targetMode: RestoreTargetMode,
  filterCategory: 'all' | 'photos' | 'documents' | 'other' = 'all',
  searchQuery = ''
): RestoreCandidateItem[] {
  const q = searchQuery.trim().toLowerCase();
  const result: RestoreCandidateItem[] = [];

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const shareRelPath = (entry.path || entry.smbPath).replace(/\\/g, '/').replace(/^\/+/, '');
    const mapped = mapRemotePathToPhoneTarget(shareRelPath, driveFolderPath, backupPrefix, targetMode);
    if (!mapped || mapped.isSystemSnapshotMeta) continue;

    const classified = classifyFileEntry(entry.name);
    if (filterCategory === 'photos' && classified.category !== 'photos') continue;
    if (filterCategory === 'documents' && classified.category !== 'documents') continue;
    if (filterCategory === 'other' && (classified.category === 'photos' || classified.category === 'documents')) continue;

    if (q) {
      const hay = `${entry.name} ${mapped.logicalRelPath}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    result.push({
      id: shareRelPath,
      name: entry.name,
      shareRelPath,
      logicalRelPath: mapped.logicalRelPath,
      targetPhoneRelPath: mapped.targetPhoneRelPath,
      category: classified.category,
      size: Number(entry.size) || 0,
      modifiedAt: Number(entry.modifiedAt) || 0,
    });
  }

  return result.sort((a, b) => a.logicalRelPath.localeCompare(b.logicalRelPath));
}

export function parsePhoneSystemSnapshotText(rawJson: string): PhoneSystemSnapshotSummary | null {
  try {
    const parsed = JSON.parse(rawJson || '{}');
    if (!parsed || typeof parsed !== 'object') return null;
    const contacts = Array.isArray(parsed.contacts) ? parsed.contacts : [];
    const sms = Array.isArray(parsed.smsMessages) ? parsed.smsMessages : [];
    const calls = Array.isArray(parsed.callLogs) ? parsed.callLogs : [];
    const apps = Array.isArray(parsed.installedApps) ? parsed.installedApps : [];
    const sysPrefs =
      parsed.systemSettings &&
      typeof parsed.systemSettings === 'object' &&
      parsed.systemSettings.systemPreferences &&
      typeof parsed.systemSettings.systemPreferences === 'object'
        ? parsed.systemSettings.systemPreferences
        : {};

    return {
      schema: String(parsed.schema || 'smbsyncpro.phone_snapshot.v1'),
      exportedAt: Number(parsed.exportedAt) || Date.now(),
      deviceModel: String(parsed.deviceModel || 'Android Device'),
      androidVersion: String(parsed.androidVersion || ''),
      sdkInt: Number(parsed.sdkInt) || 0,
      privateAppDataNote: typeof parsed.privateAppDataNote === 'string' ? parsed.privateAppDataNote : undefined,
      counts: {
        contacts: Number(parsed.counts?.contacts ?? contacts.length) || 0,
        smsMessages: Number(parsed.counts?.smsMessages ?? sms.length) || 0,
        callLogs: Number(parsed.counts?.callLogs ?? calls.length) || 0,
        systemSettingsKeys:
          Number(parsed.counts?.systemSettingsKeys ?? Object.keys(sysPrefs).length) || 0,
        installedApps: Number(parsed.counts?.installedApps ?? apps.length) || 0,
      },
      installedApps: apps.map((a: any) => ({
        appName: String(a?.appName || a?.packageName || 'Unknown App'),
        packageName: String(a?.packageName || ''),
        versionName: typeof a?.versionName === 'string' ? a.versionName : '',
        apkSize: typeof a?.apkSize === 'number' ? a.apkSize : undefined,
      })),
      systemPreferences: sysPrefs as Record<string, string>,
    };
  } catch {
    return null;
  }
}
