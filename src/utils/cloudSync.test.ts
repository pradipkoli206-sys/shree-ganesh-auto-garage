import assert from 'node:assert/strict';
import test from 'node:test';
import type { FullBackupPayload, PurchaseItem } from '../types';
import {
  GOOGLE_APPS_SCRIPT_CODE,
  GOOGLE_SHEET_TAB_NAMES,
  buildGoogleSheetsSyncPayload,
  chunkString,
  parseGoogleSheetsRestorePayload,
} from './cloudSync';
import { formatPurchaseItemsSummary, getItemsForPurchase } from './purchaseHelpers';

function makeSampleBackup(): FullBackupPayload {
  return {
    appName: 'Auto Garage Manager',
    schemaVersion: 1,
    exportedAt: '2026-12-04T10:00:00.000Z',
    timezone: 'Asia/Kolkata',
    data: {
      customers: [
        {
          id: 'cust-1',
          name: 'Ramesh Patil',
          mobile: '9822001122',
          address: 'Pune',
          deletedAt: null,
          createdAt: '2026-12-04T09:00:00.000Z',
          updatedAt: '2026-12-04T09:00:00.000Z',
        },
      ],
      vehicles: [
        {
          id: 'veh-1',
          customerId: 'cust-1',
          vehicleNumber: 'MH12AB1234',
          model: 'Bajaj RE',
          deletedAt: null,
          createdAt: '2026-12-04T09:00:00.000Z',
          updatedAt: '2026-12-04T09:00:00.000Z',
        },
      ],
      products: [
        {
          id: 'prod-1',
          name: 'Brake Shoe',
          internalCode: 'BS-01',
          barcode: 'SG-001',
          purchasePrice: 120,
          sellingPrice: 180,
          stock: 10,
          compatibleModel: 'Bajaj RE',
          unit: 'Piece',
          minStock: 3,
          gstSlab: 0,
          deletedAt: null,
          createdAt: '2026-12-04T09:00:00.000Z',
          updatedAt: '2026-12-04T09:00:00.000Z',
        },
      ],
      bills: [
        {
          id: 'bill-1',
          billNumber: 'SG-0001',
          transactionId: 'TX-1',
          date: '2026-12-04',
          dateTime: '2026-12-04T09:30:00.000Z',
          mode: 'repair',
          isEstimate: false,
          isGst: false,
          customerId: 'cust-1',
          customerName: 'Ramesh Patil',
          customerMobile: '9822001122',
          subtotal: 360,
          itemDiscountTotal: 0,
          billDiscount: 10,
          taxableAmount: 350,
          cgstTotal: 0,
          sgstTotal: 0,
          gstTotal: 0,
          grandTotal: 350,
          partsIncome: 180,
          labourIncome: 170,
          outsideWorkIncome: 0,
          partsCostTotal: 120,
          outsideWorkCostPaid: 0,
          paidAmount: 200,
          pendingAmount: 150,
          paymentStatus: 'Partial',
          paymentBreakup: { cash: 200, upi: 0, upiVerified: false, card: 0, credit: 150 },
          status: 'active',
          createdBy: 'Owner',
          deletedAt: null,
          createdAt: '2026-12-04T09:30:00.000Z',
          updatedAt: '2026-12-04T09:30:00.000Z',
        },
      ],
      bill_items: [
        {
          id: 'bi-1',
          billId: 'bill-1',
          type: 'part',
          productId: 'prod-1',
          name: 'Brake Shoe',
          unit: 'Piece',
          qty: 1,
          rate: 180,
          purchaseRate: 120,
          discount: 0,
          gstRate: 0,
          cgst: 0,
          sgst: 0,
          lineTotal: 180,
        },
      ],
      payments: [],
      job_cards: [],
      purchases: [
        {
          id: 'pur-1',
          invoiceNumber: 'INV-101',
          date: '2026-12-04',
          dateTime: '2026-12-04T08:00:00.000Z',
          supplierId: 'sup-1',
          supplierName: 'Mahalaxmi Auto Spares',
          subtotal: 770,
          discount: 20,
          otherCharges: 30,
          totalAmount: 780,
          paidAmount: 500,
          pendingAmount: 280,
          paymentStatus: 'Partial',
          paymentMode: 'upi',
          deletedAt: null,
          createdAt: '2026-12-04T08:00:00.000Z',
          updatedAt: '2026-12-04T08:00:00.000Z',
        },
      ],
      purchase_items: [
        {
          id: 'pi-1',
          purchaseId: 'pur-1',
          productId: 'prod-1',
          productName: 'Brake Shoe',
          qty: 5,
          purchaseRate: 120,
          lineTotal: 600,
        },
        {
          id: 'pi-2',
          purchaseId: 'pur-1',
          productId: 'prod-2',
          productName: 'Clutch Cable',
          qty: 2,
          purchaseRate: 85,
          lineTotal: 170,
        },
      ],
      stock_movements: [],
      suppliers: [
        {
          id: 'sup-1',
          name: 'Mahalaxmi Auto Spares',
          mobile: '9811223344',
          deletedAt: null,
          createdAt: '2026-12-04T08:00:00.000Z',
          updatedAt: '2026-12-04T08:00:00.000Z',
        },
      ],
      supplier_ledger: [],
      customer_ledger: [
        {
          id: 'cled-1',
          customerId: 'cust-1',
          date: '2026-12-04',
          dateTime: '2026-12-04T09:30:00.000Z',
          type: 'bill_credit',
          billId: 'bill-1',
          billNumber: 'SG-0001',
          debit: 150,
          credit: 0,
          createdBy: 'Owner',
        },
      ],
      expenses: [
        {
          id: 'exp-1',
          date: '2026-12-04',
          dateTime: '2026-12-04T09:45:00.000Z',
          category: 'garage_daily',
          title: 'Tea & Snacks',
          amount: 50,
          paymentMode: 'cash',
          createdBy: 'Owner',
          deletedAt: null,
          createdAt: '2026-12-04T09:45:00.000Z',
        },
      ],
      daily_summary: [
        {
          date: '2026-12-04',
          openingCash: 1000,
          cashPaidOut: 50,
          expectedClosingCash: 1150,
          notes: 'All matched',
          metrics: {
            date: '2026-12-04',
            totalBills: 1,
            grossSales: 350,
            totalDiscounts: 10,
            partsIncome: 180,
            labourIncome: 170,
            outsideWorkIncome: 0,
            partsCostUsed: 120,
            outsideWorkCostPaid: 0,
            otherExpenses: 50,
            totalExpenses: 50,
            netProfit: 180,
            cashReceived: 200,
            upiReceived: 0,
            cardReceived: 0,
            newCredit: 150,
            oldCreditCollected: 0,
            cashExpenses: 50,
            pendingJobCardsCount: 0,
            lowStockCount: 0,
            totalPendingCustomerPayments: 150,
          },
          savedBy: 'Owner',
          savedAt: '2026-12-04T19:00:00.000Z',
        },
      ],
      users_roles: [],
      sync_queue: [
        {
          id: 'sync-old',
          entity: 'expenses',
          entityId: 'exp-1',
          action: 'create',
          payload: {},
          status: 'pending',
          retries: 0,
          createdAt: '2026-12-04T09:45:00.000Z',
        },
      ],
      audit_log: [],
      settings: [
        {
          id: 'default',
          garageName: 'Demo Auto Garage',
          address: 'Pune',
          mobile: '9876543210',
          upiId: 'demoauto@upi',
          gstEnabled: false,
          gstin: '',
          defaultBillType: 'non_gst',
          defaultGstSlab: 18,
          taxSlabs: [0, 5, 18, 28],
          currency: 'INR',
          dateFormat: 'DD/MM/YYYY',
          timezone: 'Asia/Kolkata',
          billPrefix: 'SG',
          jobCardPrefix: 'JC',
          barcodePrefix: 'SG',
          invoiceFooter: 'Thank you',
          language: 'en',
          printLayout: 'thermal_80',
          allowNegativeStockOverride: false,
          vehicleModels: ['Bajaj RE'],
          productUnits: ['Piece'],
          repairQuickButtons: [],
          cloudSyncWebhookUrl: '',
          cloudSyncApiKey: '',
          autoSyncEnabled: false,
        },
      ],
      held_bills: [],
    },
  };
}

test('formatPurchaseItemsSummary formats single, multiple, and empty purchase items', () => {
  const items: PurchaseItem[] = [
    {
      id: 'pi-1',
      purchaseId: 'pur-1',
      productId: 'p1',
      productName: 'Brake Shoe',
      qty: 5,
      purchaseRate: 120,
      lineTotal: 600,
    },
    {
      id: 'pi-2',
      purchaseId: 'pur-1',
      productId: 'p2',
      productName: 'Clutch Cable',
      qty: 2,
      purchaseRate: 85,
      lineTotal: 170,
    },
    {
      id: 'pi-3',
      purchaseId: 'pur-2',
      productId: 'p3',
      productName: 'Engine Oil',
      qty: 1,
      purchaseRate: 260,
      lineTotal: 260,
    },
  ];

  assert.equal(getItemsForPurchase('pur-1', items).length, 2);
  assert.equal(formatPurchaseItemsSummary('pur-1', items), 'Brake Shoe × 5, Clutch Cable × 2');
  assert.equal(formatPurchaseItemsSummary('pur-2', items), 'Engine Oil × 1');
  assert.equal(formatPurchaseItemsSummary('pur-missing', items), '—');
});

test('chunkString splits strings exceeding Google Sheets cell limits and reassembles identically', () => {
  const large = 'A'.repeat(95_000) + 'END';
  const chunks = chunkString(large, 40_000);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 40_000);
  assert.equal(chunks[1].length, 40_000);
  assert.equal(chunks[2].length, 15_003);
  assert.equal(chunks.join(''), large);
});

test('buildGoogleSheetsSyncPayload builds all 10 tabs, includes Items & Qty in Purchases, and preserves lossless backupChunks', () => {
  const backup = makeSampleBackup();
  const payload = buildGoogleSheetsSyncPayload(backup);

  assert.equal(payload.action, 'sync_full');
  assert.equal(payload.appName, 'Auto Garage Manager');
  assert.deepEqual(Object.keys(payload.sheets), [...GOOGLE_SHEET_TAB_NAMES]);

  // Verify Purchases tab has Items & Qty column populated accurately
  const purchasesTab = payload.sheets.Purchases;
  const itemsIdx = purchasesTab.headers.indexOf('Items & Qty');
  assert.ok(itemsIdx >= 0, 'Purchases sheet must have Items & Qty column');
  assert.equal(purchasesTab.rows.length, 1);
  assert.equal(purchasesTab.rows[0][itemsIdx], 'Brake Shoe × 5, Clutch Cable × 2');

  // Verify DailyClosing tab pulls nested metrics properly
  const dailyTab = payload.sheets.DailyClosing;
  assert.equal(dailyTab.rows.length, 1);
  assert.equal(dailyTab.rows[0][1], 1000); // Opening Cash
  assert.equal(dailyTab.rows[0][2], 200); // Cash Received
  assert.equal(dailyTab.rows[0][7], 1150); // Expected Closing Cash

  // Verify lossless reassembly of full 20-store backup JSON
  const reassembled = JSON.parse(payload.backupChunks.join('')) as FullBackupPayload;
  assert.equal(reassembled.data.bills.length, 1);
  assert.equal(reassembled.data.purchase_items.length, 2);
  assert.equal(reassembled.data.customer_ledger.length, 1);
  assert.equal(reassembled.data.expenses.length, 1);
  assert.equal(reassembled.data.daily_summary.length, 1);
});

test('parseGoogleSheetsRestorePayload validates response, preserves webhookUrl, and clears old sync_queue', () => {
  const backup = makeSampleBackup();
  const url = 'https://script.google.com/macros/s/demo-id/exec';

  const restored = parseGoogleSheetsRestorePayload({ ok: true, backup }, url);
  assert.equal(restored.appName, 'Auto Garage Manager');
  assert.equal(restored.data.purchases.length, 1);
  assert.equal(restored.data.purchase_items.length, 2);
  assert.equal(restored.data.sync_queue.length, 0);
  assert.equal(restored.data.settings[0].cloudSyncWebhookUrl, url);
  assert.equal(restored.data.settings[0].autoSyncEnabled, true);

  assert.throws(() => parseGoogleSheetsRestorePayload({ ok: false, error: 'No backup yet' }, url), /No backup yet/);
  assert.throws(() => parseGoogleSheetsRestorePayload(null, url), /Empty or invalid/);
});

test('GOOGLE_APPS_SCRIPT_CODE defines doPost, doGet, type: purchase handler, and all 10 required tab names', () => {
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /function doPost\(e\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /function doGet\(e\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /body\.type === 'purchase'/);
  for (const tab of GOOGLE_SHEET_TAB_NAMES) {
    assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes(tab), `Apps Script should mention tab ${tab}`);
  }
});
