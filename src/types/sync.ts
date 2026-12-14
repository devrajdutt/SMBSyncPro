export type SyncMode = 'incremental' | 'mirror' | 'full_backup' | 'selective';

export type SyncCategory = 'all' | 'photos' | 'documents' | 'backup' | 'custom';

export type ConflictPolicy = 'keep_newer' | 'keep_local' | 'keep_remote' | 'keep_both' | 'ask_user';

export type ChecksumAlgorithm = 'SHA-256' | 'MD5' | 'CRC32';

export interface MediaMetadata {
  width?: number;
  height?: number;
  durationSeconds?: number;
  cameraModel?: string;
  lens?: string;
  iso?: number;
  aperture?: string;
  shutterSpeed?: string;
  focalLength?: string;
  locationName?: string;
  takenAt?: number;
  sourceOrigin?: 'phone_camera' | 'phone_screenshots' | 'external_camera' | 'drone_cam' | 'shared_family';
  sourceLabel?: string;
}

export interface FileItem {
  id: string;
  name: string;
  path: string;
  size: number;
  modifiedAt: number;
  category: 'photos' | 'documents' | 'backup' | 'other';
  mimeType: string;
  checksum: string; // Hex SHA-256
  thumbnailUrl?: string;
  selected?: boolean;
  isDeletedOnLocal?: boolean;
  mediaMetadata?: MediaMetadata;
  /** Epoch ms when file existence & bytes were actually verified on the target SMB share */
  smbVerifiedAt?: number;
  /** Target drive id where this remote copy was verified */
  smbDriveId?: string;
  /** Exact path inside the SMB share (including configured drive folderPath) */
  smbFullPath?: string;
  /** Android content:// URI or native filesystem path for direct streaming over SMB */
  nativeUri?: string;
}

export type MediaLocationState = 'backed_up' | 'phone_only' | 'smb_only' | 'conflict';

export interface MediaItemRecord {
  id: string;
  key: string;
  name: string;
  mediaType: 'image' | 'video';
  mimeType: string;
  size: number;
  modifiedAt: number;
  takenAt: number;
  locationState: MediaLocationState;
  phoneFile?: FileItem;
  smbFile?: FileItem;
  phonePath?: string;
  smbPath?: string;
  thumbnailUrl?: string;
  checksumPhone?: string;
  checksumSmb?: string;
  metadata: MediaMetadata;
  sourceOrigin: NonNullable<MediaMetadata['sourceOrigin']>;
  sourceLabel: string;
}

export interface MediaVaultSummary {
  totalItems: number;
  backedUpCount: number;
  phoneOnlyCount: number;
  smbOnlyCount: number;
  conflictCount: number;
  totalPhoneCount: number;
  totalSmbCount: number;
  photosCount: number;
  videosCount: number;
  phoneOnlyBytes: number;
  backedUpBytes: number;
  smbOnlyBytes: number;
  allPhoneBackedUp: boolean;
  backupCoveragePercent: number;
  sources: Array<{ origin: string; label: string; count: number }>;
}

export interface EncryptedSecretEnvelope {
  v: 1;
  alg: 'AES-256-GCM';
  iv: string; // Base64 12-byte random IV
  ciphertext: string; // Base64 ciphertext + GCM tag
}

export interface PasswordKeySlot {
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string; // Base64 16-byte salt
  iv: string; // Base64 12-byte IV
  wrappedKey: string; // Base64 AES-256-GCM wrapped 32-byte master key
}

export interface CredentialVaultMetadata {
  version: 1;
  authMethod?: 'pin';
  createdAt: number;
  updatedAt: number;
  autoLockMinutes: number; // 0 = lock immediately on reload, >0 = idle timeout, -1 = manual
  passwordSlot: PasswordKeySlot;
  keyCheck: EncryptedSecretEnvelope;
  /** When true, a sealed copy of the vault master key is stored in Android Keystore for unattended scheduled syncs while UI stays PIN-locked */
  keystoreBackgroundSync?: boolean;
}

export interface PersistentStorageInfo {
  isNativeAndroid: boolean;
  primaryPath: string;
  fallbackPath: string;
  externalWritable: boolean;
  hasSavedSnapshot: boolean;
  savedBytes: number;
  lastSavedAt?: number;
  activeBackend: 'android_external_documents' | 'android_internal_mirror' | 'browser_local_storage';
  needsStoragePermission?: boolean;
}

export interface SMBDriveConfig {
  id: string;
  name: string;
  host: string;
  share: string;
  folderPath: string;
  port: number;
  domain: string;
  username: string;
  /** Volatile or legacy unencrypted password. Stripped from localStorage when encryptedPassword is stored. */
  password?: string;
  /** True when this drive requires/stores a non-empty SMB password. */
  hasPassword?: boolean;
  /** AES-256-GCM encrypted SMB password protected by the Credential Vault master key. */
  encryptedPassword?: EncryptedSecretEnvelope;
  isGuest: boolean;
  smbDialect: 'SMB 3.1.1' | 'SMB 3.0' | 'SMB 2.1';
  connected: boolean;
  latencyMs: number;
  totalSpaceBytes: number;
  freeSpaceBytes: number;
  lastProbeTime?: number;
}

export type ScheduleType = 'interval' | 'daily' | 'weekly' | 'manual';

export interface JobSchedule {
  type: ScheduleType;
  intervalMinutes?: number; // e.g. 15, 30, 60, 240, 720
  timeOfDay?: string; // "HH:MM" e.g. "02:00"
  daysOfWeek?: number[]; // [0..6] where 0 = Sunday
}

export interface SyncJob {
  id: string;
  name: string;
  description?: string;
  enabled: boolean;
  category: SyncCategory;
  mode: SyncMode;
  targetDriveId: string;
  targetSubfolder: string;
  conflictPolicy: ConflictPolicy;
  schedule: JobSchedule;
  wifiOnly: boolean;
  chargingOnly: boolean;
  /** When true (and mode !== 'mirror'), delete phone originals after SHA-256 verified transfer to SMB */
  deleteOriginalsAfterSync?: boolean;
  /** Tailscale VPN automation override for this scheduled job */
  tailscaleMode?: 'inherit' | 'connect_and_disconnect' | 'connect_only' | 'off';
  selectedFileIds?: string[];
  lastRunTime?: number;
  lastRunStatus?: 'idle' | 'success' | 'warning' | 'error';
  lastRunSummary?: string;
  nextRunTime?: number;
}

export interface SyncSettings {
  mode: SyncMode;
  category: SyncCategory;
  conflictPolicy: ConflictPolicy;
  checksumAlgorithm: ChecksumAlgorithm;
  autoRetryOnDisconnect: boolean;
  maxRetries: number;
  retryDelaySeconds: number;
  syncOnWifiOnly: boolean;
  wifiSsid: string;
  syncOnChargingOnly: boolean;
  backgroundSyncEnabled: boolean;
  backgroundIntervalMinutes: number;
  bandwidthLimitKbps: number; // 0 = unlimited
  deleteToTrashFirst: boolean;
  notifyOnComplete: boolean;
  notifyWhenFilesUploaded?: boolean;
  notifyWhenNoChanges?: boolean;
  notifyOnErrors?: boolean;
  notifyOnSkippedOrPaused?: boolean;
  notifyForManualSyncs?: boolean;
  simulateIntermittentNetwork: boolean; // Interactive toggle for testing resilience
  autoConnectTailscale?: boolean;
  autoDisconnectTailscale?: boolean;
  tailscaleDisconnectOnlyIfStartedByApp?: boolean;
  includeMessagingMedia?: boolean;
  includeDownloadMediaInPhotos?: boolean;
  includeDownloadsInFullSync?: boolean;
  logSkippedFiles?: boolean;
  phoneBackupOptions?: PhoneBackupOptions;
}

export interface PhoneBackupOptions {
  includeContacts: boolean;
  includeSms: boolean;
  includeCallLogs: boolean;
  includeSystemSettings: boolean;
  includeAppInventory: boolean;
  includeUserApks: boolean;
}

export interface ScanDiagnostics {
  scannedAt: number;
  rawCandidates: number;
  duplicatePathsRemoved: number;
  excludedCacheOrTrashCount: number;
  excludedMessagingCount: number;
  excludedMessagingBytes: number;
  indexedFileCount: number;
  indexedTotalBytes: number;
  includeMessagingMedia: boolean;
  includeDownloadMediaInPhotos: boolean;
  includeDownloadsInFullSync: boolean;
}

export interface SyncSessionFolderBreakdown {
  folderGroup: string;
  label: string;
  totalCount: number;
  totalBytes: number;
  uploadedCount: number;
  uploadedBytes: number;
  skippedCount: number;
  skippedBytes: number;
  failedCount: number;
}

export interface SyncLogEntry {
  id: string;
  sessionId: string;
  timestamp: number;
  fileId: string;
  fileName: string;
  filePath: string;
  fileSize: number;
  action: 'transferred' | 'skipped' | 'deleted_remote' | 'deleted_local' | 'conflict_resolved' | 'failed' | 'quarantined';
  sourceChecksum: string;
  destinationChecksum: string;
  checksumVerified: boolean;
  conflictDetails?: {
    policyApplied: ConflictPolicy;
    resolution: string;
  };
  retries: number;
  durationMs: number;
  status: 'success' | 'warning' | 'error';
  errorMessage?: string;
  reason?: string;
  jobName?: string;
  folderGroup?: string;
}

export interface SyncSession {
  id: string;
  startTime: number;
  endTime?: number;
  mode: SyncMode;
  category: SyncCategory;
  status: 'idle' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  totalFiles: number;
  transferredFiles: number;
  verifiedFiles: number;
  failedFiles: number;
  deletedFiles: number;
  totalBytes: number;
  transferredBytes: number;
  currentFile?: string;
  currentFileProgress?: number; // 0 to 100
  currentFileChecksumStatus?: 'idle' | 'hashing_source' | 'transferring' | 'hashing_dest' | 'checksum_matched' | 'checksum_mismatch';
  speedBytesPerSec: number;
  logs: SyncLogEntry[];
  smbHost: string;
  smbShare: string;
  intermittentErrorCount: number;
  jobId?: string;
  jobName?: string;
  targetSubfolder?: string;
  targetUnc?: string;
  skippedFiles?: number;
  skippedBytes?: number;
  conflictFiles?: number;
  deletedLocalFiles?: number;
  freedLocalBytes?: number;
  failedBytes?: number;
  errorSummary?: string;
  folderBreakdown?: SyncSessionFolderBreakdown[];
}

export type PlannedActionType = 'UPLOAD' | 'SKIP' | 'DELETE_REMOTE' | 'CONFLICT';

export interface PlannedOperation {
  id: string;
  type: PlannedActionType;
  file: FileItem;
  remoteMatch?: FileItem;
  reason: string;
  targetPath: string;
}

export interface SyncOutcomeSummary {
  status: 'completed' | 'failed' | 'cancelled';
  totalPlanned: number;
  uploadedCount: number;
  uploadedBytes?: number;
  skippedCount: number;
  skippedBytes?: number;
  deletedCount: number;
  deletedLocalCount?: number;
  failedCount: number;
  failedBytes?: number;
  conflictKeptRemoteCount: number;
  targetUnc: string;
  targetSubfolder: string;
  errorMessage?: string;
}

export interface DeviceStorageStats {
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  isRealDevice: boolean;
  source: 'android_native' | 'storage_api' | 'user_configured' | 'sample';
}

export type CleanupMediaType = 'photos' | 'videos' | 'documents' | 'backup' | 'other';

export interface SyncedPhoneCleanupCriteria {
  types: CleanupMediaType[];
  dateFrom?: string;
  dateTo?: string;
  extensions?: string;
}

export interface PhoneBackupPermissionStatus {
  isNative: boolean;
  sdkInt?: number;
  contactsGranted: boolean;
  contactsReadGranted: boolean;
  contactsWriteGranted: boolean;
  callLogGranted: boolean;
  callLogReadGranted: boolean;
  callLogWriteGranted: boolean;
  smsReadGranted: boolean;
  writeSettingsGranted: boolean;
  allFilesAccessGranted: boolean;
  isDefaultSmsApp: boolean;
}

export interface PhoneSnapshotCounts {
  contacts: number;
  smsMessages: number;
  callLogs: number;
  systemSettingsKeys: number;
  installedApps: number;
}

export interface PhoneSystemSnapshotSummary {
  schema: string;
  exportedAt: number;
  deviceModel: string;
  androidVersion: string;
  sdkInt: number;
  privateAppDataNote?: string;
  counts: PhoneSnapshotCounts;
  installedApps: Array<{
    appName: string;
    packageName: string;
    versionName?: string;
    apkSize?: number;
  }>;
  systemPreferences: Record<string, string>;
}

export interface PhoneSystemSnapshotRestoreResult {
  success: boolean;
  contactsRestored: number;
  contactsSkipped: number;
  callLogsRestored: number;
  callLogsSkipped: number;
  settingsApplied: number;
  smsSavedCount: number;
  smsSavedPath?: string;
  warnings: string[];
  error?: string;
}

export type RestoreTargetMode = 'original_paths' | 'restored_folder';
export type RestoreConflictPolicy = 'skip' | 'overwrite' | 'rename';

export interface RestoreSessionProgress {
  status: 'idle' | 'scanning' | 'running' | 'completed' | 'failed' | 'cancelled';
  totalFiles: number;
  processedFiles: number;
  restoredFiles: number;
  skippedFiles: number;
  failedFiles: number;
  totalBytes: number;
  restoredBytes: number;
  currentFile?: string;
  errorSummary?: string;
}

export interface RestoreOutcomeSummary {
  status: 'completed' | 'failed' | 'cancelled';
  restoredCount: number;
  skippedCount: number;
  failedCount: number;
  restoredBytes: number;
  needsAllFilesAccess?: boolean;
  errors: string[];
}
