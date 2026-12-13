import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import type { Purchase, PurchaseItem } from '../types';
import {
  PURCHASE_EXCEL_HEADERS,
  buildPurchaseGoogleSheetsPayload,
  buildPurchaseHistoryData,
  buildPurchaseHistoryWorkbook,
} from './purchaseExcelExport';

const samplePurchases: Purchase[] = [
  {
    id: 'pur-1',
    invoiceNumber: 'SUP-101',
    date: '2026-12-08',
    dateTime: '2026-12-08T09:00:00.000Z',
    supplierId: 'sup-1',
    supplierName: 'Mahalaxmi Auto Spares',
    subtotal: 1300,
    discount: 0,
    otherCharges: 0,
    totalAmount: 1300,
    paidAmount: 800,
    pendingAmount: 500,
    paymentStatus: 'Partial',
    paymentMode: 'cash',
    deletedAt: null,
    createdAt: '2026-12-08T09:00:00.000Z',
    updatedAt: '2026-12-08T09:00:00.000Z',
  },
  {
    id: 'pur-2',
    invoiceNumber: 'SUP-102',
    date: '2026-12-10',
    dateTime: '2026-12-10T10:30:00.000Z',
    supplierId: 'sup-2',
    supplierName: 'Sai Parts Wholesalers',
    subtotal: 340,
    discount: 0,
    otherCharges: 0,
    totalAmount: 340,
    paidAmount: 340,
    pendingAmount: 0,
    paymentStatus: 'Paid',
    paymentMode: 'upi',
    deletedAt: null,
    createdAt: '2026-12-10T10:30:00.000Z',
    updatedAt: '2026-12-10T10:30:00.000Z',
  },
  {
    id: 'pur-deleted',
    invoiceNumber: 'SUP-DEL',
    date: '2026-12-09',
    dateTime: '2026-12-09T11:00:00.000Z',
    supplierId: 'sup-1',
    supplierName: 'Mahalaxmi Auto Spares',
    subtotal: 999,
    discount: 0,
    otherCharges: 0,
    totalAmount: 999,
    paidAmount: 0,
    pendingAmount: 999,
    paymentStatus: 'Unpaid',
    paymentMode: 'credit',
    deletedAt: '2026-12-09T12:00:00.000Z',
    createdAt: '2026-12-09T11:00:00.000Z',
    updatedAt: '2026-12-09T12:00:00.000Z',
  },
];

const sampleItems: PurchaseItem[] = [
  {
    id: 'pi-1',
    purchaseId: 'pur-1',
    productId: 'prod-1',
    productName: 'Brake Shoe Set',
    qty: 10,
    purchaseRate: 130,
    lineTotal: 1300,
  },
  {
    id: 'pi-2',
    purchaseId: 'pur-2',
    productId: 'prod-2',
    productName: 'Clutch Cable',
    qty: 4,
    purchaseRate: 85,
    lineTotal: 340,
  },
];

test('buildPurchaseHistoryData sorts newest first, excludes deleted purchases, and computes grand totals', () => {
  const { rows, totals } = buildPurchaseHistoryData(samplePurchases, sampleItems);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].invoiceNumber, 'SUP-102');
  assert.equal(rows[0].partsSummary, 'Clutch Cable × 4');
  assert.equal(rows[0].purchaseRate, 85);
  assert.equal(rows[1].invoiceNumber, 'SUP-101');
  assert.equal(rows[1].partsSummary, 'Brake Shoe Set × 10');
  assert.equal(rows[1].pendingAmount, 500);

  assert.deepEqual(totals, {
    purchaseCount: 2,
    totalQty: 14,
    totalAmount: 1640,
    totalPaid: 1140,
    totalPending: 500,
  });
});

test('buildPurchaseGoogleSheetsPayload creates type: purchase payload targeting Purchases sheet', () => {
  const payload = buildPurchaseGoogleSheetsPayload({
    purchase: samplePurchases[0],
    partName: 'Brake Shoe Set',
    qty: 10,
    purchaseRate: 130,
    sellingRate: 195,
  });

  assert.equal(payload.type, 'purchase');
  assert.equal(payload.sheetName, 'Purchases');
  assert.equal(payload.invoiceNumber, 'SUP-101');
  assert.equal(payload.supplierName, 'Mahalaxmi Auto Spares');
  assert.equal(payload.partName, 'Brake Shoe Set');
  assert.equal(payload.qty, 10);
  assert.equal(payload.purchaseRate, 130);
  assert.equal(payload.sellingRate, 195);
  assert.equal(payload.totalAmount, 1300);
  assert.equal(payload.paidAmount, 800);
  assert.equal(payload.pendingAmount, 500);

  const withoutSellingRate = buildPurchaseGoogleSheetsPayload({
    purchase: samplePurchases[1],
    partName: 'Clutch Cable',
    qty: 4,
    purchaseRate: 85,
  });
  assert.equal(withoutSellingRate.sellingRate, '');
});

test('buildPurchaseHistoryWorkbook generates valid formatted .xlsx workbook with headers and TOTAL row', () => {
  const wb = buildPurchaseHistoryWorkbook(samplePurchases, sampleItems);
  assert.deepEqual(wb.SheetNames, ['Purchase History']);

  const ws = wb.Sheets['Purchase History'];
  assert.ok(ws, 'Worksheet should exist');
  assert.ok(Array.isArray(ws['!cols']) && ws['!cols'].length === PURCHASE_EXCEL_HEADERS.length);

  const rows = XLSX.utils.sheet_to_json<Array<string | number>>(ws, { header: 1 });
  assert.equal(rows.length, 4); // 1 header + 2 purchases + 1 TOTAL row
  assert.deepEqual(rows[0], [...PURCHASE_EXCEL_HEADERS]);
  assert.equal(rows[1][1], 'SUP-102');
  assert.equal(rows[2][1], 'SUP-101');
  assert.equal(rows[3][0], 'TOTAL');
  assert.equal(rows[3][4], 14);
  assert.equal(rows[3][6], 1640);
  assert.equal(rows[3][7], 1140);
  assert.equal(rows[3][8], 500);

  // Verify binary .xlsx buffer serialization succeeds with ZIP signature ("PK")
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  assert.ok(buf.length > 500);
  assert.equal(buf.subarray(0, 2).toString('utf8'), 'PK');
});
