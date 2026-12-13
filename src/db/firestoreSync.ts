import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  getActiveFirestore,
  logFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '../firebase';
import type {
  Bill,
  Customer,
  CustomerLedgerEntry,
  Expense,
  FullBackupPayload,
  GarageSettings,
  Product,
} from '../types';
import {
  chunkArray,
  computeInitialSyncMerge,
  FIRESTORE_SYNCED_STORES,
  getFirestoreDocId,
  stripUndefinedDeep,
  type FirestoreMutationOp,
  type FirestoreSyncedStore,
} from '../utils/firestoreSyncHelpers';
import { getDB, type DatabaseSnapshot } from './database';

const FIRESTORE_BATCH_LIMIT = 400;
const FIRESTORE_LISTENER_LIMIT = 2500;

/**
 * Commits a list of set/delete mutations to Cloud Firestore in chunked atomic batches.
 * Works both online and offline (queued via Firestore's persistent local cache and synced
 * automatically on reconnect). Never throws to block local IndexedDB operations.
 */
export async function commitFirestoreMutations(ops: FirestoreMutationOp[]): Promise<void> {
  const dbInstance = getActiveFirestore();
  if (!dbInstance || ops.length === 0) return;

  const validOps = ops.filter((op) => Boolean(op.docId && op.docId.trim()));
  if (validOps.length === 0) return;

  const chunks = chunkArray(validOps, FIRESTORE_BATCH_LIMIT);
  for (const chunk of chunks) {
    try {
      const batch = writeBatch(dbInstance);
      for (const op of chunk) {
        const ref = doc(dbInstance, op.store, op.docId);
        if (op.action === 'delete') {
          batch.delete(ref);
        } else if (op.data) {
          const cleanData = stripUndefinedDeep(op.data);
          batch.set(ref, cleanData, { merge: true });
        }
      }
      await batch.commit();
    } catch (error) {
      logFirestoreError(error, OperationType.WRITE, chunk[0]?.store ?? null);
    }
  }
}

export function pushRecordToFirestore(
  store: FirestoreSyncedStore,
  record: Record<string, unknown>
): void {
  const docId = getFirestoreDocId(store, record);
  if (!docId) return;
  void commitFirestoreMutations([
    {
      store,
      docId,
      action: 'set',
      data: record,
    },
  ]);
}

export function deleteRecordFromFirestore(
  store: FirestoreSyncedStore,
  docId: string
): void {
  if (!docId) return;
  void commitFirestoreMutations([
    {
      store,
      docId,
      action: 'delete',
    },
  ]);
}

/**
 * Pushes all operational stores from a restored JSON/Google Sheets backup into Cloud Firestore
 * so all connected devices receive the restored records cleanly.
 */
export async function syncFullBackupToFirestore(payload: FullBackupPayload): Promise<void> {
  const ops: FirestoreMutationOp[] = [];
  for (const store of FIRESTORE_SYNCED_STORES) {
    const rows = payload.data[store];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const rec = row as unknown as Record<string, unknown>;
      const docId = getFirestoreDocId(store, rec);
      if (docId) {
        ops.push({
          store,
          docId,
          action: 'set',
          data: rec,
        });
      }
    }
  }
  await commitFirestoreMutations(ops);
}

/**
 * Starts real-time Cloud Firestore (`onSnapshot`) listeners across all garage collections,
 * synchronizing remote multi-device changes into IndexedDB and migrating any existing
 * local records to Firestore without ever wiping offline/local data.
 */
export function startFirestoreRealtimeSync(onLocalDataChanged: () => void): () => void {
  const dbInstance = getActiveFirestore();
  if (!dbInstance) {
    return () => {};
  }

  let disposed = false;
  let refreshTimer: number | undefined;
  const uploadTimers: number[] = [];
  const hydratedStores = new Set<FirestoreSyncedStore>();
  const uploadedInitialStores = new Set<FirestoreSyncedStore>();

  const scheduleRefresh = () => {
    if (disposed) return;
    if (refreshTimer !== undefined) {
      window.clearTimeout(refreshTimer);
    }
    refreshTimer = window.setTimeout(() => {
      refreshTimer = undefined;
      if (!disposed) {
        onLocalDataChanged();
      }
    }, 120);
  };

  void testFirestoreConnection();

  const unsubscribers: Unsubscribe[] = FIRESTORE_SYNCED_STORES.map((store) => {
    const colQuery = query(collection(dbInstance, store), limit(FIRESTORE_LISTENER_LIMIT));

    return onSnapshot(
      colQuery,
      (snapshot) => {
        if (disposed) return;

        void (async () => {
          try {
            const db = await getDB();

            if (!hydratedStores.has(store)) {
              hydratedStores.add(store);

              const localRecords = (await db.getAll(store)) as unknown as Record<string, unknown>[];
              const remoteRecords = snapshot.docs.map((d) => {
                const raw = d.data() as Record<string, unknown>;
                if (store === 'daily_summary') {
                  return { ...raw, date: (raw.date as string) || d.id };
                }
                return { ...raw, id: (raw.id as string) || d.id };
              });

              const { toWriteLocal, toUploadRemote } = computeInitialSyncMerge(
                store,
                localRecords,
                remoteRecords
              );

              if (toWriteLocal.length > 0 && !disposed) {
                for (const rec of toWriteLocal) {
                  try {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    await db.put(store, rec as any);
                  } catch {
                    // Skip isolated unique-index collision without breaking remaining docs
                  }
                }
                scheduleRefresh();
              }

              // Defer initial upload outside onSnapshot callback (runs once per store per session)
              if (toUploadRemote.length > 0 && !uploadedInitialStores.has(store) && !disposed) {
                uploadedInitialStores.add(store);
                const tId = window.setTimeout(() => {
                  if (disposed) return;
                  const ops: FirestoreMutationOp[] = toUploadRemote.map((item) => ({
                    store,
                    docId: item.docId,
                    action: 'set',
                    data: item.data,
                  }));
                  void commitFirestoreMutations(ops);
                }, 50);
                uploadTimers.push(tId);
              }
              return;
            }

            // Incremental real-time multi-device changes
            const changes = snapshot.docChanges();
            if (changes.length === 0) return;

            let mutatedLocal = false;

            for (const change of changes) {
              if (disposed) return;
              const docId = change.doc.id;

              if (change.type === 'removed') {
                // Only apply server-confirmed deletions so offline cache states never wipe local records
                if (!snapshot.metadata.fromCache) {
                  const existing = await db.get(store, docId);
                  if (existing !== undefined) {
                    await db.delete(store, docId);
                    mutatedLocal = true;
                  }
                }
                continue;
              }

              const raw = change.doc.data() as Record<string, unknown>;
              const remoteRec =
                store === 'daily_summary'
                  ? { ...raw, date: (raw.date as string) || docId }
                  : { ...raw, id: (raw.id as string) || docId };

              const existing = (await db.get(store, docId)) as Record<string, unknown> | undefined;
              if (
                existing &&
                JSON.stringify(stripUndefinedDeep(existing)) ===
                  JSON.stringify(stripUndefinedDeep(remoteRec))
              ) {
                continue;
              }

              try {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                await db.put(store, remoteRec as any);
                mutatedLocal = true;
              } catch {
                // Ignore isolated unique-index collision
              }
            }

            if (mutatedLocal && !disposed) {
              scheduleRefresh();
            }
          } catch (err) {
            logFirestoreError(err, OperationType.LIST, store);
          }
        })();
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, store);
      }
    );
  });

  return () => {
    disposed = true;
    if (refreshTimer !== undefined) {
      window.clearTimeout(refreshTimer);
    }
    for (const tId of uploadTimers) {
      window.clearTimeout(tId);
    }
    for (const unsub of unsubscribers) {
      try {
        unsub();
      } catch {
        // Ignore teardown errors
      }
    }
  };
}

export interface FullReportDataset {
  bills: Bill[];
  customers: Customer[];
  customerLedger: CustomerLedgerEntry[];
  products: Product[];
  expenses: Expense[];
  settings: GarageSettings;
  source: 'firestore' | 'local';
}

function mergeRecordsById<T extends { id: string }>(
  store: FirestoreSyncedStore,
  localRows: T[],
  remoteRows: T[]
): T[] {
  if (remoteRows.length === 0) return localRows;
  const { toWriteLocal } = computeInitialSyncMerge(
    store,
    localRows as unknown as Record<string, unknown>[],
    remoteRows as unknown as Record<string, unknown>[]
  );
  const byId = new Map<string, T>();
  for (const row of localRows) {
    if (row.id) byId.set(row.id, row);
  }
  for (const row of toWriteLocal) {
    const typed = row as unknown as T;
    if (typed.id) byId.set(typed.id, typed);
  }
  return Array.from(byId.values());
}

/**
 * Fetches the latest Bills, Customers, Customer Khata Ledger, Stock Products, Expenses,
 * and Settings directly from Cloud Firestore (with a fast timeout so offline downloads
 * immediately fall back to the Firestore-synced local snapshot without hanging).
 */
export async function fetchFullReportDataFromFirestore(
  fallback: DatabaseSnapshot
): Promise<FullReportDataset> {
  const dbInstance = getActiveFirestore();
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (!dbInstance || isOffline) {
    return {
      bills: fallback.bills,
      customers: fallback.customers,
      customerLedger: fallback.customerLedger,
      products: fallback.products,
      expenses: fallback.expenses,
      settings: fallback.settings,
      source: 'local',
    };
  }

  const fetchCollection = async <T extends { id: string }>(
    colName: FirestoreSyncedStore
  ): Promise<T[]> => {
    const snap = await getDocs(query(collection(dbInstance, colName), limit(FIRESTORE_LISTENER_LIMIT)));
    return snap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return { ...raw, id: (raw.id as string) || d.id } as T;
    });
  };

  try {
    const fetchPromise = Promise.all([
      fetchCollection<Bill>('bills'),
      fetchCollection<Customer>('customers'),
      fetchCollection<CustomerLedgerEntry>('customer_ledger'),
      fetchCollection<Product>('products'),
      fetchCollection<Expense>('expenses'),
      fetchCollection<GarageSettings>('settings'),
    ]);

    const timeoutPromise = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), 3500);
    });

    const result = await Promise.race([fetchPromise, timeoutPromise]);
    if (!result) {
      return {
        bills: fallback.bills,
        customers: fallback.customers,
        customerLedger: fallback.customerLedger,
        products: fallback.products,
        expenses: fallback.expenses,
        settings: fallback.settings,
        source: 'local',
      };
    }

    const [remoteBills, remoteCustomers, remoteLedger, remoteProducts, remoteExpenses, remoteSettings] = result;
    const latestSettings =
      remoteSettings.find((s) => s.id === 'default') ?? fallback.settings;

    return {
      bills: mergeRecordsById('bills', fallback.bills, remoteBills),
      customers: mergeRecordsById('customers', fallback.customers, remoteCustomers),
      customerLedger: mergeRecordsById('customer_ledger', fallback.customerLedger, remoteLedger),
      products: mergeRecordsById('products', fallback.products, remoteProducts),
      expenses: mergeRecordsById('expenses', fallback.expenses, remoteExpenses),
      settings: { ...fallback.settings, ...latestSettings },
      source: 'firestore',
    };
  } catch (err) {
    logFirestoreError(err, OperationType.LIST, 'bills');
    return {
      bills: fallback.bills,
      customers: fallback.customers,
      customerLedger: fallback.customerLedger,
      products: fallback.products,
      expenses: fallback.expenses,
      settings: fallback.settings,
      source: 'local',
    };
  }
}

