/**
 * Local Binary Blob Storage (IndexedDB + in-memory cache).
 * Stores actual selected File / Blob binary bytes on the device so uploads to SMB
 * transmit real image, video, and document contents even across page reloads.
 */

const DB_NAME = 'smb_syncpro_blobs';
const STORE_NAME = 'file_blobs';
const DB_VERSION = 1;

const memoryFallbackMap = new Map<string, Blob>();

function openBlobDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalBlob(fileId: string, blob: Blob): Promise<void> {
  memoryFallbackMap.set(fileId, blob);

  const db = await openBlobDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(blob, fileId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function getLocalBlob(fileId: string): Promise<Blob | null> {
  const cached = memoryFallbackMap.get(fileId);
  if (cached) return cached;

  const db = await openBlobDatabase();
  if (!db) return null;

  return new Promise<Blob | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(fileId);
      req.onsuccess = () => {
        const result = req.result;
        db.close();
        if (result instanceof Blob) {
          memoryFallbackMap.set(fileId, result);
          resolve(result);
        } else {
          resolve(null);
        }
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

export async function deleteLocalBlob(fileId: string): Promise<void> {
  memoryFallbackMap.delete(fileId);

  const db = await openBlobDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(fileId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearAllLocalBlobs(): Promise<void> {
  memoryFallbackMap.clear();

  const db = await openBlobDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function listStoredBlobIds(): Promise<string[]> {
  const keys = new Set<string>(memoryFallbackMap.keys());
  const db = await openBlobDatabase();
  if (!db) return Array.from(keys);

  return new Promise<string[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        if (Array.isArray(req.result)) {
          for (const k of req.result) {
            if (typeof k === 'string') keys.add(k);
          }
        }
        db.close();
        resolve(Array.from(keys));
      };
      req.onerror = () => {
        db.close();
        resolve(Array.from(keys));
      };
    } catch {
      db.close();
      resolve(Array.from(keys));
    }
  });
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToBlob(base64: string, mimeType = 'application/octet-stream'): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function readBlobChunkBase64(
  blob: Blob,
  offset: number,
  length: number
): Promise<string> {
  const slice = blob.slice(offset, Math.min(offset + length, blob.size));
  const buffer = await slice.arrayBuffer();
  return arrayBufferToBase64(buffer);
}
