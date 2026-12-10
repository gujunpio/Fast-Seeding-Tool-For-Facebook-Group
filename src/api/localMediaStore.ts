/**
 * Browser-local IndexedDB media store.
 * Keeps campaign images 100% on the user's computer/browser (0 bytes uploaded to the server)
 * while preserving thumbnails, least-used rotation, and 1-click clipboard copy across page reloads.
 */

export interface LocalMediaAsset {
  id: string;
  campaignId: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
  useCount: number;
  createdAt: string;
}

const DB_NAME = "rpa_local_media_v1";
const STORE_NAME = "media";
const DB_VERSION = 1;

function openLocalDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("by_campaign", "campaignId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error("Không thể mở bộ nhớ ảnh cục bộ trình duyệt."));
  });
}

export async function listLocalMedia(
  campaignId: string,
): Promise<LocalMediaAsset[]> {
  if (!campaignId || typeof indexedDB === "undefined") return [];
  const db = await openLocalDb();
  try {
    return await new Promise<LocalMediaAsset[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const idx = tx.objectStore(STORE_NAME).index("by_campaign");
      const req = idx.getAll(IDBKeyRange.only(campaignId));
      req.onsuccess = () => {
        const items = ((req.result as LocalMediaAsset[]) ?? []).filter(
          (item) =>
            item.mimeType?.startsWith("image/") && item.blob instanceof Blob,
        );
        items.sort((a, b) =>
          a.useCount !== b.useCount
            ? a.useCount - b.useCount
            : a.createdAt.localeCompare(b.createdAt),
        );
        resolve(items);
      };
      req.onerror = () =>
        reject(req.error ?? new Error("Không thể đọc danh sách ảnh cục bộ."));
    });
  } finally {
    db.close();
  }
}

export async function addLocalMediaFiles(
  campaignId: string,
  files: FileList | File[],
): Promise<number> {
  const imageFiles = Array.from(files).filter((f) =>
    f.type.startsWith("image/"),
  );
  if (!campaignId || imageFiles.length === 0) return 0;

  const db = await openLocalDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const now = new Date().toISOString();
      for (const file of imageFiles) {
        const record: LocalMediaAsset = {
          id: crypto.randomUUID(),
          campaignId,
          fileName: file.name,
          mimeType: file.type,
          blob: file,
          useCount: 0,
          createdAt: now,
        };
        store.put(record);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Không thể lưu ảnh vào bộ nhớ trình duyệt."));
    });
    return imageFiles.length;
  } finally {
    db.close();
  }
}

export async function markLocalMediaUsed(id: string): Promise<void> {
  if (!id || typeof indexedDB === "undefined") return;
  const db = await openLocalDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const record = getReq.result as LocalMediaAsset | undefined;
        if (record) {
          record.useCount += 1;
          store.put(record);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Không thể cập nhật lượt dùng ảnh."));
    });
  } finally {
    db.close();
  }
}

export async function deleteLocalMedia(id: string): Promise<void> {
  if (!id || typeof indexedDB === "undefined") return;
  const db = await openLocalDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Không thể xóa ảnh cục bộ."));
    });
  } finally {
    db.close();
  }
}

/**
 * Converts a local image Blob directly in browser memory to PNG and writes it to the clipboard.
 * Zero network transfer or server storage.
 */
export async function copyImageBlobToClipboard(blob: Blob): Promise<void> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.drawImage(bitmap, 0, 0);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((encoded) => {
        if (encoded) resolve(encoded);
        else reject(new Error("Không thể mã hóa ảnh PNG cho clipboard."));
      }, "image/png");
    });

    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": pngBlob }),
    ]);
  } finally {
    bitmap.close();
  }
}
