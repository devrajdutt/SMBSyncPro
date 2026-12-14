import {
  CredentialVaultMetadata,
  DeviceStorageStats,
  FileItem,
  SMBDriveConfig,
  SyncJob,
  SyncLogEntry,
  SyncSession,
  SyncSettings,
} from '../types/sync';
import { UpdateConfig, resolveUpdateConfig } from './appUpdater';

export const CONFIG_ENVELOPE_FORMAT = 'smb-syncpro-encrypted-config' as const;
export const CONFIG_ENVELOPE_VERSION = 1 as const;
export const CONFIG_KDF_ITERATIONS = 250_000;
const CONFIG_AAD_TEXT = 'SMB_SYNCPRO_CONFIG_V1';

export interface EncryptedConfigEnvelope {
  format: typeof CONFIG_ENVELOPE_FORMAT;
  version: typeof CONFIG_ENVELOPE_VERSION;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  salt: string;
  iv: string;
  ciphertext: string;
  exportedAt: number;
}

export interface ExportConfigOptions {
  includeDrives: boolean;
  includeJobs: boolean;
  includeSettings: boolean;
  includeMediaMetadata: boolean;
  includeDeviceAndLogs: boolean;
}

export interface AppConfigPayload {
  schemaVersion: 1;
  appVersion: string;
  exportedAt: number;
  includedSections: ExportConfigOptions;
  smbDrives?: SMBDriveConfig[];
  activeDriveId?: string;
  vaultMeta?: CredentialVaultMetadata;
  jobs?: SyncJob[];
  settings?: SyncSettings;
  deviceStorage?: DeviceStorageStats;
  backgroundDaemonActive?: boolean;
  isDemoMode?: boolean;
  localFiles?: FileItem[];
  remoteFiles?: FileItem[];
  allLogs?: SyncLogEntry[];
  sessionHistory?: SyncSession[];
  updateConfig?: UpdateConfig;
}

export interface BackupContentsSummary {
  drivesCount: number;
  jobsCount: number;
  hasSettings: boolean;
  localFilesCount: number;
  remoteFilesCount: number;
  logsCount: number;
  hasDeviceStorage: boolean;
  exportedAt: number;
  appVersion: string;
}

function getSubtleCrypto(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('Web Crypto API (AES-GCM / PBKDF2) is unavailable in this environment.');
  }
  return c.subtle;
}

function getRandomBytes(length: number): Uint8Array {
  const arr = new Uint8Array(length);
  globalThis.crypto.getRandomValues(arr);
  return arr;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const passwordBytes = new TextEncoder().encode(password);
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(passwordBytes),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

/**
 * Strips temporary browser blob: object URLs while keeping static asset thumbnails,
 * EXIF/camera mediaMetadata, paths, sizes, and SHA-256 checksums intact.
 */
export function sanitizeFilesForBackup(files: FileItem[]): FileItem[] {
  return files.map(file => {
    const thumbnailUrl =
      file.thumbnailUrl && file.thumbnailUrl.startsWith('blob:')
        ? undefined
        : file.thumbnailUrl;
    return {
      ...file,
      thumbnailUrl,
    };
  });
}

export async function encryptAppConfig(
  payload: AppConfigPayload,
  password: string
): Promise<EncryptedConfigEnvelope> {
  if (!password || password.length < 6) {
    throw new Error('Encryption password must be at least 6 characters.');
  }

  const subtle = getSubtleCrypto();
  const salt = getRandomBytes(16);
  const iv = getRandomBytes(12);
  const key = await deriveAesKey(password, salt, CONFIG_KDF_ITERATIONS, ['encrypt']);

  const serialized = JSON.stringify(payload);
  const plaintextBytes = new TextEncoder().encode(serialized);
  const aadBytes = new TextEncoder().encode(CONFIG_AAD_TEXT);

  const encryptedBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aadBytes),
    },
    key,
    toArrayBuffer(plaintextBytes)
  );

  return {
    format: CONFIG_ENVELOPE_FORMAT,
    version: CONFIG_ENVELOPE_VERSION,
    kdf: 'PBKDF2-SHA256',
    iterations: CONFIG_KDF_ITERATIONS,
    cipher: 'AES-256-GCM',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    exportedAt: payload.exportedAt || Date.now(),
  };
}

export function parseEncryptedEnvelope(rawText: string): EncryptedConfigEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup file structure.');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== CONFIG_ENVELOPE_FORMAT) {
    throw new Error('Unsupported backup file format. Expected an SMB SyncPro encrypted (.smbsync) file.');
  }
  if (obj.version !== CONFIG_ENVELOPE_VERSION || obj.cipher !== 'AES-256-GCM' || obj.kdf !== 'PBKDF2-SHA256') {
    throw new Error('Unsupported encryption version or cipher inside backup file.');
  }
  if (
    typeof obj.salt !== 'string' ||
    typeof obj.iv !== 'string' ||
    typeof obj.ciphertext !== 'string' ||
    typeof obj.iterations !== 'number' ||
    obj.iterations < 10_000
  ) {
    throw new Error('Backup file cryptographic header is incomplete or corrupted.');
  }

  return obj as unknown as EncryptedConfigEnvelope;
}

export async function decryptAppConfig(
  rawText: string,
  password: string
): Promise<AppConfigPayload> {
  if (!password) {
    throw new Error('Enter the password used to encrypt this backup file.');
  }

  const envelope = parseEncryptedEnvelope(rawText);
  const subtle = getSubtleCrypto();

  let salt: Uint8Array;
  let iv: Uint8Array;
  let ciphertext: Uint8Array;

  try {
    salt = base64ToBytes(envelope.salt);
    iv = base64ToBytes(envelope.iv);
    ciphertext = base64ToBytes(envelope.ciphertext);
  } catch {
    throw new Error('Backup file encoding is corrupted.');
  }

  if (salt.length < 16 || iv.length !== 12 || ciphertext.length < 16) {
    throw new Error('Backup file cryptographic payload is malformed.');
  }

  const key = await deriveAesKey(password, salt, envelope.iterations, ['decrypt']);
  const aadBytes = new TextEncoder().encode(CONFIG_AAD_TEXT);

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aadBytes),
      },
      key,
      toArrayBuffer(ciphertext)
    );
  } catch {
    throw new Error('Decryption failed: incorrect password or the backup file has been modified.');
  }

  let payload: unknown;
  try {
    const jsonText = new TextDecoder().decode(decryptedBuffer);
    payload = JSON.parse(jsonText);
  } catch {
    throw new Error('Decrypted backup payload is not valid configuration data.');
  }

  if (!payload || typeof payload !== 'object' || (payload as AppConfigPayload).schemaVersion !== 1) {
    throw new Error('Decrypted data does not match SMB SyncPro configuration schema.');
  }

  return payload as AppConfigPayload;
}

export function summarizeBackupPayload(payload: AppConfigPayload): BackupContentsSummary {
  return {
    drivesCount: payload.smbDrives?.length || 0,
    jobsCount: payload.jobs?.length || 0,
    hasSettings: Boolean(payload.settings),
    localFilesCount: payload.localFiles?.length || 0,
    remoteFilesCount: payload.remoteFiles?.length || 0,
    logsCount: payload.allLogs?.length || 0,
    hasDeviceStorage: Boolean(payload.deviceStorage),
    exportedAt: payload.exportedAt,
    appVersion: payload.appVersion || '2.4.0',
  };
}

export interface MergeableAppState {
  smbDrives: SMBDriveConfig[];
  activeDriveId: string;
  vaultMeta?: CredentialVaultMetadata | null;
  jobs: SyncJob[];
  settings: SyncSettings;
  deviceStorage: DeviceStorageStats;
  backgroundDaemonActive: boolean;
  isDemoMode: boolean;
  localFiles: FileItem[];
  remoteFiles: FileItem[];
  allLogs: SyncLogEntry[];
  sessionHistory: SyncSession[];
  updateConfig?: UpdateConfig;
}

function mergeByKey<T>(existing: T[], incoming: T[], getKey: (item: T) => string): T[] {
  const mergedMap = new Map<string, T>();
  for (const item of existing) {
    mergedMap.set(getKey(item), item);
  }
  for (const item of incoming) {
    mergedMap.set(getKey(item), item);
  }
  return Array.from(mergedMap.values());
}

/**
 * Pure state merger supporting full 'replace' or deduplicated 'merge' restoration.
 */
export function mergeImportedConfig(
  current: MergeableAppState,
  incoming: AppConfigPayload,
  strategy: 'replace' | 'merge'
): MergeableAppState {
  if (strategy === 'replace') {
    const nextDrives = incoming.smbDrives !== undefined ? incoming.smbDrives : current.smbDrives;
    const nextActiveDriveId =
      incoming.activeDriveId && nextDrives.some(d => d.id === incoming.activeDriveId)
        ? incoming.activeDriveId
        : nextDrives[0]?.id || '';

    return {
      smbDrives: nextDrives,
      activeDriveId: nextActiveDriveId,
      vaultMeta: incoming.vaultMeta !== undefined ? incoming.vaultMeta : current.vaultMeta,
      jobs: incoming.jobs !== undefined ? incoming.jobs : current.jobs,
      settings: incoming.settings !== undefined ? incoming.settings : current.settings,
      deviceStorage: incoming.deviceStorage !== undefined ? incoming.deviceStorage : current.deviceStorage,
      backgroundDaemonActive:
        incoming.backgroundDaemonActive !== undefined
          ? incoming.backgroundDaemonActive
          : current.backgroundDaemonActive,
      isDemoMode: incoming.isDemoMode !== undefined ? incoming.isDemoMode : current.isDemoMode,
      localFiles: incoming.localFiles !== undefined ? incoming.localFiles : current.localFiles,
      remoteFiles: incoming.remoteFiles !== undefined ? incoming.remoteFiles : current.remoteFiles,
      allLogs: incoming.allLogs !== undefined ? incoming.allLogs : current.allLogs,
      sessionHistory: incoming.sessionHistory !== undefined ? incoming.sessionHistory : current.sessionHistory,
      updateConfig: incoming.updateConfig !== undefined ? incoming.updateConfig : current.updateConfig,
    };
  }

  // Merge strategy: overlay matching IDs/paths without wiping unrelated existing items
  const nextDrives = incoming.smbDrives
    ? mergeByKey(current.smbDrives, incoming.smbDrives, d => `${d.host.toLowerCase()}|${d.share.toLowerCase()}|${d.folderPath}`)
    : current.smbDrives;

  const nextActiveDriveId =
    current.activeDriveId && nextDrives.some(d => d.id === current.activeDriveId)
      ? current.activeDriveId
      : incoming.activeDriveId && nextDrives.some(d => d.id === incoming.activeDriveId)
      ? incoming.activeDriveId
      : nextDrives[0]?.id || '';

  const nextJobs = incoming.jobs
    ? mergeByKey(current.jobs, incoming.jobs, j => j.id)
    : current.jobs;

  const nextLocalFiles = incoming.localFiles
    ? mergeByKey(current.localFiles, incoming.localFiles, f => f.path)
    : current.localFiles;

  const nextRemoteFiles = incoming.remoteFiles
    ? mergeByKey(current.remoteFiles, incoming.remoteFiles, f => f.path)
    : current.remoteFiles;

  const nextLogs = incoming.allLogs
    ? mergeByKey(incoming.allLogs, current.allLogs, l => l.id)
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 1500)
    : current.allLogs;

  const nextSessions = incoming.sessionHistory
    ? mergeByKey(incoming.sessionHistory, current.sessionHistory, s => s.id)
        .sort((a, b) => b.startTime - a.startTime)
        .slice(0, 50)
    : current.sessionHistory;

  return {
    smbDrives: nextDrives,
    activeDriveId: nextActiveDriveId,
    vaultMeta: current.vaultMeta || incoming.vaultMeta || null,
    jobs: nextJobs,
    settings: incoming.settings ? { ...current.settings, ...incoming.settings } : current.settings,
    deviceStorage: incoming.deviceStorage || current.deviceStorage,
    backgroundDaemonActive:
      incoming.backgroundDaemonActive !== undefined
        ? incoming.backgroundDaemonActive
        : current.backgroundDaemonActive,
    isDemoMode: current.isDemoMode || Boolean(incoming.isDemoMode),
    localFiles: nextLocalFiles,
    remoteFiles: nextRemoteFiles,
    allLogs: nextLogs,
    sessionHistory: nextSessions,
    updateConfig: incoming.updateConfig
      ? resolveUpdateConfig({
          ...(current.updateConfig || {}),
          ...incoming.updateConfig,
        })
      : current.updateConfig,
  };
}
