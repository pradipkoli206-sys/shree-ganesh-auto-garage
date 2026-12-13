import type { FullBackupPayload, GarageSettings } from '../types';
import { formatPurchaseItemsSummary } from './purchaseHelpers';
import { isValidBackupPayloadStructure, WHITE_LABEL_APP_NAME } from './shopCloudConfig';

export const GOOGLE_SHEET_TAB_NAMES = [
  'Bills',
  'Products',
  'Customers',
  'Khata',
  'Suppliers',
  'Purchases',
  'JobCards',
  'Expenses',
  'DailyClosing',
  'Settings',
] as const;

export type GoogleSheetTabName = (typeof GOOGLE_SHEET_TAB_NAMES)[number];

export interface SheetTabTable {
  headers: string[];
  rows: Array<Array<string | number>>;
}

export interface GoogleSheetsSyncPayload {
  action: 'sync_full';
  appName: string;
  schemaVersion: number;
  syncedAt: string;
  timezone: 'Asia/Kolkata';
  sheets: Record<GoogleSheetTabName, SheetTabTable>;
  backupChunks: string[];
  counts: {
    bills: number;
    billItems: number;
    products: number;
    stockMovements: number;
    customers: number;
    vehicles: number;
    customerLedger: number;
    suppliers: number;
    supplierLedger: number;
    purchases: number;
    purchaseItems: number;
    jobCards: number;
    expenses: number;
    dailySummaries: number;
    payments: number;
  };
}

const BACKUP_CHUNK_SIZE = 40_000;

export function chunkString(str: string, size = BACKUP_CHUNK_SIZE): string[] {
  if (!str) return [''];
  const chunks: string[] = [];
  for (let i = 0; i < str.length; i += size) {
    chunks.push(str.slice(i, i + size));
  }
  return chunks;
}

export function buildGoogleSheetsSyncPayload(backup: FullBackupPayload): GoogleSheetsSyncPayload {
  const d = backup.data;
  const syncedAt = new Date().toISOString();

  const billItemsByBill = new Map<string, string>();
  for (const b of d.bills) {
    const bItems = d.bill_items.filter((it) => it.billId === b.id);
    billItemsByBill.set(
      b.id,
      bItems.map((it) => (it.type === 'part' ? `${it.name} × ${it.qty}` : it.name)).join(', ')
    );
  }

  const customerNameById = new Map(d.customers.map((c) => [c.id, c.name]));
  const vehiclesByCustomer = new Map<string, string>();
  for (const c of d.customers) {
    const vehs = d.vehicles
      .filter((v) => v.customerId === c.id && !v.deletedAt)
      .map((v) => `${v.vehicleNumber} (${v.model})`);
    vehiclesByCustomer.set(c.id, vehs.join(', '));
  }

  const sheets: Record<GoogleSheetTabName, SheetTabTable> = {
    Bills: {
      headers: [
        'Date',
        'Bill No',
        'Customer Name',
        'Mobile',
        'Items',
        'Parts Total',
        'Labour Total',
        'Outside Work',
        'Discount',
        'Grand Total',
        'Paid Amount',
        'Pending Balance',
        'Status',
        'Estimate',
        'Deleted',
      ],
      rows: d.bills.map((b) => [
        b.date,
        b.billNumber,
        b.customerName,
        b.customerMobile || '',
        billItemsByBill.get(b.id) || '',
        b.partsIncome,
        b.labourIncome,
        b.outsideWorkIncome,
        b.itemDiscountTotal + b.billDiscount,
        b.grandTotal,
        b.paidAmount,
        b.pendingAmount,
        b.status !== 'active' ? b.status : b.paymentStatus,
        b.isEstimate ? 'Yes' : 'No',
        b.deletedAt ? 'Yes' : 'No',
      ]),
    },
    Products: {
      headers: [
        'Internal Code',
        'Barcode',
        'Part Name',
        'Compatible Model',
        'Unit',
        'Purchase Rate',
        'Selling Price',
        'Available Stock',
        'Min Stock',
        'GST %',
        'Deleted',
      ],
      rows: d.products.map((p) => [
        p.internalCode,
        p.barcode,
        p.name,
        p.compatibleModel,
        p.unit,
        p.purchasePrice,
        p.sellingPrice,
        p.stock,
        p.minStock,
        p.gstSlab,
        p.deletedAt ? 'Yes' : 'No',
      ]),
    },
    Customers: {
      headers: ['Name', 'Mobile', 'Address', 'Vehicles', 'Notes', 'Deleted'],
      rows: d.customers.map((c) => [
        c.name,
        c.mobile,
        c.address || '',
        vehiclesByCustomer.get(c.id) || '',
        c.notes || '',
        c.deletedAt ? 'Yes' : 'No',
      ]),
    },
    Khata: {
      headers: ['Date', 'Customer Name', 'Type', 'Bill No', 'Debit (+)', 'Credit (-)', 'Mode', 'Notes / Reason'],
      rows: d.customer_ledger.map((l) => [
        l.date,
        customerNameById.get(l.customerId) || l.customerId,
        l.type,
        l.billNumber || '',
        l.debit,
        l.credit,
        l.mode || '',
        l.reason || l.notes || '',
      ]),
    },
    Suppliers: {
      headers: ['Supplier Name', 'Mobile', 'Address', 'Notes', 'Deleted'],
      rows: d.suppliers.map((s) => [
        s.name,
        s.mobile,
        s.address || '',
        s.notes || '',
        s.deletedAt ? 'Yes' : 'No',
      ]),
    },
    Purchases: {
      headers: [
        'Date',
        'Invoice No',
        'Supplier Name',
        'Items & Qty',
        'Subtotal',
        'Discount',
        'Other Charges',
        'Total Amount',
        'Paid Amount',
        'Pending Balance',
        'Status',
        'Mode',
        'Deleted',
      ],
      rows: d.purchases.map((p) => [
        p.date,
        p.invoiceNumber,
        p.supplierName,
        formatPurchaseItemsSummary(p.id, d.purchase_items),
        p.subtotal,
        p.discount,
        p.otherCharges,
        p.totalAmount,
        p.paidAmount,
        p.pendingAmount,
        p.paymentStatus,
        p.paymentMode.toUpperCase(),
        p.deletedAt ? 'Yes' : 'No',
      ]),
    },
    JobCards: {
      headers: [
        'Date',
        'Job Card No',
        'Customer Name',
        'Mobile',
        'Vehicle No',
        'Model',
        'Mechanic',
        'Complaint',
        'Approval',
        'Work Status',
        'Est Total',
        'Deleted',
      ],
      rows: d.job_cards.map((j) => [
        j.date,
        j.jobCardNumber,
        j.customerName,
        j.customerMobile,
        j.vehicleNumber,
        j.vehicleModel,
        j.assignedMechanic,
        j.complaint,
        j.approvalStatus,
        j.workStatus,
        j.estParts + j.estLabour + j.estOutsideWork,
        j.deletedAt ? 'Yes' : 'No',
      ]),
    },
    Expenses: {
      headers: ['Date', 'Category', 'Title', 'Payment Mode', 'Amount', 'Notes', 'Deleted'],
      rows: d.expenses.map((e) => [
        e.date,
        e.category.replace(/_/g, ' '),
        e.title,
        e.paymentMode.toUpperCase(),
        e.amount,
        e.notes || '',
        e.deletedAt ? 'Yes' : 'No',
      ]),
    },
    DailyClosing: {
      headers: [
        'Date',
        'Opening Cash',
        'Cash Received',
        'UPI Received',
        'Card Received',
        'Cash Expenses',
        'Cash Paid Out',
        'Expected Closing Cash',
        'Gross Sales',
        'Net Profit',
        'Notes',
      ],
      rows: d.daily_summary.map((s) => [
        s.date,
        s.openingCash,
        s.metrics?.cashReceived ?? 0,
        s.metrics?.upiReceived ?? 0,
        s.metrics?.cardReceived ?? 0,
        s.metrics?.cashExpenses ?? 0,
        s.cashPaidOut,
        s.expectedClosingCash,
        s.metrics?.grossSales ?? 0,
        s.metrics?.netProfit ?? 0,
        s.notes || '',
      ]),
    },
    Settings: {
      headers: ['Setting', 'Value'],
      rows: (() => {
        const st = d.settings[0];
        if (!st) return [];
        return [
          ['Garage Name', st.garageName],
          ['Mobile', st.mobile],
          ['Address', st.address],
          ['UPI ID', st.upiId],
          ['GST Enabled', st.gstEnabled ? 'Yes' : 'No'],
          ['GSTIN', st.gstin],
          ['Bill Prefix', st.billPrefix],
          ['Default Print Layout', st.printLayout],
          ['Language', st.language],
          ['Last Synced At', syncedAt],
        ];
      })(),
    },
  };

  const serializedBackup = JSON.stringify({
    ...backup,
    exportedAt: syncedAt,
  });

  return {
    action: 'sync_full',
    appName: WHITE_LABEL_APP_NAME,
    schemaVersion: backup.schemaVersion,
    syncedAt,
    timezone: 'Asia/Kolkata',
    sheets,
    backupChunks: chunkString(serializedBackup, BACKUP_CHUNK_SIZE),
    counts: {
      bills: d.bills.length,
      billItems: d.bill_items.length,
      products: d.products.length,
      stockMovements: d.stock_movements.length,
      customers: d.customers.length,
      vehicles: d.vehicles.length,
      customerLedger: d.customer_ledger.length,
      suppliers: d.suppliers.length,
      supplierLedger: d.supplier_ledger.length,
      purchases: d.purchases.length,
      purchaseItems: d.purchase_items.length,
      jobCards: d.job_cards.length,
      expenses: d.expenses.length,
      dailySummaries: d.daily_summary.length,
      payments: d.payments.length,
    },
  };
}

/**
 * Validates and normalizes the JSON response from Google Apps Script doGet()
 * into a complete FullBackupPayload ready for restoreFullBackup().
 */
export function parseGoogleSheetsRestorePayload(
  raw: unknown,
  webhookUrlUsed?: string
): FullBackupPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Empty or invalid response received from Google Sheets.');
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const obj = raw as Record<string, any>;
  if (obj.ok === false) {
    throw new Error(typeof obj.error === 'string' ? obj.error : 'Google Sheets returned an error.');
  }

  const candidate = (obj.backup && typeof obj.backup === 'object' ? obj.backup : obj) as FullBackupPayload;
  if (!isValidBackupPayloadStructure(candidate)) {
    throw new Error(
      'No valid garage backup found in this Google Sheet yet. Run "Sync Now" from your existing device first.'
    );
  }

  const safeArr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  const restoredSettings: GarageSettings[] = safeArr<GarageSettings>(candidate.data.settings).map((s) => ({
    ...s,
    cloudSyncWebhookUrl: s.cloudSyncWebhookUrl?.trim() || webhookUrlUsed?.trim() || '',
    autoSyncEnabled: true,
  }));

  return {
    schemaVersion: Number(candidate.schemaVersion) || 1,
    exportedAt: candidate.exportedAt || new Date().toISOString(),
    appName: candidate.appName || WHITE_LABEL_APP_NAME,
    timezone: 'Asia/Kolkata',
    data: {
      customers: safeArr(candidate.data.customers),
      vehicles: safeArr(candidate.data.vehicles),
      products: safeArr(candidate.data.products),
      bills: safeArr(candidate.data.bills),
      bill_items: safeArr(candidate.data.bill_items),
      payments: safeArr(candidate.data.payments),
      job_cards: safeArr(candidate.data.job_cards),
      purchases: safeArr(candidate.data.purchases),
      purchase_items: safeArr(candidate.data.purchase_items),
      stock_movements: safeArr(candidate.data.stock_movements),
      suppliers: safeArr(candidate.data.suppliers),
      supplier_ledger: safeArr(candidate.data.supplier_ledger),
      customer_ledger: safeArr(candidate.data.customer_ledger),
      expenses: safeArr(candidate.data.expenses),
      daily_summary: safeArr(candidate.data.daily_summary),
      users_roles: safeArr(candidate.data.users_roles),
      sync_queue: [], // Clear old queue on freshly restored device
      audit_log: safeArr(candidate.data.audit_log),
      settings: restoredSettings,
      held_bills: safeArr(candidate.data.held_bills),
    },
  };
}

/**
 * Ready-to-use Google Apps Script code for Auto Garage Manager.
 * Supports:
 * - Automatic creation of separate readable tabs:
 *   Bills, Products, Customers, Khata, Suppliers, Purchases, JobCards, Expenses, DailyClosing, Settings
 * - Chunked lossless full backup tab (_FullBackup) for 100% 1-Click Restore on any new phone/browser
 * - doPost(e) for automatic & manual sync (works cleanly with text/plain CORS-free POST)
 * - doGet(e) for 1-click full restore from Google Sheets
 */
export const GOOGLE_APPS_SCRIPT_CODE = `/**
 * Auto Garage Manager — Automatic Full-Data Sync & 1-Click Restore
 * Paste into Google Sheets -> Extensions -> Apps Script -> Deploy -> New deployment -> Web app
 * Execute as: Me | Who has access: Anyone
 */

var REQUIRED_TABS = [
  'Bills',
  'Products',
  'Customers',
  'Khata',
  'Suppliers',
  'Purchases',
  'JobCards',
  'Expenses',
  'DailyClosing',
  'Settings'
];
var BACKUP_TAB = '_FullBackup';

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

function writeTableSheet(ss, tabName, table) {
  var sheet = getOrCreateSheet(ss, tabName);
  sheet.clearContents();
  var headers = (table && table.headers) ? table.headers : [];
  var rows = (table && table.rows) ? table.rows : [];
  if (headers.length === 0) return;

  var allRows = [headers];
  for (var i = 0; i < rows.length; i++) {
    allRows.push(rows[i]);
  }
  sheet.getRange(1, 1, allRows.length, headers.length).setValues(allRows);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  sheet.setFrozenRows(1);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut({ ok: false, error: 'Empty request body.' });
    }

    var body = JSON.parse(e.postData.contents);
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (body.type === 'purchase') {
      var purchaseTabName = body.sheetName || 'Purchases';
      var pSheet = getOrCreateSheet(ss, purchaseTabName);
      var purchaseHeaders = [
        'Date',
        'Supplier Bill No',
        'Supplier Name',
        'Part Name',
        'Qty',
        'Purchase Rate',
        'Selling Rate',
        'Total Amount',
        'Amount Paid',
        'Pending Balance',
        'Status',
        'Purchase ID'
      ];
      if (pSheet.getLastRow() === 0) {
        pSheet.getRange(1, 1, 1, purchaseHeaders.length).setValues([purchaseHeaders]);
        pSheet.getRange(1, 1, 1, purchaseHeaders.length).setFontWeight('bold');
        pSheet.setFrozenRows(1);
      }
      pSheet.appendRow([
        body.date || '',
        body.invoiceNumber || '',
        body.supplierName || '',
        body.partName || '',
        Number(body.qty || 0),
        Number(body.purchaseRate || 0),
        body.sellingRate !== '' && body.sellingRate !== undefined && body.sellingRate !== null ? Number(body.sellingRate) : '',
        Number(body.totalAmount || 0),
        Number(body.paidAmount || 0),
        Number(body.pendingAmount || 0),
        body.paymentStatus || '',
        body.id || ''
      ]);
      return jsonOut({
        ok: true,
        type: 'purchase',
        sheetName: purchaseTabName,
        row: pSheet.getLastRow()
      });
    }

    if (body.action === 'sync_full' && body.sheets) {
      for (var i = 0; i < REQUIRED_TABS.length; i++) {
        var tabName = REQUIRED_TABS[i];
        if (body.sheets[tabName]) {
          writeTableSheet(ss, tabName, body.sheets[tabName]);
        } else {
          getOrCreateSheet(ss, tabName);
        }
      }

      // Store lossless chunked full backup for 1-click Restore on any device
      var backupSheet = getOrCreateSheet(ss, BACKUP_TAB);
      backupSheet.clearContents();
      var chunks = Array.isArray(body.backupChunks) ? body.backupChunks : [];
      var backupRows = [['ChunkIndex', 'SyncedAt', 'PayloadChunk']];
      for (var c = 0; c < chunks.length; c++) {
        backupRows.push([c, body.syncedAt || new Date().toISOString(), chunks[c]]);
      }
      backupSheet.getRange(1, 1, backupRows.length, 3).setValues(backupRows);
      backupSheet.getRange(1, 1, 1, 3).setFontWeight('bold');
      backupSheet.setFrozenRows(1);

      return jsonOut({
        ok: true,
        action: 'sync_full',
        syncedAt: body.syncedAt || new Date().toISOString(),
        tabs: REQUIRED_TABS.length
      });
    }

    return jsonOut({ ok: true, message: 'Received sync payload.' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

function doGet(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var backupSheet = ss.getSheetByName(BACKUP_TAB);
    if (!backupSheet || backupSheet.getLastRow() < 2) {
      return jsonOut({
        ok: false,
        error: 'No backup data found in Google Sheet yet. Tap "Sync Now" on your existing device first.'
      });
    }

    var values = backupSheet.getRange(2, 1, backupSheet.getLastRow() - 1, 3).getValues();
    var joined = '';
    for (var i = 0; i < values.length; i++) {
      joined += String(values[i][2] || '');
    }

    var backup = JSON.parse(joined);
    return jsonOut({
      ok: true,
      appName: 'Auto Garage Manager',
      restoredAt: new Date().toISOString(),
      backup: backup
    });
  } catch (err) {
    return jsonOut({ ok: false, error: 'Restore failed: ' + String(err) });
  }
}
`;
