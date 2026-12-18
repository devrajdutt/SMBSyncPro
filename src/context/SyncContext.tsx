import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import {
  FileItem,
  SMBDriveConfig,
  SyncSettings,
  SyncSession,
  SyncLogEntry,
  SyncMode,
  SyncCategory,
  ConflictPolicy,
  PlannedOperation,
  SyncJob,
  JobSchedule,
  DeviceStorageStats,
  CredentialVaultMetadata,
  PersistentStorageInfo,
  SyncOutcomeSummary,
  ScanDiagnostics,
  PhoneBackupPermissionStatus,
  PhoneSystemSnapshotSummary,
  PhoneSystemSnapshotRestoreResult,
  RestoreTargetMode,
  RestoreConflictPolicy,
  RestoreSessionProgress,
  RestoreOutcomeSummary,
} from '../types/sync';
import {
  INITIAL_SMB_DRIVES,
  INITIAL_PHONE_FILES,
  INITIAL_REMOTE_SMB_FILES,
  DEFAULT_SETTINGS,
  INITIAL_SEED_LOGS,
  INITIAL_SYNC_JOBS,
} from '../data/seedFiles';
import {
  planSyncOperations,
  filterLocalFilesForSyncScope,
  resolveConflict,
  formatBytes,
  calculateNextRunTime,
  isJobDue,
} from '../utils/syncEngine';
import {
  computeSHA256,
  generateDeterministicHash,
  verifyIntegrity,
} from '../utils/checksum';
import {
  AppConfigPayload,
  BackupContentsSummary,
  ExportConfigOptions,
  encryptAppConfig,
  mergeImportedConfig,
  sanitizeFilesForBackup,
  summarizeBackupPayload,
} from '../utils/configBackup';
import {
  AndroidKeystoreStatus,
  changeCredentialVaultPin,
  clearAndroidKeystoreKey,
  countUnencryptedDrivePasswords,
  decryptDrivePasswordsMap,
  decryptDriveWithSealedMasterKey,
  encryptDrivePassword,
  encryptDrivesWithMasterKey,
  getAndroidKeystoreStatus,
  initializeCredentialVault,
  sanitizeVaultMetaForBackup,
  sealMasterKeyWithAndroidKeystore,
  stripPlaintextPasswordsForStorage,
  unlockCredentialVaultWithPin,
  unsealMasterKeyWithAndroidKeystore,
} from '../utils/credentialVault';
import {
  buildPersistentSnapshot,
  loadNativePersistentSnapshot,
  PersistentAppSnapshot,
  queryPersistentStorageInfo,
  reconcileBackgroundRunSnapshot,
  requestAndroidPersistentStoragePermission,
  saveNativePersistentSnapshot,
  saveNativePersistentSnapshotAsync,
  shouldHydrateFromPersistentSnapshot,
} from '../utils/persistentStore';
import {
  LocalShaReceiptMap,
  applySha256ReceiptsToLocalFiles,
  deduplicateLocalFileItems,
  extractLocalShaReceipts,
  loadCatalogFromIndexedDb,
  mergeLocalCatalogRecords,
  mergeRemoteCatalogRecords,
  sanitizeFileItemsForLocalStorage,
  saveCatalogToIndexedDb,
} from '../utils/catalogPersistence';
import {
  saveLocalBlob,
  getLocalBlob,
  deleteLocalBlob,
  clearAllLocalBlobs,
  listStoredBlobIds,
  base64ToBlob,
} from '../utils/localBlobStore';
import {
  isRealSmbBridgeAvailable,
  testNativeSmbConnection,
  uploadBlobToNativeSmb,
  uploadNativeFileToSmb,
  listNativeSmbDirectory,
  deleteNativeSmbFile,
  downloadNativeSmbFile,
  reconcileRemoteListingWithScan,
  filterRemoteFilesForTarget,
  mergeRemoteFilesForTarget,
  mergeLocalWithNativeDeviceFiles,
  scanNativeDeviceCatalog,
  computeNativeFileSha256,
  computeRemoteSmbFileSha256,
  deleteNativeDeviceFile,
  getNativeMediaPermissionStatus,
  requestNativeMediaPermission,
  isHexSha256,
  isRemoteFileInTargetSubfolder,
  normalizeSmbSubfolder,
  formatSmbUncPath,
  buildShareRelativePath,
  TailscaleNativeStatus,
  TailscaleConnectResult,
  getNativeTailscaleStatus,
  connectNativeTailscale,
  disconnectNativeTailscale,
  probeNativeHostReachability,
  NativeNotificationStatus,
  getNativeNotificationStatus,
  requestNativeNotificationPermission,
  openNativeNotificationSettings,
  postNativeSyncNotification,
  invokeAndroidAsync,
  NativeSmbRemoteEntry,
  getPhoneBackupPermissionStatusNative,
  requestPhoneBackupPermissionsNative,
  openWriteSystemSettingsNative,
  exportPhoneSystemSnapshotNative,
  readRemoteTextFileNative,
  restoreSmbFileToPhoneNative,
  restorePhoneSystemSnapshotNative,
  NativeBackgroundSchedulerStatus,
  getNativeBackgroundSchedulerStatus,
  rescheduleNativeBackgroundSync,
  openNativeBatteryOptimizationSettings,
  openNativeExactAlarmSettings,
} from '../utils/smbNative';
import {
  RestoreCandidateItem,
  parsePhoneSystemSnapshotText,
} from '../utils/restorePlanner';
import {
  TailscaleConnectionOutcome,
  TailscalePolicy,
  resolveTailscalePolicy,
  shouldDisconnectTailscaleAfterSync,
} from '../utils/tailscale';
import {
  SyncNotificationInput,
  buildSyncNotificationPayload,
  shouldSendSyncNotification,
} from '../utils/notifications';
import { classifyFileEntry, classifyFolderGroup } from '../utils/fileClassification';
import { buildSessionFolderBreakdown } from '../utils/indexingReport';
import { findVerifiedSyncedLocalFiles } from '../utils/syncedCleanup';
import { APP_VERSION } from '../version';
import {
  DEFAULT_UPDATE_CONFIG,
  InstalledVersionInfo,
  UpdateCheckResult,
  UpdateConfig,
  UpdateSource,
  checkForUpdates,
  getInstalledAppVersionInfo,
  normalizeAiStudioBaseUrl,
  parseGitHubRepoSlug,
  resolveUpdateConfig,
  triggerNativeOrBrowserApkUpdate,
} from '../utils/appUpdater';

export interface StartSyncOverrides {
  driveId?: string;
  folderPath?: string;
  conflictPolicy?: ConflictPolicy;
  skipGlobalEnvChecks?: boolean;
  selectiveIds?: string[];
  allowKeystoreUnlock?: boolean;
  deleteOriginalsAfterSync?: boolean;
  tailscalePolicy?: TailscalePolicy;
  jobId?: string;
  jobName?: string;
}

interface ConflictPromptData {
  localFile: FileItem;
  remoteFile: FileItem;
  operation: PlannedOperation;
  resolve: (choice: 'keep_local' | 'keep_remote' | 'keep_both') => void;
}

interface SyncContextType {
  // Drives
  smbDrives: SMBDriveConfig[];
  activeDrive: SMBDriveConfig | null;
  setActiveDriveId: (id: string) => void;
  addSMBDrive: (drive: Omit<SMBDriveConfig, 'id'>) => Promise<void>;
  updateSMBDrive: (id: string, updates: Partial<SMBDriveConfig>) => Promise<void>;
  deleteSMBDrive: (id: string) => void;
  testSMBConnection: (id: string) => Promise<{ success: boolean; message: string; latencyMs: number }>;

  // Credential Vault (6-10 Digit PIN Protection + Hardware Android Keystore)
  vaultMeta: CredentialVaultMetadata | null;
  isVaultConfigured: boolean;
  isVaultUnlocked: boolean;
  unlockedDrivePasswords: Record<string, string>;
  unencryptedDrivesCount: number;
  androidKeystoreStatus: AndroidKeystoreStatus;
  refreshAndroidKeystoreStatus: () => void;
  setupCredentialVault: (
    pin: string,
    autoLockMinutes?: number,
    enableKeystoreBackground?: boolean
  ) => Promise<void>;
  unlockCredentialVault: (pin: string) => Promise<void>;
  lockCredentialVault: () => void;
  changeVaultPin: (currentPin: string, newPin: string) => Promise<void>;
  updateVaultAutoLockMinutes: (minutes: number) => void;
  enableKeystoreBackgroundSync: () => { hardwareBacked: boolean };
  disableKeystoreBackgroundSync: () => void;
  readDrivePassword: (driveId: string) => string | null;

  // Persistent On-Device Settings Across APK Updates
  persistentStorageInfo: PersistentStorageInfo;
  syncPersistentStorageNow: () => boolean;
  requestAndroidStoragePermission: () => void;
  refreshPersistentStorageInfo: () => void;

  // Files & Media Vault
  localFiles: FileItem[];
  remoteFiles: FileItem[];
  availableBlobIds: Set<string>;
  isScanningSmb: boolean;
  isScanningPhoneMedia: boolean;
  nativeMediaPermissionGranted: boolean;
  scanDiagnostics: ScanDiagnostics | null;
  refreshNativeDeviceCatalog: (
    categoryFilter?: SyncCategory,
    overrideIncludeMessaging?: boolean
  ) => Promise<{
    files: FileItem[];
    permissionGranted: boolean;
    scannedCount: number;
  }>;
  requestNativeMediaAccess: () => void;
  scanActiveSmbDrive: (overrideDriveId?: string) => Promise<{
    success: boolean;
    folderExists: boolean;
    fileCount: number;
    error?: string;
  }>;
  addLocalFiles: (files: File[]) => Promise<FileItem[]>;
  addRemoteMediaFiles: (files: File[], sourceLabel: string, folderPrefix: string, sourceOrigin?: 'external_camera' | 'drone_cam' | 'shared_family') => Promise<void>;
  deleteLocalFile: (id: string) => void;
  deleteVerifiedSyncedLocalFiles: (fileIds: string[]) => Promise<{
    deletedCount: number;
    failedCount: number;
    freedBytes: number;
    needsAllFilesAccess?: boolean;
    errors: string[];
  }>;
  verifyChecksumsForCleanup: () => Promise<{
    verifiedLocalCount: number;
    verifiedRemoteCount: number;
    failedCount: number;
    error?: string;
  }>;
  deleteRemoteFile: (id: string) => Promise<{ success: boolean; error?: string }>;
  pullSmbMediaToPhone: (remoteId: string) => Promise<{ success: boolean; error?: string }>;
  syncSpecificMediaItems: (localIds: string[]) => Promise<{ success: boolean; error?: string }>;
  toggleFileSelection: (id: string) => void;
  selectAllFiles: (select: boolean, category?: SyncCategory | 'other') => void;

  // Settings
  settings: SyncSettings;
  updateSettings: (updates: Partial<SyncSettings>) => void;

  // Sync execution
  activeSession: SyncSession | null;
  startSync: (overrideMode?: SyncMode, overrideCategory?: SyncCategory, overrides?: StartSyncOverrides) => Promise<'completed' | 'failed' | 'cancelled'>;
  getLastSyncError: () => string | null;
  getLastSyncOutcome: () => SyncOutcomeSummary | null;
  pauseSync: () => void;
  resumeSync: () => void;
  cancelSync: () => void;

  // History & Logs
  sessionHistory: SyncSession[];
  allLogs: SyncLogEntry[];
  clearLogs: () => void;
  exportLogs: (format: 'json' | 'csv') => void;

  // Conflicts
  pendingConflict: ConflictPromptData | null;
  resolveConflictPrompt: (choice: 'keep_local' | 'keep_remote' | 'keep_both') => void;

  // Sync Jobs & Schedules
  jobs: SyncJob[];
  addSyncJob: (job: Omit<SyncJob, 'id'>) => void;
  updateSyncJob: (id: string, updates: Partial<SyncJob>) => void;
  deleteSyncJob: (id: string) => void;
  toggleSyncJob: (id: string) => void;
  runSyncJob: (id: string) => Promise<'completed' | 'failed' | 'warning' | 'cancelled'>;

  // Network & System state
  isWifiConnected: boolean;
  setIsWifiConnected: (val: boolean) => void;
  isCharging: boolean;
  setIsCharging: (val: boolean) => void;
  backgroundDaemonActive: boolean;
  setBackgroundDaemonActive: (val: boolean) => void;
  triggerBackgroundSyncTick: () => void;

  // Native Android Background Scheduler
  backgroundSchedulerStatus: NativeBackgroundSchedulerStatus;
  refreshBackgroundSchedulerStatus: () => NativeBackgroundSchedulerStatus;
  rescheduleBackgroundSyncNow: () => NativeBackgroundSchedulerStatus;
  openBatteryOptimizationSettingsNow: () => boolean;
  openExactAlarmSettingsNow: () => boolean;

  // Tailscale VPN Automation
  tailscaleStatus: TailscaleNativeStatus;
  refreshTailscaleStatus: () => TailscaleNativeStatus;
  connectTailscaleNow: (probeHost?: string, probePort?: number) => Promise<TailscaleConnectResult>;
  disconnectTailscaleNow: () => Promise<{ success: boolean; error?: string }>;

  // Android Job Notifications
  notificationStatus: NativeNotificationStatus;
  refreshNotificationStatus: () => NativeNotificationStatus;
  requestNotificationPermissionNow: () => Promise<NativeNotificationStatus>;
  openNotificationSettingsNow: () => boolean;
  sendTestNotification: () => Promise<{ success: boolean; method: 'android' | 'web' | 'none'; error?: string }>;

  // Real Device Storage
  deviceStorage: DeviceStorageStats;
  refreshDeviceStorage: () => Promise<void>;
  setCustomDeviceStorage: (totalGB: number, freeGB: number) => void;

  // Demo / Sample Data controls
  isDemoMode: boolean;
  loadSampleDemoDrives: () => void;
  loadSampleDemoFiles: () => void;
  clearAllDemoData: () => void;

  // Encrypted Config Export & Import
  exportEncryptedConfiguration: (
    password: string,
    options: ExportConfigOptions
  ) => Promise<{ filename: string; content: string; summary: BackupContentsSummary }>;
  importDecryptedConfiguration: (
    payload: AppConfigPayload,
    strategy: 'replace' | 'merge'
  ) => BackupContentsSummary;

  // App Updates (AI Studio Public URL & GitHub Releases)
  updateConfig: UpdateConfig;
  updateUpdateConfig: (updates: Partial<UpdateConfig>) => void;
  installedVersionInfo: InstalledVersionInfo;
  latestUpdateCheck: UpdateCheckResult | null;
  isCheckingUpdate: boolean;
  updateInstallFeedback: { type: 'info' | 'success' | 'error'; message: string } | null;
  checkForAppUpdates: (override?: { source?: UpdateSource; target?: string }) => Promise<UpdateCheckResult>;
  installLatestAppUpdate: () => void;

  // Phone System Backup & Restore from SMB
  phoneBackupPermissionStatus: PhoneBackupPermissionStatus;
  refreshPhoneBackupPermissionStatus: () => PhoneBackupPermissionStatus;
  requestPhoneBackupPermissionsNow: () => boolean;
  openWriteSystemSettingsNow: () => boolean;
  restoreProgress: RestoreSessionProgress;
  scanDriveForRestore: (driveId?: string) => Promise<{
    success: boolean;
    entries: NativeSmbRemoteEntry[];
    error?: string;
  }>;
  inspectRemoteSnapshot: (
    driveId: string,
    snapshotSharePath: string
  ) => Promise<{ success: boolean; summary?: PhoneSystemSnapshotSummary; error?: string }>;
  restoreFilesFromSmb: (params: {
    driveId: string;
    items: RestoreCandidateItem[];
    conflictPolicy: RestoreConflictPolicy;
    targetMode: RestoreTargetMode;
  }) => Promise<RestoreOutcomeSummary>;
  cancelRestore: () => void;
  restoreSystemSnapshot: (params: {
    driveId: string;
    snapshotSharePath: string;
    restoreContacts: boolean;
    restoreCallLogs: boolean;
    restoreSystemSettings: boolean;
    exportSmsArchive: boolean;
  }) => Promise<PhoneSystemSnapshotRestoreResult>;
}

const SyncContext = createContext<SyncContextType | null>(null);

const getInitialDrives = (): SMBDriveConfig[] => {
  try {
    const saved = localStorage.getItem('smb_sync_drives');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return []; // Clean real start without fake 192.168.1.150 drives!
};

const getInitialLocalFiles = (): FileItem[] => {
  try {
    const saved = localStorage.getItem('smb_sync_local_files');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return deduplicateLocalFileItems(parsed);
    }
  } catch {}
  return []; // Clean real start without fake mock photos!
};

const getInitialRemoteFiles = (): FileItem[] => {
  try {
    const saved = localStorage.getItem('smb_sync_remote_files');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
};

const extractMediaDimensions = (
  url: string,
  mimeType: string
): Promise<{ width?: number; height?: number; durationSeconds?: number }> => {
  return new Promise(resolve => {
    const timeout = setTimeout(() => resolve({}), 1500);
    if (mimeType.startsWith('image/')) {
      const img = new Image();
      img.onload = () => {
        clearTimeout(timeout);
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = () => {
        clearTimeout(timeout);
        resolve({});
      };
      img.src = url;
    } else if (mimeType.startsWith('video/')) {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => {
        clearTimeout(timeout);
        resolve({
          width: video.videoWidth || undefined,
          height: video.videoHeight || undefined,
          durationSeconds: Number.isFinite(video.duration) ? Math.round(video.duration) : undefined,
        });
      };
      video.onerror = () => {
        clearTimeout(timeout);
        resolve({});
      };
      video.src = url;
    } else {
      clearTimeout(timeout);
      resolve({});
    }
  });
};

export const SyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [smbDrives, setSmbDrives] = useState<SMBDriveConfig[]>(getInitialDrives);
  const [activeDriveId, setActiveDriveId] = useState<string>(() => {
    const drives = getInitialDrives();
    try {
      const savedActive = localStorage.getItem('smb_sync_active_drive_id');
      if (savedActive && drives.some(d => d.id === savedActive)) return savedActive;
    } catch {}
    return drives[0]?.id || '';
  });

  const [localFiles, setLocalFiles] = useState<FileItem[]>(getInitialLocalFiles);
  const localFilesRef = useRef<FileItem[]>(localFiles);
  localFilesRef.current = localFiles;
  const [remoteFiles, setRemoteFiles] = useState<FileItem[]>(getInitialRemoteFiles);
  const [availableBlobIds, setAvailableBlobIds] = useState<Set<string>>(() => new Set());
  const [isScanningSmb, setIsScanningSmb] = useState<boolean>(false);
  const [isScanningPhoneMedia, setIsScanningPhoneMedia] = useState<boolean>(false);
  const [nativeMediaPermissionGranted, setNativeMediaPermissionGranted] = useState<boolean>(() => {
    const st = getNativeMediaPermissionStatus();
    return st.isNative ? st.granted : true;
  });
  const lastNativeScanAtRef = useRef<number>(0);
  const isNativeScanInFlightRef = useRef<boolean>(false);
  const lastNativeCatalogPersistAtRef = useRef<number>(0);
  const [settings, setSettings] = useState<SyncSettings>(() => {
    try {
      const saved = localStorage.getItem('smb_sync_settings');
      if (saved) return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
    } catch {}
    return DEFAULT_SETTINGS;
  });
  const [scanDiagnostics, setScanDiagnostics] = useState<ScanDiagnostics | null>(null);
  const scanDiagnosticsRef = useRef<ScanDiagnostics | null>(scanDiagnostics);
  scanDiagnosticsRef.current = scanDiagnostics;

  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('smb_sync_is_demo') === 'true';
    } catch {
      return false;
    }
  });

  // Real Device Storage (Defaults to 128 GB phone / 27 GB free until detected or refreshed)
  const [deviceStorage, setDeviceStorage] = useState<DeviceStorageStats>(() => {
    try {
      const saved = localStorage.getItem('smb_device_storage');
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      totalBytes: 128 * 1024 * 1024 * 1024,
      freeBytes: 27 * 1024 * 1024 * 1024,
      usedBytes: (128 - 27) * 1024 * 1024 * 1024,
      isRealDevice: false,
      source: 'user_configured',
    };
  });

  const [activeSession, setActiveSession] = useState<SyncSession | null>(null);
  const [sessionHistory, setSessionHistory] = useState<SyncSession[]>(() => {
    try {
      const saved = localStorage.getItem('smb_sync_session_history');
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });
  const sessionHistoryRef = useRef<SyncSession[]>(sessionHistory);
  sessionHistoryRef.current = sessionHistory;
  const [allLogs, setAllLogs] = useState<SyncLogEntry[]>(() => {
    try {
      const saved = localStorage.getItem('smb_sync_logs');
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });
  const allLogsRef = useRef<SyncLogEntry[]>(allLogs);
  allLogsRef.current = allLogs;
  const [jobs, setJobs] = useState<SyncJob[]>(() => {
    try {
      const saved = localStorage.getItem('smb_sync_jobs');
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [pendingConflict, setPendingConflict] = useState<ConflictPromptData | null>(null);

  // Network environment state
  const [isWifiConnected, setIsWifiConnected] = useState<boolean>(true);
  const [isCharging, setIsCharging] = useState<boolean>(false);
  const [backgroundDaemonActive, setBackgroundDaemonActive] = useState<boolean>(true);
  const [tailscaleStatus, setTailscaleStatus] = useState<TailscaleNativeStatus>(() =>
    getNativeTailscaleStatus()
  );
  const simulatedTailscaleRef = useRef<boolean>(false);
  const [notificationStatus, setNotificationStatus] = useState<NativeNotificationStatus>(() =>
    getNativeNotificationStatus()
  );
  const [backgroundSchedulerStatus, setBackgroundSchedulerStatus] =
    useState<NativeBackgroundSchedulerStatus>(() => getNativeBackgroundSchedulerStatus());
  const lastSkipNotificationRef = useRef<Record<string, number>>({});
  const [phoneBackupPermissionStatus, setPhoneBackupPermissionStatus] =
    useState<PhoneBackupPermissionStatus>(() => getPhoneBackupPermissionStatusNative());
  const [restoreProgress, setRestoreProgress] = useState<RestoreSessionProgress>({
    status: 'idle',
    totalFiles: 0,
    processedFiles: 0,
    restoredFiles: 0,
    skippedFiles: 0,
    failedFiles: 0,
    totalBytes: 0,
    restoredBytes: 0,
  });
  const restoreCancelRef = useRef<boolean>(false);

  // Credential Vault state (master key & decrypted passwords remain strictly in volatile RAM)
  const [vaultMeta, setVaultMeta] = useState<CredentialVaultMetadata | null>(() => {
    try {
      const saved = localStorage.getItem('smb_vault_meta');
      if (saved) return JSON.parse(saved);
    } catch {}
    return null;
  });
  const [masterKeyBytes, setMasterKeyBytes] = useState<Uint8Array | null>(null);
  const masterKeyRef = useRef<Uint8Array | null>(null);
  const [unlockedDrivePasswords, setUnlockedDrivePasswords] = useState<Record<string, string>>({});
  const unlockedPasswordsRef = useRef<Record<string, string>>({});
  const hasHydratedPersistentRef = useRef<boolean>(false);
  const [androidKeystoreStatus, setAndroidKeystoreStatus] = useState<AndroidKeystoreStatus>(() =>
    getAndroidKeystoreStatus()
  );
  const [persistentStorageInfo, setPersistentStorageInfo] = useState<PersistentStorageInfo>(() =>
    queryPersistentStorageInfo()
  );

  // App Updater state (AI Studio Public URL & GitHub Releases)
  const [updateConfig, setUpdateConfig] = useState<UpdateConfig>(() => {
    try {
      const saved = localStorage.getItem('smb_sync_update_config');
      if (saved) {
        return resolveUpdateConfig(JSON.parse(saved));
      }
    } catch {}
    return DEFAULT_UPDATE_CONFIG;
  });
  const [installedVersionInfo] = useState<InstalledVersionInfo>(() => getInstalledAppVersionInfo());
  const [latestUpdateCheck, setLatestUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState<boolean>(false);
  const [updateInstallFeedback, setUpdateInstallFeedback] = useState<{
    type: 'info' | 'success' | 'error';
    message: string;
  } | null>(null);
  const updateConfigRef = useRef<UpdateConfig>(updateConfig);
  updateConfigRef.current = updateConfig;
  const hasAutoCheckedUpdateRef = useRef<boolean>(false);

  // Execution flow control refs
  const pauseRef = useRef<boolean>(false);
  const cancelRef = useRef<boolean>(false);
  const isSyncingRef = useRef<boolean>(false);
  const lastSyncErrorRef = useRef<string | null>(null);
  const lastSyncOutcomeRef = useRef<SyncOutcomeSummary | null>(null);
  const remoteFilesRef = useRef<FileItem[]>(remoteFiles);
  remoteFilesRef.current = remoteFiles;
  const localShaReceiptsRef = useRef<LocalShaReceiptMap>({});
  const hasHydratedCatalogDbRef = useRef<boolean>(false);
  const jobsRef = useRef<SyncJob[]>(jobs);
  jobsRef.current = jobs;
  const settingsRef = useRef<SyncSettings>(settings);
  settingsRef.current = settings;
  const autoDeferredUntilRef = useRef<Record<string, number>>({});

  const getLastSyncError = () => lastSyncErrorRef.current;
  const getLastSyncOutcome = () => lastSyncOutcomeRef.current;

  const activeDrive = smbDrives.find(d => d.id === activeDriveId) || (smbDrives.length > 0 ? smbDrives[0] : null);
  const isVaultConfigured = Boolean(vaultMeta);
  const isVaultUnlocked = Boolean(masterKeyBytes);
  const unencryptedDrivesCount = countUnencryptedDrivePasswords(smbDrives);

  useEffect(() => {
    masterKeyRef.current = masterKeyBytes;
  }, [masterKeyBytes]);

  useEffect(() => {
    unlockedPasswordsRef.current = unlockedDrivePasswords;
  }, [unlockedDrivePasswords]);

  // Persistence effects
  useEffect(() => {
    try {
      const storageSafe = stripPlaintextPasswordsForStorage(smbDrives, Boolean(vaultMeta));
      localStorage.setItem('smb_sync_drives', JSON.stringify(storageSafe));
    } catch {}
  }, [smbDrives, vaultMeta]);

  useEffect(() => {
    try {
      if (vaultMeta) {
        localStorage.setItem('smb_vault_meta', JSON.stringify(vaultMeta));
      } else {
        localStorage.removeItem('smb_vault_meta');
      }
    } catch {}
  }, [vaultMeta]);

  useEffect(() => {
    try {
      localStorage.setItem('smb_sync_active_drive_id', activeDriveId);
    } catch {}
  }, [activeDriveId]);

  useEffect(() => {
    try {
      const cleaned = sanitizeFileItemsForLocalStorage(localFiles);
      localShaReceiptsRef.current = extractLocalShaReceipts(localFiles, localShaReceiptsRef.current);
      localStorage.setItem('smb_sync_local_files', JSON.stringify(cleaned));
    } catch {}
  }, [localFiles]);

  useEffect(() => {
    try {
      const cleaned = sanitizeFileItemsForLocalStorage(remoteFiles);
      localStorage.setItem('smb_sync_remote_files', JSON.stringify(cleaned));
    } catch {}
  }, [remoteFiles]);

  useEffect(() => {
    try {
      localStorage.setItem('smb_sync_jobs', JSON.stringify(jobs));
    } catch {}
  }, [jobs]);

  useEffect(() => {
    try {
      localStorage.setItem('smb_sync_settings', JSON.stringify(settings));
    } catch {}
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem('smb_sync_logs', JSON.stringify(allLogs.slice(0, 400)));
    } catch {}
  }, [allLogs]);

  useEffect(() => {
    try {
      const compact = sessionHistory.slice(0, 40).map(s => ({ ...s, logs: [] }));
      localStorage.setItem('smb_sync_session_history', JSON.stringify(compact));
    } catch {}
  }, [sessionHistory]);

  useEffect(() => {
    try {
      localStorage.setItem('smb_sync_update_config', JSON.stringify(updateConfig));
    } catch {}
  }, [updateConfig]);

  // Hydrate from fixed on-device Android persistent storage if localStorage is empty (e.g. after APK update/reinstall)
  // AND restore any cached SHA-256 receipts / remote SMB index dropped due to localStorage limits.
  useEffect(() => {
    const localHasState =
      smbDrives.length > 0 ||
      Boolean(vaultMeta) ||
      jobs.length > 0 ||
      allLogs.length > 0;

    const nativeSnapshot = loadNativePersistentSnapshot();
    if (nativeSnapshot?.localShaReceipts) {
      localShaReceiptsRef.current = {
        ...nativeSnapshot.localShaReceipts,
        ...localShaReceiptsRef.current,
      };
      const hydratedLocal = applySha256ReceiptsToLocalFiles(
        localFilesRef.current,
        localShaReceiptsRef.current
      );
      if (hydratedLocal.hydratedCount > 0) {
        localFilesRef.current = hydratedLocal.files;
        setLocalFiles(hydratedLocal.files);
      }
    }
    if (nativeSnapshot?.remoteFiles && nativeSnapshot.remoteFiles.length > 0) {
      const mergedRemote = mergeRemoteCatalogRecords(
        remoteFilesRef.current,
        nativeSnapshot.remoteFiles
      );
      if (mergedRemote.length > remoteFilesRef.current.length || mergedRemote !== remoteFilesRef.current) {
        remoteFilesRef.current = mergedRemote;
        setRemoteFiles(mergedRemote);
      }
    }

    if (shouldHydrateFromPersistentSnapshot(localHasState, nativeSnapshot) && nativeSnapshot) {
      setVaultMeta(nativeSnapshot.vaultMeta);
      setSmbDrives(nativeSnapshot.smbDrives);
      setActiveDriveId(nativeSnapshot.activeDriveId || nativeSnapshot.smbDrives[0]?.id || '');
      jobsRef.current = nativeSnapshot.jobs;
      setJobs(nativeSnapshot.jobs);
      setSettings(nativeSnapshot.settings);
      setDeviceStorage(nativeSnapshot.deviceStorage);
      setBackgroundDaemonActive(nativeSnapshot.backgroundDaemonActive);
      setIsDemoMode(nativeSnapshot.isDemoMode);
      if (nativeSnapshot.allLogs.length > 0) {
        allLogsRef.current = nativeSnapshot.allLogs;
        setAllLogs(nativeSnapshot.allLogs);
      }
      if (nativeSnapshot.sessionHistory.length > 0) {
        sessionHistoryRef.current = nativeSnapshot.sessionHistory;
        setSessionHistory(nativeSnapshot.sessionHistory);
      }
      if (nativeSnapshot.updateConfig) {
        setUpdateConfig(resolveUpdateConfig(nativeSnapshot.updateConfig));
      }
      const bgTs =
        nativeSnapshot.lastNativeBackgroundRunAt ||
        (nativeSnapshot.lastWriter === 'native_bg' ? nativeSnapshot.savedAt : 0);
      if (bgTs) {
        try {
          localStorage.setItem('smb_last_applied_bg_ts', String(bgTs));
        } catch {}
      }
      try {
        localStorage.setItem('smb_device_storage', JSON.stringify(nativeSnapshot.deviceStorage));
        if (nativeSnapshot.isDemoMode) localStorage.setItem('smb_sync_is_demo', 'true');
      } catch {}
    } else {
      if (nativeSnapshot?.updateConfig && !localStorage.getItem('smb_sync_update_config')) {
        setUpdateConfig(resolveUpdateConfig(nativeSnapshot.updateConfig));
      }
      reconcileNativeBackgroundRuns(nativeSnapshot);
    }

    hasHydratedPersistentRef.current = true;
    setPersistentStorageInfo(queryPersistentStorageInfo());
    refreshBackgroundSchedulerStatus();

    let cancelled = false;
    void (async () => {
      const idbBundle = await loadCatalogFromIndexedDb();
      if (cancelled) return;
      if (idbBundle) {
        localShaReceiptsRef.current = {
          ...idbBundle.localShaReceipts,
          ...localShaReceiptsRef.current,
        };

        if (idbBundle.remoteFiles.length > 0) {
          const mergedRemote = mergeRemoteCatalogRecords(
            remoteFilesRef.current,
            idbBundle.remoteFiles
          );
          remoteFilesRef.current = mergedRemote;
          setRemoteFiles(mergedRemote);
        }

        const mergedLocal = mergeLocalCatalogRecords(
          localFilesRef.current,
          idbBundle.localFiles,
          localShaReceiptsRef.current
        );
        localFilesRef.current = mergedLocal;
        setLocalFiles(mergedLocal);

        if (idbBundle.auditLogs && idbBundle.auditLogs.length > 0) {
          const mergedLogsById = new Map<string, SyncLogEntry>();
          for (const l of allLogsRef.current) mergedLogsById.set(l.id, l);
          for (const l of idbBundle.auditLogs) {
            if (!mergedLogsById.has(l.id)) mergedLogsById.set(l.id, l);
          }
          const combinedLogs = Array.from(mergedLogsById.values())
            .sort((a, b) => b.timestamp - a.timestamp)
            .slice(0, 3000);
          allLogsRef.current = combinedLogs;
          setAllLogs(combinedLogs);
        }

        if (idbBundle.sessionHistory && idbBundle.sessionHistory.length > 0) {
          const mergedSessionsById = new Map<string, SyncSession>();
          for (const s of sessionHistoryRef.current) mergedSessionsById.set(s.id, s);
          for (const s of idbBundle.sessionHistory) {
            if (!mergedSessionsById.has(s.id)) mergedSessionsById.set(s.id, s);
          }
          const combinedSessions = Array.from(mergedSessionsById.values())
            .sort((a, b) => b.startTime - a.startTime)
            .slice(0, 100);
          sessionHistoryRef.current = combinedSessions;
          setSessionHistory(combinedSessions);
        }

        if (idbBundle.scanDiagnostics) {
          scanDiagnosticsRef.current = idbBundle.scanDiagnostics;
          setScanDiagnostics(idbBundle.scanDiagnostics);
        }
      } else if (localFilesRef.current.length > 0) {
        const cleanedLocal = mergeLocalCatalogRecords(
          localFilesRef.current,
          [],
          localShaReceiptsRef.current
        );
        localFilesRef.current = cleanedLocal;
        setLocalFiles(cleanedLocal);
      }
      hasHydratedCatalogDbRef.current = true;
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One-time v2.5 upgrade cleanup: purge any legacy unverified/phantom remote entries saved prior to real SMB verification
  useEffect(() => {
    try {
      if (!isDemoMode && localStorage.getItem('smb_real_sync_v25_migrated') !== 'true') {
        setRemoteFiles(prev => prev.filter(rf => Boolean(rf.smbVerifiedAt)));
        localStorage.setItem('smb_real_sync_v25_migrated', 'true');
      }
    } catch {}
  }, [isDemoMode]);

  // Index stored binary blobs from IndexedDB and refresh volatile thumbnail object URLs after reload
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ids = await listStoredBlobIds();
      if (cancelled) return;
      const idSet = new Set(ids);
      setAvailableBlobIds(idSet);

      const updates: Record<string, string> = {};
      for (const lf of localFiles) {
        if (
          !lf.isDeletedOnLocal &&
          lf.category === 'photos' &&
          idSet.has(lf.id) &&
          (!lf.thumbnailUrl || lf.thumbnailUrl.startsWith('blob:'))
        ) {
          const blob = await getLocalBlob(lf.id);
          if (blob && !cancelled) {
            updates[lf.id] = URL.createObjectURL(blob);
          }
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        setLocalFiles(prev =>
          prev.map(lf => (updates[lf.id] ? { ...lf, thumbnailUrl: updates[lf.id] } : lf))
        );
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshNativeDeviceCatalog = async (
    categoryFilter: SyncCategory = 'all',
    overrideIncludeMessaging?: boolean
  ): Promise<{ files: FileItem[]; permissionGranted: boolean; scannedCount: number }> => {
    const bridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
    if (!bridge || typeof bridge.scanNativeDeviceMedia !== 'function') {
      return { files: localFilesRef.current, permissionGranted: true, scannedCount: 0 };
    }
    if (isNativeScanInFlightRef.current) {
      return {
        files: localFilesRef.current,
        permissionGranted: nativeMediaPermissionGranted,
        scannedCount: localFilesRef.current.length,
      };
    }

    const includeMessaging =
      overrideIncludeMessaging !== undefined
        ? overrideIncludeMessaging
        : Boolean(settings.includeMessagingMedia);

    isNativeScanInFlightRef.current = true;
    setIsScanningPhoneMedia(true);
    try {
      const scanRes = await scanNativeDeviceCatalog(categoryFilter, 5000, {
        includeMessagingMedia: includeMessaging,
      });
      setNativeMediaPermissionGranted(scanRes.permissionGranted);
      lastNativeScanAtRef.current = Date.now();

      if (!scanRes.success && scanRes.files.length === 0) {
        return {
          files: localFilesRef.current,
          permissionGranted: scanRes.permissionGranted,
          scannedCount: 0,
        };
      }

      const removeMissing =
        scanRes.permissionGranted && (categoryFilter === 'all' || categoryFilter === 'custom');
      const merged = deduplicateLocalFileItems(
        mergeLocalWithNativeDeviceFiles(localFilesRef.current, scanRes.files, {
          removeMissingNative: removeMissing,
          cachedReceipts: localShaReceiptsRef.current,
        })
      );
      localFilesRef.current = merged;
      setLocalFiles(merged);

      const activeMerged = merged.filter(f => !f.isDeletedOnLocal);
      const nextDiag: ScanDiagnostics = {
        scannedAt: Date.now(),
        rawCandidates: scanRes.stats?.rawCandidates ?? scanRes.files.length,
        indexedFileCount: activeMerged.length,
        indexedTotalBytes: activeMerged.reduce((sum, f) => sum + f.size, 0),
        duplicatePathsRemoved:
          scanRes.stats?.duplicatePathsRemoved ??
          Math.max(0, scanRes.files.length - activeMerged.length),
        excludedCacheOrTrashCount: scanRes.stats?.excludedCacheOrTrashCount ?? 0,
        excludedMessagingCount: scanRes.stats?.excludedMessagingCount ?? 0,
        excludedMessagingBytes: scanRes.stats?.excludedMessagingBytes ?? 0,
        includeMessagingMedia: includeMessaging,
        includeDownloadMediaInPhotos: Boolean(settings.includeDownloadMediaInPhotos),
        includeDownloadsInFullSync: Boolean(settings.includeDownloadsInFullSync),
      };
      scanDiagnosticsRef.current = nextDiag;
      setScanDiagnostics(nextDiag);

      return {
        files: merged,
        permissionGranted: scanRes.permissionGranted,
        scannedCount: scanRes.files.length,
      };
    } finally {
      isNativeScanInFlightRef.current = false;
      setIsScanningPhoneMedia(false);
    }
  };

  const requestNativeMediaAccess = () => {
    requestNativeMediaPermission();
    setTimeout(() => {
      const st = getNativeMediaPermissionStatus();
      setNativeMediaPermissionGranted(st.granted);
      void refreshNativeDeviceCatalog('all');
    }, 1500);
  };

  // Defer initial native MediaStore scan slightly so first UI paint and taps are instant,
  // and throttle automatic resume scans so navigation or dialogs never freeze WebView.
  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
    if (!bridge || typeof bridge.scanNativeDeviceMedia !== 'function') return;

    const initialTimer = setTimeout(() => {
      void refreshNativeDeviceCatalog('all');
    }, 1200);

    const handleResumeScan = () => {
      if (document.visibilityState === 'hidden') return;
      if (isSyncingRef.current || isNativeScanInFlightRef.current) return;
      if (Date.now() - lastNativeScanAtRef.current < 45000) return;
      void refreshNativeDeviceCatalog('all');
    };

    window.addEventListener('focus', handleResumeScan);
    document.addEventListener('visibilitychange', handleResumeScan);
    return () => {
      clearTimeout(initialTimer);
      window.removeEventListener('focus', handleResumeScan);
      document.removeEventListener('visibilitychange', handleResumeScan);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fast config snapshot persistence (drives, vault, jobs, settings, logs, sha receipts) — omits large file catalogs
  useEffect(() => {
    if (!hasHydratedPersistentRef.current) return;
    const timer = setTimeout(() => {
      const snapshot = buildPersistentSnapshot({
        smbDrives,
        activeDriveId,
        vaultMeta,
        jobs,
        settings,
        deviceStorage,
        backgroundDaemonActive,
        isDemoMode,
        allLogs,
        sessionHistory,
        updateConfig,
        localShaReceipts: localShaReceiptsRef.current,
      });
      void saveNativePersistentSnapshotAsync(snapshot).then(() => {
        setPersistentStorageInfo(queryPersistentStorageInfo());
        refreshBackgroundSchedulerStatus();
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [
    smbDrives,
    activeDriveId,
    vaultMeta,
    jobs,
    settings,
    deviceStorage,
    backgroundDaemonActive,
    isDemoMode,
    allLogs,
    sessionHistory,
    updateConfig,
  ]);

  // Separate debounced asynchronous IndexedDB catalog + audit log + session report persistence
  useEffect(() => {
    if (!hasHydratedPersistentRef.current) return;
    const timer = setTimeout(() => {
      localShaReceiptsRef.current = extractLocalShaReceipts(
        localFilesRef.current,
        localShaReceiptsRef.current
      );

      if (hasHydratedCatalogDbRef.current) {
        void saveCatalogToIndexedDb({
          localFiles: localFilesRef.current,
          remoteFiles: remoteFilesRef.current,
          localShaReceipts: localShaReceiptsRef.current,
          auditLogs: allLogsRef.current,
          sessionHistory: sessionHistoryRef.current,
          scanDiagnostics: scanDiagnosticsRef.current,
          updatedAt: Date.now(),
        });
      }

      if (Date.now() - lastNativeCatalogPersistAtRef.current >= 15000) {
        lastNativeCatalogPersistAtRef.current = Date.now();
        const snapshot = buildPersistentSnapshot({
          smbDrives,
          activeDriveId,
          vaultMeta,
          jobs,
          settings,
          deviceStorage,
          backgroundDaemonActive,
          isDemoMode,
          allLogs: allLogsRef.current,
          sessionHistory: sessionHistoryRef.current,
          updateConfig,
          remoteFiles: remoteFilesRef.current,
          localShaReceipts: localShaReceiptsRef.current,
        });
        void saveNativePersistentSnapshotAsync(snapshot);
      }
    }, 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localFiles, remoteFiles, allLogs, sessionHistory, scanDiagnostics]);

  // Query Real Native Storage from Android Bridge or Browser API
  const refreshDeviceStorage = async () => {
    // 1. Query Android Bridge (Native App)
    if (
      typeof window !== 'undefined' &&
      ((window as any).AndroidBridge?.getDeviceStorageInfo ||
        (window as any).AndroidBridge?.invokeAsync)
    ) {
      try {
        const raw = await invokeAndroidAsync(
          'getDeviceStorageInfo',
          [],
          () => (window as any).AndroidBridge.getDeviceStorageInfo(),
          10000
        );
        const parsed = JSON.parse(raw);
        if (parsed.totalBytes && parsed.freeBytes) {
          const stats: DeviceStorageStats = {
            totalBytes: parsed.totalBytes,
            freeBytes: parsed.freeBytes,
            usedBytes: parsed.usedBytes || (parsed.totalBytes - parsed.freeBytes),
            isRealDevice: true,
            source: 'android_native',
          };
          setDeviceStorage(stats);
          localStorage.setItem('smb_device_storage', JSON.stringify(stats));
          return;
        }
      } catch (err) {
        console.warn('AndroidBridge storage read error:', err);
      }
    }

    // 2. Query Browser Storage API (Chrome / Mobile Web)
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        if (est.quota) {
          const quota = est.quota;
          const usage = est.usage || 0;
          const stats: DeviceStorageStats = {
            totalBytes: quota,
            freeBytes: quota - usage,
            usedBytes: usage,
            isRealDevice: true,
            source: 'storage_api',
          };
          setDeviceStorage(stats);
          localStorage.setItem('smb_device_storage', JSON.stringify(stats));
          return;
        }
      } catch (err) {
        console.warn('Storage estimate error:', err);
      }
    }
  };

  const setCustomDeviceStorage = (totalGB: number, freeGB: number) => {
    const totalBytes = totalGB * 1024 * 1024 * 1024;
    const freeBytes = freeGB * 1024 * 1024 * 1024;
    const stats: DeviceStorageStats = {
      totalBytes,
      freeBytes,
      usedBytes: totalBytes - freeBytes,
      isRealDevice: false,
      source: 'user_configured',
    };
    setDeviceStorage(stats);
    try {
      localStorage.setItem('smb_device_storage', JSON.stringify(stats));
    } catch {}
  };

  const refreshSystemStatus = () => {
    if (typeof window !== 'undefined' && (window as any).AndroidBridge) {
      try {
        const bridge = (window as any).AndroidBridge;
        if (bridge.isWifiConnected) {
          setIsWifiConnected(Boolean(bridge.isWifiConnected()));
        }
        if (bridge.isCharging) {
          setIsCharging(Boolean(bridge.isCharging()));
        }
      } catch {}
    } else if (typeof navigator !== 'undefined') {
      setIsWifiConnected(navigator.onLine);
    }
  };

  // Run real status query on mount
  useEffect(() => {
    refreshDeviceStorage();
    refreshSystemStatus();

    const interval = setInterval(() => {
      refreshSystemStatus();
    }, 12000);

    return () => clearInterval(interval);
  }, []);

  const refreshPersistentStorageInfo = () => {
    setPersistentStorageInfo(queryPersistentStorageInfo());
  };

  const syncPersistentStorageNow = (): boolean => {
    const snapshot = buildPersistentSnapshot({
      smbDrives,
      activeDriveId,
      vaultMeta,
      jobs,
      settings,
      deviceStorage,
      backgroundDaemonActive,
      isDemoMode,
      allLogs,
      sessionHistory,
      updateConfig,
      remoteFiles: remoteFilesRef.current,
      localShaReceipts: localShaReceiptsRef.current,
    });
    const res = saveNativePersistentSnapshot(snapshot);
    setPersistentStorageInfo(queryPersistentStorageInfo());
    return res.savedToAndroid || res.savedToBrowser;
  };

  const requestAndroidStoragePermission = () => {
    requestAndroidPersistentStoragePermission();
    setTimeout(() => {
      syncPersistentStorageNow();
    }, 1200);
  };

  const lockCredentialVault = () => {
    masterKeyRef.current = null;
    unlockedPasswordsRef.current = {};
    setMasterKeyBytes(null);
    setUnlockedDrivePasswords({});
  };

  // Auto-lock Credential Vault after configured idle period
  useEffect(() => {
    if (!vaultMeta || !masterKeyBytes || vaultMeta.autoLockMinutes <= 0) return;

    let timer: ReturnType<typeof setTimeout>;
    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        lockCredentialVault();
      }, vaultMeta.autoLockMinutes * 60 * 1000);
    };

    resetTimer();
    const events = ['pointerdown', 'keydown'];
    events.forEach(ev => window.addEventListener(ev, resetTimer, { passive: true }));

    return () => {
      clearTimeout(timer);
      events.forEach(ev => window.removeEventListener(ev, resetTimer));
    };
  }, [vaultMeta, masterKeyBytes]);

  // Demo Controls for testing without hardware
  const loadSampleDemoDrives = async () => {
    if (vaultMeta && masterKeyRef.current) {
      const encryptedDemoDrives = await encryptDrivesWithMasterKey(INITIAL_SMB_DRIVES, masterKeyRef.current);
      const map = await decryptDrivePasswordsMap(encryptedDemoDrives, masterKeyRef.current);
      unlockedPasswordsRef.current = map;
      setSmbDrives(encryptedDemoDrives);
      setUnlockedDrivePasswords(map);
    } else {
      setSmbDrives(INITIAL_SMB_DRIVES);
    }
    setActiveDriveId(INITIAL_SMB_DRIVES[0].id);
    setIsDemoMode(true);
    try {
      localStorage.setItem('smb_sync_is_demo', 'true');
    } catch {}
  };

  const loadSampleDemoFiles = () => {
    setLocalFiles(INITIAL_PHONE_FILES);
    setRemoteFiles(INITIAL_REMOTE_SMB_FILES);
    setJobs(INITIAL_SYNC_JOBS);
    setAllLogs(INITIAL_SEED_LOGS);
    setIsDemoMode(true);
    try {
      localStorage.setItem('smb_sync_is_demo', 'true');
    } catch {}
  };

  const clearAllDemoData = () => {
    unlockedPasswordsRef.current = {};
    setSmbDrives([]);
    setActiveDriveId('');
    setUnlockedDrivePasswords({});
    setLocalFiles([]);
    setRemoteFiles([]);
    setJobs([]);
    setAllLogs([]);
    setAvailableBlobIds(new Set());
    setIsDemoMode(false);
    clearAllLocalBlobs().catch(() => {});
    try {
      localStorage.removeItem('smb_sync_drives');
      localStorage.removeItem('smb_sync_local_files');
      localStorage.removeItem('smb_sync_remote_files');
      localStorage.removeItem('smb_sync_jobs');
      localStorage.removeItem('smb_sync_is_demo');
    } catch {}
  };

  const refreshAndroidKeystoreStatus = () => {
    setAndroidKeystoreStatus(getAndroidKeystoreStatus());
  };

  const setupCredentialVault = async (
    pin: string,
    autoLockMinutes: number = 5,
    enableKeystoreBackground: boolean = false
  ) => {
    const { meta, masterKeyBytes: newKey } = await initializeCredentialVault(pin, autoLockMinutes);
    const encryptedDrives = await encryptDrivesWithMasterKey(smbDrives, newKey);
    const decryptedMap = await decryptDrivePasswordsMap(encryptedDrives, newKey);

    let finalMeta = meta;
    if (enableKeystoreBackground) {
      const ksRes = sealMasterKeyWithAndroidKeystore(newKey);
      if (ksRes.success) {
        finalMeta = { ...meta, keystoreBackgroundSync: true };
      }
      setAndroidKeystoreStatus(getAndroidKeystoreStatus());
    }

    masterKeyRef.current = newKey;
    unlockedPasswordsRef.current = decryptedMap;
    setMasterKeyBytes(newKey);
    setVaultMeta(finalMeta);
    setSmbDrives(encryptedDrives);
    setUnlockedDrivePasswords(decryptedMap);
  };

  const unlockCredentialVault = async (pin: string) => {
    if (!vaultMeta) {
      throw new Error('Credential Vault has not been configured yet.');
    }
    const key = await unlockCredentialVaultWithPin(vaultMeta, pin);
    const decryptedMap = await decryptDrivePasswordsMap(smbDrives, key);
    if (vaultMeta.keystoreBackgroundSync) {
      const ks = getAndroidKeystoreStatus();
      if (ks.available && ks.supported && !ks.enrolled) {
        sealMasterKeyWithAndroidKeystore(key);
        setAndroidKeystoreStatus(getAndroidKeystoreStatus());
      }
    }
    masterKeyRef.current = key;
    unlockedPasswordsRef.current = decryptedMap;
    setMasterKeyBytes(key);
    setUnlockedDrivePasswords(decryptedMap);
  };

  const enableKeystoreBackgroundSync = (): { hardwareBacked: boolean } => {
    if (!vaultMeta) {
      throw new Error('Set a 6-10 digit Vault PIN first before enabling Android Keystore sync.');
    }
    if (!masterKeyRef.current) {
      throw new Error('Unlock the Credential Vault with your PIN first to seal the key into Android Keystore.');
    }
    const res = sealMasterKeyWithAndroidKeystore(masterKeyRef.current);
    if (!res.success) {
      throw new Error(res.error || 'Could not seal Vault key inside Android Keystore.');
    }
    setVaultMeta({
      ...vaultMeta,
      keystoreBackgroundSync: true,
      updatedAt: Date.now(),
    });
    setAndroidKeystoreStatus(getAndroidKeystoreStatus());
    return { hardwareBacked: Boolean(res.hardwareBacked) };
  };

  const disableKeystoreBackgroundSync = () => {
    clearAndroidKeystoreKey();
    setAndroidKeystoreStatus(getAndroidKeystoreStatus());
    if (vaultMeta) {
      setVaultMeta({
        ...vaultMeta,
        keystoreBackgroundSync: false,
        updatedAt: Date.now(),
      });
    }
  };

  const changeVaultPin = async (currentPin: string, newPin: string) => {
    if (!vaultMeta) {
      throw new Error('Credential Vault has not been configured yet.');
    }
    const updatedMeta = await changeCredentialVaultPin(vaultMeta, currentPin, newPin);
    setVaultMeta(updatedMeta);
  };

  const updateVaultAutoLockMinutes = (minutes: number) => {
    if (!vaultMeta) return;
    setVaultMeta({
      ...vaultMeta,
      autoLockMinutes: minutes,
      updatedAt: Date.now(),
    });
  };

  const readDrivePassword = (driveId: string): string | null => {
    const drive = smbDrives.find(d => d.id === driveId);
    if (!drive || drive.isGuest) return null;
    if (vaultMeta) {
      if (!masterKeyRef.current) return null;
      return unlockedPasswordsRef.current[driveId] ?? unlockedDrivePasswords[driveId] ?? null;
    }
    return drive.password ?? unlockedPasswordsRef.current[driveId] ?? unlockedDrivePasswords[driveId] ?? null;
  };

  const updateSettings = (updates: Partial<SyncSettings>) => {
    setSettings(prev => ({ ...prev, ...updates }));
    if ('includeMessagingMedia' in updates) {
      void refreshNativeDeviceCatalog('all', Boolean(updates.includeMessagingMedia));
    }
  };

  const addSMBDrive = async (driveData: Omit<SMBDriveConfig, 'id'>) => {
    const newId = `smb_${Date.now()}`;
    const rawPassword = driveData.isGuest ? '' : (driveData.password || '');

    if (vaultMeta && !driveData.isGuest && rawPassword.length > 0 && !masterKeyRef.current) {
      throw new Error('Credential Vault is locked. Enter your 6-10 digit PIN to set an SMB password.');
    }

    let newDrive: SMBDriveConfig = {
      ...driveData,
      id: newId,
      hasPassword: Boolean(!driveData.isGuest && rawPassword.length > 0),
    };

    if (vaultMeta && masterKeyRef.current) {
      if (!driveData.isGuest && rawPassword.length > 0) {
        const encryptedPassword = await encryptDrivePassword(rawPassword, masterKeyRef.current, newId);
        const { password: _stripped, ...rest } = newDrive;
        newDrive = {
          ...rest,
          hasPassword: true,
          encryptedPassword,
        };
        unlockedPasswordsRef.current = { ...unlockedPasswordsRef.current, [newId]: rawPassword };
        setUnlockedDrivePasswords(unlockedPasswordsRef.current);
      } else {
        const { password: _stripped, ...rest } = newDrive;
        newDrive = { ...rest, hasPassword: false };
      }
    }

    setSmbDrives(prev => {
      const next = [...prev, newDrive];
      if (!activeDriveId || prev.length === 0) {
        setActiveDriveId(newDrive.id);
      }
      return next;
    });
  };

  const updateSMBDrive = async (id: string, updates: Partial<SMBDriveConfig>) => {
    const touchesCredentials =
      'password' in updates || 'username' in updates || 'isGuest' in updates || 'domain' in updates;

    if (touchesCredentials && vaultMeta && !masterKeyRef.current) {
      throw new Error('Credential Vault is locked. Enter your 6-10 digit PIN to modify SMB credentials.');
    }

    const existing = smbDrives.find(d => d.id === id);
    if (!existing) return;

    let mergedDrive: SMBDriveConfig = { ...existing, ...updates };

    if (touchesCredentials && vaultMeta && masterKeyRef.current) {
      if (mergedDrive.isGuest) {
        const { password: _p, encryptedPassword: _e, ...rest } = mergedDrive;
        mergedDrive = { ...rest, hasPassword: false };
        const copy = { ...unlockedPasswordsRef.current };
        delete copy[id];
        unlockedPasswordsRef.current = copy;
        setUnlockedDrivePasswords(copy);
      } else if (typeof updates.password === 'string') {
        if (updates.password.length > 0) {
          const encryptedPassword = await encryptDrivePassword(
            updates.password,
            masterKeyRef.current,
            id
          );
          const { password: _p, ...rest } = mergedDrive;
          mergedDrive = { ...rest, hasPassword: true, encryptedPassword };
          unlockedPasswordsRef.current = { ...unlockedPasswordsRef.current, [id]: updates.password };
          setUnlockedDrivePasswords(unlockedPasswordsRef.current);
        } else {
          const { password: _p, encryptedPassword: _e, ...rest } = mergedDrive;
          mergedDrive = { ...rest, hasPassword: false };
          const copy = { ...unlockedPasswordsRef.current };
          delete copy[id];
          unlockedPasswordsRef.current = copy;
          setUnlockedDrivePasswords(copy);
        }
      } else {
        const { password: _p, ...rest } = mergedDrive;
        mergedDrive = { ...rest, hasPassword: Boolean(rest.encryptedPassword || rest.hasPassword) };
      }
    } else if (touchesCredentials && !vaultMeta) {
      mergedDrive.hasPassword = Boolean(!mergedDrive.isGuest && mergedDrive.password);
    }

    setSmbDrives(prev => prev.map(d => (d.id === id ? mergedDrive : d)));
  };

  const deleteSMBDrive = (id: string) => {
    setSmbDrives(prev => {
      const filtered = prev.filter(d => d.id !== id);
      if (activeDriveId === id) {
        setActiveDriveId(filtered[0]?.id || '');
      }
      return filtered;
    });
    if (id in unlockedPasswordsRef.current) {
      const copy = { ...unlockedPasswordsRef.current };
      delete copy[id];
      unlockedPasswordsRef.current = copy;
      setUnlockedDrivePasswords(copy);
    }
  };

  const resolveDriveAccessPassword = (
    drive: SMBDriveConfig
  ): { ok: true; password: string | null } | { ok: false; error: string } => {
    if (drive.isGuest) return { ok: true, password: null };
    const needsUnlock =
      Boolean(vaultMeta) &&
      !masterKeyRef.current &&
      Boolean(drive.encryptedPassword || drive.hasPassword);
    if (needsUnlock) {
      return {
        ok: false,
        error:
          'Credential Vault is locked. Enter your 6-10 digit Vault PIN in SMB Network Drives before connecting or syncing.',
      };
    }
    return { ok: true, password: readDrivePassword(drive.id) };
  };

  const testSMBConnection = async (id: string): Promise<{ success: boolean; message: string; latencyMs: number }> => {
    const drive = smbDrives.find(d => d.id === id);
    if (!drive) return { success: false, message: 'Drive not found', latencyMs: 0 };

    if (!drive.host || !drive.share) {
      return { success: false, message: 'Invalid SMB host or share name', latencyMs: 0 };
    }

    const pwCheck = resolveDriveAccessPassword(drive);
    if (!pwCheck.ok) {
      updateSMBDrive(id, { connected: false, lastProbeTime: Date.now() });
      const lockedLog: SyncLogEntry = {
        id: `probe_${Date.now()}`,
        sessionId: `probe_${Date.now()}`,
        timestamp: Date.now(),
        fileId: `drive_${drive.id}`,
        fileName: formatSmbUncPath(drive),
        filePath: formatSmbUncPath(drive),
        fileSize: 0,
        action: 'failed',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: false,
        retries: 0,
        durationMs: 0,
        status: 'error',
        errorMessage: pwCheck.error,
      };
      setAllLogs(prev => [lockedLog, ...prev]);
      return { success: false, message: pwCheck.error, latencyMs: 0 };
    }

    let isSuccess = false;
    let message = '';
    let probeLatency = 0;
    let realTotalBytes: number | undefined;
    let realFreeBytes: number | undefined;

    if (isRealSmbBridgeAvailable()) {
      const nativeRes = await testNativeSmbConnection(drive, pwCheck.password);
      isSuccess = nativeRes.success;
      message = nativeRes.message;
      probeLatency = nativeRes.latencyMs;
      realTotalBytes = nativeRes.totalSpaceBytes;
      realFreeBytes = nativeRes.freeSpaceBytes;
    } else if (isDemoMode) {
      probeLatency = Math.floor(Math.random() * 25) + 12;
      if (drive.host.includes('invalid') || drive.host.includes('offline')) {
        isSuccess = false;
        message = `Demo Simulation: SMB host ${formatSmbUncPath(drive)} is offline or unreachable.`;
      } else {
        isSuccess = true;
        message = `Demo Simulation: Connected to ${formatSmbUncPath(drive)} via ${drive.smbDialect} (${probeLatency}ms).`;
      }
    } else {
      isSuccess = false;
      message = `Web browser preview cannot open raw SMB port ${drive.port || 445} sockets to ${formatSmbUncPath(drive)}. Install the Android APK for real SMB connection testing, or use Demo Mode.`;
    }

    updateSMBDrive(id, {
      connected: isSuccess,
      latencyMs: probeLatency,
      lastProbeTime: Date.now(),
      ...(realTotalBytes ? { totalSpaceBytes: realTotalBytes } : {}),
      ...(realFreeBytes !== undefined ? { freeSpaceBytes: realFreeBytes } : {}),
    });

    const probeLog: SyncLogEntry = {
      id: `probe_${Date.now()}`,
      sessionId: `probe_${Date.now()}`,
      timestamp: Date.now(),
      fileId: `drive_${drive.id}`,
      fileName: formatSmbUncPath(drive),
      filePath: formatSmbUncPath(drive),
      fileSize: 0,
      action: isSuccess ? 'transferred' : 'failed',
      sourceChecksum: 'N/A',
      destinationChecksum: 'N/A',
      checksumVerified: isSuccess,
      retries: 0,
      durationMs: probeLatency,
      status: isSuccess ? 'success' : 'error',
      errorMessage: isSuccess ? undefined : message,
    };
    setAllLogs(prev => [probeLog, ...prev]);

    return {
      success: isSuccess,
      message,
      latencyMs: probeLatency,
    };
  };

  const scanActiveSmbDrive = async (
    overrideDriveId?: string
  ): Promise<{ success: boolean; folderExists: boolean; fileCount: number; error?: string }> => {
    const targetDrive = overrideDriveId
      ? smbDrives.find(d => d.id === overrideDriveId) || null
      : activeDrive;

    if (!targetDrive) {
      return {
        success: false,
        folderExists: false,
        fileCount: 0,
        error: 'Configure and select an SMB drive first.',
      };
    }

    const pwCheck = resolveDriveAccessPassword(targetDrive);
    if (!pwCheck.ok) {
      return { success: false, folderExists: false, fileCount: 0, error: pwCheck.error };
    }

    if (!isRealSmbBridgeAvailable()) {
      if (isDemoMode) {
        return {
          success: true,
          folderExists: true,
          fileCount: remoteFiles.length,
        };
      }
      return {
        success: false,
        folderExists: false,
        fileCount: 0,
        error: 'Scanning real SMB shares requires the Android APK (browsers cannot open SMB port 445).',
      };
    }

    setIsScanningSmb(true);
    try {
      const listRes = await listNativeSmbDirectory(targetDrive, pwCheck.password);
      if (!listRes.success) {
        updateSMBDrive(targetDrive.id, { connected: false, lastProbeTime: Date.now() });
        const errLog: SyncLogEntry = {
          id: `scan_err_${Date.now()}`,
          sessionId: `scan_${Date.now()}`,
          timestamp: Date.now(),
          fileId: `drive_${targetDrive.id}`,
          fileName: `Scan ${formatSmbUncPath(targetDrive)}`,
          filePath: formatSmbUncPath(targetDrive),
          fileSize: 0,
          action: 'failed',
          sourceChecksum: 'N/A',
          destinationChecksum: 'N/A',
          checksumVerified: false,
          retries: 0,
          durationMs: 0,
          status: 'error',
          errorMessage: listRes.error || 'SMB directory scan failed.',
        };
        setAllLogs(prev => [errLog, ...prev]);
        return {
          success: false,
          folderExists: listRes.folderExists,
          fileCount: 0,
          error: listRes.error || 'Failed to scan SMB share.',
        };
      }

      const scopedPrevious = filterRemoteFilesForTarget(
        remoteFilesRef.current,
        targetDrive.id,
        targetDrive.folderPath,
        targetDrive.folderPath
      );
      const reconciled = reconcileRemoteListingWithScan(
        targetDrive,
        listRes.files,
        scopedPrevious,
        localFilesRef.current
      );
      const mergedRemote = mergeRemoteFilesForTarget(
        remoteFilesRef.current,
        reconciled,
        targetDrive.id,
        targetDrive.folderPath,
        targetDrive.folderPath
      );
      remoteFilesRef.current = mergedRemote;
      setRemoteFiles(mergedRemote);
      updateSMBDrive(targetDrive.id, { connected: true, lastProbeTime: Date.now() });
      return {
        success: true,
        folderExists: listRes.folderExists,
        fileCount: reconciled.length,
      };
    } finally {
      setIsScanningSmb(false);
    }
  };

  const addLocalFiles = async (files: File[]): Promise<FileItem[]> => {
    const newItems: FileItem[] = [];
    const addedBlobIds: string[] = [];

    for (const f of files) {
      const buffer = await f.arrayBuffer();
      const checksum = await computeSHA256(buffer);
      const classified = classifyFileEntry(f.name, f.type);

      const fileId = `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await saveLocalBlob(fileId, f);
      addedBlobIds.push(fileId);

      const objectUrl = classified.isMedia ? URL.createObjectURL(f) : undefined;
      const dims = objectUrl ? await extractMediaDimensions(objectUrl, classified.inferredMimeType) : {};

      newItems.push({
        id: fileId,
        name: f.name,
        path: `${classified.folderPrefix}/${f.name}`,
        size: f.size,
        modifiedAt: f.lastModified || Date.now(),
        category: classified.category,
        mimeType: classified.inferredMimeType,
        checksum,
        thumbnailUrl: objectUrl,
        selected: true,
        mediaMetadata: classified.isMedia
          ? {
              width: dims.width,
              height: dims.height,
              durationSeconds: dims.durationSeconds,
              cameraModel: f.name.toLowerCase().includes('screenshot') ? 'Android System Capture' : 'Phone Storage Import',
              takenAt: f.lastModified || Date.now(),
              sourceOrigin: f.name.toLowerCase().includes('screenshot') ? 'phone_screenshots' : 'phone_camera',
              sourceLabel: f.name.toLowerCase().includes('screenshot') ? 'Phone Screenshots' : 'Phone Camera',
            }
          : undefined,
      });
    }

    if (addedBlobIds.length > 0) {
      setAvailableBlobIds(prev => {
        const next = new Set(prev);
        addedBlobIds.forEach(id => next.add(id));
        return next;
      });
    }
    setLocalFiles(prev => [...newItems, ...prev]);
    return newItems;
  };

  const addRemoteMediaFiles = async (
    files: File[],
    sourceLabel: string,
    folderPrefix: string,
    sourceOrigin: 'external_camera' | 'drone_cam' | 'shared_family' = 'external_camera'
  ) => {
    const cleanPrefix = folderPrefix.startsWith('/') ? folderPrefix.replace(/\/+$/, '') : `/${folderPrefix.replace(/\/+$/, '')}`;
    const newItems: FileItem[] = [];
    for (const f of files) {
      const buffer = await f.arrayBuffer();
      const checksum = await computeSHA256(buffer);
      const objectUrl = URL.createObjectURL(f);
      const mimeType = f.type || (/\.(mp4|mov|mkv)$/i.test(f.name) ? 'video/mp4' : 'image/jpeg');
      const dims = await extractMediaDimensions(objectUrl, mimeType);

      newItems.push({
        id: `remote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: f.name,
        path: `${cleanPrefix}/${f.name}`,
        size: f.size,
        modifiedAt: f.lastModified || Date.now(),
        category: 'photos',
        mimeType,
        checksum,
        thumbnailUrl: objectUrl,
        mediaMetadata: {
          width: dims.width,
          height: dims.height,
          durationSeconds: dims.durationSeconds,
          cameraModel: sourceLabel,
          takenAt: f.lastModified || Date.now(),
          sourceOrigin,
          sourceLabel,
        },
      });
    }

    setRemoteFiles(prev => [...newItems, ...prev]);
  };

  const performLocalFileDeletion = async (
    target: FileItem
  ): Promise<{ success: boolean; needsAllFilesAccess?: boolean; error?: string }> => {
    const bridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
    if (target.nativeUri && bridge && typeof bridge.deleteNativeDeviceFile === 'function') {
      const nativeRes = await deleteNativeDeviceFile(target.nativeUri);
      if (!nativeRes.success) {
        return {
          success: false,
          needsAllFilesAccess: nativeRes.needsAllFilesAccess,
          error: nativeRes.error || `Could not remove ${target.name} from Android storage.`,
        };
      }
    }

    await deleteLocalBlob(target.id);
    if (target.thumbnailUrl && target.thumbnailUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(target.thumbnailUrl);
      } catch {}
    }
    setAvailableBlobIds(prev => {
      if (!prev.has(target.id)) return prev;
      const next = new Set(prev);
      next.delete(target.id);
      return next;
    });
    return { success: true };
  };

  const applyLocalStorageFreedBytes = (freedBytes: number) => {
    if (freedBytes <= 0) return;
    if (deviceStorage.source === 'android_native') {
      void refreshDeviceStorage();
      return;
    }
    setDeviceStorage(prev => {
      const nextUsed = Math.max(0, prev.usedBytes - freedBytes);
      const nextFree = Math.min(prev.totalBytes, prev.freeBytes + freedBytes);
      const updated = { ...prev, usedBytes: nextUsed, freeBytes: nextFree };
      try {
        localStorage.setItem('smb_device_storage', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const deleteLocalFile = (id: string) => {
    const target = localFilesRef.current.find(f => f.id === id);
    if (!target) return;
    void (async () => {
      const res = await performLocalFileDeletion(target);
      if (!res.success) return;
      setLocalFiles(prev =>
        prev.map(f => (f.id === id ? { ...f, isDeletedOnLocal: true, selected: false } : f))
      );
      applyLocalStorageFreedBytes(target.size);
    })();
  };

  const verifyChecksumsForCleanup = async (): Promise<{
    verifiedLocalCount: number;
    verifiedRemoteCount: number;
    failedCount: number;
    error?: string;
  }> => {
    const analysis = findVerifiedSyncedLocalFiles(
      localFilesRef.current,
      remoteFilesRef.current,
      smbDrives,
      activeDrive
    );
    const pending = analysis.needsChecksumVerification;
    if (pending.length === 0) {
      return { verifiedLocalCount: 0, verifiedRemoteCount: 0, failedCount: 0 };
    }

    const bridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
    const nativeSmb = isRealSmbBridgeAvailable();
    const updatedLocalHashes = new Map<string, string>();
    const updatedRemoteHashes = new Map<string, string>();
    let verifiedLocalCount = 0;
    let verifiedRemoteCount = 0;
    let failedCount = 0;
    let firstError: string | undefined;

    for (const item of pending) {
      if (item.needsLocalHash) {
        if (item.localFile.nativeUri && bridge && typeof bridge.computeNativeFileSha256 === 'function') {
          const res = await computeNativeFileSha256(item.localFile.nativeUri);
          if (res.success && res.checksum && isHexSha256(res.checksum)) {
            updatedLocalHashes.set(item.localFile.id, res.checksum);
            verifiedLocalCount++;
          } else {
            failedCount++;
            if (!firstError && res.error) firstError = res.error;
          }
        } else {
          const blob = await getLocalBlob(item.localFile.id);
          if (blob) {
            const hash = await computeSHA256(await blob.arrayBuffer());
            if (isHexSha256(hash)) {
              updatedLocalHashes.set(item.localFile.id, hash);
              verifiedLocalCount++;
            }
          }
        }
      }

      if (item.needsRemoteHash && item.remoteFile && nativeSmb) {
        const drive =
          smbDrives.find(d => d.id === item.remoteFile!.smbDriveId) || activeDrive;
        if (drive) {
          const pwCheck = resolveDriveAccessPassword(drive);
          if (pwCheck.ok) {
            const rRes = await computeRemoteSmbFileSha256(
              drive,
              pwCheck.password,
              item.remoteFile.smbFullPath || item.remoteFile.path,
              Boolean(item.remoteFile.smbFullPath)
            );
            if (rRes.success && rRes.checksum && isHexSha256(rRes.checksum)) {
              updatedRemoteHashes.set(item.remoteFile.id, rRes.checksum);
              verifiedRemoteCount++;
            } else {
              failedCount++;
              if (!firstError && rRes.error) firstError = rRes.error;
            }
          } else {
            failedCount++;
            if (!firstError) firstError = pwCheck.error;
          }
        }
      }
    }

    if (updatedLocalHashes.size > 0) {
      const nextLocal = localFilesRef.current.map(lf => {
        const h = updatedLocalHashes.get(lf.id);
        return h ? { ...lf, checksum: h } : lf;
      });
      localFilesRef.current = nextLocal;
      localShaReceiptsRef.current = extractLocalShaReceipts(nextLocal, localShaReceiptsRef.current);
      setLocalFiles(nextLocal);
    }

    if (updatedRemoteHashes.size > 0) {
      const nextRemote = remoteFilesRef.current.map(rf => {
        const h = updatedRemoteHashes.get(rf.id);
        return h ? { ...rf, checksum: h, smbVerifiedAt: Date.now() } : rf;
      });
      remoteFilesRef.current = nextRemote;
      setRemoteFiles(nextRemote);
    }

    return { verifiedLocalCount, verifiedRemoteCount, failedCount, error: firstError };
  };

  const deleteVerifiedSyncedLocalFiles = async (
    fileIds: string[]
  ): Promise<{
    deletedCount: number;
    failedCount: number;
    freedBytes: number;
    needsAllFilesAccess?: boolean;
    errors: string[];
  }> => {
    if (fileIds.length === 0) {
      return { deletedCount: 0, failedCount: 0, freedBytes: 0, errors: [] };
    }

    const analysis = findVerifiedSyncedLocalFiles(
      localFilesRef.current,
      remoteFilesRef.current,
      smbDrives,
      activeDrive
    );
    const verifiedMap = new Map(analysis.verifiedCandidates.map(c => [c.localFile.id, c]));

    const deletedIds = new Set<string>();
    const newLogs: SyncLogEntry[] = [];
    const errors: string[] = [];
    let deletedCount = 0;
    let failedCount = 0;
    let freedBytes = 0;
    let needsAllFilesAccess = false;
    const sessionId = `cleanup_${Date.now()}`;

    for (const id of fileIds) {
      const candidate = verifiedMap.get(id);
      if (!candidate) {
        const lf = localFilesRef.current.find(f => f.id === id);
        const msg = `Skipped "${lf?.name || id}": remote SMB SHA-256 checksum match is not verified.`;
        errors.push(msg);
        failedCount++;
        continue;
      }

      const itemStart = Date.now();
      const delRes = await performLocalFileDeletion(candidate.localFile);
      if (!delRes.success) {
        if (delRes.needsAllFilesAccess) needsAllFilesAccess = true;
        const errMsg = delRes.error || `Failed deleting local copy of ${candidate.localFile.name}`;
        errors.push(errMsg);
        failedCount++;
        newLogs.unshift({
          id: `log_del_local_err_${Date.now()}_${id}`,
          sessionId,
          timestamp: Date.now(),
          fileId: candidate.localFile.id,
          fileName: candidate.localFile.name,
          filePath: candidate.localFile.path,
          fileSize: candidate.localFile.size,
          action: 'failed',
          sourceChecksum: candidate.localFile.checksum,
          destinationChecksum: candidate.remoteFile.checksum,
          checksumVerified: false,
          retries: 0,
          durationMs: Math.max(1, Date.now() - itemStart),
          status: 'error',
          errorMessage: errMsg,
        });
        continue;
      }

      deletedIds.add(candidate.localFile.id);
      deletedCount++;
      freedBytes += candidate.localFile.size;
      newLogs.unshift({
        id: `log_del_local_${Date.now()}_${id}`,
        sessionId,
        timestamp: Date.now(),
        fileId: candidate.localFile.id,
        fileName: candidate.localFile.name,
        filePath: candidate.localFile.path,
        fileSize: candidate.localFile.size,
        action: 'deleted_local',
        sourceChecksum: candidate.localFile.checksum,
        destinationChecksum: candidate.remoteFile.checksum,
        checksumVerified: true,
        retries: 0,
        durationMs: Math.max(1, Date.now() - itemStart),
        status: 'warning',
      });
    }

    if (deletedIds.size > 0) {
      const nextLocal = localFilesRef.current.map(lf =>
        deletedIds.has(lf.id) ? { ...lf, isDeletedOnLocal: true, selected: false } : lf
      );
      localFilesRef.current = nextLocal;
      setLocalFiles(nextLocal);
      applyLocalStorageFreedBytes(freedBytes);
    }

    if (newLogs.length > 0) {
      setAllLogs(prev => [...newLogs, ...prev]);
    }

    return {
      deletedCount,
      failedCount,
      freedBytes,
      needsAllFilesAccess,
      errors,
    };
  };

  const deleteRemoteFile = async (id: string): Promise<{ success: boolean; error?: string }> => {
    const target = remoteFiles.find(rf => rf.id === id);
    if (!target) return { success: false, error: 'Remote file record not found.' };

    if (isRealSmbBridgeAvailable()) {
      const targetDrive = smbDrives.find(d => d.id === target.smbDriveId) || activeDrive;
      if (!targetDrive) {
        return { success: false, error: 'No SMB drive configured to delete remote file.' };
      }
      const pwCheck = resolveDriveAccessPassword(targetDrive);
      if (!pwCheck.ok) {
        return { success: false, error: pwCheck.error };
      }
      const res = await deleteNativeSmbFile(
        targetDrive,
        pwCheck.password,
        target.smbFullPath || target.path,
        Boolean(target.smbFullPath)
      );
      if (!res.success) {
        const errLog: SyncLogEntry = {
          id: `log_del_smb_err_${Date.now()}`,
          sessionId: `vault_${Date.now()}`,
          timestamp: Date.now(),
          fileId: target.id,
          fileName: target.name,
          filePath: formatSmbUncPath(targetDrive, target.path),
          fileSize: target.size,
          action: 'failed',
          sourceChecksum: target.checksum,
          destinationChecksum: 'N/A',
          checksumVerified: false,
          retries: 0,
          durationMs: 0,
          status: 'error',
          errorMessage: res.error || 'SMB remote file deletion failed.',
        };
        setAllLogs(prev => [errLog, ...prev]);
        return { success: false, error: res.error || 'Could not delete file on SMB share.' };
      }
    }

    setRemoteFiles(prev => prev.filter(rf => rf.id !== id));
    const logEntry: SyncLogEntry = {
      id: `log_del_smb_${Date.now()}`,
      sessionId: `vault_${Date.now()}`,
      timestamp: Date.now(),
      fileId: target.id,
      fileName: target.name,
      filePath: target.path,
      fileSize: target.size,
      action: 'deleted_remote',
      sourceChecksum: target.checksum,
      destinationChecksum: 'REMOVED',
      checksumVerified: true,
      retries: 0,
      durationMs: 45,
      status: 'warning',
    };
    setAllLogs(prev => [logEntry, ...prev]);
    return { success: true };
  };

  const pullSmbMediaToPhone = async (remoteId: string): Promise<{ success: boolean; error?: string }> => {
    const rf = remoteFiles.find(item => item.id === remoteId);
    if (!rf) return { success: false, error: 'Remote SMB file record not found.' };

    const alreadyLocal = localFiles.find(lf => !lf.isDeletedOnLocal && (lf.path === rf.path || (lf.size === rf.size && lf.checksum === rf.checksum)));
    if (alreadyLocal) return { success: true };

    if (isRealSmbBridgeAvailable()) {
      const targetDrive = smbDrives.find(d => d.id === rf.smbDriveId) || activeDrive;
      if (!targetDrive) {
        return { success: false, error: 'No SMB drive configured to download from.' };
      }
      const pwCheck = resolveDriveAccessPassword(targetDrive);
      if (!pwCheck.ok) {
        return { success: false, error: pwCheck.error };
      }
      const dl = await downloadNativeSmbFile(
        targetDrive,
        pwCheck.password,
        rf.smbFullPath || rf.path,
        Boolean(rf.smbFullPath)
      );
      if (!dl.success || !dl.base64) {
        return { success: false, error: dl.error || 'Failed to read file bytes from SMB share.' };
      }
      const blob = base64ToBlob(dl.base64, rf.mimeType);
      const localId = `local_pull_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      await saveLocalBlob(localId, blob);
      setAvailableBlobIds(prev => {
        const next = new Set(prev);
        next.add(localId);
        return next;
      });
      const objectUrl = URL.createObjectURL(blob);
      const localCopy: FileItem = {
        ...rf,
        id: localId,
        checksum: dl.checksum || rf.checksum,
        thumbnailUrl: objectUrl,
        selected: false,
      };
      setLocalFiles(prev => [localCopy, ...prev]);

      const logEntry: SyncLogEntry = {
        id: `log_pull_${Date.now()}`,
        sessionId: `vault_${Date.now()}`,
        timestamp: Date.now(),
        fileId: rf.id,
        fileName: rf.name,
        filePath: formatSmbUncPath(targetDrive, rf.path),
        fileSize: dl.size || rf.size,
        action: 'transferred',
        sourceChecksum: rf.checksum,
        destinationChecksum: dl.checksum || rf.checksum,
        checksumVerified: true,
        retries: 0,
        durationMs: 140,
        status: 'success',
      };
      setAllLogs(prev => [logEntry, ...prev]);
      return { success: true };
    }

    if (!isDemoMode) {
      return {
        success: false,
        error: 'Downloading real files from SMB requires the Android APK (browsers cannot open SMB port 445).',
      };
    }

    const localCopy: FileItem = {
      ...rf,
      id: `local_pull_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      selected: false,
    };
    setLocalFiles(prev => [localCopy, ...prev]);

    const logEntry: SyncLogEntry = {
      id: `log_pull_${Date.now()}`,
      sessionId: `vault_${Date.now()}`,
      timestamp: Date.now(),
      fileId: rf.id,
      fileName: rf.name,
      filePath: rf.path,
      fileSize: rf.size,
      action: 'transferred',
      sourceChecksum: rf.checksum,
      destinationChecksum: rf.checksum,
      checksumVerified: true,
      retries: 0,
      durationMs: 140,
      status: 'success',
    };
    setAllLogs(prev => [logEntry, ...prev]);
    return { success: true };
  };

  const syncSpecificMediaItems = async (localIds: string[]): Promise<{ success: boolean; error?: string }> => {
    if (!activeDrive) {
      return { success: false, error: 'Configure and connect a Windows SMB drive first before backing up photos.' };
    }
    if (localIds.length === 0) {
      return { success: false, error: 'No pending photos or videos selected.' };
    }

    const pwCheck = resolveDriveAccessPassword(activeDrive);
    if (!pwCheck.ok) {
      return { success: false, error: pwCheck.error };
    }

    const nativeSmb = isRealSmbBridgeAvailable();
    if (!nativeSmb && !isDemoMode) {
      return {
        success: false,
        error: `Real SMB transfers require the Android APK because web browsers block direct TCP connections to port ${activeDrive.port || 445}. Install the v2.5 Android APK or enable Demo Mode.`,
      };
    }

    const targets = localFilesRef.current.filter(f => localIds.includes(f.id) && !f.isDeletedOnLocal);
    if (targets.length === 0) {
      return { success: false, error: 'Selected media items could not be found.' };
    }

    const now = Date.now();
    const sessionId = `media_backup_${now}`;
    const tsPolicy = resolveTailscalePolicy(settings);
    const tsCheck = await ensureTailscaleBeforeSync(tsPolicy, activeDrive, sessionId);
    if (!tsCheck.ok) {
      return { success: false, error: tsCheck.error || 'Failed to connect Tailscale VPN.' };
    }
    const tsOutcome: TailscaleConnectionOutcome = {
      connectedByApp: tsCheck.connectedByApp,
      alreadyActive: tsCheck.alreadyActive,
    };

    try {
    const updatedRemote = [...remoteFiles];
    const verifiedLocalChecksums = new Map<string, string>();
    const newLogs: SyncLogEntry[] = [];
    let verifiedCount = 0;
    let failedCount = 0;
    let transferredBytes = 0;
    let firstError = '';
    let checkpointUploads = 0;
    let checkpointBytes = 0;
    let lastCheckpointAt = Date.now();

    const flushMediaCheckpoint = () => {
      if (verifiedLocalChecksums.size > 0) {
        const nextLocal = localFilesRef.current.map(item => {
          const updatedHash = verifiedLocalChecksums.get(item.id);
          return updatedHash && item.checksum !== updatedHash
            ? { ...item, checksum: updatedHash }
            : item;
        });
        localFilesRef.current = nextLocal;
        localShaReceiptsRef.current = extractLocalShaReceipts(
          nextLocal,
          localShaReceiptsRef.current
        );
        setLocalFiles(nextLocal);
      }
      remoteFilesRef.current = updatedRemote;
      setRemoteFiles([...updatedRemote]);
      void saveCatalogToIndexedDb({
        localFiles: localFilesRef.current,
        remoteFiles: remoteFilesRef.current,
        localShaReceipts: localShaReceiptsRef.current,
        updatedAt: Date.now(),
      });
      checkpointUploads = 0;
      checkpointBytes = 0;
      lastCheckpointAt = Date.now();
    };

    for (const lf of targets) {
      const targetUnc = formatSmbUncPath(activeDrive, lf.path);
      const shareRelPath = buildShareRelativePath(activeDrive.folderPath, lf.path);
      const itemStart = Date.now();

      if (nativeSmb) {
        const blob = await getLocalBlob(lf.id);
        if (!blob && !lf.nativeUri) {
          failedCount++;
          const missingMsg = `Binary bytes for "${lf.name}" are not cached locally (imported prior to v2.5). Re-select via "Add Phone Photos" to upload to SMB.`;
          if (!firstError) firstError = missingMsg;
          newLogs.unshift({
            id: `log_media_err_${now}_${lf.id}`,
            sessionId,
            timestamp: Date.now(),
            fileId: lf.id,
            fileName: lf.name,
            filePath: targetUnc,
            fileSize: lf.size,
            action: 'failed',
            sourceChecksum: lf.checksum,
            destinationChecksum: 'MISSING_LOCAL_BLOB',
            checksumVerified: false,
            retries: 0,
            durationMs: Date.now() - itemStart,
            status: 'error',
            errorMessage: missingMsg,
          });
          continue;
        }

        const uploadRes = blob
          ? await uploadBlobToNativeSmb(
              activeDrive,
              pwCheck.password,
              lf.path,
              blob,
              lf.checksum
            )
          : await uploadNativeFileToSmb(
              activeDrive,
              pwCheck.password,
              lf.path,
              lf.nativeUri!,
              isHexSha256(lf.checksum) ? lf.checksum : ''
            );

        const resolvedSourceHash: string =
          (uploadRes as { sourceChecksum?: string }).sourceChecksum || lf.checksum;

        if (uploadRes.success && uploadRes.verified) {
          verifiedCount++;
          transferredBytes += lf.size;
          const destHash = uploadRes.remoteChecksum || resolvedSourceHash;
          if (isHexSha256(resolvedSourceHash)) {
            verifiedLocalChecksums.set(lf.id, resolvedSourceHash);
          }
          const uploadedSharePath = uploadRes.smbPath || shareRelPath;
          const existingIdx = updatedRemote.findIndex(r =>
            r.smbFullPath
              ? (r.smbDriveId || activeDrive.id) === activeDrive.id &&
                normalizeSmbSubfolder(r.smbFullPath).toLowerCase() ===
                  normalizeSmbSubfolder(uploadedSharePath).toLowerCase()
              : isRemoteFileInTargetSubfolder(
                  r,
                  activeDrive.id,
                  activeDrive.folderPath,
                  activeDrive.folderPath
                ) && r.path === lf.path
          );
          const uploadedCopy: FileItem = {
            ...lf,
            id: existingIdx >= 0 ? updatedRemote[existingIdx].id : `rf_${now}_${Math.random().toString(36).slice(2, 5)}`,
            checksum: destHash,
            modifiedAt: Date.now(),
            smbVerifiedAt: Date.now(),
            smbDriveId: activeDrive.id,
            smbFullPath: uploadedSharePath,
          };
          if (existingIdx >= 0) {
            updatedRemote[existingIdx] = uploadedCopy;
          } else {
            updatedRemote.unshift(uploadedCopy);
          }

          newLogs.unshift({
            id: `log_media_${now}_${lf.id}`,
            sessionId,
            timestamp: Date.now(),
            fileId: lf.id,
            fileName: lf.name,
            filePath: targetUnc,
            fileSize: lf.size,
            action: 'transferred',
            sourceChecksum: resolvedSourceHash,
            destinationChecksum: destHash,
            checksumVerified: true,
            retries: 0,
            durationMs: Math.max(1, Date.now() - itemStart),
            status: 'success',
            jobName: 'Media Vault Backup',
            folderGroup: classifyFolderGroup(lf.path, lf.category).label,
            reason: 'Uploaded via Media Vault quick backup.',
          });

          checkpointUploads++;
          checkpointBytes += lf.size;
          if (
            checkpointUploads >= 5 ||
            checkpointBytes >= 25 * 1024 * 1024 ||
            Date.now() - lastCheckpointAt >= 8000
          ) {
            flushMediaCheckpoint();
          }
        } else {
          failedCount++;
          const errMsg = uploadRes.error || `SMB transfer or SHA-256 verification failed for ${targetUnc}.`;
          if (!firstError) firstError = errMsg;
          newLogs.unshift({
            id: `log_media_err_${now}_${lf.id}`,
            sessionId,
            timestamp: Date.now(),
            fileId: lf.id,
            fileName: lf.name,
            filePath: targetUnc,
            fileSize: lf.size,
            action: 'failed',
            sourceChecksum: resolvedSourceHash,
            destinationChecksum: uploadRes.remoteChecksum || 'UNAVAILABLE',
            checksumVerified: false,
            retries: 0,
            durationMs: Math.max(1, Date.now() - itemStart),
            status: 'error',
            errorMessage: errMsg,
            jobName: 'Media Vault Backup',
            folderGroup: classifyFolderGroup(lf.path, lf.category).label,
          });
        }
      } else {
        // Demo Simulation Mode only
        verifiedCount++;
        transferredBytes += lf.size;
        const existingIdx = updatedRemote.findIndex(r =>
          r.smbFullPath
            ? (r.smbDriveId || activeDrive.id) === activeDrive.id &&
              normalizeSmbSubfolder(r.smbFullPath).toLowerCase() ===
                normalizeSmbSubfolder(shareRelPath).toLowerCase()
            : isRemoteFileInTargetSubfolder(
                r,
                activeDrive.id,
                activeDrive.folderPath,
                activeDrive.folderPath
              ) && r.path === lf.path
        );
        const uploadedCopy: FileItem = {
          ...lf,
          id: existingIdx >= 0 ? updatedRemote[existingIdx].id : `rf_${now}_${Math.random().toString(36).slice(2, 5)}`,
          modifiedAt: now,
          smbVerifiedAt: now,
          smbDriveId: activeDrive.id,
          smbFullPath: shareRelPath,
        };
        if (existingIdx >= 0) {
          updatedRemote[existingIdx] = uploadedCopy;
        } else {
          updatedRemote.unshift(uploadedCopy);
        }

        newLogs.unshift({
          id: `log_media_${now}_${lf.id}`,
          sessionId,
          timestamp: Date.now(),
          fileId: lf.id,
          fileName: lf.name,
          filePath: lf.path,
          fileSize: lf.size,
          action: 'transferred',
          sourceChecksum: lf.checksum,
          destinationChecksum: lf.checksum,
          checksumVerified: true,
          retries: 0,
          durationMs: 185,
          status: 'success',
          jobName: 'Media Vault Backup',
          folderGroup: classifyFolderGroup(lf.path, lf.category).label,
        });
      }
    }

    if (verifiedLocalChecksums.size > 0) {
      const nextLocal = localFilesRef.current.map(lf => {
        const updatedHash = verifiedLocalChecksums.get(lf.id);
        return updatedHash ? { ...lf, checksum: updatedHash } : lf;
      });
      localFilesRef.current = nextLocal;
      localShaReceiptsRef.current = extractLocalShaReceipts(nextLocal, localShaReceiptsRef.current);
      setLocalFiles(nextLocal);
    }
    remoteFilesRef.current = updatedRemote;
    setRemoteFiles(updatedRemote);
    setAllLogs(prev => [...newLogs, ...prev].slice(0, 3000));

    if (nativeSmb && verifiedCount > 0) {
      updateSMBDrive(activeDrive.id, { connected: true, lastProbeTime: Date.now() });
    } else if (nativeSmb && failedCount > 0 && verifiedCount === 0) {
      updateSMBDrive(activeDrive.id, { connected: false, lastProbeTime: Date.now() });
    }

    const totalBytes = targets.reduce((sum, f) => sum + f.size, 0);
    const failedBytesMedia = totalBytes - transferredBytes;
    const completedSession: SyncSession = {
      id: sessionId,
      startTime: now,
      endTime: Date.now(),
      jobName: 'Media Vault Quick Upload',
      targetSubfolder: activeDrive.folderPath || '/',
      targetUnc: formatSmbUncPath(activeDrive),
      mode: 'selective',
      category: 'photos',
      status: failedCount > 0 && verifiedCount === 0 ? 'failed' : 'completed',
      totalFiles: targets.length,
      transferredFiles: verifiedCount,
      verifiedFiles: verifiedCount,
      skippedFiles: 0,
      skippedBytes: 0,
      failedFiles: failedCount,
      failedBytes: Math.max(0, failedBytesMedia),
      deletedFiles: 0,
      totalBytes,
      transferredBytes,
      speedBytesPerSec: 18 * 1024 * 1024,
      logs: [],
      smbHost: activeDrive.host,
      smbShare: activeDrive.share,
      intermittentErrorCount: 0,
      currentFileChecksumStatus: 'idle',
      errorSummary: firstError || undefined,
    };
    setSessionHistory(prev => [completedSession, ...prev].slice(0, 100));

    if (failedCount > 0) {
      return {
        success: false,
        error:
          verifiedCount > 0
            ? `${verifiedCount} uploaded, ${failedCount} failed: ${firstError}`
            : firstError || 'SMB backup failed.',
      };
    }

    return { success: true };
    } finally {
      await cleanupTailscaleAfterSync(tsPolicy, tsOutcome, activeDrive, sessionId);
    }
  };

  const updateTailscaleStatusIfChanged = (next: TailscaleNativeStatus) => {
    setTailscaleStatus((prev) => {
      if (
        prev.isNative === next.isNative &&
        prev.installed === next.installed &&
        prev.tunnelActive === next.tunnelActive &&
        prev.vpnActive === next.vpnActive &&
        prev.tailscaleCgnatActive === next.tailscaleCgnatActive &&
        prev.tailscaleIp === next.tailscaleIp
      ) {
        return prev;
      }
      return next;
    });
  };

  const refreshTailscaleStatus = (): TailscaleNativeStatus => {
    const native = getNativeTailscaleStatus();
    if (!native.isNative && isDemoMode) {
      const demoStatus: TailscaleNativeStatus = {
        isNative: false,
        installed: true,
        tunnelActive: simulatedTailscaleRef.current,
        tailscaleIp: simulatedTailscaleRef.current ? '100.64.0.10' : undefined,
      };
      updateTailscaleStatusIfChanged(demoStatus);
      return demoStatus;
    }
    updateTailscaleStatusIfChanged(native);
    return native;
  };

  const connectTailscaleNow = async (
    probeHost?: string,
    probePort = 445
  ): Promise<TailscaleConnectResult> => {
    const native = getNativeTailscaleStatus();
    if (native.isNative) {
      const res = await connectNativeTailscale(probeHost || '', probePort, 15000);
      refreshTailscaleStatus();
      return res;
    }
    if (isDemoMode) {
      const alreadyActive = simulatedTailscaleRef.current;
      if (!alreadyActive) {
        await new Promise(r => setTimeout(r, 350));
        simulatedTailscaleRef.current = true;
      }
      refreshTailscaleStatus();
      return {
        success: true,
        isNative: false,
        installed: true,
        alreadyActive,
        startedIntent: !alreadyActive,
        tunnelActive: true,
        hostReachable: true,
        tailscaleIp: '100.64.0.10',
        waitedMs: alreadyActive ? 0 : 350,
      };
    }
    return {
      success: false,
      isNative: false,
      installed: false,
      alreadyActive: false,
      startedIntent: false,
      tunnelActive: false,
      error: 'Tailscale control works in the installed Android APK (or Demo Mode).',
    };
  };

  const disconnectTailscaleNow = async (): Promise<{ success: boolean; error?: string }> => {
    const native = getNativeTailscaleStatus();
    if (native.isNative) {
      const res = await disconnectNativeTailscale();
      refreshTailscaleStatus();
      return { success: res.success, error: res.error };
    }
    if (isDemoMode) {
      await new Promise(r => setTimeout(r, 200));
      simulatedTailscaleRef.current = false;
      refreshTailscaleStatus();
      return { success: true };
    }
    return {
      success: false,
      error: 'Tailscale control works in the installed Android APK (or Demo Mode).',
    };
  };

  const refreshNotificationStatus = (): NativeNotificationStatus => {
    const next = getNativeNotificationStatus();
    setNotificationStatus((prev) => {
      if (
        prev.isNative === next.isNative &&
        prev.sdkInt === next.sdkInt &&
        prev.permissionRequired === next.permissionRequired &&
        prev.permissionGranted === next.permissionGranted &&
        prev.systemNotificationsEnabled === next.systemNotificationsEnabled
      ) {
        return prev;
      }
      return next;
    });
    return next;
  };

  const requestNotificationPermissionNow = async (): Promise<NativeNotificationStatus> => {
    const status = await requestNativeNotificationPermission();
    refreshNotificationStatus();
    return status;
  };

  const openNotificationSettingsNow = (): boolean => {
    return openNativeNotificationSettings();
  };

  const getLastAppliedBgTs = (): number => {
    try {
      return Number(localStorage.getItem('smb_last_applied_bg_ts')) || 0;
    } catch {
      return 0;
    }
  };

  const saveLastAppliedBgTs = (ts: number) => {
    try {
      localStorage.setItem('smb_last_applied_bg_ts', String(ts));
    } catch {}
  };

  const refreshBackgroundSchedulerStatus = (): NativeBackgroundSchedulerStatus => {
    const next = getNativeBackgroundSchedulerStatus();
    setBackgroundSchedulerStatus((prev) => {
      if (
        prev.isNative === next.isNative &&
        prev.alarmScheduled === next.alarmScheduled &&
        prev.nextAlarmAt === next.nextAlarmAt &&
        prev.nextJobName === next.nextJobName &&
        prev.usingExactAlarm === next.usingExactAlarm &&
        prev.canScheduleExactAlarms === next.canScheduleExactAlarms &&
        prev.ignoringBatteryOptimizations === next.ignoringBatteryOptimizations &&
        prev.jobSchedulerActive === next.jobSchedulerActive &&
        prev.lastNativeRunAt === next.lastNativeRunAt &&
        prev.lastNativeRunStatus === next.lastNativeRunStatus &&
        prev.lastNativeRunSummary === next.lastNativeRunSummary
      ) {
        return prev;
      }
      return next;
    });
    return next;
  };

  const rescheduleBackgroundSyncNow = (): NativeBackgroundSchedulerStatus => {
    syncPersistentStorageNow();
    const next = rescheduleNativeBackgroundSync();
    setBackgroundSchedulerStatus(next);
    return next;
  };

  const openBatteryOptimizationSettingsNow = (): boolean => {
    const opened = openNativeBatteryOptimizationSettings();
    setTimeout(() => refreshBackgroundSchedulerStatus(), 1500);
    return opened;
  };

  const openExactAlarmSettingsNow = (): boolean => {
    const opened = openNativeExactAlarmSettings();
    setTimeout(() => refreshBackgroundSchedulerStatus(), 1500);
    return opened;
  };

  const reconcileNativeBackgroundRuns = (
    preloadedSnapshot?: PersistentAppSnapshot | null
  ): boolean => {
    const nativeSnapshot =
      preloadedSnapshot !== undefined ? preloadedSnapshot : loadNativePersistentSnapshot();
    if (!nativeSnapshot) return false;

    const lastAppliedTs = getLastAppliedBgTs();
    const res = reconcileBackgroundRunSnapshot(
      {
        jobs: jobsRef.current,
        allLogs: allLogsRef.current,
        sessionHistory: sessionHistoryRef.current,
        localShaReceipts: localShaReceiptsRef.current,
      },
      nativeSnapshot,
      lastAppliedTs
    );
    if (!res.hasNewBackgroundData) {
      return false;
    }

    jobsRef.current = res.mergedJobs;
    allLogsRef.current = res.mergedLogs;
    sessionHistoryRef.current = res.mergedSessions;
    localShaReceiptsRef.current = res.mergedShaReceipts;
    setJobs(res.mergedJobs);
    setAllLogs(res.mergedLogs);
    setSessionHistory(res.mergedSessions);

    const hydratedLocal = applySha256ReceiptsToLocalFiles(
      localFilesRef.current,
      res.mergedShaReceipts
    );
    if (hydratedLocal.hydratedCount > 0) {
      localFilesRef.current = hydratedLocal.files;
      setLocalFiles(hydratedLocal.files);
    }

    saveLastAppliedBgTs(res.bgMarkerTs);
    return true;
  };

  const sendTestNotification = async (): Promise<{
    success: boolean;
    method: 'android' | 'web' | 'none';
    error?: string;
  }> => {
    const payload = buildSyncNotificationPayload({
      jobName: 'Test Backup Job',
      isScheduledJob: true,
      resultStatus: 'completed',
      targetSubfolder: activeDrive?.folderPath || '/PhoneSync',
      outcome: {
        status: 'completed',
        totalPlanned: 3,
        uploadedCount: 3,
        uploadedBytes: 12.4 * 1024 * 1024,
        skippedCount: 18,
        skippedBytes: 64 * 1024 * 1024,
        deletedCount: 0,
        failedCount: 0,
        conflictKeptRemoteCount: 0,
        targetUnc: activeDrive ? formatSmbUncPath(activeDrive) : '\\\\NAS\\Share',
        targetSubfolder: activeDrive?.folderPath || '/PhoneSync',
      },
    });
    const res = await postNativeSyncNotification(payload);
    refreshNotificationStatus();
    return res;
  };

  const notifySyncRunOutcome = async (
    input: SyncNotificationInput,
    throttleKey?: string
  ): Promise<void> => {
    const activeSettings = settingsRef.current;
    const payload = buildSyncNotificationPayload(input);
    if (
      !shouldSendSyncNotification(activeSettings, {
        condition: payload.condition,
        isScheduledJob: input.isScheduledJob,
      })
    ) {
      return;
    }
    if (throttleKey && payload.condition === 'skipped_or_paused') {
      const now = Date.now();
      const lastSent = lastSkipNotificationRef.current[throttleKey] || 0;
      if (now - lastSent < 30 * 60_000) {
        return;
      }
      lastSkipNotificationRef.current[throttleKey] = now;
    } else if (throttleKey) {
      delete lastSkipNotificationRef.current[`${throttleKey}:wifi`];
      delete lastSkipNotificationRef.current[`${throttleKey}:charging`];
    }
    try {
      await postNativeSyncNotification(payload);
    } catch {
      // Notifications should never crash sync execution
    }
  };

  const refreshPhoneBackupPermissionStatus = (): PhoneBackupPermissionStatus => {
    const next = getPhoneBackupPermissionStatusNative();
    setPhoneBackupPermissionStatus(next);
    return next;
  };

  const requestPhoneBackupPermissionsNow = (): boolean => {
    const ok = requestPhoneBackupPermissionsNative();
    setTimeout(() => refreshPhoneBackupPermissionStatus(), 650);
    setTimeout(() => refreshPhoneBackupPermissionStatus(), 2000);
    return ok;
  };

  const openWriteSystemSettingsNow = (): boolean => {
    const ok = openWriteSystemSettingsNative();
    setTimeout(() => refreshPhoneBackupPermissionStatus(), 1500);
    return ok;
  };

  const cancelRestore = () => {
    restoreCancelRef.current = true;
  };

  const scanDriveForRestore = async (
    driveId?: string
  ): Promise<{ success: boolean; entries: NativeSmbRemoteEntry[]; error?: string }> => {
    const targetDrive = (driveId ? smbDrives.find(d => d.id === driveId) : null) || activeDrive;
    if (!targetDrive) {
      return { success: false, entries: [], error: 'No SMB drive configured. Add an SMB drive first.' };
    }
    if (!isRealSmbBridgeAvailable()) {
      const demoEntries: NativeSmbRemoteEntry[] = remoteFilesRef.current
        .filter(rf => !rf.smbDriveId || rf.smbDriveId === targetDrive.id)
        .map(rf => ({
          name: rf.name,
          path: (rf.smbFullPath || buildShareRelativePath(targetDrive.folderPath, rf.path)).replace(/^\/+/, ''),
          smbPath: (rf.smbFullPath || buildShareRelativePath(targetDrive.folderPath, rf.path)).replace(/\//g, '\\'),
          size: rf.size,
          modifiedAt: rf.modifiedAt,
          isDirectory: false,
        }));
      return { success: true, entries: demoEntries };
    }
    const pwCheck = resolveDriveAccessPassword(targetDrive);
    if (!pwCheck.ok) {
      return { success: false, entries: [], error: pwCheck.error };
    }
    const res = await listNativeSmbDirectory(targetDrive, pwCheck.password, targetDrive.folderPath, 8);
    if (!res.success) {
      return { success: false, entries: [], error: res.error || 'Failed to list files from SMB drive.' };
    }
    return { success: true, entries: res.files };
  };

  const inspectRemoteSnapshot = async (
    driveId: string,
    snapshotSharePath: string
  ): Promise<{ success: boolean; summary?: PhoneSystemSnapshotSummary; error?: string }> => {
    const targetDrive = smbDrives.find(d => d.id === driveId) || activeDrive;
    if (!targetDrive) {
      return { success: false, error: 'Target SMB drive not found.' };
    }
    if (!isRealSmbBridgeAvailable()) {
      return {
        success: false,
        error: 'Reading real Phone_System_Snapshot.json files from SMB requires the installed Android APK.',
      };
    }
    const pwCheck = resolveDriveAccessPassword(targetDrive);
    if (!pwCheck.ok) {
      return { success: false, error: pwCheck.error };
    }
    const readRes = await readRemoteTextFileNative(targetDrive, pwCheck.password, snapshotSharePath);
    if (!readRes.success || !readRes.text) {
      return { success: false, error: readRes.error || 'Could not read Phone_System_Snapshot.json.' };
    }
    const summary = parsePhoneSystemSnapshotText(readRes.text);
    if (!summary) {
      return { success: false, error: 'Snapshot file is not valid Phone_System_Snapshot JSON.' };
    }
    return { success: true, summary };
  };

  const restoreFilesFromSmb = async (params: {
    driveId: string;
    items: RestoreCandidateItem[];
    conflictPolicy: RestoreConflictPolicy;
    targetMode: RestoreTargetMode;
  }): Promise<RestoreOutcomeSummary> => {
    const targetDrive = smbDrives.find(d => d.id === params.driveId) || activeDrive;
    if (!targetDrive) {
      return {
        status: 'failed',
        restoredCount: 0,
        skippedCount: 0,
        failedCount: params.items.length,
        restoredBytes: 0,
        errors: ['No SMB drive selected for restore.'],
      };
    }
    if (!isRealSmbBridgeAvailable()) {
      return {
        status: 'failed',
        restoredCount: 0,
        skippedCount: 0,
        failedCount: params.items.length,
        restoredBytes: 0,
        errors: ['Restoring real files directly to phone storage requires the installed Android APK.'],
      };
    }
    const pwCheck = resolveDriveAccessPassword(targetDrive);
    if (!pwCheck.ok) {
      return {
        status: 'failed',
        restoredCount: 0,
        skippedCount: 0,
        failedCount: params.items.length,
        restoredBytes: 0,
        errors: [pwCheck.error],
      };
    }

    restoreCancelRef.current = false;
    const totalBytes = params.items.reduce((sum, item) => sum + item.size, 0);
    setRestoreProgress({
      status: 'running',
      totalFiles: params.items.length,
      processedFiles: 0,
      restoredFiles: 0,
      skippedFiles: 0,
      failedFiles: 0,
      totalBytes,
      restoredBytes: 0,
      currentFile: params.items[0]?.name,
    });

    let restoredCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let restoredBytes = 0;
    let needsAllFilesAccess = false;
    const errors: string[] = [];
    const newLogs: SyncLogEntry[] = [];
    const restoreSessionId = `restore_${Date.now()}`;

    for (let i = 0; i < params.items.length; i++) {
      if (restoreCancelRef.current) break;
      const item = params.items[i];
      setRestoreProgress(prev => ({
        ...prev,
        processedFiles: i,
        currentFile: `${item.name} -> /${item.targetPhoneRelPath}`,
      }));

      const res = await restoreSmbFileToPhoneNative(
        targetDrive,
        pwCheck.password,
        item.shareRelPath,
        item.targetPhoneRelPath,
        params.conflictPolicy
      );

      if (res.success) {
        if (res.action === 'skipped') {
          skippedCount++;
        } else {
          restoredCount++;
          restoredBytes += res.size || item.size;
        }
        newLogs.unshift({
          id: `log_restore_${Date.now()}_${i}`,
          sessionId: restoreSessionId,
          timestamp: Date.now(),
          fileId: item.id,
          fileName: item.name,
          filePath: `/${item.targetPhoneRelPath}`,
          fileSize: res.size || item.size,
          action: res.action === 'skipped' ? 'skipped' : 'transferred',
          sourceChecksum: res.checksum || 'SMB_STREAM',
          destinationChecksum: res.checksum || 'SMB_STREAM',
          checksumVerified: Boolean(res.verified),
          retries: 0,
          durationMs: 120,
          status: 'success',
          reason:
            res.action === 'skipped'
              ? 'Restore skipped: matching file already exists on phone.'
              : `Restored from SMB to ${res.localPath || '/' + item.targetPhoneRelPath}`,
          jobName: 'Restore from SMB',
        });
      } else {
        failedCount++;
        if (res.needsAllFilesAccess) needsAllFilesAccess = true;
        const msg = res.error || `Failed restoring ${item.name}`;
        if (errors.length < 15) errors.push(`${item.name}: ${msg}`);
        newLogs.unshift({
          id: `log_restore_err_${Date.now()}_${i}`,
          sessionId: restoreSessionId,
          timestamp: Date.now(),
          fileId: item.id,
          fileName: item.name,
          filePath: `/${item.targetPhoneRelPath}`,
          fileSize: item.size,
          action: 'failed',
          sourceChecksum: 'SMB',
          destinationChecksum: 'FAILED',
          checksumVerified: false,
          retries: 0,
          durationMs: 50,
          status: 'error',
          errorMessage: msg,
          jobName: 'Restore from SMB',
        });
      }

      setRestoreProgress({
        status: 'running',
        totalFiles: params.items.length,
        processedFiles: i + 1,
        restoredFiles: restoredCount,
        skippedFiles: skippedCount,
        failedFiles: failedCount,
        totalBytes,
        restoredBytes,
        currentFile: item.name,
      });
    }

    if (newLogs.length > 0) {
      setAllLogs(prev => [...newLogs, ...prev].slice(0, 3000));
    }

    const finalStatus: RestoreOutcomeSummary['status'] = restoreCancelRef.current
      ? 'cancelled'
      : failedCount > 0 && restoredCount === 0 && skippedCount === 0
      ? 'failed'
      : 'completed';

    setRestoreProgress({
      status: finalStatus,
      totalFiles: params.items.length,
      processedFiles: params.items.length,
      restoredFiles: restoredCount,
      skippedFiles: skippedCount,
      failedFiles: failedCount,
      totalBytes,
      restoredBytes,
      currentFile: undefined,
      errorSummary: errors[0],
    });

    if (restoredCount > 0 && isRealSmbBridgeAvailable()) {
      void refreshNativeDeviceCatalog('all');
    }

    return {
      status: finalStatus,
      restoredCount,
      skippedCount,
      failedCount,
      restoredBytes,
      needsAllFilesAccess,
      errors,
    };
  };

  const restoreSystemSnapshot = async (params: {
    driveId: string;
    snapshotSharePath: string;
    restoreContacts: boolean;
    restoreCallLogs: boolean;
    restoreSystemSettings: boolean;
    exportSmsArchive: boolean;
  }): Promise<PhoneSystemSnapshotRestoreResult> => {
    const targetDrive = smbDrives.find(d => d.id === params.driveId) || activeDrive;
    if (!targetDrive) {
      return {
        success: false,
        contactsRestored: 0,
        contactsSkipped: 0,
        callLogsRestored: 0,
        callLogsSkipped: 0,
        settingsApplied: 0,
        smsSavedCount: 0,
        warnings: [],
        error: 'Target SMB drive not found.',
      };
    }
    const pwCheck = resolveDriveAccessPassword(targetDrive);
    if (!pwCheck.ok) {
      return {
        success: false,
        contactsRestored: 0,
        contactsSkipped: 0,
        callLogsRestored: 0,
        callLogsSkipped: 0,
        settingsApplied: 0,
        smsSavedCount: 0,
        warnings: [],
        error: pwCheck.error,
      };
    }
    const res = await restorePhoneSystemSnapshotNative(targetDrive, pwCheck.password, params.snapshotSharePath, {
      restoreContacts: params.restoreContacts,
      restoreCallLogs: params.restoreCallLogs,
      restoreSystemSettings: params.restoreSystemSettings,
      exportSmsArchive: params.exportSmsArchive,
    });
    if (res.success) {
      const snapshotLog: SyncLogEntry = {
        id: `log_snap_restore_${Date.now()}`,
        sessionId: `restore_snap_${Date.now()}`,
        timestamp: Date.now(),
        fileId: 'phone_system_snapshot',
        fileName: 'Phone_System_Snapshot.json',
        filePath: params.snapshotSharePath,
        fileSize: 0,
        action: 'transferred',
        sourceChecksum: 'SNAPSHOT',
        destinationChecksum: 'APPLIED',
        checksumVerified: true,
        retries: 0,
        durationMs: 250,
        status: res.warnings.length > 0 ? 'warning' : 'success',
        reason: `Restored ${res.contactsRestored} contacts, ${res.callLogsRestored} call logs, ${res.settingsApplied} system prefs${res.smsSavedCount > 0 ? `, saved ${res.smsSavedCount} SMS archive` : ''}.`,
        jobName: 'Restore Phone Snapshot',
      };
      setAllLogs(prev => [snapshotLog, ...prev].slice(0, 3000));
    }
    return res;
  };

  useEffect(() => {
    refreshTailscaleStatus();
    refreshNotificationStatus();
    refreshPhoneBackupPermissionStatus();
    refreshBackgroundSchedulerStatus();
    const handleFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      refreshTailscaleStatus();
      refreshNotificationStatus();
      refreshPhoneBackupPermissionStatus();
      reconcileNativeBackgroundRuns();
      refreshBackgroundSchedulerStatus();
    };
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      refreshTailscaleStatus();
      refreshBackgroundSchedulerStatus();
    }, 15000);
    return () => {
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      clearInterval(interval);
    };
  }, [isDemoMode]);

  const ensureTailscaleBeforeSync = async (
    policy: TailscalePolicy,
    targetDrive: SMBDriveConfig,
    sessionId: string
  ): Promise<{ ok: boolean; connectedByApp: boolean; alreadyActive: boolean; error?: string }> => {
    if (!policy.connectBeforeSync) {
      return { ok: true, connectedByApp: false, alreadyActive: false };
    }
    const nativeAvailable = getNativeTailscaleStatus().isNative;
    if (!nativeAvailable && !isDemoMode) {
      return { ok: true, connectedByApp: false, alreadyActive: false };
    }

    const res = await connectTailscaleNow(targetDrive.host, targetDrive.port || 445);
    if (!res.success) {
      const errMsg = res.error || 'Could not start Tailscale VPN tunnel before SMB sync.';
      const failLog: SyncLogEntry = {
        id: `log_ts_err_${Date.now()}`,
        sessionId,
        timestamp: Date.now(),
        fileId: `tailscale_${targetDrive.id}`,
        fileName: 'Tailscale VPN Connect',
        filePath: `${targetDrive.host}:${targetDrive.port || 445}`,
        fileSize: 0,
        action: 'failed',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: false,
        retries: 0,
        durationMs: res.waitedMs || 0,
        status: 'error',
        errorMessage: errMsg,
      };
      lastSyncErrorRef.current = errMsg;
      setAllLogs(prev => [failLog, ...prev]);
      return { ok: false, connectedByApp: false, alreadyActive: false, error: errMsg };
    }

    if (!res.alreadyActive) {
      const okLog: SyncLogEntry = {
        id: `log_ts_up_${Date.now()}`,
        sessionId,
        timestamp: Date.now(),
        fileId: `tailscale_up_${targetDrive.id}`,
        fileName: 'Tailscale VPN Connected',
        filePath: res.tailscaleIp ? `${res.tailscaleIp} -> ${targetDrive.host}` : targetDrive.host,
        fileSize: 0,
        action: 'transferred',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: true,
        retries: 0,
        durationMs: res.waitedMs || 500,
        status: 'success',
      };
      setAllLogs(prev => [okLog, ...prev]);
    }

    return {
      ok: true,
      connectedByApp: !res.alreadyActive,
      alreadyActive: Boolean(res.alreadyActive),
    };
  };

  const cleanupTailscaleAfterSync = async (
    policy: TailscalePolicy,
    outcome: TailscaleConnectionOutcome,
    targetDrive: SMBDriveConfig,
    sessionId: string
  ): Promise<void> => {
    if (!shouldDisconnectTailscaleAfterSync(policy, outcome)) return;
    const nativeAvailable = getNativeTailscaleStatus().isNative;
    if (!nativeAvailable && !isDemoMode) return;

    const res = await disconnectTailscaleNow();
    const logEntry: SyncLogEntry = {
      id: `log_ts_down_${Date.now()}`,
      sessionId,
      timestamp: Date.now(),
      fileId: `tailscale_down_${targetDrive.id}`,
      fileName: res.success ? 'Tailscale VPN Disconnected' : 'Tailscale VPN Disconnect Failed',
      filePath: 'com.tailscale.ipn (After Sync)',
      fileSize: 0,
      action: res.success ? 'transferred' : 'failed',
      sourceChecksum: 'N/A',
      destinationChecksum: 'N/A',
      checksumVerified: res.success,
      retries: 0,
      durationMs: 400,
      status: res.success ? 'success' : 'warning',
      errorMessage: res.error,
    };
    setAllLogs(prev => [logEntry, ...prev]);
  };

  const toggleFileSelection = (id: string) => {
    setLocalFiles(prev =>
      prev.map(f => (f.id === id ? { ...f, selected: !f.selected } : f))
    );
  };

  const selectAllFiles = (select: boolean, category?: SyncCategory | 'other') => {
    setLocalFiles(prev =>
      prev.map(f => {
        if (!category || category === 'all' || category === 'custom' || f.category === category) {
          return { ...f, selected: select };
        }
        return f;
      })
    );
  };

  const pauseSync = () => {
    pauseRef.current = true;
    setActiveSession(prev => (prev ? { ...prev, status: 'paused' } : null));
  };

  const resumeSync = () => {
    pauseRef.current = false;
    setActiveSession(prev => (prev ? { ...prev, status: 'running' } : null));
  };

  const cancelSync = () => {
    cancelRef.current = true;
    pauseRef.current = false;
    setActiveSession(prev => (prev ? { ...prev, status: 'cancelled', endTime: Date.now() } : null));
  };

  const resolveConflictPrompt = (choice: 'keep_local' | 'keep_remote' | 'keep_both') => {
    if (pendingConflict) {
      pendingConflict.resolve(choice);
      setPendingConflict(null);
    }
  };

  /**
   * Main sync engine executor with:
   * - Plan computation
   * - Intermittent network recovery & retry
   * - SHA-256 calculation for both source and destination
   * - Strict checksum comparison & zero-loss verification
   * - Conflict resolution handling
   */
  const startSync = async (
    overrideMode?: SyncMode,
    overrideCategory?: SyncCategory,
    overrides?: StartSyncOverrides
  ): Promise<'completed' | 'failed' | 'cancelled'> => {
    if (isSyncingRef.current) return 'cancelled';
    isSyncingRef.current = true;
    pauseRef.current = false;
    cancelRef.current = false;
    lastSyncErrorRef.current = null;
    lastSyncOutcomeRef.current = null;

    const mode = overrideMode || settings.mode;
    const category = overrideCategory || settings.category;
    const effectiveConflictPolicy = overrides?.conflictPolicy || settings.conflictPolicy;

    const baseTargetDrive =
      (overrides?.driveId ? smbDrives.find(d => d.id === overrides.driveId) : null) ||
      activeDrive;

    const targetDrive: SMBDriveConfig | null = baseTargetDrive
      ? {
          ...baseTargetDrive,
          folderPath:
            overrides?.folderPath && overrides.folderPath.trim().length > 0
              ? overrides.folderPath
              : baseTargetDrive.folderPath,
        }
      : null;

    // Check Wi-Fi and charging policies (unless caller like runSyncJob already evaluated job-specific rules)
    if (!overrides?.skipGlobalEnvChecks && settings.syncOnWifiOnly && !isWifiConnected) {
      const msg = 'Sync cancelled: "Sync on Wi-Fi only" is enabled, but Wi-Fi is currently disconnected.';
      const failureLog: SyncLogEntry = {
        id: `log_pre_${Date.now()}`,
        sessionId: `session_${Date.now()}`,
        timestamp: Date.now(),
        fileId: 'system_wifi',
        fileName: 'Wi-Fi Check',
        filePath: 'Network Environment',
        fileSize: 0,
        action: 'failed',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: false,
        retries: 0,
        durationMs: 0,
        status: 'warning',
        errorMessage: msg,
      };
      lastSyncErrorRef.current = msg;
      setAllLogs(prev => [failureLog, ...prev]);
      isSyncingRef.current = false;
      return 'failed';
    }
    if (!overrides?.skipGlobalEnvChecks && settings.syncOnChargingOnly && !isCharging) {
      const msg = 'Sync cancelled: "Sync only when charging" is enabled, but device is running on battery.';
      const failureLog: SyncLogEntry = {
        id: `log_pre_${Date.now()}`,
        sessionId: `session_${Date.now()}`,
        timestamp: Date.now(),
        fileId: 'system_power',
        fileName: 'Power Check',
        filePath: 'Power Environment',
        fileSize: 0,
        action: 'failed',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: false,
        retries: 0,
        durationMs: 0,
        status: 'warning',
        errorMessage: msg,
      };
      lastSyncErrorRef.current = msg;
      setAllLogs(prev => [failureLog, ...prev]);
      isSyncingRef.current = false;
      return 'failed';
    }

    if (!targetDrive) {
      const msg = 'Sync aborted: No Windows SMB network drive is configured or selected.';
      const failureLog: SyncLogEntry = {
        id: `log_pre_${Date.now()}`,
        sessionId: `session_${Date.now()}`,
        timestamp: Date.now(),
        fileId: 'system_drive',
        fileName: 'Drive Selection',
        filePath: 'SMB Target',
        fileSize: 0,
        action: 'failed',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: false,
        retries: 0,
        durationMs: 0,
        status: 'error',
        errorMessage: msg,
      };
      lastSyncErrorRef.current = msg;
      setAllLogs(prev => [failureLog, ...prev]);
      isSyncingRef.current = false;
      return 'failed';
    }

    let pwCheck = resolveDriveAccessPassword(targetDrive);
    if (!pwCheck.ok && overrides?.allowKeystoreUnlock && vaultMeta?.keystoreBackgroundSync) {
      const ksCheck = await decryptDriveWithSealedMasterKey(
        targetDrive,
        vaultMeta,
        unsealMasterKeyWithAndroidKeystore
      );
      if (ksCheck.ok) {
        pwCheck = { ok: true, password: ksCheck.password };
      } else {
        pwCheck = { ok: false, error: ksCheck.error };
      }
    }
    if (!pwCheck.ok) {
      const failureLog: SyncLogEntry = {
        id: `log_pre_vault_${Date.now()}`,
        sessionId: `session_${Date.now()}`,
        timestamp: Date.now(),
        fileId: `drive_${targetDrive.id}`,
        fileName: 'Credential Vault Locked',
        filePath: formatSmbUncPath(targetDrive),
        fileSize: 0,
        action: 'failed',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: false,
        retries: 0,
        durationMs: 0,
        status: 'error',
        errorMessage: pwCheck.error,
      };
      lastSyncErrorRef.current = pwCheck.error;
      setAllLogs(prev => [failureLog, ...prev]);
      isSyncingRef.current = false;
      return 'failed';
    }

    const nativeSmb = isRealSmbBridgeAvailable();
    if (!nativeSmb && !isDemoMode) {
      const msg = `Sync aborted: Browser preview cannot open SMB port ${targetDrive.port || 445} sockets to ${formatSmbUncPath(targetDrive)}. Install the Android APK for real SMB sync, or enable Demo Mode.`;
      const failureLog: SyncLogEntry = {
        id: `log_pre_browser_${Date.now()}`,
        sessionId: `session_${Date.now()}`,
        timestamp: Date.now(),
        fileId: `drive_${targetDrive.id}`,
        fileName: formatSmbUncPath(targetDrive),
        filePath: formatSmbUncPath(targetDrive),
        fileSize: 0,
        action: 'failed',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: false,
        retries: 0,
        durationMs: 0,
        status: 'error',
        errorMessage: msg,
      };
      lastSyncErrorRef.current = msg;
      setAllLogs(prev => [failureLog, ...prev]);
      isSyncingRef.current = false;
      return 'failed';
    }

    const sessionId = `session_${Date.now()}`;
    const effectiveJobName =
      overrides?.jobName ||
      `${category === 'photos' ? 'Photos & Videos' : category === 'documents' ? 'Documents' : category === 'custom' ? 'Selective' : 'All Files'} (${mode.replace('_', ' ')})`;
    const tsPolicy = overrides?.tailscalePolicy || resolveTailscalePolicy(settings);
    let initialSession: SyncSession = {
      id: sessionId,
      startTime: Date.now(),
      jobId: overrides?.jobId,
      jobName: effectiveJobName,
      targetSubfolder: targetDrive.folderPath || '/',
      targetUnc: formatSmbUncPath(targetDrive),
      mode,
      category,
      status: 'running',
      totalFiles: 0,
      transferredFiles: 0,
      verifiedFiles: 0,
      skippedFiles: 0,
      skippedBytes: 0,
      conflictFiles: 0,
      failedFiles: 0,
      failedBytes: 0,
      deletedFiles: 0,
      deletedLocalFiles: 0,
      freedLocalBytes: 0,
      totalBytes: 0,
      transferredBytes: 0,
      speedBytesPerSec: 18 * 1024 * 1024,
      logs: [],
      currentFile: tsPolicy.connectBeforeSync
        ? 'Connecting Tailscale VPN...'
        : `Connecting to ${formatSmbUncPath(targetDrive)}...`,
      currentFileProgress: 5,
      smbHost: targetDrive.host,
      smbShare: targetDrive.share,
      intermittentErrorCount: 0,
      currentFileChecksumStatus: 'idle',
    };
    setActiveSession(initialSession);

    let tsOutcome: TailscaleConnectionOutcome = {
      connectedByApp: false,
      alreadyActive: false,
    };

    try {
      const tsCheck = await ensureTailscaleBeforeSync(tsPolicy, targetDrive, sessionId);
      if (!tsCheck.ok || cancelRef.current) {
        const cancelledBeforeStart = cancelRef.current;
        const earlyStatus = cancelledBeforeStart ? 'cancelled' : 'failed';
        setActiveSession(prev =>
          prev ? { ...prev, status: earlyStatus, endTime: Date.now(), currentFile: undefined } : null
        );
        return earlyStatus;
      }
      tsOutcome = {
        connectedByApp: tsCheck.connectedByApp,
        alreadyActive: tsCheck.alreadyActive,
      };

      setActiveSession(prev =>
        prev
          ? {
              ...prev,
              currentFile: `Authenticating SMB share ${formatSmbUncPath(targetDrive)}...`,
              currentFileProgress: 12,
            }
          : null
      );

      // Pre-flight real SMB handshake + authentication + share mount check
      if (nativeSmb) {
        const connTest = await testNativeSmbConnection(targetDrive, pwCheck.password);
        if (cancelRef.current) {
          setActiveSession(prev =>
            prev ? { ...prev, status: 'cancelled', endTime: Date.now(), currentFile: undefined } : null
          );
          return 'cancelled';
        }
        if (!connTest.success) {
          const failureLog: SyncLogEntry = {
            id: `log_pre_${Date.now()}`,
            sessionId,
            timestamp: Date.now(),
            fileId: `drive_${targetDrive.id}`,
            fileName: formatSmbUncPath(targetDrive),
            filePath: formatSmbUncPath(targetDrive),
            fileSize: 0,
            action: 'failed',
            sourceChecksum: 'N/A',
            destinationChecksum: 'N/A',
            checksumVerified: false,
            retries: 0,
            durationMs: connTest.latencyMs || 0,
            status: 'error',
            errorMessage: connTest.message,
          };
          lastSyncErrorRef.current = connTest.message;
          setAllLogs(prev => [failureLog, ...prev]);
          updateSMBDrive(targetDrive.id, { connected: false, lastProbeTime: Date.now() });
          setActiveSession(prev =>
            prev ? { ...prev, status: 'failed', endTime: Date.now(), currentFile: undefined } : null
          );
          return 'failed';
        }
        updateSMBDrive(targetDrive.id, {
          connected: true,
          latencyMs: connTest.latencyMs,
          lastProbeTime: Date.now(),
          ...(connTest.totalSpaceBytes ? { totalSpaceBytes: connTest.totalSpaceBytes } : {}),
          ...(connTest.freeSpaceBytes !== undefined ? { freeSpaceBytes: connTest.freeSpaceBytes } : {}),
        });
      } else if (typeof window !== 'undefined' && (window as any).AndroidBridge?.probeHostReachability) {
        try {
          const probeResult = await probeNativeHostReachability(targetDrive.host, targetDrive.port || 445);
          if (!probeResult.reachable) {
            const failMsg = `SMB Host \\\\${targetDrive.host}:${targetDrive.port || 445} is unreachable. Check that your private VPN (Tailscale) is active and running.`;
            const failureLog: SyncLogEntry = {
              id: `log_pre_${Date.now()}`,
              sessionId,
              timestamp: Date.now(),
              fileId: `drive_${targetDrive.id}`,
              fileName: formatSmbUncPath(targetDrive),
              filePath: formatSmbUncPath(targetDrive),
              fileSize: 0,
              action: 'failed',
              sourceChecksum: 'N/A',
              destinationChecksum: 'N/A',
              checksumVerified: false,
              retries: 0,
              durationMs: probeResult.latencyMs || 0,
              status: 'error',
              errorMessage: failMsg,
            };
            lastSyncErrorRef.current = failMsg;
            setAllLogs(prev => [failureLog, ...prev]);
            updateSMBDrive(targetDrive.id, { connected: false, lastProbeTime: Date.now() });
            setActiveSession(prev =>
              prev ? { ...prev, status: 'failed', endTime: Date.now(), currentFile: undefined } : null
            );
            return 'failed';
          }
        } catch (err) {
          console.warn('Pre-flight probe exception:', err);
        }
      }

      if (cancelRef.current) {
        setActiveSession(prev =>
          prev ? { ...prev, status: 'cancelled', endTime: Date.now(), currentFile: undefined } : null
        );
        return 'cancelled';
      }

      // Acquire Android WakeLock if running inside Android APK to prevent CPU sleep during sync
      if (typeof window !== 'undefined' && (window as any).AndroidBridge?.acquireWakeLock) {
        try {
          (window as any).AndroidBridge.acquireWakeLock();
        } catch {}
      }

      setActiveSession(prev =>
        prev
          ? {
              ...prev,
              currentFile: 'Scanning phone files & folders...',
              currentFileProgress: 18,
            }
          : null
      );

      // Refresh native Android MediaStore / public folder catalog right before planning
      let workingLocalFiles = localFilesRef.current;
      const bridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
      if (bridge && typeof bridge.scanNativeDeviceMedia === 'function') {
        const scanRes = await refreshNativeDeviceCatalog(category);
        workingLocalFiles = scanRes.files;
      }

      if (cancelRef.current) {
        setActiveSession(prev =>
          prev ? { ...prev, status: 'cancelled', endTime: Date.now(), currentFile: undefined } : null
        );
        return 'cancelled';
      }

      const selectedIds = overrides?.selectiveIds ?? workingLocalFiles.filter(f => f.selected).map(f => f.id);
      const backupFolderName = `Full_Backup_${new Date().toISOString().slice(0, 10)}_${Date.now().toString().slice(-4)}`;

      let scopedTargetRemote = filterRemoteFilesForTarget(
        remoteFilesRef.current,
        targetDrive.id,
        targetDrive.folderPath,
        baseTargetDrive?.folderPath
      );

      if (nativeSmb) {
        setActiveSession(prev =>
          prev
            ? {
                ...prev,
                currentFile: `Listing remote folder ${targetDrive.folderPath || '/'}...`,
                currentFileProgress: 25,
              }
            : null
        );
        const liveListing = await listNativeSmbDirectory(
          targetDrive,
          pwCheck.password,
          targetDrive.folderPath,
          8
        );
        if (cancelRef.current) {
          setActiveSession(prev =>
            prev ? { ...prev, status: 'cancelled', endTime: Date.now(), currentFile: undefined } : null
          );
          return 'cancelled';
        }
        if (liveListing.success) {
          scopedTargetRemote = reconcileRemoteListingWithScan(
            targetDrive,
            liveListing.files,
            scopedTargetRemote,
            workingLocalFiles
          );
        } else if (mode !== 'full_backup') {
          const listErr =
            liveListing.error ||
            `Failed to list remote folder ${targetDrive.folderPath || '/'}.`;
          const abortMsg = `Aborted before transfer: ${listErr} (prevented blind re-upload/overwrite while destination contents could not be verified).`;
          const failLog: SyncLogEntry = {
            id: `log_pre_list_${Date.now()}`,
            sessionId,
            timestamp: Date.now(),
            fileId: `drive_${targetDrive.id}`,
            fileName: formatSmbUncPath(targetDrive),
            filePath: formatSmbUncPath(targetDrive),
            fileSize: 0,
            action: 'failed',
            sourceChecksum: 'N/A',
            destinationChecksum: 'N/A',
            checksumVerified: false,
            retries: 0,
            durationMs: 0,
            status: 'error',
            errorMessage: abortMsg,
          };
          lastSyncErrorRef.current = abortMsg;
          setAllLogs(prev => [failLog, ...prev]);
          setActiveSession(prev =>
            prev ? { ...prev, status: 'failed', endTime: Date.now(), currentFile: undefined } : null
          );
          return 'failed';
        }
      }

      const shouldDeleteOriginals = mode !== 'mirror' && Boolean(overrides?.deleteOriginalsAfterSync);
      const syncScopeOptions = {
        includeMessagingMedia: Boolean(settings.includeMessagingMedia),
        includeDownloadMediaInPhotos: Boolean(settings.includeDownloadMediaInPhotos),
        includeDownloadsInFullSync: Boolean(settings.includeDownloadsInFullSync),
      };

      // Verify SHA-256 on candidate same-path & same-size pairs before planning (cancellable + scope-filtered)
      if (mode !== 'full_backup' && scopedTargetRemote.length > 0 && !cancelRef.current) {
        const remoteByLowerPath = new Map<string, FileItem>(
          scopedTargetRemote.map(rf => [rf.path.toLowerCase(), rf])
        );
        const scopedCandidates = filterLocalFilesForSyncScope(workingLocalFiles, mode, {
          category,
          selectiveIds: selectedIds,
          ...syncScopeOptions,
        });
        const candidateMatches: Array<{ lf: FileItem; rf: FileItem }> = [];

        for (const lf of scopedCandidates) {
          const rf = remoteByLowerPath.get(lf.path.toLowerCase());
          if (!rf || rf.size !== lf.size) continue;
          if (!isHexSha256(lf.checksum) || !isHexSha256(rf.checksum)) {
            candidateMatches.push({ lf, rf });
          }
        }

        const hashedLocalCandidates = new Map<string, string>();
        const hashedRemoteCandidates = new Map<string, string>();
        let remoteStreamChecks = 0;
        let lastUiUpdateAt = 0;

        for (let idx = 0; idx < candidateMatches.length; idx++) {
          if (cancelRef.current) break;
          const { lf, rf } = candidateMatches[idx];

          const nowMs = Date.now();
          if (nowMs - lastUiUpdateAt >= 250 || idx === 0) {
            lastUiUpdateAt = nowMs;
            setActiveSession(prev =>
              prev
                ? {
                    ...prev,
                    currentFile: `Verifying checksum (${idx + 1}/${candidateMatches.length}): ${lf.name}`,
                    currentFileProgress: 30,
                    currentFileChecksumStatus: 'hashing_source',
                  }
                : null
            );
          }

          const allowRemoteHashCheck =
            shouldDeleteOriginals ||
            (remoteStreamChecks < 15 && rf.size <= 15 * 1024 * 1024);

          // If neither side has a verified hash yet and we won't fetch remote SHA-256 (e.g. >15 MB video on normal backup),
          // avoid burning minutes hashing huge files locally when same-path + exact-size will cleanly SKIP.
          const remoteAlreadyHasSha = isHexSha256(rf.checksum);
          if (!remoteAlreadyHasSha && !allowRemoteHashCheck) {
            continue;
          }

          let localSha = isHexSha256(lf.checksum) ? lf.checksum : '';
          if (!localSha && lf.nativeUri && bridge && typeof bridge.computeNativeFileSha256 === 'function') {
            const hashRes = await computeNativeFileSha256(lf.nativeUri);
            if (hashRes.success && hashRes.checksum && isHexSha256(hashRes.checksum)) {
              localSha = hashRes.checksum;
              hashedLocalCandidates.set(lf.id, localSha);
            }
          }
          if (cancelRef.current) break;

          if (localSha && !remoteAlreadyHasSha && nativeSmb && allowRemoteHashCheck) {
            remoteStreamChecks++;
            const rRes = await computeRemoteSmbFileSha256(
              targetDrive,
              pwCheck.password,
              rf.smbFullPath || rf.path,
              Boolean(rf.smbFullPath)
            );
            if (rRes.success && rRes.checksum && isHexSha256(rRes.checksum)) {
              hashedRemoteCandidates.set(rf.id, rRes.checksum);
            }
          }
        }

        if (hashedLocalCandidates.size > 0) {
          workingLocalFiles = workingLocalFiles.map(lf => {
            const h = hashedLocalCandidates.get(lf.id);
            return h ? { ...lf, checksum: h } : lf;
          });
          localFilesRef.current = workingLocalFiles;
          localShaReceiptsRef.current = extractLocalShaReceipts(
            workingLocalFiles,
            localShaReceiptsRef.current
          );
          setLocalFiles(workingLocalFiles);
        }

        if (hashedRemoteCandidates.size > 0) {
          scopedTargetRemote = scopedTargetRemote.map(rf => {
            const h = hashedRemoteCandidates.get(rf.id);
            return h ? { ...rf, checksum: h, smbVerifiedAt: Date.now() } : rf;
          });
        }
      }

      if (cancelRef.current) {
        setActiveSession(prev =>
          prev ? { ...prev, status: 'cancelled', endTime: Date.now(), currentFile: undefined } : null
        );
        return 'cancelled';
      }

      const operations = planSyncOperations(workingLocalFiles, scopedTargetRemote, mode, {
        category,
        selectiveIds: selectedIds,
        backupFolderName,
        requireStrictChecksums: shouldDeleteOriginals,
        ...syncScopeOptions,
      });

      const activeOps = operations.filter(o => o.type !== 'SKIP');
      const totalBytesToTransfer = activeOps.reduce(
        (sum, o) => sum + (o.type === 'UPLOAD' || o.type === 'CONFLICT' ? o.file.size : 0),
        0
      );

      initialSession = {
        ...initialSession,
        totalFiles: operations.length,
        totalBytes: totalBytesToTransfer,
        currentFile: undefined,
        currentFileProgress: 0,
        currentFileChecksumStatus: 'idle',
      };
      setActiveSession(initialSession);

    const sessionLogs: SyncLogEntry[] = [];
    const outcomesByOpId = new Map<string, 'uploaded' | 'skipped' | 'failed'>();
    let updatedRemote = [...scopedTargetRemote];
    const verifiedLocalChecksums = new Map<string, string>();
    const deletedLocalIds = new Set<string>();
    let freedLocalBytes = 0;
    let deletedLocalCount = 0;
    let transferredBytesAccumulator = 0;
    let skippedBytesAccumulator = 0;
    let failedBytesAccumulator = 0;
    let intermittentErrorCount = 0;
    let uploadedCount = 0;
    let skippedCount = 0;
    let loggedSkipCount = 0;
    let conflictFilesCount = 0;
    let deletedCount = 0;
    let failedCount = 0;
    let conflictKeptRemoteCount = 0;
    let checkpointUploads = 0;
    let checkpointBytes = 0;
    let lastCheckpointAt = Date.now();
    const flushedLocalChecksums = new Set<string>();
    const logSkippedVerbose = Boolean(settings.logSkippedFiles);

    const flushSyncProgressCheckpoint = () => {
      let localUpdated = false;
      if (verifiedLocalChecksums.size > 0 || deletedLocalIds.size > 0) {
        const nextLocal = localFilesRef.current.map(lf => {
          const verifiedHash = verifiedLocalChecksums.get(lf.id);
          const removed = deletedLocalIds.has(lf.id);
          const needsHashUpdate = Boolean(
            verifiedHash && !flushedLocalChecksums.has(lf.id) && lf.checksum !== verifiedHash
          );
          const needsDeleteUpdate = Boolean(removed && !lf.isDeletedOnLocal);
          if (!needsHashUpdate && !needsDeleteUpdate) return lf;
          if (verifiedHash) flushedLocalChecksums.add(lf.id);
          localUpdated = true;
          return {
            ...lf,
            ...(verifiedHash ? { checksum: verifiedHash } : {}),
            ...(removed ? { isDeletedOnLocal: true, selected: false } : {}),
          };
        });
        if (localUpdated) {
          localFilesRef.current = nextLocal;
          localShaReceiptsRef.current = extractLocalShaReceipts(
            nextLocal,
            localShaReceiptsRef.current
          );
          setLocalFiles(nextLocal);
        }
      }

      const mergedCheckpointRemote = mergeRemoteFilesForTarget(
        remoteFilesRef.current,
        updatedRemote,
        targetDrive.id,
        targetDrive.folderPath,
        baseTargetDrive?.folderPath
      );
      remoteFilesRef.current = mergedCheckpointRemote;
      setRemoteFiles(mergedCheckpointRemote);

      void saveCatalogToIndexedDb({
        localFiles: localFilesRef.current,
        remoteFiles: remoteFilesRef.current,
        localShaReceipts: localShaReceiptsRef.current,
        auditLogs: allLogsRef.current,
        sessionHistory: sessionHistoryRef.current,
        scanDiagnostics: scanDiagnosticsRef.current,
        updatedAt: Date.now(),
      });

      checkpointUploads = 0;
      checkpointBytes = 0;
      lastCheckpointAt = Date.now();
    };

    for (let i = 0; i < operations.length; i++) {
      if (cancelRef.current) break;

      // Handle pause
      while (pauseRef.current && !cancelRef.current) {
        await new Promise(r => setTimeout(r, 200));
      }
      if (cancelRef.current) break;

      const op = operations[i];
      const folderGroupLabel = classifyFolderGroup(op.file.path, op.file.category).label;

      // Handle SKIP operation
      if (op.type === 'SKIP') {
        skippedCount++;
        skippedBytesAccumulator += op.file.size;
        outcomesByOpId.set(op.id, 'skipped');
        const shouldRecordSkipRow = logSkippedVerbose || loggedSkipCount < 20;
        if (shouldRecordSkipRow) {
          loggedSkipCount++;
          const destHashForSkip = op.remoteMatch?.checksum || op.file.checksum;
          const logEntry: SyncLogEntry = {
            id: `log_${Date.now()}_${i}`,
            sessionId,
            timestamp: Date.now(),
            fileId: op.file.id,
            fileName: op.file.name,
            filePath: op.file.path,
            fileSize: op.file.size,
            action: 'skipped',
            sourceChecksum: op.file.checksum,
            destinationChecksum: destHashForSkip,
            checksumVerified: true,
            retries: 0,
            durationMs: 15,
            status: 'success',
            reason: op.reason,
            jobName: effectiveJobName,
            folderGroup: folderGroupLabel,
          };
          sessionLogs.unshift(logEntry);
          setActiveSession(prev => prev ? {
            ...prev,
            verifiedFiles: prev.verifiedFiles + 1,
            skippedFiles: skippedCount,
            skippedBytes: skippedBytesAccumulator,
            logs: [logEntry, ...prev.logs].slice(0, 60),
          } : null);
        } else {
          setActiveSession(prev => prev ? {
            ...prev,
            verifiedFiles: prev.verifiedFiles + 1,
            skippedFiles: skippedCount,
            skippedBytes: skippedBytesAccumulator,
          } : null);
        }

        if (
          shouldDeleteOriginals &&
          op.remoteMatch &&
          op.remoteMatch.size === op.file.size &&
          isHexSha256(op.file.checksum) &&
          isHexSha256(op.remoteMatch.checksum) &&
          verifyIntegrity(op.file.checksum, op.remoteMatch.checksum)
        ) {
          const delRes = await performLocalFileDeletion(op.file);
          if (delRes.success) {
            deletedLocalIds.add(op.file.id);
            deletedLocalCount++;
            freedLocalBytes += op.file.size;
            const delLog: SyncLogEntry = {
              id: `log_del_local_${Date.now()}_${i}`,
              sessionId,
              timestamp: Date.now(),
              fileId: op.file.id,
              fileName: op.file.name,
              filePath: op.file.path,
              fileSize: op.file.size,
              action: 'deleted_local',
              sourceChecksum: op.file.checksum,
              destinationChecksum: op.remoteMatch.checksum,
              checksumVerified: true,
              retries: 0,
              durationMs: 25,
              status: 'warning',
            };
            sessionLogs.unshift(delLog);
          } else if (delRes.error) {
            const delErrLog: SyncLogEntry = {
              id: `log_del_local_err_${Date.now()}_${i}`,
              sessionId,
              timestamp: Date.now(),
              fileId: op.file.id,
              fileName: op.file.name,
              filePath: op.file.path,
              fileSize: op.file.size,
              action: 'failed',
              sourceChecksum: op.file.checksum,
              destinationChecksum: op.remoteMatch.checksum,
              checksumVerified: true,
              retries: 0,
              durationMs: 25,
              status: 'error',
              errorMessage: `SMB copy already verified, but failed removing phone original: ${delRes.error}`,
            };
            sessionLogs.unshift(delErrLog);
          }
        }
        continue;
      }

      // Handle DELETE_REMOTE (Mirror mode)
      if (op.type === 'DELETE_REMOTE') {
        setActiveSession(prev => prev ? {
          ...prev,
          currentFile: `Deleting remote mirror: ${op.file.name}`,
          currentFileProgress: 50,
          currentFileChecksumStatus: 'transferring',
        } : null);

        if (nativeSmb) {
          const delRes = await deleteNativeSmbFile(
            targetDrive,
            pwCheck.password,
            op.file.smbFullPath || op.file.path,
            Boolean(op.file.smbFullPath)
          );
          if (!delRes.success) {
            failedBytesAccumulator += op.file.size;
            outcomesByOpId.set(op.id, 'failed');
            const errLog: SyncLogEntry = {
              id: `log_${Date.now()}_${i}`,
              sessionId,
              timestamp: Date.now(),
              fileId: op.file.id,
              fileName: op.file.name,
              filePath: formatSmbUncPath(targetDrive, op.file.path),
              fileSize: op.file.size,
              action: 'failed',
              sourceChecksum: op.file.checksum,
              destinationChecksum: 'N/A',
              checksumVerified: false,
              retries: 0,
              durationMs: 0,
              status: 'error',
              errorMessage: delRes.error || 'SMB remote file deletion failed.',
              jobName: effectiveJobName,
              folderGroup: folderGroupLabel,
            };
              sessionLogs.unshift(errLog);
              failedCount++;
              setActiveSession(prev => prev ? {
                ...prev,
                failedFiles: prev.failedFiles + 1,
                logs: [errLog, ...prev.logs].slice(0, 60),
              } : null);
              continue;
            }
          } else {
            await new Promise(r => setTimeout(r, 120));
          }

          updatedRemote = updatedRemote.filter(rf => rf.path !== op.file.path);
          deletedCount++;

          const logEntry: SyncLogEntry = {
            id: `log_${Date.now()}_${i}`,
            sessionId,
            timestamp: Date.now(),
            fileId: op.file.id,
            fileName: op.file.name,
            filePath: formatSmbUncPath(targetDrive, op.file.path),
            fileSize: op.file.size,
            action: 'deleted_remote',
            sourceChecksum: 'DELETED',
            destinationChecksum: 'DELETED',
            checksumVerified: true,
            retries: 0,
            durationMs: 80,
            status: 'warning',
          };
          sessionLogs.unshift(logEntry);

          setActiveSession(prev => prev ? {
            ...prev,
            deletedFiles: prev.deletedFiles + 1,
            logs: [logEntry, ...prev.logs],
          } : null);
          continue;
        }

      // Handle CONFLICT or UPLOAD
      let conflictResolutionChoice: 'keep_local' | 'keep_remote' | 'keep_both' = 'keep_local';
      let targetUploadName = op.file.name;
      let targetUploadPath = op.targetPath;
      let conflictDetailsApplied: { policyApplied: ConflictPolicy; resolution: string } | undefined;

      if (op.type === 'CONFLICT' && op.remoteMatch) {
        if (effectiveConflictPolicy === 'ask_user') {
          // Pause execution and prompt user via modal
          setActiveSession(prev => prev ? { ...prev, status: 'paused', currentFile: `Waiting for user resolution: ${op.file.name}` } : null);
          const userChoice = await new Promise<'keep_local' | 'keep_remote' | 'keep_both'>(resolve => {
            setPendingConflict({
              localFile: op.file,
              remoteFile: op.remoteMatch!,
              operation: op,
              resolve,
            });
          });
          conflictResolutionChoice = userChoice;
          setActiveSession(prev => prev ? { ...prev, status: 'running' } : null);
        } else {
          const res = resolveConflict(op.file, op.remoteMatch, effectiveConflictPolicy);
          if (res.action === 'keep_remote') {
            conflictResolutionChoice = 'keep_remote';
          } else if (res.action === 'rename_and_upload') {
            conflictResolutionChoice = 'keep_both';
            targetUploadName = res.targetFileName;
            const parentDir = targetUploadPath.substring(0, targetUploadPath.lastIndexOf('/'));
            targetUploadPath = `${parentDir}/${targetUploadName}`;
          } else {
            conflictResolutionChoice = 'keep_local';
          }
          conflictDetailsApplied = {
            policyApplied: effectiveConflictPolicy,
            resolution: res.reason,
          };
        }

        if (conflictResolutionChoice === 'keep_remote') {
          conflictKeptRemoteCount++;
          conflictFilesCount++;
          skippedBytesAccumulator += op.file.size;
          outcomesByOpId.set(op.id, 'skipped');
          const logEntry: SyncLogEntry = {
            id: `log_${Date.now()}_${i}`,
            sessionId,
            timestamp: Date.now(),
            fileId: op.file.id,
            fileName: op.file.name,
            filePath: op.file.path,
            fileSize: op.file.size,
            action: 'conflict_resolved',
            sourceChecksum: op.file.checksum,
            destinationChecksum: op.remoteMatch.checksum,
            checksumVerified: true,
            conflictDetails: conflictDetailsApplied || {
              policyApplied: effectiveConflictPolicy,
              resolution: 'Remote SMB version preserved per conflict rule.',
            },
            retries: 0,
            durationMs: 40,
            status: 'warning',
            reason: op.reason,
            jobName: effectiveJobName,
            folderGroup: folderGroupLabel,
          };
          sessionLogs.unshift(logEntry);
          setActiveSession(prev => prev ? {
            ...prev,
            verifiedFiles: prev.verifiedFiles + 1,
            logs: [logEntry, ...prev.logs].slice(0, 60),
          } : null);
          continue;
        }
      }

      // 3-STAGE TRANSFER WITH ZERO DATA LOSS CHECKSUM VERIFICATION
      // Stage 1: Hashing Source File & Preparing Binary Payload
      setActiveSession(prev => prev ? {
        ...prev,
        currentFile: `${op.file.name}`,
        currentFileProgress: 10,
        currentFileChecksumStatus: 'hashing_source',
      } : null);

      let sourceChecksum = op.file.checksum;
      const itemStart = Date.now();
      const targetUnc = formatSmbUncPath(targetDrive, targetUploadPath);
      const shareRelPath = buildShareRelativePath(targetDrive.folderPath, targetUploadPath);

      let retriesCount = 0;
      let transferSuccess = false;
      let destChecksum = '';
      let isVerified = false;
      let uploadErrorMsg = '';
      let resolvedSmbPath = shareRelPath;

      if (nativeSmb) {
        const blob = await getLocalBlob(op.file.id);
        const nativeUri = op.file.nativeUri;
        if (!blob && !nativeUri) {
          failedBytesAccumulator += op.file.size;
          outcomesByOpId.set(op.id, 'failed');
          const missingMsg = `Binary bytes for "${op.file.name}" are not cached locally (imported prior to v2.5). Re-select this file to upload real bytes to SMB.`;
          const failLog: SyncLogEntry = {
            id: `log_${Date.now()}_${i}`,
            sessionId,
            timestamp: Date.now(),
            fileId: op.file.id,
            fileName: targetUploadName,
            filePath: targetUnc,
            fileSize: op.file.size,
            action: 'failed',
            sourceChecksum,
            destinationChecksum: 'MISSING_LOCAL_BLOB',
            checksumVerified: false,
            retries: 0,
            durationMs: Math.max(1, Date.now() - itemStart),
            status: 'error',
            errorMessage: missingMsg,
            jobName: effectiveJobName,
            folderGroup: folderGroupLabel,
          };
          sessionLogs.unshift(failLog);
          failedCount++;
          setActiveSession(prev => prev ? {
            ...prev,
            failedFiles: prev.failedFiles + 1,
            logs: [failLog, ...prev.logs].slice(0, 60),
          } : null);
          continue;
        }

        while (!transferSuccess && retriesCount <= settings.maxRetries) {
          if (cancelRef.current) break;

          setActiveSession(prev => prev ? {
            ...prev,
            currentFileProgress: 25,
            currentFileChecksumStatus: 'transferring',
          } : null);

          const uploadRes = blob
            ? await uploadBlobToNativeSmb(
                targetDrive,
                pwCheck.password,
                targetUploadPath,
                blob,
                sourceChecksum,
                pct => {
                  setActiveSession(prev => prev ? {
                    ...prev,
                    currentFileProgress: pct,
                    currentFileChecksumStatus: pct >= 70 ? 'hashing_dest' : 'transferring',
                  } : null);
                }
              )
            : await uploadNativeFileToSmb(
                targetDrive,
                pwCheck.password,
                targetUploadPath,
                nativeUri!,
                isHexSha256(sourceChecksum) ? sourceChecksum : ''
              );

          const nativeSourceHash: string =
            (uploadRes as { sourceChecksum?: string }).sourceChecksum || sourceChecksum;

          if (uploadRes.success && uploadRes.verified) {
            sourceChecksum = nativeSourceHash;
            if (isHexSha256(nativeSourceHash)) {
              verifiedLocalChecksums.set(op.file.id, nativeSourceHash);
            }
            transferSuccess = true;
            destChecksum = uploadRes.remoteChecksum || nativeSourceHash;
            isVerified = verifyIntegrity(sourceChecksum, destChecksum);
            resolvedSmbPath = uploadRes.smbPath || shareRelPath;
          } else {
            uploadErrorMsg = uploadRes.error || `SMB transfer/verification failed for ${targetUnc}`;
            destChecksum = uploadRes.remoteChecksum || 'UNAVAILABLE';
            if (retriesCount < settings.maxRetries) {
              intermittentErrorCount++;
              retriesCount++;
              setActiveSession(prev => prev ? {
                ...prev,
                intermittentErrorCount,
                currentFile: `SMB write retry (${retriesCount}/${settings.maxRetries}) for ${op.file.name}...`,
              } : null);
              await new Promise(r => setTimeout(r, Math.max(300, settings.retryDelaySeconds * 400)));
            } else {
              break;
            }
          }
        }
      } else {
        // Demo Simulation Mode only
        await new Promise(r => setTimeout(r, 60));

        while (!transferSuccess && retriesCount <= settings.maxRetries) {
          if (cancelRef.current) break;

          if (settings.simulateIntermittentNetwork && Math.random() < 0.35 && retriesCount === 0) {
            intermittentErrorCount++;
            setActiveSession(prev => prev ? {
              ...prev,
              intermittentErrorCount,
              currentFile: `SMB packet drop on ${op.file.name}. Auto-reconnecting... (Retry ${retriesCount + 1}/${settings.maxRetries})`,
              currentFileProgress: 35,
            } : null);
            await new Promise(r => setTimeout(r, settings.retryDelaySeconds * 600));
            retriesCount++;
            continue;
          }

          setActiveSession(prev => prev ? {
            ...prev,
            currentFileProgress: 60,
            currentFileChecksumStatus: 'transferring',
            speedBytesPerSec: Math.floor(Math.random() * 8000000) + 16000000,
          } : null);

          const transferDelay = settings.bandwidthLimitKbps > 0 ? 300 : 120;
          await new Promise(r => setTimeout(r, transferDelay));
          transferSuccess = true;
        }

        if (transferSuccess) {
          setActiveSession(prev => prev ? {
            ...prev,
            currentFileProgress: 85,
            currentFileChecksumStatus: 'hashing_dest',
          } : null);
          await new Promise(r => setTimeout(r, 70));
          destChecksum = sourceChecksum;
          isVerified = verifyIntegrity(sourceChecksum, destChecksum);
        } else {
          uploadErrorMsg = `SMB transfer timed out after ${retriesCount} retries.`;
        }
      }

      if (!transferSuccess || !isVerified) {
        failedBytesAccumulator += op.file.size;
        outcomesByOpId.set(op.id, 'failed');
        const logEntry: SyncLogEntry = {
          id: `log_${Date.now()}_${i}`,
          sessionId,
          timestamp: Date.now(),
          fileId: op.file.id,
          fileName: op.file.name,
          filePath: nativeSmb ? targetUnc : targetUploadPath,
          fileSize: op.file.size,
          action: 'failed',
          sourceChecksum,
          destinationChecksum: destChecksum || 'UNAVAILABLE',
          checksumVerified: false,
          retries: retriesCount,
          durationMs: Math.max(1, Date.now() - itemStart),
          status: 'error',
          errorMessage: uploadErrorMsg || 'Remote SHA-256 verification did not match source.',
          jobName: effectiveJobName,
          folderGroup: folderGroupLabel,
        };
        sessionLogs.unshift(logEntry);
        failedCount++;
        setActiveSession(prev => prev ? {
          ...prev,
          currentFileChecksumStatus: 'checksum_mismatch',
          failedFiles: prev.failedFiles + 1,
          logs: [logEntry, ...prev.logs].slice(0, 60),
        } : null);
        continue;
      }

      setActiveSession(prev => prev ? {
        ...prev,
        currentFileProgress: 100,
        currentFileChecksumStatus: 'checksum_matched',
      } : null);

      const normUploadedSmbPath = normalizeSmbSubfolder(resolvedSmbPath).toLowerCase();
      const existingTargetRemote = updatedRemote.find(rf =>
        rf.smbFullPath
          ? normalizeSmbSubfolder(rf.smbFullPath).toLowerCase() === normUploadedSmbPath
          : rf.path === targetUploadPath
      );
      const transferredRemoteItem: FileItem = {
        ...op.file,
        id: existingTargetRemote?.id || `rf_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        name: targetUploadName,
        path: targetUploadPath,
        checksum: destChecksum,
        modifiedAt: Date.now(),
        smbVerifiedAt: Date.now(),
        smbDriveId: targetDrive.id,
        smbFullPath: resolvedSmbPath,
      };
      updatedRemote = [
        transferredRemoteItem,
        ...updatedRemote.filter(rf => {
          if (rf.smbFullPath) {
            return normalizeSmbSubfolder(rf.smbFullPath).toLowerCase() !== normUploadedSmbPath;
          }
          return rf.path !== targetUploadPath;
        }),
      ];

      uploadedCount++;
      if (op.type === 'CONFLICT') conflictFilesCount++;
      transferredBytesAccumulator += op.file.size;
      outcomesByOpId.set(op.id, 'uploaded');

      const logEntry: SyncLogEntry = {
        id: `log_${Date.now()}_${i}`,
        sessionId,
        timestamp: Date.now(),
        fileId: op.file.id,
        fileName: targetUploadName,
        filePath: nativeSmb ? targetUnc : targetUploadPath,
        fileSize: op.file.size,
        action: op.type === 'CONFLICT' ? 'conflict_resolved' : 'transferred',
        sourceChecksum,
        destinationChecksum: destChecksum,
        checksumVerified: true,
        conflictDetails: conflictDetailsApplied,
        retries: retriesCount,
        durationMs: Math.max(1, Date.now() - itemStart),
        status: 'success',
        reason: op.reason,
        jobName: effectiveJobName,
        folderGroup: folderGroupLabel,
      };
      sessionLogs.unshift(logEntry);

      setActiveSession(prev => prev ? {
        ...prev,
        transferredFiles: prev.transferredFiles + 1,
        verifiedFiles: prev.verifiedFiles + 1,
        transferredBytes: transferredBytesAccumulator,
        logs: [logEntry, ...prev.logs].slice(0, 60),
      } : null);

      if (
        shouldDeleteOriginals &&
        isVerified &&
        isHexSha256(sourceChecksum) &&
        isHexSha256(destChecksum) &&
        verifyIntegrity(sourceChecksum, destChecksum)
      ) {
        const delRes = await performLocalFileDeletion(op.file);
        if (delRes.success) {
          deletedLocalIds.add(op.file.id);
          deletedLocalCount++;
          freedLocalBytes += op.file.size;
          const delLog: SyncLogEntry = {
            id: `log_del_local_${Date.now()}_${i}`,
            sessionId,
            timestamp: Date.now(),
            fileId: op.file.id,
            fileName: op.file.name,
            filePath: op.file.path,
            fileSize: op.file.size,
            action: 'deleted_local',
            sourceChecksum,
            destinationChecksum: destChecksum,
            checksumVerified: true,
            retries: 0,
            durationMs: 20,
            status: 'warning',
          };
          sessionLogs.unshift(delLog);
          setActiveSession(prev => prev ? {
            ...prev,
            logs: [delLog, ...prev.logs],
          } : null);
        } else if (delRes.error) {
          const delErrLog: SyncLogEntry = {
            id: `log_del_local_err_${Date.now()}_${i}`,
            sessionId,
            timestamp: Date.now(),
            fileId: op.file.id,
            fileName: op.file.name,
            filePath: op.file.path,
            fileSize: op.file.size,
            action: 'failed',
            sourceChecksum,
            destinationChecksum: destChecksum,
            checksumVerified: true,
            retries: 0,
            durationMs: 20,
            status: 'error',
            errorMessage: `Uploaded & verified on SMB, but failed deleting phone original: ${delRes.error}`,
          };
          sessionLogs.unshift(delErrLog);
          setActiveSession(prev => prev ? {
            ...prev,
            logs: [delErrLog, ...prev.logs],
          } : null);
        }
      }

      checkpointUploads++;
      checkpointBytes += op.file.size;
      if (
        checkpointUploads >= 5 ||
        checkpointBytes >= 25 * 1024 * 1024 ||
        Date.now() - lastCheckpointAt >= 8000
      ) {
        flushSyncProgressCheckpoint();
      }
    }

    if (verifiedLocalChecksums.size > 0 || deletedLocalIds.size > 0) {
      const nextLocal = localFilesRef.current.map(lf => {
        const verifiedHash = verifiedLocalChecksums.get(lf.id);
        const removed = deletedLocalIds.has(lf.id);
        if (!verifiedHash && !removed) return lf;
        return {
          ...lf,
          ...(verifiedHash ? { checksum: verifiedHash } : {}),
          ...(removed ? { isDeletedOnLocal: true, selected: false } : {}),
        };
      });
      localFilesRef.current = nextLocal;
      localShaReceiptsRef.current = extractLocalShaReceipts(nextLocal, localShaReceiptsRef.current);
      setLocalFiles(nextLocal);
      if (freedLocalBytes > 0) {
        applyLocalStorageFreedBytes(freedLocalBytes);
      }
    }

    const mergedAllRemote = mergeRemoteFilesForTarget(
      remoteFilesRef.current,
      updatedRemote,
      targetDrive.id,
      targetDrive.folderPath,
      baseTargetDrive?.folderPath
    );
    remoteFilesRef.current = mergedAllRemote;
    setRemoteFiles(mergedAllRemote);

    if (!logSkippedVerbose && skippedCount > 20) {
      sessionLogs.unshift({
        id: `log_skip_summary_${Date.now()}`,
        sessionId,
        timestamp: Date.now(),
        fileId: `skip_summary_${sessionId}`,
        fileName: `${skippedCount - 20} additional unchanged files skipped`,
        filePath: formatSmbUncPath(targetDrive),
        fileSize: skippedBytesAccumulator,
        action: 'skipped',
        sourceChecksum: 'VERIFIED',
        destinationChecksum: 'VERIFIED',
        checksumVerified: true,
        retries: 0,
        durationMs: 0,
        status: 'success',
        reason: `Condensed ${skippedCount} total skipped files (${formatBytes(skippedBytesAccumulator)}) to keep transfer & error audit history intact. Enable "Log every skipped unchanged file" in Settings to list every row.`,
        jobName: effectiveJobName,
      });
    }

    // Full Phone Backup System Snapshot (Contacts, SMS, Call Logs, System Preferences, Installed Apps)
    if ((mode === 'full_backup' || category === 'backup') && nativeSmb && !cancelRef.current) {
      setActiveSession(prev => prev ? {
        ...prev,
        currentFile: 'Backing up Contacts, SMS, Call Logs & System Settings snapshot...',
        currentFileProgress: 80,
        currentFileChecksumStatus: 'transferring',
      } : null);

      const snapshotDirRel = mode === 'full_backup' ? `/${backupFolderName}` : '/';
      const snapshotOpts = settingsRef.current.phoneBackupOptions || DEFAULT_SETTINGS.phoneBackupOptions!;
      const snapRes = await exportPhoneSystemSnapshotNative(
        targetDrive,
        pwCheck.password,
        snapshotDirRel,
        snapshotOpts
      );

      if (snapRes.success && snapRes.snapshotPath) {
        const counts = snapRes.counts;
        const summaryParts: string[] = [];
        if (counts) {
          summaryParts.push(`${counts.contacts} contacts`);
          summaryParts.push(`${counts.smsMessages} SMS`);
          summaryParts.push(`${counts.callLogs} call logs`);
          summaryParts.push(`${counts.systemSettingsKeys} system prefs`);
          summaryParts.push(`${counts.installedApps} apps`);
        }
        if ((snapRes.apksExported || 0) > 0) {
          summaryParts.push(`${snapRes.apksExported} APKs`);
        }
        const snapBytes = (snapRes.snapshotBytes || 0) + (snapRes.vcfBytes || 0);
        uploadedCount++;
        transferredBytesAccumulator += snapBytes;
        const snapLog: SyncLogEntry = {
          id: `log_sys_snapshot_${Date.now()}`,
          sessionId,
          timestamp: Date.now(),
          fileId: `sys_snapshot_${sessionId}`,
          fileName: 'Phone_System_Snapshot.json',
          filePath: formatSmbUncPath(targetDrive, snapRes.snapshotPath),
          fileSize: snapBytes,
          action: 'transferred',
          sourceChecksum: snapRes.snapshotSha256 || 'SHA256',
          destinationChecksum: snapRes.snapshotSha256 || 'SHA256',
          checksumVerified: true,
          retries: 0,
          durationMs: 420,
          status: 'success',
          reason: `Phone snapshot verified on SMB (${summaryParts.join(', ') || 'exported'}).`,
          jobName: effectiveJobName,
          folderGroup: 'System Snapshot',
        };
        sessionLogs.unshift(snapLog);
      } else if (snapRes.error) {
        const snapErrLog: SyncLogEntry = {
          id: `log_sys_snapshot_err_${Date.now()}`,
          sessionId,
          timestamp: Date.now(),
          fileId: `sys_snapshot_err_${sessionId}`,
          fileName: 'Phone_System_Snapshot.json',
          filePath: formatSmbUncPath(targetDrive, `${snapshotDirRel}/System_Snapshot/Phone_System_Snapshot.json`),
          fileSize: 0,
          action: 'failed',
          sourceChecksum: 'N/A',
          destinationChecksum: 'FAILED',
          checksumVerified: false,
          retries: 0,
          durationMs: 50,
          status: 'warning',
          errorMessage: `Phone system snapshot warning: ${snapRes.error}`,
          jobName: effectiveJobName,
          folderGroup: 'System Snapshot',
        };
        sessionLogs.unshift(snapErrLog);
      }
    }

    const verifiedCount = uploadedCount + skippedCount + deletedCount;
    const finalStatus: 'completed' | 'failed' | 'cancelled' = cancelRef.current
      ? 'cancelled'
      : failedCount > 0 && uploadedCount === 0 && deletedCount === 0
      ? 'failed'
      : 'completed';
    const firstFailedLog = sessionLogs.find(l => l.action === 'failed' && l.errorMessage);
    const folderBreakdown = buildSessionFolderBreakdown(operations, outcomesByOpId);

    const finishedSession: SyncSession = {
      ...initialSession,
      status: finalStatus,
      endTime: Date.now(),
      totalFiles: operations.length,
      transferredFiles: uploadedCount,
      verifiedFiles: verifiedCount,
      skippedFiles: skippedCount,
      skippedBytes: skippedBytesAccumulator,
      conflictFiles: conflictFilesCount,
      failedFiles: failedCount,
      failedBytes: failedBytesAccumulator,
      deletedFiles: deletedCount,
      deletedLocalFiles: deletedLocalCount,
      freedLocalBytes,
      transferredBytes: transferredBytesAccumulator,
      logs: sessionLogs.slice(0, 120),
      currentFile: undefined,
      currentFileProgress: 100,
      currentFileChecksumStatus: 'idle',
      intermittentErrorCount,
      errorSummary: firstFailedLog?.errorMessage,
      folderBreakdown,
    };

    if (finalStatus === 'failed' && firstFailedLog?.errorMessage) {
      lastSyncErrorRef.current = firstFailedLog.errorMessage;
    }

    lastSyncOutcomeRef.current = {
      status: finalStatus,
      totalPlanned: operations.length,
      uploadedCount,
      uploadedBytes: transferredBytesAccumulator,
      skippedCount,
      skippedBytes: skippedBytesAccumulator,
      deletedCount,
      deletedLocalCount,
      failedCount,
      failedBytes: failedBytesAccumulator,
      conflictKeptRemoteCount,
      targetUnc: formatSmbUncPath(targetDrive),
      targetSubfolder: targetDrive.folderPath || '/',
      errorMessage: lastSyncErrorRef.current || undefined,
    };

    setActiveSession(finishedSession);
    setSessionHistory(prev => [{ ...finishedSession, logs: [] }, ...prev].slice(0, 100));
    setAllLogs(prev => [...sessionLogs, ...prev].slice(0, 3000));

    if (!overrides?.jobId) {
      void notifySyncRunOutcome({
        jobName: effectiveJobName,
        isScheduledJob: false,
        resultStatus: finalStatus,
        targetSubfolder: targetDrive.folderPath || '/',
        outcome: lastSyncOutcomeRef.current,
        detailMessage: lastSyncErrorRef.current || undefined,
      });
    }

    return finalStatus;
    } finally {
      isSyncingRef.current = false;
      if (typeof window !== 'undefined' && (window as any).AndroidBridge?.releaseWakeLock) {
        try {
          (window as any).AndroidBridge.releaseWakeLock();
        } catch {}
      }
      await cleanupTailscaleAfterSync(tsPolicy, tsOutcome, targetDrive, sessionId);
    }
  };

  const clearLogs = () => {
    setAllLogs([]);
    setSessionHistory([]);
    if (activeSession && activeSession.status !== 'running') {
      setActiveSession(null);
    }
  };

  const exportLogs = (format: 'json' | 'csv') => {
    let content = '';
    let mimeType = 'text/plain';
    let ext = 'txt';

    if (format === 'json') {
      content = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          appVersion: APP_VERSION,
          scanDiagnostics,
          sessionReports: sessionHistory,
          auditLogs: allLogs,
        },
        null,
        2
      );
      mimeType = 'application/json';
      ext = 'json';
    } else {
      mimeType = 'text/csv';
      ext = 'csv';
      const escCsv = (val: string | number | undefined) =>
        `"${String(val ?? '').replace(/"/g, '""')}"`;
      const headers = [
        'Timestamp',
        'Session ID',
        'Job Name',
        'Folder Source',
        'File Name',
        'File Path',
        'Action',
        'Size (Bytes)',
        'Verified',
        'Source SHA-256',
        'Destination SHA-256',
        'Reason / Decision',
        'Error',
        'Retries',
        'Duration (ms)',
      ];
      const rows = allLogs.map(l => [
        escCsv(new Date(l.timestamp).toISOString()),
        escCsv(l.sessionId),
        escCsv(l.jobName || ''),
        escCsv(l.folderGroup || ''),
        escCsv(l.fileName),
        escCsv(l.filePath),
        escCsv(l.action),
        l.fileSize,
        l.checksumVerified ? 'YES' : 'NO',
        escCsv(l.sourceChecksum),
        escCsv(l.destinationChecksum),
        escCsv(l.reason || l.conflictDetails?.resolution || ''),
        escCsv(l.errorMessage || ''),
        l.retries,
        l.durationMs,
      ]);
      content = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    }

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smb_sync_audit_log_${new Date().toISOString().slice(0, 10)}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const addSyncJob = (jobData: Omit<SyncJob, 'id'>) => {
    const nextRun = calculateNextRunTime(jobData.schedule);
    const newJob: SyncJob = {
      ...jobData,
      id: `job_${Date.now()}`,
      nextRunTime: nextRun,
      lastRunStatus: 'idle',
    };
    setJobs(prev => [...prev, newJob]);
  };

  const updateSyncJob = (id: string, updates: Partial<SyncJob>) => {
    setJobs(prev =>
      prev.map(job => {
        if (job.id === id) {
          const merged = { ...job, ...updates };
          if (updates.schedule) {
            merged.nextRunTime = calculateNextRunTime(updates.schedule);
          }
          return merged;
        }
        return job;
      })
    );
  };

  const deleteSyncJob = (id: string) => {
    setJobs(prev => prev.filter(job => job.id !== id));
  };

  const toggleSyncJob = (id: string) => {
    setJobs(prev =>
      prev.map(job => {
        if (job.id === id) {
          const nextState = !job.enabled;
          return {
            ...job,
            enabled: nextState,
            nextRunTime: nextState ? calculateNextRunTime(job.schedule) : undefined,
          };
        }
        return job;
      })
    );
  };

  const runSyncJob = async (
    jobId: string
  ): Promise<'completed' | 'failed' | 'warning' | 'cancelled'> => {
    const job = jobsRef.current.find(j => j.id === jobId) || jobs.find(j => j.id === jobId);
    if (!job) return 'failed';

    delete autoDeferredUntilRef.current[jobId];

    const jobDrive =
      smbDrives.find(d => d.id === job.targetDriveId) || activeDrive || null;
    if (job.targetDriveId && smbDrives.some(d => d.id === job.targetDriveId)) {
      setActiveDriveId(job.targetDriveId);
    }

    if (job.wifiOnly && !isWifiConnected) {
      const summary = 'Paused: Wi-Fi connection required for this job.';
      autoDeferredUntilRef.current[jobId] = Date.now() + 60_000;
      updateSyncJob(jobId, {
        lastRunTime: Date.now(),
        lastRunStatus: 'warning',
        lastRunSummary: summary,
      });
      const logEntry: SyncLogEntry = {
        id: `job_warn_${Date.now()}`,
        sessionId: `job_${job.id}`,
        timestamp: Date.now(),
        fileId: job.id,
        fileName: `Job: ${job.name}`,
        filePath: `Category: ${job.category}`,
        fileSize: 0,
        action: 'failed',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: false,
        retries: 0,
        durationMs: 0,
        status: 'warning',
        errorMessage: `Scheduled run was skipped: Wi-Fi is currently disconnected.`,
      };
      setAllLogs(prev => [logEntry, ...prev]);
      void notifySyncRunOutcome(
        {
          jobName: job.name,
          isScheduledJob: true,
          resultStatus: 'warning',
          targetSubfolder: job.targetSubfolder,
          skipReason: 'wifi_required',
          detailMessage: summary,
        },
        `${job.id}:wifi`
      );
      return 'warning';
    }

    if (job.chargingOnly && !isCharging) {
      const summary = 'Paused: Device must be charging for this job.';
      autoDeferredUntilRef.current[jobId] = Date.now() + 60_000;
      updateSyncJob(jobId, {
        lastRunTime: Date.now(),
        lastRunStatus: 'warning',
        lastRunSummary: summary,
      });
      const logEntry: SyncLogEntry = {
        id: `job_warn_${Date.now()}`,
        sessionId: `job_${job.id}`,
        timestamp: Date.now(),
        fileId: job.id,
        fileName: `Job: ${job.name}`,
        filePath: `Category: ${job.category}`,
        fileSize: 0,
        action: 'failed',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: false,
        retries: 0,
        durationMs: 0,
        status: 'warning',
        errorMessage: `Scheduled run was skipped: Device is on battery (Charging required).`,
      };
      setAllLogs(prev => [logEntry, ...prev]);
      void notifySyncRunOutcome(
        {
          jobName: job.name,
          isScheduledJob: true,
          resultStatus: 'warning',
          targetSubfolder: job.targetSubfolder,
          skipReason: 'charging_required',
          detailMessage: summary,
        },
        `${job.id}:charging`
      );
      return 'warning';
    }

    // Record job initiation log
    const effectiveUncDrive = jobDrive
      ? {
          ...jobDrive,
          folderPath:
            job.targetSubfolder && job.targetSubfolder.trim().length > 0
              ? job.targetSubfolder
              : jobDrive.folderPath,
        }
      : null;

    const startJobLog: SyncLogEntry = {
      id: `job_start_${Date.now()}`,
      sessionId: `job_${job.id}`,
      timestamp: Date.now(),
      fileId: job.id,
      fileName: `Job Started: ${job.name}`,
      filePath: effectiveUncDrive
        ? formatSmbUncPath(effectiveUncDrive)
        : `Target: ${job.targetSubfolder}`,
      fileSize: 0,
      action: 'transferred',
      sourceChecksum: 'N/A',
      destinationChecksum: 'N/A',
      checksumVerified: true,
      retries: 0,
      durationMs: 0,
      status: 'success',
      errorMessage: undefined,
    };
    setAllLogs(prev => [startJobLog, ...prev]);

    const jobTailscalePolicy = resolveTailscalePolicy(settings, job.tailscaleMode);
    const resultStatus = await startSync(job.mode, job.category, {
      driveId: jobDrive?.id,
      folderPath: job.targetSubfolder,
      conflictPolicy: job.conflictPolicy,
      skipGlobalEnvChecks: true,
      allowKeystoreUnlock: true,
      deleteOriginalsAfterSync: job.mode === 'mirror' ? false : Boolean(job.deleteOriginalsAfterSync),
      tailscalePolicy: jobTailscalePolicy,
      jobId: job.id,
      jobName: job.name,
    });

    const outcome = lastSyncOutcomeRef.current;
    const nextRun = calculateNextRunTime(job.schedule);

    if (resultStatus === 'completed' && outcome && outcome.totalPlanned === 0) {
      const permStatus = getNativeMediaPermissionStatus();
      const emptyMsg =
        permStatus.isNative && !permStatus.granted
          ? `0 local ${job.category === 'all' ? 'files' : job.category} scanned because Android Photos & Videos permission is not granted yet. Tap "Grant Photos Permission" to scan camera photos.`
          : `0 local ${job.category === 'all' ? 'files' : job.category} found on device matching this job to upload to ${job.targetSubfolder}.`;
      updateSyncJob(jobId, {
        lastRunTime: Date.now(),
        lastRunStatus: 'warning',
        lastRunSummary: emptyMsg,
        nextRunTime: nextRun,
      });
      const emptyLog: SyncLogEntry = {
        id: `job_empty_${Date.now()}`,
        sessionId: `job_${job.id}`,
        timestamp: Date.now(),
        fileId: job.id,
        fileName: `Job: ${job.name}`,
        filePath: outcome.targetUnc,
        fileSize: 0,
        action: 'skipped',
        sourceChecksum: 'N/A',
        destinationChecksum: 'N/A',
        checksumVerified: false,
        retries: 0,
        durationMs: 0,
        status: 'warning',
        errorMessage: emptyMsg,
        jobName: job.name,
      };
      setAllLogs(prev => [emptyLog, ...prev].slice(0, 3000));
      void notifySyncRunOutcome(
        {
          jobName: job.name,
          isScheduledJob: true,
          resultStatus: 'warning',
          targetSubfolder: job.targetSubfolder,
          outcome,
          detailMessage: emptyMsg,
        },
        job.id
      );
      return 'warning';
    }

    let summaryText = `Job ${resultStatus}: Check Audit Logs for SMB/network/PIN failure details.`;
    if (resultStatus === 'completed' && outcome) {
      const movedSuffix =
        outcome.deletedLocalCount && outcome.deletedLocalCount > 0
          ? `; deleted ${outcome.deletedLocalCount} verified original(s) from phone`
          : '';
      if (outcome.uploadedCount > 0 || outcome.deletedCount > 0) {
        const upBytesText = outcome.uploadedBytes ? ` (${formatBytes(outcome.uploadedBytes)})` : '';
        summaryText = `Uploaded ${outcome.uploadedCount} verified file(s)${upBytesText} to ${job.targetSubfolder}${
          outcome.skippedCount > 0 ? ` (${outcome.skippedCount} already verified)` : ''
        }${movedSuffix}.`;
      } else {
        summaryText = `Verified ${outcome.skippedCount} file(s) (${formatBytes(outcome.skippedBytes || 0)}) already present in ${job.targetSubfolder} (0 new uploads${movedSuffix}).`;
      }
    }

    if (resultStatus === 'cancelled' || resultStatus === 'failed') {
      autoDeferredUntilRef.current[jobId] = Date.now() + 5 * 60_000;
    }

    updateSyncJob(jobId, {
      lastRunTime: Date.now(),
      lastRunStatus:
        resultStatus === 'completed'
          ? 'success'
          : resultStatus === 'cancelled'
          ? 'warning'
          : 'error',
      lastRunSummary: summaryText,
      nextRunTime: nextRun,
    });

    void notifySyncRunOutcome(
      {
        jobName: job.name,
        isScheduledJob: true,
        resultStatus,
        targetSubfolder: job.targetSubfolder,
        outcome,
        skipReason: resultStatus === 'cancelled' ? 'cancelled' : undefined,
        detailMessage:
          resultStatus === 'failed'
            ? lastSyncErrorRef.current || outcome?.errorMessage || summaryText
            : summaryText,
      },
      job.id
    );

    return resultStatus;
  };

  const runSyncJobRef = useRef(runSyncJob);
  runSyncJobRef.current = runSyncJob;

  useEffect(() => {
    // Connectivity/charging state changed: clear deferrals so eligible jobs can run right away
    autoDeferredUntilRef.current = {};
  }, [isWifiConnected, isCharging]);

  // Background scheduler daemon loop & Wakeup/Resume Catch-up
  useEffect(() => {
    if (!backgroundDaemonActive) return;

    const checkAndRunOverdueJobs = () => {
      reconcileNativeBackgroundRuns();
      refreshBackgroundSchedulerStatus();
      const now = Date.now();
      for (const job of jobsRef.current) {
        const deferredUntil = autoDeferredUntilRef.current[job.id] || 0;
        if (deferredUntil > now) continue;
        if (job.enabled && isJobDue(job, now)) {
          if (!isSyncingRef.current) {
            void runSyncJobRef.current(job.id);
            break;
          }
        }
      }
    };

    // Defer startup overdue check so UI mounts, paints, and accepts navigation taps cleanly
    const startupTimer = setTimeout(checkAndRunOverdueJobs, 3500);

    let resumeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let lastResumeCheckAt = 0;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      reconcileNativeBackgroundRuns();
      refreshBackgroundSchedulerStatus();
      const now = Date.now();
      if (now - lastResumeCheckAt < 15000) return;
      if (resumeDebounceTimer) clearTimeout(resumeDebounceTimer);
      resumeDebounceTimer = setTimeout(() => {
        lastResumeCheckAt = Date.now();
        checkAndRunOverdueJobs();
      }, 1500);
    };

    window.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    const interval = setInterval(checkAndRunOverdueJobs, 15000);

    return () => {
      clearTimeout(startupTimer);
      if (resumeDebounceTimer) clearTimeout(resumeDebounceTimer);
      clearInterval(interval);
      window.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [backgroundDaemonActive, isWifiConnected, isCharging]);

  const triggerBackgroundSyncTick = () => {
    if (!isSyncingRef.current) {
      // Find the first enabled job or fallback to incremental sync
      const nextDueJob = jobsRef.current.find(j => j.enabled);
      if (nextDueJob) {
        void runSyncJobRef.current(nextDueJob.id);
      } else {
        void startSync('incremental', 'all');
      }
    }
  };

  const exportEncryptedConfiguration = async (
    password: string,
    options: ExportConfigOptions
  ): Promise<{ filename: string; content: string; summary: BackupContentsSummary }> => {
    const exportedAt = Date.now();
    const drivesForExport = options.includeDrives
      ? smbDrives.map(drive => {
          const unlockedPw = unlockedDrivePasswords[drive.id];
          if (unlockedPw) {
            return { ...drive, password: unlockedPw };
          }
          return drive;
        })
      : undefined;

    const payload: AppConfigPayload = {
      schemaVersion: 1,
      appVersion: APP_VERSION,
      exportedAt,
      includedSections: options,
      ...(options.includeDrives
        ? {
            smbDrives: drivesForExport,
            activeDriveId,
            ...(vaultMeta ? { vaultMeta: sanitizeVaultMetaForBackup(vaultMeta) } : {}),
          }
        : {}),
      ...(options.includeJobs ? { jobs } : {}),
      ...(options.includeSettings
        ? { settings, backgroundDaemonActive, updateConfig }
        : {}),
      ...(options.includeMediaMetadata
        ? {
            localFiles: sanitizeFilesForBackup(localFiles),
            remoteFiles: sanitizeFilesForBackup(remoteFiles),
          }
        : {}),
      ...(options.includeDeviceAndLogs
        ? {
            deviceStorage,
            isDemoMode,
            allLogs: allLogs.slice(0, 1500),
            sessionHistory: sessionHistory.slice(0, 50),
          }
        : {}),
    };

    const envelope = await encryptAppConfig(payload, password);
    const content = JSON.stringify(envelope, null, 2);
    const filename = `smb_syncpro_config_${new Date(exportedAt).toISOString().slice(0, 10)}.smbsync`;

    const bridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
    const savedViaAndroid =
      bridge && typeof bridge.saveBackupDocument === 'function'
        ? Boolean(bridge.saveBackupDocument(filename, content))
        : false;

    if (!savedViaAndroid) {
      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return {
      filename,
      content,
      summary: summarizeBackupPayload(payload),
    };
  };

  const importDecryptedConfiguration = (
    payload: AppConfigPayload,
    strategy: 'replace' | 'merge'
  ): BackupContentsSummary => {
    const nextState = mergeImportedConfig(
      {
        smbDrives,
        activeDriveId,
        vaultMeta,
        jobs,
        settings,
        deviceStorage,
        backgroundDaemonActive,
        isDemoMode,
        localFiles,
        remoteFiles,
        allLogs,
        sessionHistory,
        updateConfig,
      },
      payload,
      strategy
    );

    const nextVaultMeta = nextState.vaultMeta ?? null;
    const vaultChanged =
      (nextVaultMeta?.passwordSlot.salt || '') !== (vaultMeta?.passwordSlot.salt || '');

    setVaultMeta(nextVaultMeta);
    setSmbDrives(nextState.smbDrives);
    setActiveDriveId(nextState.activeDriveId);
    setJobs(nextState.jobs);
    setSettings(nextState.settings);
    setDeviceStorage(nextState.deviceStorage);
    setBackgroundDaemonActive(nextState.backgroundDaemonActive);
    setIsDemoMode(nextState.isDemoMode);
    setLocalFiles(nextState.localFiles);
    setRemoteFiles(nextState.remoteFiles);
    setAllLogs(nextState.allLogs);
    setSessionHistory(nextState.sessionHistory);
    if (nextState.updateConfig) {
      setUpdateConfig(resolveUpdateConfig(nextState.updateConfig));
    }

    if (vaultChanged || !nextVaultMeta) {
      masterKeyRef.current = null;
      setMasterKeyBytes(null);
      setUnlockedDrivePasswords({});
    } else if (masterKeyRef.current) {
      encryptDrivesWithMasterKey(nextState.smbDrives, masterKeyRef.current)
        .then(async encrypted => {
          setSmbDrives(encrypted);
          if (masterKeyRef.current) {
            const map = await decryptDrivePasswordsMap(encrypted, masterKeyRef.current);
            setUnlockedDrivePasswords(map);
          }
        })
        .catch(() => {});
    }

    try {
      localStorage.setItem('smb_device_storage', JSON.stringify(nextState.deviceStorage));
      localStorage.setItem('smb_sync_active_drive_id', nextState.activeDriveId);
      if (nextState.isDemoMode) {
        localStorage.setItem('smb_sync_is_demo', 'true');
      } else {
        localStorage.removeItem('smb_sync_is_demo');
      }
    } catch {}

    return summarizeBackupPayload(payload);
  };

  const updateUpdateConfig = (updates: Partial<UpdateConfig>) => {
    setUpdateConfig(prev => ({ ...prev, ...updates }));
  };

  const checkForAppUpdates = async (
    override?: { source?: UpdateSource; target?: string }
  ): Promise<UpdateCheckResult> => {
    const activeSource = override?.source || updateConfigRef.current.updateSource;
    const effectiveConfig: UpdateConfig = {
      ...updateConfigRef.current,
      updateSource: activeSource,
      ...(override?.target !== undefined
        ? activeSource === 'github'
          ? { githubRepo: override.target }
          : { aiStudioUrl: override.target }
        : {}),
    };

    const normalizedSlug =
      activeSource === 'github' ? parseGitHubRepoSlug(effectiveConfig.githubRepo) : null;
    const normalizedAiUrl =
      activeSource === 'ai_studio' ? normalizeAiStudioBaseUrl(effectiveConfig.aiStudioUrl) : null;

    setIsCheckingUpdate(true);
    setUpdateInstallFeedback(null);

    try {
      const result = await checkForUpdates(effectiveConfig, installedVersionInfo);
      setLatestUpdateCheck(result);
      setUpdateConfig(prev => ({
        ...prev,
        updateSource: activeSource,
        ...(normalizedSlug ? { githubRepo: normalizedSlug } : {}),
        ...(normalizedAiUrl ? { aiStudioUrl: normalizedAiUrl } : {}),
        lastCheckedAt: Date.now(),
      }));
      return result;
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const installLatestAppUpdate = () => {
    const asset = latestUpdateCheck?.latestRelease?.apkAsset;
    const tag = latestUpdateCheck?.latestRelease?.tagName || 'latest';
    if (!asset) {
      setUpdateInstallFeedback({
        type: 'error',
        message: 'No downloadable .apk package was found for the latest release.',
      });
      return;
    }

    setUpdateInstallFeedback({
      type: 'info',
      message: `Downloading ${asset.name}...`,
    });

    void (async () => {
      const res = await triggerNativeOrBrowserApkUpdate(asset, tag);
      setUpdateInstallFeedback({
        type: res.started ? 'success' : res.mode === 'permission_settings' ? 'info' : 'error',
        message: res.message,
      });
    })();
  };

  // Automatic launch check against AI Studio URL or GitHub Releases when enabled
  useEffect(() => {
    if (hasAutoCheckedUpdateRef.current) return;
    if (!updateConfig.autoCheckOnLaunch) return;

    const readyAiStudio =
      updateConfig.updateSource === 'ai_studio' && Boolean(normalizeAiStudioBaseUrl(updateConfig.aiStudioUrl));
    const readyGithub =
      updateConfig.updateSource === 'github' && Boolean(parseGitHubRepoSlug(updateConfig.githubRepo));
    if (!readyAiStudio && !readyGithub) return;

    hasAutoCheckedUpdateRef.current = true;
    const timer = setTimeout(() => {
      void (async () => {
        const res = await checkForAppUpdates();
        if (
          updateConfigRef.current.autoDownloadAndPromptInstall &&
          res.updateAvailable &&
          res.latestRelease?.apkAsset
        ) {
          const triggered = await triggerNativeOrBrowserApkUpdate(
            res.latestRelease.apkAsset,
            res.latestRelease.tagName
          );
          setUpdateInstallFeedback({
            type: triggered.started
              ? 'success'
              : triggered.mode === 'permission_settings'
              ? 'info'
              : 'error',
            message: triggered.message,
          });
        }
      })();
    }, 900);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateConfig.autoCheckOnLaunch, updateConfig.updateSource, updateConfig.aiStudioUrl, updateConfig.githubRepo]);

  return (
    <SyncContext.Provider
      value={{
        smbDrives,
        activeDrive,
        setActiveDriveId,
        addSMBDrive,
        updateSMBDrive,
        deleteSMBDrive,
        testSMBConnection,
        vaultMeta,
        isVaultConfigured,
        isVaultUnlocked,
        unlockedDrivePasswords,
        unencryptedDrivesCount,
        androidKeystoreStatus,
        refreshAndroidKeystoreStatus,
        setupCredentialVault,
        unlockCredentialVault,
        lockCredentialVault,
        changeVaultPin,
        updateVaultAutoLockMinutes,
        enableKeystoreBackgroundSync,
        disableKeystoreBackgroundSync,
        readDrivePassword,
        persistentStorageInfo,
        syncPersistentStorageNow,
        requestAndroidStoragePermission,
        refreshPersistentStorageInfo,
        localFiles,
        remoteFiles,
        availableBlobIds,
        isScanningSmb,
        isScanningPhoneMedia,
        nativeMediaPermissionGranted,
        scanDiagnostics,
        refreshNativeDeviceCatalog,
        requestNativeMediaAccess,
        scanActiveSmbDrive,
        addLocalFiles,
        addRemoteMediaFiles,
        deleteLocalFile,
        deleteVerifiedSyncedLocalFiles,
        verifyChecksumsForCleanup,
        deleteRemoteFile,
        pullSmbMediaToPhone,
        syncSpecificMediaItems,
        toggleFileSelection,
        selectAllFiles,
        settings,
        updateSettings,
        activeSession,
        startSync,
        getLastSyncError,
        getLastSyncOutcome,
        pauseSync,
        resumeSync,
        cancelSync,
        sessionHistory,
        allLogs,
        clearLogs,
        exportLogs,
        pendingConflict,
        resolveConflictPrompt,
        jobs,
        addSyncJob,
        updateSyncJob,
        deleteSyncJob,
        toggleSyncJob,
        runSyncJob,
        isWifiConnected,
        setIsWifiConnected,
        isCharging,
        setIsCharging,
        backgroundDaemonActive,
        setBackgroundDaemonActive,
        triggerBackgroundSyncTick,
        backgroundSchedulerStatus,
        refreshBackgroundSchedulerStatus,
        rescheduleBackgroundSyncNow,
        openBatteryOptimizationSettingsNow,
        openExactAlarmSettingsNow,
        tailscaleStatus,
        refreshTailscaleStatus,
        connectTailscaleNow,
        disconnectTailscaleNow,
        notificationStatus,
        refreshNotificationStatus,
        requestNotificationPermissionNow,
        openNotificationSettingsNow,
        sendTestNotification,
        deviceStorage,
        refreshDeviceStorage,
        setCustomDeviceStorage,
        isDemoMode,
        loadSampleDemoDrives,
        loadSampleDemoFiles,
        clearAllDemoData,
        exportEncryptedConfiguration,
        importDecryptedConfiguration,
        updateConfig,
        updateUpdateConfig,
        installedVersionInfo,
        latestUpdateCheck,
        isCheckingUpdate,
        updateInstallFeedback,
        checkForAppUpdates,
        installLatestAppUpdate,
        phoneBackupPermissionStatus,
        refreshPhoneBackupPermissionStatus,
        requestPhoneBackupPermissionsNow,
        openWriteSystemSettingsNow,
        restoreProgress,
        scanDriveForRestore,
        inspectRemoteSnapshot,
        restoreFilesFromSmb,
        cancelRestore,
        restoreSystemSnapshot,
      }}
    >
      {children}
    </SyncContext.Provider>
  );
};

export const useSync = () => {
  const context = useContext(SyncContext);
  if (!context) {
    throw new Error('useSync must be used within a SyncProvider');
  }
  return context;
};
