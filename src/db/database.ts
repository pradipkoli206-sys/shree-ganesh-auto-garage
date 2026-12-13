import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AuditLogEntry,
  Bill,
  BillItem,
  Customer,
  CustomerLedgerEntry,
  DailySummaryRecord,
  Expense,
  FullBackupPayload,
  GarageSettings,
  HeldBill,
  JobCard,
  PaymentRecord,
  Product,
  Purchase,
  PurchaseItem,
  StockMovement,
  Supplier,
  SupplierLedgerEntry,
  SyncQueueItem,
  UserAccount,
  Vehicle,
} from '../types';
import { getISTDateString } from '../utils/timezone';
import { round2 } from '../utils/calculations';
import { buildGoogleSheetsSyncPayload, parseGoogleSheetsRestorePayload } from '../utils/cloudSync';
import type { FirestoreMutationOp } from '../utils/firestoreSyncHelpers';
import { commitFirestoreMutations } from './firestoreSync';
import {
  isValidBackupPayloadStructure,
  WHITE_LABEL_APP_NAME,
} from '../utils/shopCloudConfig';

const DB_NAME = 'auto_garage_manager_db';
const DB_VERSION = 1;

interface GarageDBSchema extends DBSchema {
  customers: { key: string; value: Customer };
  vehicles: { key: string; value: Vehicle; indexes: { 'by-customer': string } };
  products: { key: string; value: Product; indexes: { 'by-barcode': string } };
  bills: { key: string; value: Bill; indexes: { 'by-date': string; 'by-tx': string } };
  bill_items: { key: string; value: BillItem; indexes: { 'by-bill': string } };
  payments: { key: string; value: PaymentRecord; indexes: { 'by-date': string } };
  job_cards: { key: string; value: JobCard; indexes: { 'by-date': string } };
  purchases: { key: string; value: Purchase; indexes: { 'by-date': string } };
  purchase_items: { key: string; value: PurchaseItem; indexes: { 'by-purchase': string } };
  stock_movements: { key: string; value: StockMovement; indexes: { 'by-product': string; 'by-date': string } };
  suppliers: { key: string; value: Supplier };
  supplier_ledger: { key: string; value: SupplierLedgerEntry; indexes: { 'by-supplier': string } };
  customer_ledger: { key: string; value: CustomerLedgerEntry; indexes: { 'by-customer': string } };
  expenses: { key: string; value: Expense; indexes: { 'by-date': string } };
  daily_summary: { key: string; value: DailySummaryRecord };
  users_roles: { key: string; value: UserAccount };
  sync_queue: { key: string; value: SyncQueueItem };
  audit_log: { key: string; value: AuditLogEntry };
  settings: { key: string; value: GarageSettings };
  held_bills: { key: string; value: HeldBill };
}

export const ALL_STORE_NAMES = [
  'customers',
  'vehicles',
  'products',
  'bills',
  'bill_items',
  'payments',
  'job_cards',
  'purchases',
  'purchase_items',
  'stock_movements',
  'suppliers',
  'supplier_ledger',
  'customer_ledger',
  'expenses',
  'daily_summary',
  'users_roles',
  'sync_queue',
  'audit_log',
  'settings',
  'held_bills',
] as const;

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getDefaultSettings(): GarageSettings {
  return {
    id: 'default',
    garageName: 'Auto Garage',
    ownerName: '',
    address: '',
    mobile: '',
    invoiceFooter: 'Thank you for your business. Goods once sold can be exchanged within 7 days with original bill.',
    upiId: '',
    gstEnabled: false,
    gstin: '',
    defaultGstSlab: 18,
    taxSlabs: [5, 18, 28],
    defaultBillType: 'non_gst',
    currency: 'INR',
    dateFormat: 'DD MMM YYYY',
    timezone: 'Asia/Kolkata',
    billPrefix: 'INV',
    jobCardPrefix: 'JC',
    printLayout: 'thermal_80',
    barcodePrefix: 'PART',
    allowNegativeStockOverride: false,
    language: 'en',
    vehicleModels: ['Bajaj RE', 'Piaggio Ape', 'Atul Shakti', 'Mahindra Alfa'],
    productUnits: ['Piece', 'Set', 'Litre', 'Packet', 'Pair', 'Bottle', 'Metre'],
    repairQuickButtons: [
      { id: 'rq_1', label: 'Engine Oil Change', rate: 120, type: 'labour' },
      { id: 'rq_2', label: 'Clutch Plate Replace', rate: 300, type: 'labour' },
      { id: 'rq_3', label: 'Brake Shoe Service', rate: 150, type: 'labour' },
      { id: 'rq_4', label: 'Full Auto Servicing', rate: 450, type: 'labour' },
      { id: 'rq_5', label: 'Carburetor / CNG Tuning', rate: 200, type: 'labour' },
      { id: 'rq_6', label: 'Lathe / Cylinder Boring', rate: 400, type: 'outside_work' },
      { id: 'rq_7', label: 'Welding / Chassis Work', rate: 250, type: 'outside_work' },
      { id: 'rq_8', label: 'Auto Electrician Check', rate: 200, type: 'outside_work' },
    ],
    cloudSyncWebhookUrl: '',
    cloudSyncApiKey: '',
    autoSyncEnabled: false,
  };
}

export function getDefaultUsers(): UserAccount[] {
  const now = new Date().toISOString();
  return [
    { id: 'usr_owner', name: 'Garage Owner', role: 'owner', pin: '1234', active: true, createdAt: now },
    { id: 'usr_staff', name: 'Billing Staff', role: 'staff', pin: '2222', active: true, createdAt: now },
    { id: 'usr_mech', name: 'Senior Mechanic', role: 'mechanic', pin: '3333', active: true, createdAt: now },
  ];
}

let dbPromise: Promise<IDBPDatabase<GarageDBSchema>> | null = null;

export function getDB(): Promise<IDBPDatabase<GarageDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<GarageDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('customers')) {
          db.createObjectStore('customers', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('vehicles')) {
          const s = db.createObjectStore('vehicles', { keyPath: 'id' });
          s.createIndex('by-customer', 'customerId');
        }
        if (!db.objectStoreNames.contains('products')) {
          const s = db.createObjectStore('products', { keyPath: 'id' });
          s.createIndex('by-barcode', 'barcode');
        }
        if (!db.objectStoreNames.contains('bills')) {
          const s = db.createObjectStore('bills', { keyPath: 'id' });
          s.createIndex('by-date', 'date');
          s.createIndex('by-tx', 'transactionId', { unique: true });
        }
        if (!db.objectStoreNames.contains('bill_items')) {
          const s = db.createObjectStore('bill_items', { keyPath: 'id' });
          s.createIndex('by-bill', 'billId');
        }
        if (!db.objectStoreNames.contains('payments')) {
          const s = db.createObjectStore('payments', { keyPath: 'id' });
          s.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('job_cards')) {
          const s = db.createObjectStore('job_cards', { keyPath: 'id' });
          s.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('purchases')) {
          const s = db.createObjectStore('purchases', { keyPath: 'id' });
          s.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('purchase_items')) {
          const s = db.createObjectStore('purchase_items', { keyPath: 'id' });
          s.createIndex('by-purchase', 'purchaseId');
        }
        if (!db.objectStoreNames.contains('stock_movements')) {
          const s = db.createObjectStore('stock_movements', { keyPath: 'id' });
          s.createIndex('by-product', 'productId');
          s.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('suppliers')) {
          db.createObjectStore('suppliers', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('supplier_ledger')) {
          const s = db.createObjectStore('supplier_ledger', { keyPath: 'id' });
          s.createIndex('by-supplier', 'supplierId');
        }
        if (!db.objectStoreNames.contains('customer_ledger')) {
          const s = db.createObjectStore('customer_ledger', { keyPath: 'id' });
          s.createIndex('by-customer', 'customerId');
        }
        if (!db.objectStoreNames.contains('expenses')) {
          const s = db.createObjectStore('expenses', { keyPath: 'id' });
          s.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('daily_summary')) {
          db.createObjectStore('daily_summary', { keyPath: 'date' });
        }
        if (!db.objectStoreNames.contains('users_roles')) {
          db.createObjectStore('users_roles', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('sync_queue')) {
          db.createObjectStore('sync_queue', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('audit_log')) {
          db.createObjectStore('audit_log', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('held_bills')) {
          db.createObjectStore('held_bills', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function initializeDefaults(): Promise<void> {
  const db = await getDB();
  const existingSettings = await db.get('settings', 'default');
  if (!existingSettings) {
    await db.put('settings', getDefaultSettings());
  }
  const existingUsers = await db.getAll('users_roles');
  if (existingUsers.length === 0) {
    const tx = db.transaction('users_roles', 'readwrite');
    for (const u of getDefaultUsers()) {
      await tx.store.put(u);
    }
    await tx.done;
  }
}

export interface DatabaseSnapshot {
  customers: Customer[];
  vehicles: Vehicle[];
  products: Product[];
  bills: Bill[];
  billItems: BillItem[];
  payments: PaymentRecord[];
  jobCards: JobCard[];
  purchases: Purchase[];
  purchaseItems: PurchaseItem[];
  stockMovements: StockMovement[];
  suppliers: Supplier[];
  supplierLedger: SupplierLedgerEntry[];
  customerLedger: CustomerLedgerEntry[];
  expenses: Expense[];
  dailySummaries: DailySummaryRecord[];
  users: UserAccount[];
  syncQueue: SyncQueueItem[];
  auditLogs: AuditLogEntry[];
  settings: GarageSettings;
  heldBills: HeldBill[];
}

export async function loadAllData(): Promise<DatabaseSnapshot> {
  await initializeDefaults();
  const db = await getDB();
  const [
    customers,
    vehicles,
    products,
    bills,
    billItems,
    payments,
    jobCards,
    purchases,
    purchaseItems,
    stockMovements,
    suppliers,
    supplierLedger,
    customerLedger,
    expenses,
    dailySummaries,
    users,
    syncQueue,
    auditLogs,
    settingsList,
    heldBills,
  ] = await Promise.all([
    db.getAll('customers'),
    db.getAll('vehicles'),
    db.getAll('products'),
    db.getAll('bills'),
    db.getAll('bill_items'),
    db.getAll('payments'),
    db.getAll('job_cards'),
    db.getAll('purchases'),
    db.getAll('purchase_items'),
    db.getAll('stock_movements'),
    db.getAll('suppliers'),
    db.getAll('supplier_ledger'),
    db.getAll('customer_ledger'),
    db.getAll('expenses'),
    db.getAll('daily_summary'),
    db.getAll('users_roles'),
    db.getAll('sync_queue'),
    db.getAll('audit_log'),
    db.getAll('settings'),
    db.getAll('held_bills'),
  ]);

  return {
    customers,
    vehicles,
    products,
    bills: bills.sort((a, b) => b.dateTime.localeCompare(a.dateTime)),
    billItems,
    payments: payments.sort((a, b) => b.dateTime.localeCompare(a.dateTime)),
    jobCards: jobCards.sort((a, b) => b.receivedDateTime.localeCompare(a.receivedDateTime)),
    purchases: purchases.sort((a, b) => b.dateTime.localeCompare(a.dateTime)),
    purchaseItems,
    stockMovements: stockMovements.sort((a, b) => b.dateTime.localeCompare(a.dateTime)),
    suppliers,
    supplierLedger: supplierLedger.sort((a, b) => b.dateTime.localeCompare(a.dateTime)),
    customerLedger: customerLedger.sort((a, b) => b.dateTime.localeCompare(a.dateTime)),
    expenses: expenses.sort((a, b) => b.dateTime.localeCompare(a.dateTime)),
    dailySummaries: dailySummaries.sort((a, b) => b.date.localeCompare(a.date)),
    users,
    syncQueue: syncQueue.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    auditLogs: auditLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    settings: settingsList[0] ?? getDefaultSettings(),
    heldBills: heldBills.sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
  };
}

export async function recordAuditAndSync(params: {
  user: UserAccount;
  action: 'create' | 'update' | 'delete' | 'restore';
  entity: string;
  entityId: string;
  summary: string;
  payload: unknown;
}): Promise<void> {
  const db = await getDB();
  const now = new Date().toISOString();
  const auditEntry: AuditLogEntry = {
    id: generateId('aud'),
    timestamp: now,
    date: getISTDateString(),
    userId: params.user.id,
    userName: params.user.name,
    userRole: params.user.role,
    action: params.action,
    entity: params.entity,
    entityId: params.entityId,
    summary: params.summary,
  };
  const syncEntry: SyncQueueItem = {
    id: generateId('sync'),
    entity: params.entity,
    entityId: params.entityId,
    action: params.action,
    payload: params.payload,
    status: 'pending',
    retries: 0,
    createdAt: now,
  };
  const tx = db.transaction(['audit_log', 'sync_queue'], 'readwrite');
  await tx.objectStore('audit_log').put(auditEntry);
  await tx.objectStore('sync_queue').put(syncEntry);
  await tx.done;
}

/**
 * Atomic Bill Save with Duplicate Transaction Protection, Stock Deduction, Payment Records, and Customer Ledger update.
 */
export async function saveBillAtomic(params: {
  bill: Bill;
  items: BillItem[];
  user: UserAccount;
  allowNegativeOverride: boolean;
}): Promise<{ savedBill: Bill }> {
  const db = await getDB();
  const { bill, items, user, allowNegativeOverride } = params;

  // Duplicate bill protection check via unique transactionId index
  const existing = await db.getFromIndex('bills', 'by-tx', bill.transactionId);
  if (existing) {
    throw new Error(`Duplicate bill prevented (Transaction ${bill.transactionId} already saved as ${existing.billNumber}).`);
  }

  const firestoreOps: FirestoreMutationOp[] = [];

  const tx = db.transaction(
    ['bills', 'bill_items', 'products', 'stock_movements', 'payments', 'customer_ledger', 'job_cards', 'audit_log', 'sync_queue'],
    'readwrite'
  );

  // Validate and deduct stock for non-estimate bills
  if (!bill.isEstimate) {
    const productStore = tx.objectStore('products');
    const stockStore = tx.objectStore('stock_movements');
    for (const item of items) {
      if (item.type === 'part' && item.productId && item.qty > 0) {
        const prod = await productStore.get(item.productId);
        if (!prod) {
          throw new Error(`Product "${item.name}" not found in inventory.`);
        }
        const newStock = round2(prod.stock - item.qty);
        if (newStock < 0 && !allowNegativeOverride) {
          throw new Error(`Insufficient stock for "${prod.name}". Available: ${prod.stock}, Requested: ${item.qty}`);
        }
        prod.stock = newStock;
        prod.updatedAt = bill.updatedAt;
        await productStore.put(prod);
        firestoreOps.push({ store: 'products', docId: prod.id, action: 'set', data: { ...prod } });

        const movement: StockMovement = {
          id: generateId('stk'),
          date: bill.date,
          dateTime: bill.dateTime,
          productId: prod.id,
          productName: prod.name,
          type: bill.mode === 'repair' ? 'repair_use' : 'sale',
          qtyChange: -item.qty,
          stockAfter: newStock,
          reason: `${bill.mode === 'repair' ? 'Used in Repair Bill' : 'Parts Sale'} ${bill.billNumber}`,
          referenceType: 'bill',
          referenceId: bill.id,
          createdBy: user.name,
        };
        await stockStore.put(movement);
        firestoreOps.push({ store: 'stock_movements', docId: movement.id, action: 'set', data: { ...movement } });
      }
    }
  }

  await tx.objectStore('bills').put(bill);
  firestoreOps.push({ store: 'bills', docId: bill.id, action: 'set', data: { ...bill } });
  const itemStore = tx.objectStore('bill_items');
  for (const item of items) {
    await itemStore.put(item);
    firestoreOps.push({ store: 'bill_items', docId: item.id, action: 'set', data: { ...item } });
  }

  // Record verified incoming payments & unpaid credit in Customer Ledger
  if (!bill.isEstimate) {
    const paymentStore = tx.objectStore('payments');
    const { cash, upi, upiVerified, card } = bill.paymentBreakup;

    if (cash > 0) {
      const cashPay: PaymentRecord = {
        id: generateId('pay'),
        date: bill.date,
        dateTime: bill.dateTime,
        direction: 'in',
        category: 'bill_payment',
        billId: bill.id,
        billNumber: bill.billNumber,
        customerId: bill.customerId,
        customerName: bill.customerName,
        mode: 'cash',
        amount: cash,
        createdBy: user.name,
        createdAt: bill.createdAt,
      };
      await paymentStore.put(cashPay);
      firestoreOps.push({ store: 'payments', docId: cashPay.id, action: 'set', data: { ...cashPay } });
    }
    if (upi > 0 && upiVerified) {
      const upiPay: PaymentRecord = {
        id: generateId('pay'),
        date: bill.date,
        dateTime: bill.dateTime,
        direction: 'in',
        category: 'bill_payment',
        billId: bill.id,
        billNumber: bill.billNumber,
        customerId: bill.customerId,
        customerName: bill.customerName,
        mode: 'upi',
        amount: upi,
        upiVerified: true,
        createdBy: user.name,
        createdAt: bill.createdAt,
      };
      await paymentStore.put(upiPay);
      firestoreOps.push({ store: 'payments', docId: upiPay.id, action: 'set', data: { ...upiPay } });
    }
    if (card > 0) {
      const cardPay: PaymentRecord = {
        id: generateId('pay'),
        date: bill.date,
        dateTime: bill.dateTime,
        direction: 'in',
        category: 'bill_payment',
        billId: bill.id,
        billNumber: bill.billNumber,
        customerId: bill.customerId,
        customerName: bill.customerName,
        mode: 'card',
        amount: card,
        createdBy: user.name,
        createdAt: bill.createdAt,
      };
      await paymentStore.put(cardPay);
      firestoreOps.push({ store: 'payments', docId: cardPay.id, action: 'set', data: { ...cardPay } });
    }

    if (bill.pendingAmount > 0 && bill.customerId) {
      const ledgerRec: CustomerLedgerEntry = {
        id: generateId('cled'),
        customerId: bill.customerId,
        date: bill.date,
        dateTime: bill.dateTime,
        type: 'bill_credit',
        debit: bill.pendingAmount,
        credit: 0,
        billId: bill.id,
        billNumber: bill.billNumber,
        notes: `Unpaid balance from Bill ${bill.billNumber}`,
        createdBy: user.name,
      };
      await tx.objectStore('customer_ledger').put(ledgerRec);
      firestoreOps.push({ store: 'customer_ledger', docId: ledgerRec.id, action: 'set', data: { ...ledgerRec } });
    }

    // Update linked Job Card if present
    if (bill.jobCardId) {
      const jc = await tx.objectStore('job_cards').get(bill.jobCardId);
      if (jc) {
        jc.finalBillId = bill.id;
        jc.finalBillNumber = bill.billNumber;
        jc.paymentStatus = bill.paymentStatus;
        if (jc.workStatus === 'Pending' || jc.workStatus === 'In Progress') {
          jc.workStatus = 'Completed';
        }
        jc.updatedAt = bill.updatedAt;
        await tx.objectStore('job_cards').put(jc);
        firestoreOps.push({ store: 'job_cards', docId: jc.id, action: 'set', data: { ...jc } });
      }
    }
  }

  // Audit + Sync Queue inside same transaction
  await tx.objectStore('audit_log').put({
    id: generateId('aud'),
    timestamp: bill.createdAt,
    date: bill.date,
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'create',
    entity: 'bills',
    entityId: bill.id,
    summary: `Saved ${bill.isEstimate ? 'Estimate' : 'Bill'} ${bill.billNumber} (₹${bill.grandTotal}) for ${bill.customerName}`,
  });

  await tx.objectStore('sync_queue').put({
    id: generateId('sync'),
    entity: 'bills',
    entityId: bill.id,
    action: 'create',
    payload: { bill, items },
    status: 'pending',
    retries: 0,
    createdAt: bill.createdAt,
  });

  await tx.done;
  void commitFirestoreMutations(firestoreOps);
  return { savedBill: bill };
}

/**
 * Return / Exchange or Cancel Bill with Full Stock & Ledger Reversal Entries (Never overwrites old history).
 */
export async function processBillReturnOrCancel(params: {
  billId: string;
  action: 'return' | 'cancel';
  returnItems: Array<{ billItemId: string; productId?: string; name: string; qty: number; saleable: boolean; refundAmount: number }>;
  reason: string;
  user: UserAccount;
}): Promise<void> {
  const db = await getDB();
  const { billId, action, returnItems, reason, user } = params;
  const now = new Date().toISOString();
  const today = getISTDateString();

  const firestoreOps: FirestoreMutationOp[] = [];
  const tx = db.transaction(
    ['bills', 'products', 'stock_movements', 'customer_ledger', 'payments', 'audit_log', 'sync_queue'],
    'readwrite'
  );

  const bill = await tx.objectStore('bills').get(billId);
  if (!bill) throw new Error('Bill not found');

  const productStore = tx.objectStore('products');
  const stockStore = tx.objectStore('stock_movements');

  let totalRefund = 0;

  for (const rItem of returnItems) {
    totalRefund += rItem.refundAmount;
    if (rItem.productId && rItem.qty > 0) {
      const prod = await productStore.get(rItem.productId);
      if (prod) {
        if (rItem.saleable) {
          prod.stock = round2(prod.stock + rItem.qty);
          prod.updatedAt = now;
          await productStore.put(prod);
          firestoreOps.push({ store: 'products', docId: prod.id, action: 'set', data: { ...prod } });
          const mv: StockMovement = {
            id: generateId('stk'),
            date: today,
            dateTime: now,
            productId: prod.id,
            productName: prod.name,
            type: action === 'cancel' ? 'bill_reversal' : 'return_saleable',
            qtyChange: rItem.qty,
            stockAfter: prod.stock,
            reason: `${action === 'cancel' ? 'Bill Cancelled' : 'Saleable Return'} (${bill.billNumber}): ${reason}`,
            referenceType: 'return',
            referenceId: bill.id,
            createdBy: user.name,
          };
          await stockStore.put(mv);
          firestoreOps.push({ store: 'stock_movements', docId: mv.id, action: 'set', data: { ...mv } });
        } else {
          // Damaged return: record separately without adding back to saleable stock
          const mv: StockMovement = {
            id: generateId('stk'),
            date: today,
            dateTime: now,
            productId: prod.id,
            productName: prod.name,
            type: 'damage',
            qtyChange: 0,
            stockAfter: prod.stock,
            reason: `Damaged Return (${bill.billNumber}, Qty ${rItem.qty} not restocked): ${reason}`,
            referenceType: 'return',
            referenceId: bill.id,
            createdBy: user.name,
          };
          await stockStore.put(mv);
          firestoreOps.push({ store: 'stock_movements', docId: mv.id, action: 'set', data: { ...mv } });
        }
      }
    }
  }

  bill.status = action === 'cancel' ? 'cancelled' : 'returned';
  bill.updatedAt = now;
  bill.notes = `${bill.notes ? bill.notes + ' | ' : ''}${action === 'cancel' ? 'Cancelled' : 'Returned'}: ${reason}`;
  await tx.objectStore('bills').put(bill);
  firestoreOps.push({ store: 'bills', docId: bill.id, action: 'set', data: { ...bill } });

  // Reverse customer credit if bill had unpaid credit
  if (bill.customerId && bill.pendingAmount > 0 && totalRefund > 0) {
    const creditReversal = Math.min(bill.pendingAmount, round2(totalRefund));
    const ledgerRec: CustomerLedgerEntry = {
      id: generateId('cled'),
      customerId: bill.customerId,
      date: today,
      dateTime: now,
      type: action === 'cancel' ? 'bill_reversal' : 'return_credit',
      debit: 0,
      credit: creditReversal,
      billId: bill.id,
      billNumber: bill.billNumber,
      reason,
      notes: `Reversal for ${bill.billNumber}`,
      createdBy: user.name,
    };
    await tx.objectStore('customer_ledger').put(ledgerRec);
    firestoreOps.push({ store: 'customer_ledger', docId: ledgerRec.id, action: 'set', data: { ...ledgerRec } });
  }

  // Record cash refund out if refunded > pendingAmount
  const cashRefund = round2(Math.max(0, totalRefund - bill.pendingAmount));
  if (cashRefund > 0) {
    const refundPay: PaymentRecord = {
      id: generateId('pay'),
      date: today,
      dateTime: now,
      direction: 'out',
      category: 'refund',
      billId: bill.id,
      billNumber: bill.billNumber,
      customerId: bill.customerId,
      customerName: bill.customerName,
      mode: 'cash',
      amount: cashRefund,
      notes: `Refund on ${bill.billNumber}: ${reason}`,
      createdBy: user.name,
      createdAt: now,
    };
    await tx.objectStore('payments').put(refundPay);
    firestoreOps.push({ store: 'payments', docId: refundPay.id, action: 'set', data: { ...refundPay } });
  }

  await tx.objectStore('audit_log').put({
    id: generateId('aud'),
    timestamp: now,
    date: today,
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'update',
    entity: 'bills',
    entityId: bill.id,
    summary: `${action === 'cancel' ? 'Cancelled' : 'Processed Return for'} ${bill.billNumber} (₹${round2(totalRefund)}) — ${reason}`,
  });

  await tx.objectStore('sync_queue').put({
    id: generateId('sync'),
    entity: 'bills',
    entityId: bill.id,
    action: 'update',
    payload: { bill, returnItems, reason },
    status: 'pending',
    retries: 0,
    createdAt: now,
  });

  await tx.done;
  void commitFirestoreMutations(firestoreOps);
}

/**
 * Atomic Purchase Save: Increases stock, writes Stock Movements, Supplier Ledger, and Audit/Sync.
 */
export async function savePurchaseAtomic(params: {
  purchase: Purchase;
  items: PurchaseItem[];
  user: UserAccount;
}): Promise<void> {
  const db = await getDB();
  const { purchase, items, user } = params;

  const firestoreOps: FirestoreMutationOp[] = [];
  const tx = db.transaction(
    ['purchases', 'purchase_items', 'products', 'stock_movements', 'supplier_ledger', 'payments', 'audit_log', 'sync_queue'],
    'readwrite'
  );

  await tx.objectStore('purchases').put(purchase);
  firestoreOps.push({ store: 'purchases', docId: purchase.id, action: 'set', data: { ...purchase } });
  const pItemStore = tx.objectStore('purchase_items');
  const productStore = tx.objectStore('products');
  const stockStore = tx.objectStore('stock_movements');

  for (const item of items) {
    await pItemStore.put(item);
    firestoreOps.push({ store: 'purchase_items', docId: item.id, action: 'set', data: { ...item } });
    const prod = await productStore.get(item.productId);
    if (prod) {
      const newStock = round2(prod.stock + item.qty);
      prod.stock = newStock;
      prod.purchasePrice = item.purchaseRate; // Update latest purchase cost
      prod.updatedAt = purchase.updatedAt;
      await productStore.put(prod);
      firestoreOps.push({ store: 'products', docId: prod.id, action: 'set', data: { ...prod } });

      const mv: StockMovement = {
        id: generateId('stk'),
        date: purchase.date,
        dateTime: purchase.dateTime,
        productId: prod.id,
        productName: prod.name,
        type: 'purchase',
        qtyChange: item.qty,
        stockAfter: newStock,
        reason: `Purchase Invoice ${purchase.invoiceNumber} from ${purchase.supplierName}`,
        referenceType: 'purchase',
        referenceId: purchase.id,
        createdBy: user.name,
      };
      await stockStore.put(mv);
      firestoreOps.push({ store: 'stock_movements', docId: mv.id, action: 'set', data: { ...mv } });
    }
  }

  // Supplier ledger: Purchase debit
  const purchaseLedger: SupplierLedgerEntry = {
    id: generateId('sled'),
    supplierId: purchase.supplierId,
    date: purchase.date,
    dateTime: purchase.dateTime,
    type: 'purchase',
    debit: purchase.totalAmount,
    credit: 0,
    reference: purchase.invoiceNumber,
    notes: `Purchase Invoice ${purchase.invoiceNumber}`,
    purchaseId: purchase.id,
    createdBy: user.name,
  };
  await tx.objectStore('supplier_ledger').put(purchaseLedger);
  firestoreOps.push({ store: 'supplier_ledger', docId: purchaseLedger.id, action: 'set', data: { ...purchaseLedger } });

  // If immediate payment made on purchase
  if (purchase.paidAmount > 0 && purchase.paymentMode !== 'credit') {
    const payLedger: SupplierLedgerEntry = {
      id: generateId('sled'),
      supplierId: purchase.supplierId,
      date: purchase.date,
      dateTime: purchase.dateTime,
      type: 'payment',
      debit: 0,
      credit: purchase.paidAmount,
      mode: purchase.paymentMode,
      reference: purchase.invoiceNumber,
      notes: `Paid with Purchase ${purchase.invoiceNumber}`,
      purchaseId: purchase.id,
      createdBy: user.name,
    };
    await tx.objectStore('supplier_ledger').put(payLedger);
    firestoreOps.push({ store: 'supplier_ledger', docId: payLedger.id, action: 'set', data: { ...payLedger } });

    const payRec: PaymentRecord = {
      id: generateId('pay'),
      date: purchase.date,
      dateTime: purchase.dateTime,
      direction: 'out',
      category: 'supplier_payment',
      supplierId: purchase.supplierId,
      supplierName: purchase.supplierName,
      mode: purchase.paymentMode,
      amount: purchase.paidAmount,
      reference: purchase.invoiceNumber,
      createdBy: user.name,
      createdAt: purchase.createdAt,
    };
    await tx.objectStore('payments').put(payRec);
    firestoreOps.push({ store: 'payments', docId: payRec.id, action: 'set', data: { ...payRec } });
  }

  await tx.objectStore('audit_log').put({
    id: generateId('aud'),
    timestamp: purchase.createdAt,
    date: purchase.date,
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'create',
    entity: 'purchases',
    entityId: purchase.id,
    summary: `Saved Purchase ${purchase.invoiceNumber} from ${purchase.supplierName} (₹${purchase.totalAmount})`,
  });

  await tx.objectStore('sync_queue').put({
    id: generateId('sync'),
    entity: 'purchases',
    entityId: purchase.id,
    action: 'create',
    payload: { purchase, items },
    status: 'pending',
    retries: 0,
    createdAt: purchase.createdAt,
  });

  await tx.done;
  void commitFirestoreMutations(firestoreOps);
}

/**
 * Manual Stock Adjustment (Damage, Missing, Opening, Manual Adjustment, Purchase Return) with mandatory reason.
 */
export async function adjustProductStockAtomic(params: {
  productId: string;
  type: StockMovement['type'];
  qtyChange: number;
  reason: string;
  user: UserAccount;
  allowNegativeOverride?: boolean;
}): Promise<void> {
  if (!params.reason.trim()) {
    throw new Error('Mandatory reason is required for stock adjustment.');
  }
  const db = await getDB();
  const now = new Date().toISOString();
  const today = getISTDateString();

  const tx = db.transaction(['products', 'stock_movements', 'audit_log', 'sync_queue'], 'readwrite');
  const prod = await tx.objectStore('products').get(params.productId);
  if (!prod) throw new Error('Product not found');

  const newStock = round2(prod.stock + params.qtyChange);
  if (newStock < 0 && !params.allowNegativeOverride) {
    throw new Error(`Stock cannot go negative (Current: ${prod.stock}, Change: ${params.qtyChange}).`);
  }

  prod.stock = newStock;
  prod.updatedAt = now;
  await tx.objectStore('products').put(prod);

  const movement: StockMovement = {
    id: generateId('stk'),
    date: today,
    dateTime: now,
    productId: prod.id,
    productName: prod.name,
    type: params.type,
    qtyChange: params.qtyChange,
    stockAfter: newStock,
    reason: params.reason.trim(),
    referenceType: params.type === 'opening' ? 'opening' : 'manual',
    createdBy: params.user.name,
  };
  await tx.objectStore('stock_movements').put(movement);

  await tx.objectStore('audit_log').put({
    id: generateId('aud'),
    timestamp: now,
    date: today,
    userId: params.user.id,
    userName: params.user.name,
    userRole: params.user.role,
    action: 'update',
    entity: 'products',
    entityId: prod.id,
    summary: `Stock adjustment (${params.type}, ${params.qtyChange > 0 ? '+' : ''}${params.qtyChange}) for ${prod.name}: ${params.reason}`,
  });

  await tx.objectStore('sync_queue').put({
    id: generateId('sync'),
    entity: 'stock_movements',
    entityId: movement.id,
    action: 'create',
    payload: movement,
    status: 'pending',
    retries: 0,
    createdAt: now,
  });

  await tx.done;
  void commitFirestoreMutations([
    { store: 'products', docId: prod.id, action: 'set', data: { ...prod } },
    { store: 'stock_movements', docId: movement.id, action: 'set', data: { ...movement } },
  ]);
}

/**
 * Export Full Backup JSON across all 20 stores.
 */
export async function exportFullBackup(): Promise<FullBackupPayload> {
  const db = await getDB();
  const [
    customers,
    vehicles,
    products,
    bills,
    bill_items,
    payments,
    job_cards,
    purchases,
    purchase_items,
    stock_movements,
    suppliers,
    supplier_ledger,
    customer_ledger,
    expenses,
    daily_summary,
    users_roles,
    sync_queue,
    audit_log,
    settings,
    held_bills,
  ] = await Promise.all([
    db.getAll('customers'),
    db.getAll('vehicles'),
    db.getAll('products'),
    db.getAll('bills'),
    db.getAll('bill_items'),
    db.getAll('payments'),
    db.getAll('job_cards'),
    db.getAll('purchases'),
    db.getAll('purchase_items'),
    db.getAll('stock_movements'),
    db.getAll('suppliers'),
    db.getAll('supplier_ledger'),
    db.getAll('customer_ledger'),
    db.getAll('expenses'),
    db.getAll('daily_summary'),
    db.getAll('users_roles'),
    db.getAll('sync_queue'),
    db.getAll('audit_log'),
    db.getAll('settings'),
    db.getAll('held_bills'),
  ]);

  return {
    schemaVersion: DB_VERSION,
    exportedAt: new Date().toISOString(),
    appName: WHITE_LABEL_APP_NAME,
    timezone: 'Asia/Kolkata',
    data: {
      customers,
      vehicles,
      products,
      bills,
      bill_items,
      payments,
      job_cards,
      purchases,
      purchase_items,
      stock_movements,
      suppliers,
      supplier_ledger,
      customer_ledger,
      expenses,
      daily_summary,
      users_roles,
      sync_queue,
      audit_log,
      settings,
      held_bills,
    },
  };
}

/**
 * Restore Full Backup JSON atomically (preserves existing data if validation fails).
 */
export async function restoreFullBackup(payload: FullBackupPayload): Promise<void> {
  if (!isValidBackupPayloadStructure(payload)) {
    throw new Error('Invalid backup file format. Expected a valid garage backup JSON.');
  }
  const db = await getDB();
  const tx = db.transaction([...ALL_STORE_NAMES], 'readwrite');

  for (const storeName of ALL_STORE_NAMES) {
    const store = tx.objectStore(storeName);
    await store.clear();
    const rows = payload.data[storeName];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await store.put(row as any);
      }
    }
  }
  await tx.done;
  await initializeDefaults();
}

/**
 * Syncs ALL app records (all 20 stores + 10 readable Google Sheet tabs) to the connected
 * Google Apps Script Web App URL via a CORS-safe simple POST request.
 * Offline-first: never loses local records; marks pending queue items as synced on success
 * or failed for automatic retry when internet returns.
 */
export async function processSyncQueue(
  settings: GarageSettings,
  options?: { forceFullSync?: boolean; overrideWebhookUrl?: string }
): Promise<{
  syncedCount: number;
  failedCount: number;
  syncedAt?: string;
  error?: string;
}> {
  const webhookUrl = (options?.overrideWebhookUrl ?? settings.cloudSyncWebhookUrl ?? '').trim();
  if (!webhookUrl) {
    return {
      syncedCount: 0,
      failedCount: 0,
      error: 'Google Sheets Web App URL is not configured yet. Paste it in Settings > Backup & Cloud Sync.',
    };
  }
  if (!/^https?:\/\//i.test(webhookUrl)) {
    return {
      syncedCount: 0,
      failedCount: 0,
      error: 'Please enter a valid https:// Google Apps Script Web App URL.',
    };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      syncedCount: 0,
      failedCount: 0,
      error: 'Device is offline. Changes are safely saved locally and will sync automatically when online.',
    };
  }

  const db = await getDB();
  const allItems = await db.getAll('sync_queue');
  const pending = allItems.filter((i) => i.status === 'pending' || i.status === 'failed');

  if (!options?.forceFullSync && pending.length === 0) {
    return { syncedCount: 0, failedCount: 0 };
  }

  try {
    const backup = await exportFullBackup();
    const syncPayload = buildGoogleSheetsSyncPayload(backup);

    // Use text/plain to keep this a CORS-safelisted simple POST request so Google Apps Script
    // Web Apps accept it without failing preflight OPTIONS checks.
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify(syncPayload),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const rawText = await res.text();
    if (rawText) {
      try {
        const parsed = JSON.parse(rawText) as { ok?: boolean; error?: string };
        if (parsed && parsed.ok === false) {
          throw new Error(parsed.error || 'Google Sheets sync rejected the request.');
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && !parseErr.message.toLowerCase().includes('json')) {
          throw parseErr;
        }
        // If Google Apps Script redirected to an HTML error/login page, surface a clear message
        if (rawText.trim().startsWith('<')) {
          throw new Error(
            'Google Sheets returned a webpage instead of JSON. Make sure Web App access is set to "Anyone".'
          );
        }
      }
    }

    // Mark all pending/failed queue items as synced atomically
    if (pending.length > 0) {
      const tx = db.transaction('sync_queue', 'readwrite');
      for (const item of pending) {
        await tx.store.put({
          ...item,
          status: 'synced',
          syncedAt: syncPayload.syncedAt,
          lastError: undefined,
        });
      }
      await tx.done;
    }

    // Update lastSyncedAt directly without enqueuing another sync_queue item (prevents sync loops)
    const latestSettings = (await db.get('settings', 'default')) ?? settings;
    await db.put('settings', {
      ...latestSettings,
      cloudSyncWebhookUrl: webhookUrl,
      autoSyncEnabled: true,
      lastSyncedAt: syncPayload.syncedAt,
    });

    return {
      syncedCount: Math.max(pending.length, 1),
      failedCount: 0,
      syncedAt: syncPayload.syncedAt,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error';
    if (pending.length > 0) {
      const tx = db.transaction('sync_queue', 'readwrite');
      for (const item of pending) {
        await tx.store.put({
          ...item,
          status: 'failed',
          retries: item.retries + 1,
          lastError: message,
        });
      }
      await tx.done;
    }
    return {
      syncedCount: 0,
      failedCount: Math.max(pending.length, 1),
      error: `Cloud sync failed (${message}). Local data is safe and will retry when online.`,
    };
  }
}

/**
 * Downloads the complete saved garage backup from the user's Google Apps Script Web App (doGet)
 * so all records can be restored in 1 click on a new phone or after clearing browser data.
 */
export async function fetchBackupFromGoogleSheets(webhookUrl: string): Promise<FullBackupPayload> {
  const cleaned = webhookUrl.trim();
  if (!cleaned || !/^https?:\/\//i.test(cleaned)) {
    throw new Error('Please enter a valid Google Apps Script Web App URL first.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Internet connection is required to restore data from Google Sheets.');
  }

  const restoreUrl = cleaned.includes('?') ? `${cleaned}&action=restore` : `${cleaned}?action=restore`;
  const res = await fetch(restoreUrl, {
    method: 'GET',
    redirect: 'follow',
  });
  if (!res.ok) {
    throw new Error(`Could not connect to Google Sheets (HTTP ${res.status}).`);
  }

  const rawText = await res.text();
  if (!rawText || rawText.trim().startsWith('<')) {
    throw new Error(
      'Google Sheets returned a webpage instead of backup data. Ensure the Apps Script Web App is deployed with "Who has access: Anyone".'
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON response received from Google Sheets.');
  }

  return parseGoogleSheetsRestorePayload(parsed, cleaned);
}

