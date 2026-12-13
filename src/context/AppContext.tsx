import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  adjustProductStockAtomic,
  type DatabaseSnapshot,
  exportFullBackup,
  fetchBackupFromGoogleSheets,
  generateId,
  getDB,
  getDefaultSettings,
  loadAllData,
  processBillReturnOrCancel,
  processSyncQueue,
  recordAuditAndSync,
  restoreFullBackup,
  saveBillAtomic,
  savePurchaseAtomic,
} from '../db/database';
import {
  commitFirestoreMutations,
  deleteRecordFromFirestore,
  fetchFullReportDataFromFirestore,
  pushRecordToFirestore,
  startFirestoreRealtimeSync,
  syncFullBackupToFirestore,
} from '../db/firestoreSync';
import type { FirestoreMutationOp } from '../utils/firestoreSyncHelpers';
import {
  computeRemindLaterUntilIso,
  evaluatePdfBackupReminder,
  PDF_BACKUP_REMIND_LATER_KEY,
  PDF_BACKUP_STORAGE_KEY,
  resolveEffectiveLastPdfBackupAt,
  type PdfBackupReminderState,
} from '../utils/backupReminderHelpers';
import { exportFullGarageReportPDF } from '../utils/pdfExport';
import {
  getFirebaseRuntimeStatus,
  initializeDynamicFirebase,
  type FirebaseRuntimeStatus,
} from '../firebase';
import {
  formatFirebaseConfigSnippet,
  hasSavedShopCloudConfig,
  loadShopCloudConfigFromStorage,
  parseFirebaseConfigInput,
  saveShopCloudConfigToStorage,
  WHITE_LABEL_APP_NAME,
  type ShopCloudConfig,
} from '../utils/shopCloudConfig';
import type {
  Bill,
  BillItem,
  Customer,
  DailySummaryRecord,
  Expense,
  FullBackupPayload,
  GarageSettings,
  HeldBill,
  JobCard,
  LanguageMode,
  NavSection,
  PaymentRecord,
  Product,
  Purchase,
  PurchaseItem,
  StockMovement,
  Supplier,
  UserAccount,
  Vehicle,
} from '../types';
import { getISTDateString, getMsUntilNextISTMidnight, resolveRolloverDate } from '../utils/timezone';
import { round2 } from '../utils/calculations';
import { t as translateKey } from '../i18n/translations';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface PurchaseImportItem {
  productId: string;
  qty: number;
}

interface AppContextValue {
  loading: boolean;
  data: DatabaseSnapshot;
  currentUser: UserAccount | null;
  activeSection: NavSection;
  setActiveSection: (sec: NavSection) => void;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  todayIST: string;
  lang: LanguageMode;
  t: (key: string) => string;
  isOwner: boolean;
  isStaff: boolean;
  isMechanic: boolean;
  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], text: string) => void;
  dismissToast: (id: string) => void;

  // Cross-screen handoffs
  jobCardToBill: JobCard | null;
  setJobCardToBill: (jc: JobCard | null) => void;
  pendingPurchaseImport: PurchaseImportItem[] | null;
  setPendingPurchaseImport: (items: PurchaseImportItem[] | null) => void;
  selectedCustomerIdForView: string | null;
  setSelectedCustomerIdForView: (id: string | null) => void;
  billToPreview: { bill: Bill; items: BillItem[] } | null;
  setBillToPreview: (payload: { bill: Bill; items: BillItem[] } | null) => void;
  posQuickAction: 'parts' | 'repair' | null;
  setPosQuickAction: (m: 'parts' | 'repair' | null) => void;

  // Refresh & CRUD
  refreshData: () => Promise<void>;
  saveSettings: (next: GarageSettings) => Promise<void>;
  setLanguage: (lang: LanguageMode) => Promise<void>;

  saveCustomer: (customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>, existingId?: string) => Promise<Customer>;
  saveVehicle: (vehicle: Omit<Vehicle, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>, existingId?: string) => Promise<Vehicle>;
  saveProduct: (product: Omit<Product, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>, existingId?: string, openingReason?: string) => Promise<Product>;
  adjustStock: (productId: string, type: StockMovement['type'], qtyChange: number, reason: string) => Promise<void>;

  createBill: (bill: Bill, items: BillItem[]) => Promise<Bill>;
  returnOrCancelBill: (params: {
    billId: string;
    action: 'return' | 'cancel';
    returnItems: Array<{ billItemId: string; productId?: string; name: string; qty: number; saleable: boolean; refundAmount: number }>;
    reason: string;
  }) => Promise<void>;
  saveHeldBill: (held: HeldBill) => Promise<void>;
  deleteHeldBill: (id: string) => Promise<void>;

  saveJobCard: (jc: Omit<JobCard, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>, existingId?: string) => Promise<JobCard>;

  saveSupplier: (sup: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>, existingId?: string) => Promise<Supplier>;
  createPurchase: (purchase: Purchase, items: PurchaseItem[]) => Promise<void>;
  recordSupplierPayment: (params: { supplierId: string; amount: number; mode: 'cash' | 'upi' | 'card'; reference?: string; notes?: string }) => Promise<void>;

  recordCustomerCreditPayment: (params: {
    customerId: string;
    amount: number;
    mode: 'cash' | 'upi' | 'card';
    upiVerified?: boolean;
    billId?: string;
    billNumber?: string;
    notes?: string;
  }) => Promise<void>;
  recordCustomerManualAdjustment: (params: {
    customerId: string;
    debit: number;
    credit: number;
    reason: string;
  }) => Promise<void>;

  saveExpense: (exp: Omit<Expense, 'id' | 'createdAt' | 'deletedAt'>) => Promise<void>;
  saveDailyClosing: (record: DailySummaryRecord) => Promise<void>;

  // Soft delete / Restore / Permanent Delete (Owner only)
  softDeleteRecord: (store: 'customers' | 'products' | 'bills' | 'job_cards' | 'suppliers' | 'expenses', id: string, label: string) => Promise<void>;
  restoreDeletedRecord: (store: 'customers' | 'products' | 'bills' | 'job_cards' | 'suppliers' | 'expenses', id: string, label: string) => Promise<void>;
  permanentlyDeleteRecord: (store: 'customers' | 'products' | 'bills' | 'job_cards' | 'suppliers' | 'expenses', id: string, label: string) => Promise<void>;

  // Backup & Sync + White-Label Shop & Cloud Setup
  shopCloudConfig: ShopCloudConfig | null;
  firebaseStatus: FirebaseRuntimeStatus;
  isFirstLaunchSetup: boolean;
  saveShopAndCloudSetup: (input: {
    garageName: string;
    ownerName?: string;
    address: string;
    mobile: string;
    upiId: string;
    googleSheetsUrl: string;
    firebaseRawSnippet: string;
  }) => Promise<{ ok: boolean; firebaseConnected: boolean; error?: string }>;
  isSyncingCloud: boolean;
  isDownloadingFullReportPdf: boolean;
  lastPdfBackupAt: string | null;
  pdfBackupReminder: PdfBackupReminderState;
  downloadFullGarageReportPdf: () => Promise<void>;
  remindPdfBackupLater: () => void;
  runExportBackup: () => Promise<FullBackupPayload>;
  runRestoreBackup: (payload: FullBackupPayload) => Promise<void>;
  runCloudSync: (overrideWebhookUrl?: string) => Promise<{
    syncedCount: number;
    failedCount: number;
    syncedAt?: string;
    error?: string;
  }>;
  fetchCloudRestoreBackup: (webhookUrl: string) => Promise<FullBackupPayload>;
}

const emptySnapshot: DatabaseSnapshot = {
  customers: [],
  vehicles: [],
  products: [],
  bills: [],
  billItems: [],
  payments: [],
  jobCards: [],
  purchases: [],
  purchaseItems: [],
  stockMovements: [],
  suppliers: [],
  supplierLedger: [],
  customerLedger: [],
  expenses: [],
  dailySummaries: [],
  users: [],
  syncQueue: [],
  auditLogs: [],
  settings: getDefaultSettings(),
  heldBills: [],
};

const DEFAULT_OWNER_USER: UserAccount = {
  id: 'usr-owner-default',
  name: 'Owner',
  role: 'owner',
  pin: '',
  active: true,
  createdAt: new Date(0).toISOString(),
};

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<DatabaseSnapshot>(emptySnapshot);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(DEFAULT_OWNER_USER);
  const [shopCloudConfig, setShopCloudConfig] = useState<ShopCloudConfig | null>(() =>
    loadShopCloudConfigFromStorage()
  );
  const [firebaseStatus, setFirebaseStatus] = useState<FirebaseRuntimeStatus>(() =>
    getFirebaseRuntimeStatus()
  );
  const [firebaseSyncVersion, setFirebaseSyncVersion] = useState(0);
  const [isFirstLaunchSetup, setIsFirstLaunchSetup] = useState<boolean>(
    () => !hasSavedShopCloudConfig()
  );
  const [activeSection, setActiveSection] = useState<NavSection>(() =>
    hasSavedShopCloudConfig() ? 'dashboard' : 'settings'
  );
  const [todayIST, setTodayIST] = useState<string>(() => getISTDateString());
  const [selectedDate, setSelectedDate] = useState<string>(() => getISTDateString());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [jobCardToBill, setJobCardToBill] = useState<JobCard | null>(null);
  const [pendingPurchaseImport, setPendingPurchaseImport] = useState<PurchaseImportItem[] | null>(null);
  const [selectedCustomerIdForView, setSelectedCustomerIdForView] = useState<string | null>(null);
  const [billToPreview, setBillToPreview] = useState<{ bill: Bill; items: BillItem[] } | null>(null);
  const [posQuickAction, setPosQuickAction] = useState<'parts' | 'repair' | null>(null);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [isDownloadingFullReportPdf, setIsDownloadingFullReportPdf] = useState(false);
  const [localLastPdfBackupAt, setLocalLastPdfBackupAt] = useState<string | null>(() => {
    try {
      return typeof window !== 'undefined' ? window.localStorage.getItem(PDF_BACKUP_STORAGE_KEY) : null;
    } catch {
      return null;
    }
  });
  const [remindLaterUntil, setRemindLaterUntil] = useState<string | null>(() => {
    try {
      return typeof window !== 'undefined' ? window.localStorage.getItem(PDF_BACKUP_REMIND_LATER_KEY) : null;
    } catch {
      return null;
    }
  });

  const todayRef = useRef(todayIST);
  const selectedDateRef = useRef(selectedDate);
  const syncInFlightRef = useRef(false);
  const settingsRef = useRef<GarageSettings>(data.settings);
  todayRef.current = todayIST;
  selectedDateRef.current = selectedDate;
  settingsRef.current = data.settings;

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = generateId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const refreshData = useCallback(async () => {
    const snap = await loadAllData();
    setData(snap);
  }, []);

  // Initial database boot — direct Owner-only launch (no PIN / no role lock)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        let snap = await loadAllData();
        if (!active) return;

        // Hydrate IndexedDB settings from saved localStorage Shop & Cloud Setup if present
        const savedCfg = loadShopCloudConfigFromStorage();
        if (savedCfg && savedCfg.garageName) {
          const savedOwnerName = savedCfg.ownerName ?? '';
          const needsHydrate =
            snap.settings.garageName !== savedCfg.garageName ||
            (snap.settings.ownerName ?? '') !== savedOwnerName ||
            snap.settings.address !== savedCfg.address ||
            snap.settings.mobile !== savedCfg.mobile ||
            snap.settings.upiId !== savedCfg.upiId ||
            snap.settings.cloudSyncWebhookUrl !== savedCfg.googleSheetsUrl;
          if (needsHydrate) {
            const db = await getDB();
            const merged: GarageSettings = {
              ...snap.settings,
              garageName: savedCfg.garageName,
              ownerName: savedOwnerName,
              address: savedCfg.address,
              mobile: savedCfg.mobile,
              upiId: savedCfg.upiId,
              cloudSyncWebhookUrl: savedCfg.googleSheetsUrl,
              autoSyncEnabled: Boolean(savedCfg.googleSheetsUrl),
            };
            await db.put('settings', merged);
            snap = await loadAllData();
            if (!active) return;
          }
          if (savedCfg.firebaseConfig) {
            const status = await initializeDynamicFirebase(savedCfg.firebaseConfig);
            if (active) setFirebaseStatus(status);
          }
        }

        setData(snap);

        const owner =
          snap.users.find((u) => u.role === 'owner' && u.active) ??
          snap.users.find((u) => u.role === 'owner') ??
          DEFAULT_OWNER_USER;
        setCurrentUser(owner);
      } catch (err) {
        console.error('Failed to initialize IndexedDB:', err);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Keep browser document title synced with configured Garage Name
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = data.settings.garageName?.trim() || WHITE_LABEL_APP_NAME;
    }
  }, [data.settings.garageName]);

  // Cloud Firestore real-time multi-device sync (starts automatically whenever Firebase is connected)
  useEffect(() => {
    if (loading || !firebaseStatus.connected) return;
    return startFirestoreRealtimeSync(() => {
      void refreshData();
    });
  }, [loading, firebaseStatus.connected, firebaseSyncVersion, refreshData]);

  // CRITICAL: Midnight Daily Rollover Watcher (Asia/Kolkata)
  // Works at 12:00 AM IST while open, and also when app resumes after being closed/offline for days.
  useEffect(() => {
    const checkRollover = () => {
      const result = resolveRolloverDate(todayRef.current, selectedDateRef.current, new Date());
      if (result.rolledOver) {
        setTodayIST(result.todayIST);
        setSelectedDate(result.nextSelectedDate);
        notify('info', `Date rolled over to ${result.todayIST} (IST). Previous records remain safely stored.`);
      }
    };

    let timerId: number | undefined;
    const scheduleNextMidnight = () => {
      const ms = getMsUntilNextISTMidnight(new Date());
      timerId = window.setTimeout(() => {
        checkRollover();
        scheduleNextMidnight();
      }, Math.min(ms, 2147483000));
    };

    scheduleNextMidnight();
    const intervalId = window.setInterval(checkRollover, 60_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') checkRollover();
    };
    window.addEventListener('focus', checkRollover);
    document.addEventListener('visibilitychange', onVis);

    return () => {
      if (timerId) window.clearTimeout(timerId);
      window.clearInterval(intervalId);
      window.removeEventListener('focus', checkRollover);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [notify]);

  // Automatic full-data sync whenever any record is created, updated, or deleted while online
  const pendingQueueCount = useMemo(
    () => data.syncQueue.filter((item) => item.status === 'pending').length,
    [data.syncQueue]
  );

  const executeBackgroundSync = useCallback(
    async (notifyOnSuccess: boolean) => {
      const currentSettings = settingsRef.current;
      const url = currentSettings.cloudSyncWebhookUrl?.trim();
      if (!url || currentSettings.autoSyncEnabled === false) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (syncInFlightRef.current) return;

      syncInFlightRef.current = true;
      setIsSyncingCloud(true);
      try {
        const res = await processSyncQueue(currentSettings, { forceFullSync: false });
        await refreshData();
        if (notifyOnSuccess && res.syncedCount > 0 && !res.error) {
          notify('success', `Synced ${res.syncedCount} offline change(s) to Google Sheets.`);
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncingCloud(false);
      }
    },
    [notify, refreshData]
  );

  useEffect(() => {
    if (loading || isSyncingCloud) return;
    const url = data.settings.cloudSyncWebhookUrl?.trim();
    if (!url || data.settings.autoSyncEnabled === false) return;
    if (pendingQueueCount === 0) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const timer = window.setTimeout(() => {
      void executeBackgroundSync(false);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    loading,
    isSyncingCloud,
    pendingQueueCount,
    data.settings.cloudSyncWebhookUrl,
    data.settings.autoSyncEnabled,
    executeBackgroundSync,
  ]);

  // Automatic retry of pending/failed sync queue when internet returns
  useEffect(() => {
    const onOnline = () => {
      void executeBackgroundSync(true);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [executeBackgroundSync]);

  const requireUser = useCallback((): UserAccount => {
    return currentUser ?? DEFAULT_OWNER_USER;
  }, [currentUser]);

  const saveSettings = useCallback(
    async (next: GarageSettings) => {
      const user = requireUser();
      const db = await getDB();
      const normalized: GarageSettings = {
        ...next,
        cloudSyncWebhookUrl: next.cloudSyncWebhookUrl.trim(),
        autoSyncEnabled: Boolean(next.cloudSyncWebhookUrl.trim()),
        lastPdfBackupAt:
          resolveEffectiveLastPdfBackupAt(next.lastPdfBackupAt, settingsRef.current.lastPdfBackupAt) ??
          undefined,
      };
      await db.put('settings', normalized);
      const existingShopCfg = loadShopCloudConfigFromStorage();
      if (existingShopCfg) {
        const syncedShopCfg: ShopCloudConfig = {
          ...existingShopCfg,
          garageName: normalized.garageName.trim() || existingShopCfg.garageName,
          ownerName: (normalized.ownerName ?? '').trim(),
          address: normalized.address.trim(),
          mobile: normalized.mobile.trim(),
          upiId: normalized.upiId.trim(),
          googleSheetsUrl: normalized.cloudSyncWebhookUrl,
          updatedAt: new Date().toISOString(),
        };
        saveShopCloudConfigToStorage(syncedShopCfg);
        setShopCloudConfig(syncedShopCfg);
      }
      pushRecordToFirestore('settings', normalized as unknown as Record<string, unknown>);
      await recordAuditAndSync({
        user,
        action: 'update',
        entity: 'settings',
        entityId: 'default',
        summary: 'Updated garage settings',
        payload: normalized,
      });
      await refreshData();
      notify('success', 'Settings saved locally.');
    },
    [notify, refreshData, requireUser]
  );

  const setLanguage = useCallback(
    async (lang: LanguageMode) => {
      const next = { ...data.settings, language: lang };
      const db = await getDB();
      await db.put('settings', next);
      pushRecordToFirestore('settings', next as unknown as Record<string, unknown>);
      await refreshData();
    },
    [data.settings, refreshData]
  );

  const saveCustomer = useCallback(
    async (input: Omit<Customer, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>, existingId?: string) => {
      const user = requireUser();
      const db = await getDB();
      const now = new Date().toISOString();
      const existing = existingId ? await db.get('customers', existingId) : undefined;
      const record: Customer = {
        id: existing?.id ?? generateId('cust'),
        name: input.name.trim(),
        mobile: input.mobile.trim(),
        address: input.address?.trim() || '',
        notes: input.notes?.trim() || '',
        deletedAt: existing?.deletedAt ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await db.put('customers', record);
      pushRecordToFirestore('customers', record as unknown as Record<string, unknown>);
      await recordAuditAndSync({
        user,
        action: existing ? 'update' : 'create',
        entity: 'customers',
        entityId: record.id,
        summary: `${existing ? 'Updated' : 'Added'} customer ${record.name} (${record.mobile})`,
        payload: record,
      });
      await refreshData();
      notify('success', `Customer "${record.name}" saved.`);
      return record;
    },
    [notify, refreshData, requireUser]
  );

  const saveVehicle = useCallback(
    async (input: Omit<Vehicle, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>, existingId?: string) => {
      const user = requireUser();
      const db = await getDB();
      const now = new Date().toISOString();
      const existing = existingId ? await db.get('vehicles', existingId) : undefined;
      const record: Vehicle = {
        id: existing?.id ?? generateId('veh'),
        customerId: input.customerId,
        vehicleNumber: input.vehicleNumber.trim().toUpperCase(),
        model: input.model.trim(),
        registrationDetails: input.registrationDetails?.trim() || '',
        notes: input.notes?.trim() || '',
        deletedAt: existing?.deletedAt ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await db.put('vehicles', record);
      pushRecordToFirestore('vehicles', record as unknown as Record<string, unknown>);
      await recordAuditAndSync({
        user,
        action: existing ? 'update' : 'create',
        entity: 'vehicles',
        entityId: record.id,
        summary: `${existing ? 'Updated' : 'Added'} vehicle ${record.vehicleNumber} (${record.model})`,
        payload: record,
      });
      await refreshData();
      notify('success', `Vehicle ${record.vehicleNumber} saved.`);
      return record;
    },
    [notify, refreshData, requireUser]
  );

  const saveProduct = useCallback(
    async (
      input: Omit<Product, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>,
      existingId?: string,
      openingReason?: string
    ) => {
      const user = requireUser();
      const db = await getDB();
      const now = new Date().toISOString();
      const existing = existingId ? await db.get('products', existingId) : undefined;
      const record: Product = {
        id: existing?.id ?? generateId('prod'),
        name: input.name.trim(),
        internalCode: input.internalCode.trim().toUpperCase(),
        barcode: input.barcode.trim(),
        purchasePrice: round2(Number(input.purchasePrice) || 0),
        sellingPrice: round2(Number(input.sellingPrice) || 0),
        stock: round2(Number(input.stock) || 0),
        compatibleModel: input.compatibleModel.trim(),
        unit: input.unit.trim() || 'Piece',
        minStock: Math.max(0, Number(input.minStock) || 0),
        description: input.description?.trim() || '',
        photoDataUrl: input.photoDataUrl,
        gstSlab: Number(input.gstSlab) || 0,
        deletedAt: existing?.deletedAt ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await db.put('products', record);
      const firestoreOps: FirestoreMutationOp[] = [
        {
          store: 'products',
          docId: record.id,
          action: 'set',
          data: record as unknown as Record<string, unknown>,
        },
      ];

      if (!existing && record.stock > 0) {
        const movement: StockMovement = {
          id: generateId('stk'),
          date: getISTDateString(),
          dateTime: now,
          productId: record.id,
          productName: record.name,
          type: 'opening',
          qtyChange: record.stock,
          stockAfter: record.stock,
          reason: openingReason?.trim() || 'Opening stock on product creation',
          referenceType: 'opening',
          createdBy: user.name,
        };
        await db.put('stock_movements', movement);
        firestoreOps.push({
          store: 'stock_movements',
          docId: movement.id,
          action: 'set',
          data: movement as unknown as Record<string, unknown>,
        });
      }

      void commitFirestoreMutations(firestoreOps);

      await recordAuditAndSync({
        user,
        action: existing ? 'update' : 'create',
        entity: 'products',
        entityId: record.id,
        summary: `${existing ? 'Updated' : 'Created'} product ${record.name} (${record.barcode})`,
        payload: record,
      });
      await refreshData();
      notify('success', `Product "${record.name}" saved.`);
      return record;
    },
    [notify, refreshData, requireUser]
  );

  const adjustStock = useCallback(
    async (productId: string, type: StockMovement['type'], qtyChange: number, reason: string) => {
      const user = requireUser();
      await adjustProductStockAtomic({
        productId,
        type,
        qtyChange,
        reason,
        user,
        allowNegativeOverride: user.role === 'owner' && data.settings.allowNegativeStockOverride,
      });
      await refreshData();
      notify('success', 'Stock updated and logged in movement history.');
    },
    [data.settings.allowNegativeStockOverride, notify, refreshData, requireUser]
  );

  const createBill = useCallback(
    async (bill: Bill, items: BillItem[]) => {
      const user = requireUser();
      const allowNeg = user.role === 'owner' && data.settings.allowNegativeStockOverride;
      const { savedBill } = await saveBillAtomic({
        bill,
        items,
        user,
        allowNegativeOverride: allowNeg,
      });
      await refreshData();
      notify('success', `${savedBill.isEstimate ? 'Estimate' : 'Bill'} ${savedBill.billNumber} saved locally.`);
      return savedBill;
    },
    [data.settings.allowNegativeStockOverride, notify, refreshData, requireUser]
  );

  const returnOrCancelBill = useCallback(
    async (params: {
      billId: string;
      action: 'return' | 'cancel';
      returnItems: Array<{ billItemId: string; productId?: string; name: string; qty: number; saleable: boolean; refundAmount: number }>;
      reason: string;
    }) => {
      const user = requireUser();
      await processBillReturnOrCancel({ ...params, user });
      await refreshData();
      notify('success', params.action === 'cancel' ? 'Bill cancelled with stock & ledger reversal.' : 'Return processed with stock & ledger adjustment.');
    },
    [notify, refreshData, requireUser]
  );

  const saveHeldBill = useCallback(
    async (held: HeldBill) => {
      const db = await getDB();
      await db.put('held_bills', held);
      await refreshData();
      notify('info', `Bill placed on hold: ${held.label}`);
    },
    [notify, refreshData]
  );

  const deleteHeldBill = useCallback(
    async (id: string) => {
      const db = await getDB();
      await db.delete('held_bills', id);
      await refreshData();
    },
    [refreshData]
  );

  const saveJobCard = useCallback(
    async (input: Omit<JobCard, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>, existingId?: string) => {
      const user = requireUser();
      const db = await getDB();
      const now = new Date().toISOString();
      const existing = existingId ? await db.get('job_cards', existingId) : undefined;
      const record: JobCard = {
        ...input,
        id: existing?.id ?? generateId('jc'),
        deletedAt: existing?.deletedAt ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await db.put('job_cards', record);
      pushRecordToFirestore('job_cards', record as unknown as Record<string, unknown>);
      await recordAuditAndSync({
        user,
        action: existing ? 'update' : 'create',
        entity: 'job_cards',
        entityId: record.id,
        summary: `${existing ? 'Updated' : 'Created'} Job Card ${record.jobCardNumber} (${record.vehicleNumber}) — ${record.workStatus}`,
        payload: record,
      });
      await refreshData();
      notify('success', `Job Card ${record.jobCardNumber} saved.`);
      return record;
    },
    [notify, refreshData, requireUser]
  );

  const saveSupplier = useCallback(
    async (input: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>, existingId?: string) => {
      const user = requireUser();
      const db = await getDB();
      const now = new Date().toISOString();
      const existing = existingId ? await db.get('suppliers', existingId) : undefined;
      const record: Supplier = {
        id: existing?.id ?? generateId('sup'),
        name: input.name.trim(),
        mobile: input.mobile.trim(),
        address: input.address?.trim() || '',
        notes: input.notes?.trim() || '',
        deletedAt: existing?.deletedAt ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await db.put('suppliers', record);
      pushRecordToFirestore('suppliers', record as unknown as Record<string, unknown>);
      await recordAuditAndSync({
        user,
        action: existing ? 'update' : 'create',
        entity: 'suppliers',
        entityId: record.id,
        summary: `${existing ? 'Updated' : 'Added'} supplier ${record.name}`,
        payload: record,
      });
      await refreshData();
      notify('success', `Supplier "${record.name}" saved.`);
      return record;
    },
    [notify, refreshData, requireUser]
  );

  const createPurchase = useCallback(
    async (purchase: Purchase, items: PurchaseItem[]) => {
      const user = requireUser();
      await savePurchaseAtomic({ purchase, items, user });
      await refreshData();
      notify('success', `Purchase ${purchase.invoiceNumber} saved and stock increased.`);
    },
    [notify, refreshData, requireUser]
  );

  const recordSupplierPayment = useCallback(
    async (params: { supplierId: string; amount: number; mode: 'cash' | 'upi' | 'card'; reference?: string; notes?: string }) => {
      const user = requireUser();
      const db = await getDB();
      const sup = await db.get('suppliers', params.supplierId);
      if (!sup) throw new Error('Supplier not found');
      const now = new Date().toISOString();
      const today = getISTDateString();
      const amt = round2(params.amount);

      const tx = db.transaction(['supplier_ledger', 'payments', 'audit_log', 'sync_queue'], 'readwrite');
      const entryId = generateId('sled');
      const ledgerEntry = {
        id: entryId,
        supplierId: sup.id,
        date: today,
        dateTime: now,
        type: 'payment' as const,
        debit: 0,
        credit: amt,
        mode: params.mode,
        reference: params.reference?.trim() || '',
        notes: params.notes?.trim() || 'Supplier payment',
        createdBy: user.name,
      };
      await tx.objectStore('supplier_ledger').put(ledgerEntry);
      const supplierPayRec: PaymentRecord = {
        id: generateId('pay'),
        date: today,
        dateTime: now,
        direction: 'out',
        category: 'supplier_payment',
        supplierId: sup.id,
        supplierName: sup.name,
        mode: params.mode,
        amount: amt,
        reference: params.reference?.trim() || '',
        notes: params.notes?.trim() || '',
        createdBy: user.name,
        createdAt: now,
      };
      await tx.objectStore('payments').put(supplierPayRec);
      await tx.objectStore('audit_log').put({
        id: generateId('aud'),
        timestamp: now,
        date: today,
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        action: 'create',
        entity: 'supplier_ledger',
        entityId: entryId,
        summary: `Paid ₹${amt} (${params.mode.toUpperCase()}) to supplier ${sup.name}`,
      });
      await tx.objectStore('sync_queue').put({
        id: generateId('sync'),
        entity: 'supplier_ledger',
        entityId: entryId,
        action: 'create',
        payload: ledgerEntry,
        status: 'pending',
        retries: 0,
        createdAt: now,
      });
      await tx.done;
      void commitFirestoreMutations([
        {
          store: 'supplier_ledger',
          docId: ledgerEntry.id,
          action: 'set',
          data: ledgerEntry as unknown as Record<string, unknown>,
        },
        {
          store: 'payments',
          docId: supplierPayRec.id,
          action: 'set',
          data: supplierPayRec as unknown as Record<string, unknown>,
        },
      ]);
      await refreshData();
      notify('success', `Recorded ₹${amt} payment to ${sup.name}.`);
    },
    [notify, refreshData, requireUser]
  );

  const recordCustomerCreditPayment = useCallback(
    async (params: {
      customerId: string;
      amount: number;
      mode: 'cash' | 'upi' | 'card';
      upiVerified?: boolean;
      billId?: string;
      billNumber?: string;
      notes?: string;
    }) => {
      if (params.mode === 'upi' && !params.upiVerified) {
        throw new Error('Please confirm UPI receipt verification before marking credit payment as received.');
      }
      const user = requireUser();
      const db = await getDB();
      const cust = await db.get('customers', params.customerId);
      if (!cust) throw new Error('Customer not found');
      const now = new Date().toISOString();
      const today = getISTDateString();
      const amt = round2(params.amount);

      const tx = db.transaction(['customer_ledger', 'payments', 'bills', 'audit_log', 'sync_queue'], 'readwrite');
      const entryId = generateId('cled');
      const ledgerEntry = {
        id: entryId,
        customerId: cust.id,
        date: today,
        dateTime: now,
        type: 'payment' as const,
        debit: 0,
        credit: amt,
        mode: params.mode,
        billId: params.billId,
        billNumber: params.billNumber,
        notes: params.notes?.trim() || 'Old credit / udhari collection',
        createdBy: user.name,
      };
      await tx.objectStore('customer_ledger').put(ledgerEntry);

      const payRec: PaymentRecord = {
        id: generateId('pay'),
        date: today,
        dateTime: now,
        direction: 'in',
        category: 'old_credit_collection',
        billId: params.billId,
        billNumber: params.billNumber,
        customerId: cust.id,
        customerName: cust.name,
        mode: params.mode,
        amount: amt,
        upiVerified: params.mode === 'upi' ? true : undefined,
        notes: params.notes?.trim() || '',
        createdBy: user.name,
        createdAt: now,
      };
      await tx.objectStore('payments').put(payRec);

      // Update linked bill paid/pending status if selected
      let updatedLinkedBill: Bill | undefined;
      if (params.billId) {
        const bill = await tx.objectStore('bills').get(params.billId);
        if (bill) {
          bill.paidAmount = round2(bill.paidAmount + amt);
          bill.pendingAmount = round2(Math.max(0, bill.grandTotal - bill.paidAmount));
          bill.paymentStatus = bill.pendingAmount <= 0.01 ? 'Paid' : 'Partial';
          bill.updatedAt = now;
          await tx.objectStore('bills').put(bill);
          updatedLinkedBill = bill;
        }
      }

      await tx.objectStore('audit_log').put({
        id: generateId('aud'),
        timestamp: now,
        date: today,
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        action: 'create',
        entity: 'customer_ledger',
        entityId: entryId,
        summary: `Collected ₹${amt} (${params.mode.toUpperCase()}) old credit from ${cust.name}`,
      });
      await tx.objectStore('sync_queue').put({
        id: generateId('sync'),
        entity: 'customer_ledger',
        entityId: entryId,
        action: 'create',
        payload: { ledgerEntry, payRec },
        status: 'pending',
        retries: 0,
        createdAt: now,
      });
      await tx.done;
      const creditFirestoreOps: FirestoreMutationOp[] = [
        {
          store: 'customer_ledger',
          docId: ledgerEntry.id,
          action: 'set',
          data: ledgerEntry as unknown as Record<string, unknown>,
        },
        {
          store: 'payments',
          docId: payRec.id,
          action: 'set',
          data: payRec as unknown as Record<string, unknown>,
        },
      ];
      if (updatedLinkedBill) {
        creditFirestoreOps.push({
          store: 'bills',
          docId: updatedLinkedBill.id,
          action: 'set',
          data: updatedLinkedBill as unknown as Record<string, unknown>,
        });
      }
      void commitFirestoreMutations(creditFirestoreOps);
      await refreshData();
      notify('success', `Collected ₹${amt} from ${cust.name}.`);
    },
    [notify, refreshData, requireUser]
  );

  const recordCustomerManualAdjustment = useCallback(
    async (params: { customerId: string; debit: number; credit: number; reason: string }) => {
      if (!params.reason.trim()) throw new Error('Reason is mandatory for manual Khata adjustment.');
      const user = requireUser();
      const db = await getDB();
      const now = new Date().toISOString();
      const today = getISTDateString();
      const entry = {
        id: generateId('cled'),
        customerId: params.customerId,
        date: today,
        dateTime: now,
        type: 'adjustment' as const,
        debit: round2(params.debit),
        credit: round2(params.credit),
        reason: params.reason.trim(),
        notes: params.reason.trim(),
        createdBy: user.name,
      };
      await db.put('customer_ledger', entry);
      pushRecordToFirestore('customer_ledger', entry as unknown as Record<string, unknown>);
      await recordAuditAndSync({
        user,
        action: 'create',
        entity: 'customer_ledger',
        entityId: entry.id,
        summary: `Manual Khata adjustment (+₹${entry.debit} / -₹${entry.credit}): ${entry.reason}`,
        payload: entry,
      });
      await refreshData();
      notify('success', 'Manual Khata adjustment recorded.');
    },
    [notify, refreshData, requireUser]
  );

  const saveExpense = useCallback(
    async (input: Omit<Expense, 'id' | 'createdAt' | 'deletedAt'>) => {
      const user = requireUser();
      const db = await getDB();
      const now = new Date().toISOString();
      const record: Expense = {
        ...input,
        id: generateId('exp'),
        amount: round2(input.amount),
        deletedAt: null,
        createdAt: now,
      };
      await db.put('expenses', record);
      pushRecordToFirestore('expenses', record as unknown as Record<string, unknown>);
      await recordAuditAndSync({
        user,
        action: 'create',
        entity: 'expenses',
        entityId: record.id,
        summary: `Added expense "${record.title}" (₹${record.amount}, ${record.paymentMode})`,
        payload: record,
      });
      await refreshData();
      notify('success', `Expense "${record.title}" saved.`);
    },
    [notify, refreshData, requireUser]
  );

  const saveDailyClosing = useCallback(
    async (record: DailySummaryRecord) => {
      const user = requireUser();
      const db = await getDB();
      await db.put('daily_summary', record);
      pushRecordToFirestore('daily_summary', record as unknown as Record<string, unknown>);
      await recordAuditAndSync({
        user,
        action: 'update',
        entity: 'daily_summary',
        entityId: record.date,
        summary: `Saved Daily Closing Report for ${record.date} (Expected Cash: ₹${record.expectedClosingCash})`,
        payload: record,
      });
      await refreshData();
      notify('success', `Daily Closing Report saved for ${record.date}.`);
    },
    [notify, refreshData, requireUser]
  );

  const softDeleteRecord = useCallback(
    async (store: 'customers' | 'products' | 'bills' | 'job_cards' | 'suppliers' | 'expenses', id: string, label: string) => {
      const user = requireUser();
      if (user.role !== 'owner') {
        throw new Error('Only Owner/Admin can delete records.');
      }
      const db = await getDB();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rec = (await db.get(store, id)) as any;
      if (!rec) return;
      const now = new Date().toISOString();
      rec.deletedAt = now;
      rec.updatedAt = now;
      await db.put(store, rec);
      pushRecordToFirestore(store, rec as Record<string, unknown>);
      await recordAuditAndSync({
        user,
        action: 'delete',
        entity: store,
        entityId: id,
        summary: `Moved ${store} "${label}" to Trash`,
        payload: rec,
      });
      await refreshData();
      notify('info', `Moved "${label}" to Trash. You can restore it from Settings > Trash.`);
    },
    [notify, refreshData, requireUser]
  );

  const restoreDeletedRecord = useCallback(
    async (store: 'customers' | 'products' | 'bills' | 'job_cards' | 'suppliers' | 'expenses', id: string, label: string) => {
      const user = requireUser();
      if (user.role !== 'owner') {
        throw new Error('Only Owner/Admin can restore deleted records.');
      }
      const db = await getDB();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rec = (await db.get(store, id)) as any;
      if (!rec) return;
      rec.deletedAt = null;
      rec.updatedAt = new Date().toISOString();
      await db.put(store, rec);
      pushRecordToFirestore(store, rec as Record<string, unknown>);
      await recordAuditAndSync({
        user,
        action: 'restore',
        entity: store,
        entityId: id,
        summary: `Restored ${store} "${label}" from Trash`,
        payload: rec,
      });
      await refreshData();
      notify('success', `Restored "${label}" from Trash.`);
    },
    [notify, refreshData, requireUser]
  );

  const permanentlyDeleteRecord = useCallback(
    async (store: 'customers' | 'products' | 'bills' | 'job_cards' | 'suppliers' | 'expenses', id: string, label: string) => {
      const user = requireUser();
      if (user.role !== 'owner') {
        throw new Error('Only Owner/Admin can permanently delete records.');
      }
      const db = await getDB();
      await db.delete(store, id);
      deleteRecordFromFirestore(store, id);
      await recordAuditAndSync({
        user,
        action: 'delete',
        entity: store,
        entityId: id,
        summary: `Permanently deleted ${store} "${label}"`,
        payload: { id, permanent: true },
      });
      await refreshData();
      notify('info', `Permanently deleted "${label}".`);
    },
    [notify, refreshData, requireUser]
  );

  const runExportBackup = useCallback(async () => {
    const payload = await exportFullBackup();
    const db = await getDB();
    const nextSettings = { ...data.settings, lastBackupAt: payload.exportedAt };
    await db.put('settings', nextSettings);
    pushRecordToFirestore('settings', nextSettings as unknown as Record<string, unknown>);
    await refreshData();
    notify('success', 'Full garage backup exported.');
    return payload;
  }, [data.settings, notify, refreshData]);

  const runRestoreBackup = useCallback(
    async (payload: FullBackupPayload) => {
      await restoreFullBackup(payload);
      void syncFullBackupToFirestore(payload);
      await refreshData();
      notify('success', 'Backup restored successfully.');
    },
    [notify, refreshData]
  );

  const runCloudSync = useCallback(
    async (overrideWebhookUrl?: string) => {
      if (syncInFlightRef.current) {
        return { syncedCount: 0, failedCount: 0 };
      }
      syncInFlightRef.current = true;
      setIsSyncingCloud(true);
      try {
        const res = await processSyncQueue(settingsRef.current, {
          forceFullSync: true,
          overrideWebhookUrl,
        });
        await refreshData();
        if (res.error) {
          notify('error', res.error);
        } else if (res.failedCount > 0) {
          notify('error', `Sync failed for ${res.failedCount} item(s). Local records remain safe.`);
        } else {
          notify('success', 'All garage data synced to Google Sheets.');
        }
        return res;
      } finally {
        syncInFlightRef.current = false;
        setIsSyncingCloud(false);
      }
    },
    [notify, refreshData]
  );

  const fetchCloudRestoreBackup = useCallback(async (webhookUrl: string) => {
    return fetchBackupFromGoogleSheets(webhookUrl);
  }, []);

  // Keep localStorage and Firestore settings aligned on lastPdfBackupAt
  const lastPdfBackupAt = useMemo(
    () => resolveEffectiveLastPdfBackupAt(localLastPdfBackupAt, data.settings.lastPdfBackupAt),
    [localLastPdfBackupAt, data.settings.lastPdfBackupAt]
  );

  useEffect(() => {
    if (!lastPdfBackupAt || lastPdfBackupAt === localLastPdfBackupAt) return;
    setLocalLastPdfBackupAt(lastPdfBackupAt);
    try {
      window.localStorage.setItem(PDF_BACKUP_STORAGE_KEY, lastPdfBackupAt);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [lastPdfBackupAt, localLastPdfBackupAt]);

  const hasFinalizedBills = useMemo(
    () => data.bills.some((b) => !b.deletedAt && !b.isEstimate),
    [data.bills]
  );

  const pdfBackupReminder = useMemo(
    () =>
      evaluatePdfBackupReminder({
        lastPdfBackupAt,
        hasBills: hasFinalizedBills,
        remindLaterUntil,
      }),
    [lastPdfBackupAt, hasFinalizedBills, remindLaterUntil]
  );

  const remindPdfBackupLater = useCallback(() => {
    const snoozeUntil = computeRemindLaterUntilIso();
    setRemindLaterUntil(snoozeUntil);
    try {
      window.localStorage.setItem(PDF_BACKUP_REMIND_LATER_KEY, snoozeUntil);
    } catch {
      // Ignore storage errors
    }
    notify('info', 'Backup reminder snoozed. You can download Full Report PDF anytime from More.');
  }, [notify]);

  const downloadFullGarageReportPdf = useCallback(async () => {
    if (isDownloadingFullReportPdf) return;
    setIsDownloadingFullReportPdf(true);
    try {
      const reportDataset = await fetchFullReportDataFromFirestore(data);
      await exportFullGarageReportPDF({
        bills: reportDataset.bills,
        customers: reportDataset.customers,
        customerLedger: reportDataset.customerLedger,
        products: reportDataset.products,
        expenses: reportDataset.expenses,
        settings: reportDataset.settings,
      });

      const nowIso = new Date().toISOString();
      setLocalLastPdfBackupAt(nowIso);
      setRemindLaterUntil(null);
      try {
        window.localStorage.setItem(PDF_BACKUP_STORAGE_KEY, nowIso);
        window.localStorage.removeItem(PDF_BACKUP_REMIND_LATER_KEY);
      } catch {
        // Ignore storage errors
      }

      const db = await getDB();
      const nextSettings: GarageSettings = {
        ...settingsRef.current,
        lastPdfBackupAt: nowIso,
      };
      await db.put('settings', nextSettings);
      pushRecordToFirestore('settings', nextSettings as unknown as Record<string, unknown>);
      await refreshData();
      notify('success', 'Full Garage Report PDF downloaded. 15-day backup timer reset.');
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Could not generate Full Garage Report PDF.'
      );
    } finally {
      setIsDownloadingFullReportPdf(false);
    }
  }, [data, isDownloadingFullReportPdf, notify, refreshData]);

  const saveShopAndCloudSetup = useCallback(
    async (input: {
      garageName: string;
      ownerName?: string;
      address: string;
      mobile: string;
      upiId: string;
      googleSheetsUrl: string;
      firebaseRawSnippet: string;
    }): Promise<{ ok: boolean; firebaseConnected: boolean; error?: string }> => {
      const garageName = input.garageName.trim();
      if (!garageName) {
        notify('error', 'Please enter your Garage Name.');
        return { ok: false, firebaseConnected: firebaseStatus.connected, error: 'Garage Name is required.' };
      }

      const parsedFirebase = parseFirebaseConfigInput(input.firebaseRawSnippet);
      if (!parsedFirebase.ok) {
        const errMsg = parsedFirebase.error || 'Invalid Firebase configuration snippet.';
        notify('error', errMsg);
        return { ok: false, firebaseConnected: firebaseStatus.connected, error: errMsg };
      }

      const nowIso = new Date().toISOString();
      const nextShopCfg: ShopCloudConfig = {
        garageName,
        ownerName: (input.ownerName ?? '').trim(),
        address: input.address.trim(),
        mobile: input.mobile.trim(),
        upiId: input.upiId.trim(),
        googleSheetsUrl: input.googleSheetsUrl.trim(),
        firebaseConfig: parsedFirebase.config,
        firebaseRawSnippet: parsedFirebase.config
          ? formatFirebaseConfigSnippet(parsedFirebase.config)
          : '',
        updatedAt: nowIso,
      };

      saveShopCloudConfigToStorage(nextShopCfg);
      setShopCloudConfig(nextShopCfg);
      setIsFirstLaunchSetup(false);

      const user = requireUser();
      const db = await getDB();
      const nextSettings: GarageSettings = {
        ...settingsRef.current,
        garageName: nextShopCfg.garageName,
        ownerName: nextShopCfg.ownerName ?? '',
        address: nextShopCfg.address,
        mobile: nextShopCfg.mobile,
        upiId: nextShopCfg.upiId,
        cloudSyncWebhookUrl: nextShopCfg.googleSheetsUrl,
        autoSyncEnabled: Boolean(nextShopCfg.googleSheetsUrl),
        lastPdfBackupAt:
          resolveEffectiveLastPdfBackupAt(
            settingsRef.current.lastPdfBackupAt,
            localLastPdfBackupAt
          ) ?? undefined,
      };
      await db.put('settings', nextSettings);

      const fbStatus = await initializeDynamicFirebase(nextShopCfg.firebaseConfig);
      setFirebaseStatus(fbStatus);
      setFirebaseSyncVersion((v) => v + 1);

      if (fbStatus.connected) {
        pushRecordToFirestore('settings', nextSettings as unknown as Record<string, unknown>);
      }

      await recordAuditAndSync({
        user,
        action: 'update',
        entity: 'settings',
        entityId: 'default',
        summary: `Saved Shop & Cloud Setup for ${nextShopCfg.garageName}`,
        payload: nextSettings,
      });

      await refreshData();

      if (fbStatus.error) {
        notify('error', `Shop saved, but Firebase failed: ${fbStatus.error}`);
        return { ok: false, firebaseConnected: false, error: fbStatus.error };
      }

      notify(
        'success',
        fbStatus.connected
          ? `Saved! Connected to Firebase project "${fbStatus.projectId}".`
          : 'Shop & Cloud settings saved locally.'
      );
      return { ok: true, firebaseConnected: fbStatus.connected };
    },
    [firebaseStatus.connected, localLastPdfBackupAt, notify, refreshData, requireUser]
  );

  const lang = data.settings.language ?? 'en';
  const t = useCallback((key: string) => translateKey(key, lang), [lang]);

  const value = useMemo<AppContextValue>(
    () => ({
      loading,
      data,
      currentUser,
      activeSection,
      setActiveSection,
      selectedDate,
      setSelectedDate,
      todayIST,
      lang,
      t,
      isOwner: true,
      isStaff: false,
      isMechanic: false,
      toasts,
      notify,
      dismissToast,
      jobCardToBill,
      setJobCardToBill,
      pendingPurchaseImport,
      setPendingPurchaseImport,
      selectedCustomerIdForView,
      setSelectedCustomerIdForView,
      billToPreview,
      setBillToPreview,
      posQuickAction,
      setPosQuickAction,
      refreshData,
      saveSettings,
      setLanguage,
      saveCustomer,
      saveVehicle,
      saveProduct,
      adjustStock,
      createBill,
      returnOrCancelBill,
      saveHeldBill,
      deleteHeldBill,
      saveJobCard,
      saveSupplier,
      createPurchase,
      recordSupplierPayment,
      recordCustomerCreditPayment,
      recordCustomerManualAdjustment,
      saveExpense,
      saveDailyClosing,
      softDeleteRecord,
      restoreDeletedRecord,
      permanentlyDeleteRecord,
      shopCloudConfig,
      firebaseStatus,
      isFirstLaunchSetup,
      saveShopAndCloudSetup,
      isSyncingCloud,
      isDownloadingFullReportPdf,
      lastPdfBackupAt,
      pdfBackupReminder,
      downloadFullGarageReportPdf,
      remindPdfBackupLater,
      runExportBackup,
      runRestoreBackup,
      runCloudSync,
      fetchCloudRestoreBackup,
    }),
    [
      loading,
      data,
      currentUser,
      activeSection,
      selectedDate,
      todayIST,
      lang,
      t,
      toasts,
      notify,
      dismissToast,
      jobCardToBill,
      pendingPurchaseImport,
      selectedCustomerIdForView,
      billToPreview,
      posQuickAction,
      refreshData,
      saveSettings,
      setLanguage,
      saveCustomer,
      saveVehicle,
      saveProduct,
      adjustStock,
      createBill,
      returnOrCancelBill,
      saveHeldBill,
      deleteHeldBill,
      saveJobCard,
      saveSupplier,
      createPurchase,
      recordSupplierPayment,
      recordCustomerCreditPayment,
      recordCustomerManualAdjustment,
      saveExpense,
      saveDailyClosing,
      softDeleteRecord,
      restoreDeletedRecord,
      permanentlyDeleteRecord,
      shopCloudConfig,
      firebaseStatus,
      isFirstLaunchSetup,
      saveShopAndCloudSetup,
      isSyncingCloud,
      isDownloadingFullReportPdf,
      lastPdfBackupAt,
      pdfBackupReminder,
      downloadFullGarageReportPdf,
      remindPdfBackupLater,
      runExportBackup,
      runRestoreBackup,
      runCloudSync,
      fetchCloudRestoreBackup,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
