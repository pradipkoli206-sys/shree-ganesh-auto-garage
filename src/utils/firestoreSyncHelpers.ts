export const FIRESTORE_SYNCED_STORES = [
  'bills',
  'bill_items',
  'customers',
  'vehicles',
  'customer_ledger',
  'job_cards',
  'products',
  'stock_movements',
  'daily_summary',
  'payments',
  'expenses',
  'suppliers',
  'supplier_ledger',
  'purchases',
  'purchase_items',
  'settings',
] as const;

export type FirestoreSyncedStore = (typeof FIRESTORE_SYNCED_STORES)[number];

export interface FirestoreMutationOp {
  store: FirestoreSyncedStore;
  docId: string;
  action: 'set' | 'delete';
  data?: Record<string, unknown>;
}

/**
 * Recursively strips `undefined` object fields so Firestore setDoc/writeBatch
 * never throws `Unsupported field value: undefined`.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Resolves the stable Firestore document ID for a record in a given IndexedDB store.
 * `daily_summary` uses `date` as its primary key; all other stores use `id`.
 */
export function getFirestoreDocId(
  store: FirestoreSyncedStore,
  record: Record<string, unknown>
): string {
  const raw = store === 'daily_summary' ? record.date : record.id;
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim();
  }
  return '';
}

export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

function getRecordTimestamp(record: Record<string, unknown>): string {
  const candidates = [
    record.updatedAt,
    record.closedAt,
    record.dateTime,
    record.createdAt,
    record.timestamp,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function canonicalEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const normA = stripUndefinedDeep(a);
  const normB = stripUndefinedDeep(b);
  const keysA = Object.keys(normA).sort();
  const keysB = Object.keys(normB).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    if (keysA[i] !== keysB[i]) return false;
    const va = normA[keysA[i]];
    const vb = normB[keysB[i]];
    if (va === vb) continue;
    if (
      va !== null &&
      vb !== null &&
      typeof va === 'object' &&
      typeof vb === 'object'
    ) {
      if (JSON.stringify(va) !== JSON.stringify(vb)) return false;
    } else {
      return false;
    }
  }
  return true;
}

/**
 * Non-destructive initial merge between local IndexedDB records and incoming Cloud Firestore docs:
 * - Preserves existing local records not yet in Firestore by scheduling them for cloud upload.
 * - Pulls remote records missing locally into IndexedDB.
 * - When both exist and differ, keeps the record with the newer timestamp (preferring remote on ties).
 * - Avoids redundant writes when local and remote records are already identical.
 */
export function computeInitialSyncMerge(
  store: FirestoreSyncedStore,
  localRecords: Record<string, unknown>[],
  remoteRecords: Record<string, unknown>[]
): {
  toWriteLocal: Record<string, unknown>[];
  toUploadRemote: Array<{ docId: string; data: Record<string, unknown> }>;
} {
  const localMap = new Map<string, Record<string, unknown>>();
  for (const rec of localRecords) {
    const id = getFirestoreDocId(store, rec);
    if (id) localMap.set(id, rec);
  }

  const remoteMap = new Map<string, Record<string, unknown>>();
  for (const rec of remoteRecords) {
    const id = getFirestoreDocId(store, rec);
    if (id) remoteMap.set(id, rec);
  }

  const toWriteLocal: Record<string, unknown>[] = [];
  const toUploadRemote: Array<{ docId: string; data: Record<string, unknown> }> = [];

  // Check remote docs -> update local if missing or remote is newer/equal
  for (const [docId, remoteRec] of remoteMap.entries()) {
    const localRec = localMap.get(docId);
    if (!localRec) {
      toWriteLocal.push(remoteRec);
      continue;
    }
    if (canonicalEqual(localRec, remoteRec)) {
      continue;
    }
    const localTs = getRecordTimestamp(localRec);
    const remoteTs = getRecordTimestamp(remoteRec);
    if (localTs && remoteTs && localTs > remoteTs) {
      toUploadRemote.push({ docId, data: stripUndefinedDeep(localRec) });
    } else {
      toWriteLocal.push(remoteRec);
    }
  }

  // Check local docs missing from remote -> upload to Firestore so no local data is ever lost
  for (const [docId, localRec] of localMap.entries()) {
    if (!remoteMap.has(docId)) {
      toUploadRemote.push({ docId, data: stripUndefinedDeep(localRec) });
    }
  }

  return { toWriteLocal, toUploadRemote };
}
