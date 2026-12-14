import { FileItem, ScanDiagnostics, SyncLogEntry, SyncSession } from '../types/sync';
import { isHexSha256, normalizeSmbSubfolder } from './smbNative';

export interface LocalShaReceipt {
  checksum: string;
  size: number;
  modifiedAt: number;
  updatedAt: number;
}

export type LocalShaReceiptMap = Record<string, LocalShaReceipt>;

export interface PersistedCatalogBundle {
  localFiles: FileItem[];
  remoteFiles: FileItem[];
  localShaReceipts: LocalShaReceiptMap;
  auditLogs?: SyncLogEntry[];
  sessionHistory?: SyncSession[];
  scanDiagnostics?: ScanDiagnostics | null;
  updatedAt: number;
}

const CATALOG_DB_NAME = 'smb_syncpro_catalog';
const CATALOG_STORE_NAME = 'catalog_state';
const CATALOG_DB_VERSION = 1;
const CATALOG_RECORD_KEY = 'primary_catalog_v1';
const MAX_RECEIPTS = 8000;
const MAX_PERSISTED_FILES = 8000;
const MAX_IDB_LOGS = 3000;
const MAX_IDB_SESSIONS = 100;
export const MAX_LOCALSTORAGE_CATALOG_ITEMS = 250;

export function buildLocalReceiptKeys(
  file: Pick<FileItem, 'nativeUri' | 'path' | 'size'>
): string[] {
  const keys: string[] = [];
  if (file.nativeUri && file.nativeUri.trim().length > 0) {
    keys.push(`uri::${file.nativeUri.trim()}`);
  }
  if (file.path && file.path.trim().length > 0) {
    keys.push(`path::${file.path.trim().toLowerCase()}`);
  }
  return keys;
}

export function extractLocalShaReceipts(
  localFiles: FileItem[],
  existingReceipts: LocalShaReceiptMap = {}
): LocalShaReceiptMap {
  const next: LocalShaReceiptMap = { ...existingReceipts };
  const now = Date.now();

  for (const lf of localFiles) {
    if (!isHexSha256(lf.checksum)) continue;
    const receipt: LocalShaReceipt = {
      checksum: lf.checksum.toLowerCase().trim(),
      size: lf.size,
      modifiedAt: lf.modifiedAt || now,
      updatedAt: now,
    };
    for (const key of buildLocalReceiptKeys(lf)) {
      next[key] = receipt;
    }
  }

  const entries = Object.entries(next);
  if (entries.length > MAX_RECEIPTS) {
    entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    return Object.fromEntries(entries.slice(0, MAX_RECEIPTS));
  }
  return next;
}

export function lookupLocalShaReceipt(
  file: Pick<FileItem, 'nativeUri' | 'path' | 'size' | 'modifiedAt'>,
  receipts: LocalShaReceiptMap
): string | null {
  for (const key of buildLocalReceiptKeys(file)) {
    const rec = receipts[key];
    if (!rec || !isHexSha256(rec.checksum)) continue;
    const sameSize = rec.size === file.size;
    const closeMtime =
      !file.modifiedAt ||
      !rec.modifiedAt ||
      Math.abs(rec.modifiedAt - file.modifiedAt) <= 2000;
    if (sameSize && closeMtime) {
      return rec.checksum;
    }
  }
  return null;
}

export function applySha256ReceiptsToLocalFiles(
  localFiles: FileItem[],
  receipts: LocalShaReceiptMap
): { files: FileItem[]; hydratedCount: number } {
  let hydratedCount = 0;
  const files = localFiles.map(lf => {
    if (isHexSha256(lf.checksum)) return lf;
    const cachedSha = lookupLocalShaReceipt(lf, receipts);
    if (!cachedSha) return lf;
    hydratedCount++;
    return { ...lf, checksum: cachedSha };
  });
  return { files, hydratedCount };
}

export function sanitizeFileItemsForPersistence(files: FileItem[]): FileItem[] {
  return files.slice(0, MAX_PERSISTED_FILES).map(f => {
    if (f.thumbnailUrl && f.thumbnailUrl.startsWith('blob:')) {
      const { thumbnailUrl: _ignored, ...rest } = f;
      return rest;
    }
    return f;
  });
}

/**
 * Keeps synchronous localStorage writes fast and safely well under the 5 MB quota,
 * while IndexedDB stores the complete multi-thousand file catalog asynchronously.
 */
export function sanitizeFileItemsForLocalStorage(
  files: FileItem[],
  maxItems = MAX_LOCALSTORAGE_CATALOG_ITEMS
): FileItem[] {
  return sanitizeFileItemsForPersistence(files.slice(0, maxItems));
}

export function deduplicateLocalFileItems(files: FileItem[]): FileItem[] {
  const result: FileItem[] = [];
  const seenKeyToIndex = new Map<string, number>();

  const makeKeys = (lf: FileItem) => {
    const keys = [`id::${lf.id}`];
    if (lf.nativeUri) keys.push(`uri::${lf.nativeUri}`);
    if (lf.path) keys.push(`path::${lf.path.trim().toLowerCase()}`);
    return keys;
  };

  for (const item of files) {
    const keys = makeKeys(item);
    const existingIdx = keys
      .map(k => seenKeyToIndex.get(k))
      .find(idx => idx !== undefined);

    if (existingIdx === undefined) {
      const idx = result.length;
      result.push(item);
      for (const k of keys) seenKeyToIndex.set(k, idx);
      continue;
    }

    const existing = result[existingIdx];
    const itemIsContentUri = Boolean(item.nativeUri?.startsWith('content://'));
    const existingIsContentUri = Boolean(existing.nativeUri?.startsWith('content://'));
    const preferItem =
      (itemIsContentUri && !existingIsContentUri) ||
      (!isHexSha256(existing.checksum) && isHexSha256(item.checksum) && existing.size === item.size);

    if (preferItem) {
      result[existingIdx] = {
        ...item,
        selected: existing.selected || item.selected,
        checksum:
          isHexSha256(item.checksum)
            ? item.checksum
            : isHexSha256(existing.checksum) && existing.size === item.size
            ? existing.checksum
            : item.checksum,
      };
    } else if (!isHexSha256(existing.checksum) && isHexSha256(item.checksum) && existing.size === item.size) {
      result[existingIdx] = {
        ...existing,
        checksum: item.checksum,
      };
    }
  }

  return result;
}

export function mergeLocalCatalogRecords(
  currentLocal: FileItem[],
  persistedLocal: FileItem[],
  receipts: LocalShaReceiptMap = {}
): FileItem[] {
  if (persistedLocal.length === 0) {
    return applySha256ReceiptsToLocalFiles(deduplicateLocalFileItems(currentLocal), receipts).files;
  }
  if (currentLocal.length === 0) {
    return applySha256ReceiptsToLocalFiles(deduplicateLocalFileItems(persistedLocal), receipts).files;
  }

  const combined = deduplicateLocalFileItems([...currentLocal, ...persistedLocal]);
  return applySha256ReceiptsToLocalFiles(combined, receipts).files;
}

export function mergeRemoteCatalogRecords(
  currentRemote: FileItem[],
  persistedRemote: FileItem[]
): FileItem[] {
  if (persistedRemote.length === 0) return currentRemote;
  if (currentRemote.length === 0) return persistedRemote;

  const merged: FileItem[] = [];
  const seen = new Map<string, number>();

  const makeKey = (rf: FileItem) =>
    `${rf.smbDriveId || 'default'}::${normalizeSmbSubfolder(rf.smbFullPath || rf.path).toLowerCase()}`;

  for (const rf of currentRemote) {
    const key = makeKey(rf);
    seen.set(key, merged.length);
    merged.push(rf);
  }

  for (const oldRf of persistedRemote) {
    const key = makeKey(oldRf);
    const idx = seen.get(key);
    if (idx === undefined) {
      seen.set(key, merged.length);
      merged.push(oldRf);
      continue;
    }
    const existing = merged[idx];
    // Upgrade a placeholder checksum on current remote entry if persisted has real SHA-256 of identical size
    if (
      !isHexSha256(existing.checksum) &&
      isHexSha256(oldRf.checksum) &&
      existing.size === oldRf.size
    ) {
      merged[idx] = {
        ...existing,
        checksum: oldRf.checksum,
        smbVerifiedAt: existing.smbVerifiedAt || oldRf.smbVerifiedAt,
      };
    }
  }

  return merged;
}

function openCatalogDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise(resolve => {
    try {
      const req = indexedDB.open(CATALOG_DB_NAME, CATALOG_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CATALOG_STORE_NAME)) {
          db.createObjectStore(CATALOG_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCatalogToIndexedDb(bundle: PersistedCatalogBundle): Promise<boolean> {
  const db = await openCatalogDatabase();
  if (!db) return false;

  const payload: PersistedCatalogBundle = {
    localFiles: sanitizeFileItemsForPersistence(bundle.localFiles),
    remoteFiles: sanitizeFileItemsForPersistence(bundle.remoteFiles),
    localShaReceipts: bundle.localShaReceipts,
    ...(Array.isArray(bundle.auditLogs)
      ? { auditLogs: bundle.auditLogs.slice(0, MAX_IDB_LOGS) }
      : {}),
    ...(Array.isArray(bundle.sessionHistory)
      ? {
          sessionHistory: bundle.sessionHistory
            .slice(0, MAX_IDB_SESSIONS)
            .map(s => ({ ...s, logs: [] })),
        }
      : {}),
    ...(bundle.scanDiagnostics ? { scanDiagnostics: bundle.scanDiagnostics } : {}),
    updatedAt: bundle.updatedAt || Date.now(),
  };

  return new Promise(resolve => {
    try {
      const tx = db.transaction(CATALOG_STORE_NAME, 'readwrite');
      const store = tx.objectStore(CATALOG_STORE_NAME);
      store.put(payload, CATALOG_RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadCatalogFromIndexedDb(): Promise<PersistedCatalogBundle | null> {
  const db = await openCatalogDatabase();
  if (!db) return null;

  return new Promise(resolve => {
    try {
      const tx = db.transaction(CATALOG_STORE_NAME, 'readonly');
      const store = tx.objectStore(CATALOG_STORE_NAME);
      const req = store.get(CATALOG_RECORD_KEY);
      req.onsuccess = () => {
        const val = req.result as Partial<PersistedCatalogBundle> | undefined;
        db.close();
        if (!val || typeof val !== 'object') {
          resolve(null);
          return;
        }
        resolve({
          localFiles: Array.isArray(val.localFiles) ? val.localFiles : [],
          remoteFiles: Array.isArray(val.remoteFiles) ? val.remoteFiles : [],
          localShaReceipts:
            val.localShaReceipts && typeof val.localShaReceipts === 'object'
              ? val.localShaReceipts
              : {},
          auditLogs: Array.isArray(val.auditLogs) ? val.auditLogs : undefined,
          sessionHistory: Array.isArray(val.sessionHistory) ? val.sessionHistory : undefined,
          scanDiagnostics: val.scanDiagnostics ?? null,
          updatedAt: typeof val.updatedAt === 'number' ? val.updatedAt : Date.now(),
        });
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}
