const thumbDbName = "toonflow-avatar-studio-thumbs-v2";
const thumbStoreName = "thumbs";
const thumbMaxDim = 380;

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memoryUrls = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === "undefined") {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }
  dbPromise = new Promise(resolve => {
    try {
      const req = indexedDB.open(thumbDbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(thumbStoreName)) {
          db.createObjectStore(thumbStoreName);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGet(key: string): Promise<Blob | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(thumbStoreName, "readonly");
      const req = tx.objectStore(thumbStoreName).get(key);
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(key: string, blob: Blob): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(thumbStoreName, "readwrite");
      tx.objectStore(thumbStoreName).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function rememberUrl(key: string, blob: Blob): string {
  const existing = memoryUrls.get(key);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  memoryUrls.set(key, url);
  if (memoryUrls.size > 600) {
    const oldest = memoryUrls.keys().next().value;
    if (oldest) {
      const oldUrl = memoryUrls.get(oldest);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      memoryUrls.delete(oldest);
    }
  }
  return url;
}

async function buildThumbBlob(sourceUrl: string): Promise<Blob | null> {
  const res = await fetch(sourceUrl);
  if (!res.ok) return null;
  const rawBlob = await res.blob();
  if (rawBlob.size < 90_000 || typeof createImageBitmap !== "function" || typeof OffscreenCanvas === "undefined") {
    return rawBlob;
  }
  const bitmap = await createImageBitmap(rawBlob);
  try {
    const scale = Math.min(1, thumbMaxDim / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    if (!ctx) return rawBlob;
    ctx.drawImage(bitmap, 0, 0, w, h);
    return await canvas.convertToBlob({ type: "image/webp", quality: 0.84 });
  } finally {
    bitmap.close();
  }
}

export async function getThumbnailUrl(cacheKey: string, sourceUrl: string): Promise<string> {
  const cachedMem = memoryUrls.get(cacheKey);
  if (cachedMem) return cachedMem;

  const pending = inflight.get(cacheKey);
  if (pending) return pending;

  const task = (async () => {
    try {
      const fromDb = await idbGet(cacheKey);
      if (fromDb) return rememberUrl(cacheKey, fromDb);
      const blob = await buildThumbBlob(sourceUrl);
      if (!blob) return sourceUrl;
      void idbPut(cacheKey, blob);
      return rememberUrl(cacheKey, blob);
    } catch {
      return sourceUrl;
    } finally {
      inflight.delete(cacheKey);
    }
  })();

  inflight.set(cacheKey, task);
  return task;
}

export async function clearThumbnailCache(): Promise<void> {
  for (const url of memoryUrls.values()) {
    URL.revokeObjectURL(url);
  }
  memoryUrls.clear();
  const db = await openDb();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(thumbStoreName, "readwrite");
      tx.objectStore(thumbStoreName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
