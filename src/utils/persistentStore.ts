import {
  CredentialVaultMetadata,
  DeviceStorageStats,
  FileItem,
  PersistentStorageInfo,
  SMBDriveConfig,
  SyncJob,
  SyncLogEntry,
  SyncSession,
  SyncSettings,
} from '../types/sync';
import { sanitizeVaultMetaForLocalDevice, stripPlaintextPasswordsForStorage } from './credentialVault';
import { UpdateConfig } from './appUpdater';
import {
  LocalShaReceiptMap,
  sanitizeFileItemsForPersistence,
} from './catalogPersistence';
import { invokeAndroidAsync } from './smbNative';

export const PERSISTENT_SNAPSHOT_KEY = 'smb_sync_persistent_snapshot';
export const DEFAULT_ANDROID_PUBLIC_CONFIG_PATH = '/Documents/SMBSyncPro/smbsyncpro_config.json';

export interface PersistentAppSnapshot {
  schemaVersion: 1;
  savedAt: number;
  lastWriter?: 'ui' | 'native_bg';
  lastNativeBackgroundRunAt?: number;
  smbDrives: SMBDriveConfig[];
  activeDriveId: string;
  vaultMeta: CredentialVaultMetadata | null;
  jobs: SyncJob[];
  settings: SyncSettings;
  deviceStorage: DeviceStorageStats;
  backgroundDaemonActive: boolean;
  isDemoMode: boolean;
  allLogs: SyncLogEntry[];
  sessionHistory: SyncSession[];
  updateConfig?: UpdateConfig;
  remoteFiles?: FileItem[];
  localShaReceipts?: LocalShaReceiptMap;
}

export interface PersistentSnapshotInput {
  smbDrives: SMBDriveConfig[];
  activeDriveId: string;
  vaultMeta: CredentialVaultMetadata | null;
  jobs: SyncJob[];
  settings: SyncSettings;
  deviceStorage: DeviceStorageStats;
  backgroundDaemonActive: boolean;
  isDemoMode: boolean;
  allLogs: SyncLogEntry[];
  sessionHistory: SyncSession[];
  updateConfig?: UpdateConfig;
  remoteFiles?: FileItem[];
  localShaReceipts?: LocalShaReceiptMap;
}

export function buildPersistentSnapshot(input: PersistentSnapshotInput): PersistentAppSnapshot {
  const safeDrives = stripPlaintextPasswordsForStorage(input.smbDrives, Boolean(input.vaultMeta));
  const safeVault = input.vaultMeta ? sanitizeVaultMetaForLocalDevice(input.vaultMeta) || null : null;
  const compactSessions = input.sessionHistory.slice(0, 30).map(s => ({ ...s, logs: [] }));

  return {
    schemaVersion: 1,
    savedAt: Date.now(),
    lastWriter: 'ui',
    smbDrives: safeDrives,
    activeDriveId: input.activeDriveId,
    vaultMeta: safeVault,
    jobs: input.jobs,
    settings: input.settings,
    deviceStorage: input.deviceStorage,
    backgroundDaemonActive: input.backgroundDaemonActive,
    isDemoMode: input.isDemoMode,
    allLogs: input.allLogs.slice(0, 350),
    sessionHistory: compactSessions,
    ...(input.updateConfig ? { updateConfig: input.updateConfig } : {}),
    ...(input.remoteFiles && input.remoteFiles.length > 0
      ? { remoteFiles: sanitizeFileItemsForPersistence(input.remoteFiles) }
      : {}),
    ...(input.localShaReceipts && Object.keys(input.localShaReceipts).length > 0
      ? { localShaReceipts: input.localShaReceipts }
      : {}),
  };
}

export function parsePersistentSnapshot(raw: string | null | undefined): PersistentAppSnapshot | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed) as Partial<PersistentAppSnapshot>;
    if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== 1) {
      return null;
    }
    if (!Array.isArray(parsed.smbDrives) || !Array.isArray(parsed.jobs) || !parsed.settings) {
      return null;
    }
    return {
      schemaVersion: 1,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      ...(parsed.lastWriter === 'ui' || parsed.lastWriter === 'native_bg'
        ? { lastWriter: parsed.lastWriter }
        : {}),
      ...(typeof parsed.lastNativeBackgroundRunAt === 'number'
        ? { lastNativeBackgroundRunAt: parsed.lastNativeBackgroundRunAt }
        : {}),
      smbDrives: parsed.smbDrives,
      activeDriveId: typeof parsed.activeDriveId === 'string' ? parsed.activeDriveId : '',
      vaultMeta: parsed.vaultMeta ?? null,
      jobs: parsed.jobs,
      settings: parsed.settings,
      deviceStorage: parsed.deviceStorage || {
        totalBytes: 128 * 1024 * 1024 * 1024,
        freeBytes: 27 * 1024 * 1024 * 1024,
        usedBytes: (128 - 27) * 1024 * 1024 * 1024,
        isRealDevice: false,
        source: 'user_configured',
      },
      backgroundDaemonActive:
        typeof parsed.backgroundDaemonActive === 'boolean' ? parsed.backgroundDaemonActive : true,
      isDemoMode: Boolean(parsed.isDemoMode),
      allLogs: Array.isArray(parsed.allLogs) ? parsed.allLogs : [],
      sessionHistory: Array.isArray(parsed.sessionHistory) ? parsed.sessionHistory : [],
      ...(parsed.updateConfig ? { updateConfig: parsed.updateConfig } : {}),
      ...(Array.isArray(parsed.remoteFiles) ? { remoteFiles: parsed.remoteFiles } : {}),
      ...(parsed.localShaReceipts && typeof parsed.localShaReceipts === 'object'
        ? { localShaReceipts: parsed.localShaReceipts }
        : {}),
    };
  } catch {
    return null;
  }
}

export function shouldHydrateFromPersistentSnapshot(
  localHasState: boolean,
  snapshot: PersistentAppSnapshot | null
): boolean {
  if (!snapshot) return false;
  if (localHasState) return false;
  return (
    snapshot.smbDrives.length > 0 ||
    snapshot.jobs.length > 0 ||
    Boolean(snapshot.vaultMeta) ||
    snapshot.allLogs.length > 0 ||
    (snapshot.remoteFiles?.length ?? 0) > 0
  );
}

export interface ReconciledBackgroundSnapshotResult {
  hasNewBackgroundData: boolean;
  bgMarkerTs: number;
  mergedJobs: SyncJob[];
  mergedLogs: SyncLogEntry[];
  mergedSessions: SyncSession[];
  mergedShaReceipts: LocalShaReceiptMap;
}

export function reconcileBackgroundRunSnapshot(
  current: {
    jobs: SyncJob[];
    allLogs: SyncLogEntry[];
    sessionHistory: SyncSession[];
    localShaReceipts: LocalShaReceiptMap;
  },
  nativeSnapshot: PersistentAppSnapshot | null,
  lastAppliedBgTs: number
): ReconciledBackgroundSnapshotResult {
  if (!nativeSnapshot) {
    return {
      hasNewBackgroundData: false,
      bgMarkerTs: lastAppliedBgTs,
      mergedJobs: current.jobs,
      mergedLogs: current.allLogs,
      mergedSessions: current.sessionHistory,
      mergedShaReceipts: current.localShaReceipts,
    };
  }

  const candidateBgTs =
    nativeSnapshot.lastNativeBackgroundRunAt ||
    (nativeSnapshot.lastWriter === 'native_bg' ? nativeSnapshot.savedAt : 0);

  const hasNewerJobRun = nativeSnapshot.jobs.some(bgJob => {
    const curJob = current.jobs.find(j => j.id === bgJob.id);
    return Boolean(bgJob.lastRunTime && (!curJob || (bgJob.lastRunTime || 0) > (curJob.lastRunTime || 0)));
  });

  if (!hasNewerJobRun && (!candidateBgTs || candidateBgTs <= lastAppliedBgTs)) {
    return {
      hasNewBackgroundData: false,
      bgMarkerTs: lastAppliedBgTs,
      mergedJobs: current.jobs,
      mergedLogs: current.allLogs,
      mergedSessions: current.sessionHistory,
      mergedShaReceipts: current.localShaReceipts,
    };
  }

  const nativeJobMap = new Map<string, SyncJob>();
  for (const bgJob of nativeSnapshot.jobs) {
    nativeJobMap.set(bgJob.id, bgJob);
  }

  const mergedJobs = current.jobs.map(curJob => {
    const bgJob = nativeJobMap.get(curJob.id);
    if (!bgJob) return curJob;
    if ((bgJob.lastRunTime || 0) > (curJob.lastRunTime || 0)) {
      return {
        ...curJob,
        lastRunTime: bgJob.lastRunTime,
        lastRunStatus: bgJob.lastRunStatus,
        lastRunSummary: bgJob.lastRunSummary,
        nextRunTime: bgJob.nextRunTime ?? curJob.nextRunTime,
      };
    }
    return curJob;
  });

  const logsById = new Map<string, SyncLogEntry>();
  for (const entry of current.allLogs) logsById.set(entry.id, entry);
  for (const entry of nativeSnapshot.allLogs || []) {
    if (!logsById.has(entry.id)) logsById.set(entry.id, entry);
  }
  const mergedLogs = Array.from(logsById.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 3000);

  const sessionsById = new Map<string, SyncSession>();
  for (const s of current.sessionHistory) sessionsById.set(s.id, s);
  for (const s of nativeSnapshot.sessionHistory || []) {
    if (!sessionsById.has(s.id)) sessionsById.set(s.id, s);
  }
  const mergedSessions = Array.from(sessionsById.values())
    .sort((a, b) => b.startTime - a.startTime)
    .slice(0, 100);

  const mergedShaReceipts: LocalShaReceiptMap = {
    ...(nativeSnapshot.localShaReceipts || {}),
    ...current.localShaReceipts,
  };

  return {
    hasNewBackgroundData: true,
    bgMarkerTs: Math.max(lastAppliedBgTs, candidateBgTs || nativeSnapshot.savedAt || Date.now()),
    mergedJobs,
    mergedLogs,
    mergedSessions,
    mergedShaReceipts,
  };
}

function getAndroidBridge(): any {
  return typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
}

export function loadNativePersistentSnapshot(): PersistentAppSnapshot | null {
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.loadPersistentConfig === 'function') {
    try {
      const raw = bridge.loadPersistentConfig();
      const parsed = parsePersistentSnapshot(raw);
      if (parsed) return parsed;
    } catch {
      // Ignore native read failure
    }
  }

  try {
    const webFallback = typeof localStorage !== 'undefined' ? localStorage.getItem(PERSISTENT_SNAPSHOT_KEY) : null;
    return parsePersistentSnapshot(webFallback);
  } catch {
    return null;
  }
}

export function saveNativePersistentSnapshot(snapshot: PersistentAppSnapshot): {
  savedToAndroid: boolean;
  savedToBrowser: boolean;
} {
  let savedToAndroid = false;
  let savedToBrowser = false;

  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.savePersistentConfig === 'function') {
    try {
      const resRaw = bridge.savePersistentConfig(JSON.stringify(snapshot));
      if (typeof resRaw === 'string') {
        const res = JSON.parse(resRaw);
        savedToAndroid = Boolean(res.ok);
      } else {
        savedToAndroid = Boolean(resRaw);
      }
    } catch {
      savedToAndroid = false;
    }
  }

  // Only mirror lightweight snapshot into 5MB localStorage when not already saved to Android disk
  if (!savedToAndroid) {
    try {
      if (typeof localStorage !== 'undefined') {
        const { remoteFiles: _rf, localShaReceipts: _sr, ...lightweight } = snapshot;
        localStorage.setItem(PERSISTENT_SNAPSHOT_KEY, JSON.stringify(lightweight));
        savedToBrowser = true;
      }
    } catch {
      savedToBrowser = false;
    }
  }

  return { savedToAndroid, savedToBrowser };
}

export async function saveNativePersistentSnapshotAsync(
  snapshot: PersistentAppSnapshot
): Promise<{
  savedToAndroid: boolean;
  savedToBrowser: boolean;
}> {
  let savedToAndroid = false;
  let savedToBrowser = false;

  const bridge = getAndroidBridge();
  if (
    bridge &&
    (typeof bridge.savePersistentConfig === 'function' ||
      typeof bridge.invokeAsync === 'function')
  ) {
    try {
      const payload = JSON.stringify(snapshot);
      const resRaw = await invokeAndroidAsync(
        'savePersistentConfig',
        [payload],
        () => bridge.savePersistentConfig(payload),
        30000
      );
      if (typeof resRaw === 'string') {
        const res = JSON.parse(resRaw || '{}');
        savedToAndroid = Boolean(res.ok);
      } else {
        savedToAndroid = Boolean(resRaw);
      }
    } catch {
      savedToAndroid = false;
    }
  }

  if (!savedToAndroid) {
    try {
      if (typeof localStorage !== 'undefined') {
        const { remoteFiles: _rf, localShaReceipts: _sr, ...lightweight } = snapshot;
        localStorage.setItem(PERSISTENT_SNAPSHOT_KEY, JSON.stringify(lightweight));
        savedToBrowser = true;
      }
    } catch {
      savedToBrowser = false;
    }
  }

  return { savedToAndroid, savedToBrowser };
}

export function queryPersistentStorageInfo(): PersistentStorageInfo {
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.getPersistentStorageInfo === 'function') {
    try {
      const raw = bridge.getPersistentStorageInfo();
      const parsed = JSON.parse(raw);
      const externalWritable = Boolean(parsed.externalWritable);
      return {
        isNativeAndroid: true,
        primaryPath: parsed.publicPath || DEFAULT_ANDROID_PUBLIC_CONFIG_PATH,
        fallbackPath: parsed.internalPath || 'files/smbsyncpro_config.json',
        externalWritable,
        hasSavedSnapshot: Boolean(parsed.hasSavedSnapshot),
        savedBytes: Number(parsed.savedBytes) || 0,
        lastSavedAt: parsed.lastSavedAt ? Number(parsed.lastSavedAt) : undefined,
        activeBackend: externalWritable
          ? 'android_external_documents'
          : 'android_internal_mirror',
        needsStoragePermission: Boolean(parsed.needsStoragePermission),
      };
    } catch {
      // Fall through to native defaults
    }
  }

  let hasLocal = false;
  let savedBytes = 0;
  let lastSavedAt: number | undefined;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PERSISTENT_SNAPSHOT_KEY) : null;
    if (raw) {
      hasLocal = true;
      savedBytes = raw.length;
      const parsed = parsePersistentSnapshot(raw);
      if (parsed) lastSavedAt = parsed.savedAt;
    }
  } catch {}

  return {
    isNativeAndroid: Boolean(bridge?.isNativeAndroid?.()),
    primaryPath: DEFAULT_ANDROID_PUBLIC_CONFIG_PATH,
    fallbackPath: 'Browser localStorage (Web Preview)',
    externalWritable: false,
    hasSavedSnapshot: hasLocal,
    savedBytes,
    lastSavedAt,
    activeBackend: 'browser_local_storage',
    needsStoragePermission: false,
  };
}

export function requestAndroidPersistentStoragePermission(): boolean {
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.requestStoragePermission === 'function') {
    try {
      bridge.requestStoragePermission();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
