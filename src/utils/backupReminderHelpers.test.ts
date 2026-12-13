import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullGarageReportModel,
  computeRemindLaterUntilIso,
  evaluatePdfBackupReminder,
  resolveEffectiveLastPdfBackupAt,
} from './backupReminderHelpers';
import type { Bill, Customer, CustomerLedgerEntry, Expense, Product } from '../types';

test('resolveEffectiveLastPdfBackupAt picks the newer valid ISO timestamp between localStorage and Firestore settings', () => {
  assert.equal(resolveEffectiveLastPdfBackupAt(null, undefined), null);
  assert.equal(resolveEffectiveLastPdfBackupAt('not-a-date', '2026-12-01T10:00:00.000Z'), '2026-12-01T10:00:00.000Z');
  assert.equal(
    resolveEffectiveLastPdfBackupAt('2026-12-05T10:00:00.000Z', '2026-12-01T10:00:00.000Z'),
    '2026-12-05T10:00:00.000Z'
  );
  assert.equal(
    resolveEffectiveLastPdfBackupAt('2026-11-20T10:00:00.000Z', '2026-12-04T10:00:00.000Z'),
    '2026-12-04T10:00:00.000Z'
  );
});

test('evaluatePdfBackupReminder triggers when bills exist with no backup, when 15+ days pass, and respects Remind Later snooze', () => {
  const now = new Date('2026-12-20T10:00:00.000Z');

  // Empty garage with no bills -> do not show
  const emptyRes = evaluatePdfBackupReminder({
    lastPdfBackupAt: null,
    hasBills: false,
    now,
  });
  assert.equal(emptyRes.shouldShow, false);
  assert.equal(emptyRes.reason, 'up_to_date');

  // Bills exist and never backed up -> show banner
  const neverRes = evaluatePdfBackupReminder({
    lastPdfBackupAt: null,
    hasBills: true,
    now,
  });
  assert.equal(neverRes.shouldShow, true);
  assert.equal(neverRes.reason, 'never_backed_up');

  // Backed up 14 days ago -> do not show yet
  const day14 = evaluatePdfBackupReminder({
    lastPdfBackupAt: '2026-12-06T10:00:00.000Z',
    hasBills: true,
    now,
  });
  assert.equal(day14.shouldShow, false);
  assert.equal(day14.daysSinceLastBackup, 14);

  // Backed up exactly 15 days ago -> show banner
  const day15 = evaluatePdfBackupReminder({
    lastPdfBackupAt: '2026-12-05T10:00:00.000Z',
    hasBills: true,
    now,
  });
  assert.equal(day15.shouldShow, true);
  assert.equal(day15.daysSinceLastBackup, 15);
  assert.equal(day15.reason, 'overdue_15_days');

  // Snoozed with Remind Later -> hides temporarily without losing daysSinceLastBackup
  const snoozeUntil = computeRemindLaterUntilIso(now, 24);
  const snoozed = evaluatePdfBackupReminder({
    lastPdfBackupAt: '2026-12-05T10:00:00.000Z',
    hasBills: true,
    remindLaterUntil: snoozeUntil,
    now,
  });
  assert.equal(snoozed.shouldShow, false);
  assert.equal(snoozed.reason, 'snoozed');
  assert.equal(snoozed.daysSinceLastBackup, 15);

  // After snooze expires -> shows again
  const afterSnooze = evaluatePdfBackupReminder({
    lastPdfBackupAt: '2026-12-05T10:00:00.000Z',
    hasBills: true,
    remindLaterUntil: snoozeUntil,
    now: new Date('2026-12-21T10:01:00.000Z'),
  });
  assert.equal(afterSnooze.shouldShow, true);
  assert.equal(afterSnooze.reason, 'overdue_15_days');
});

test('buildFullGarageReportModel summarizes active bills, pending Khata dues, and current stock cleanly', () => {
  const bills: Bill[] = [
    {
      id: 'b1',
      transactionId: 'tx1',
      billNumber: 'SG-001',
      date: '2026-12-03',
      dateTime: '2026-12-03T09:00:00.000Z',
      mode: 'repair',
      isEstimate: false,
      isGst: false,
      customerId: 'c1',
      customerName: 'Ramesh Patil',
      customerMobile: '9822001122',
      subtotal: 1000,
      itemDiscountTotal: 0,
      billDiscount: 0,
      taxableAmount: 1000,
      cgstTotal: 0,
      sgstTotal: 0,
      gstTotal: 0,
      grandTotal: 1000,
      partsIncome: 600,
      labourIncome: 400,
      outsideWorkIncome: 0,
      partsCostTotal: 400,
      outsideWorkCostPaid: 0,
      paidAmount: 600,
      pendingAmount: 400,
      paymentStatus: 'Partial',
      paymentBreakup: { cash: 600, upi: 0, upiVerified: false, card: 0, credit: 400 },
      status: 'active',
      createdBy: 'Owner',
      deletedAt: null,
      createdAt: '2026-12-03T09:00:00.000Z',
      updatedAt: '2026-12-03T09:00:00.000Z',
    },
    {
      id: 'b2',
      transactionId: 'tx2',
      billNumber: 'SG-002',
      date: '2026-12-05',
      dateTime: '2026-12-05T11:00:00.000Z',
      mode: 'parts',
      isEstimate: false,
      isGst: false,
      customerId: 'c2',
      customerName: 'Suresh More',
      customerMobile: '9822003344',
      subtotal: 500,
      itemDiscountTotal: 0,
      billDiscount: 0,
      taxableAmount: 500,
      cgstTotal: 0,
      sgstTotal: 0,
      gstTotal: 0,
      grandTotal: 500,
      partsIncome: 500,
      labourIncome: 0,
      outsideWorkIncome: 0,
      partsCostTotal: 300,
      outsideWorkCostPaid: 0,
      paidAmount: 500,
      pendingAmount: 0,
      paymentStatus: 'Paid',
      paymentBreakup: { cash: 500, upi: 0, upiVerified: false, card: 0, credit: 0 },
      status: 'active',
      createdBy: 'Owner',
      deletedAt: null,
      createdAt: '2026-12-05T11:00:00.000Z',
      updatedAt: '2026-12-05T11:00:00.000Z',
    },
    {
      id: 'b3',
      transactionId: 'tx3',
      billNumber: 'SG-TRASH',
      date: '2026-12-04',
      dateTime: '2026-12-04T11:00:00.000Z',
      mode: 'parts',
      isEstimate: false,
      isGst: false,
      customerId: 'c1',
      customerName: 'Ramesh Patil',
      customerMobile: '9822001122',
      subtotal: 999,
      itemDiscountTotal: 0,
      billDiscount: 0,
      taxableAmount: 999,
      cgstTotal: 0,
      sgstTotal: 0,
      gstTotal: 0,
      grandTotal: 999,
      partsIncome: 999,
      labourIncome: 0,
      outsideWorkIncome: 0,
      partsCostTotal: 500,
      outsideWorkCostPaid: 0,
      paidAmount: 0,
      pendingAmount: 999,
      paymentStatus: 'Unpaid',
      paymentBreakup: { cash: 0, upi: 0, upiVerified: false, card: 0, credit: 999 },
      status: 'active',
      createdBy: 'Owner',
      deletedAt: '2026-12-04T12:00:00.000Z',
      createdAt: '2026-12-04T11:00:00.000Z',
      updatedAt: '2026-12-04T12:00:00.000Z',
    },
  ];

  const customers: Customer[] = [
    { id: 'c1', name: 'Ramesh Patil', mobile: '9822001122', deletedAt: null, createdAt: '', updatedAt: '' },
    { id: 'c2', name: 'Suresh More', mobile: '9822003344', deletedAt: null, createdAt: '', updatedAt: '' },
  ];

  const ledger: CustomerLedgerEntry[] = [
    { id: 'l1', customerId: 'c1', date: '2026-12-03', dateTime: '', type: 'bill_credit', debit: 400, credit: 0, billId: 'b1', createdBy: 'Owner' },
    { id: 'l2', customerId: 'c1', date: '2026-12-04', dateTime: '', type: 'bill_credit', debit: 999, credit: 0, billId: 'b3', createdBy: 'Owner' },
  ];

  const products: Product[] = [
    {
      id: 'p1',
      name: 'Spark Plug',
      internalCode: 'SP-01',
      barcode: '111',
      purchasePrice: 80,
      sellingPrice: 120,
      stock: 10,
      compatibleModel: 'Bajaj RE',
      unit: 'Piece',
      minStock: 3,
      gstSlab: 0,
      deletedAt: null,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'p2',
      name: 'Brake Shoe',
      internalCode: 'BS-01',
      barcode: '222',
      purchasePrice: 150,
      sellingPrice: 240,
      stock: 2,
      compatibleModel: 'Piaggio Ape',
      unit: 'Set',
      minStock: 5,
      gstSlab: 0,
      deletedAt: null,
      createdAt: '',
      updatedAt: '',
    },
  ];

  const expenses: Expense[] = [
    {
      id: 'e1',
      date: '2026-12-05',
      dateTime: '',
      category: 'garage_daily',
      title: 'Tea & Snacks',
      amount: 120,
      paymentMode: 'cash',
      createdBy: 'Owner',
      deletedAt: null,
      createdAt: '',
    },
  ];

  const model = buildFullGarageReportModel({
    bills,
    customers,
    customerLedger: ledger,
    products,
    expenses,
  });

  // Trashed bill excluded, newest first
  assert.deepEqual(model.bills.map((b) => b.billNumber), ['SG-002', 'SG-001']);
  assert.equal(model.summary.totalSales, 1500);
  assert.equal(model.summary.totalPaid, 1100);
  assert.equal(model.summary.totalKhataPending, 400);
  assert.equal(model.khataRows.length, 1);
  assert.equal(model.khataRows[0].customer.name, 'Ramesh Patil');
  assert.equal(model.summary.totalStockItemsCount, 2);
  assert.equal(model.summary.totalStockPurchaseValue, 1100);
  assert.equal(model.summary.lowStockItemsCount, 1);
  assert.equal(model.summary.totalExpenses, 120);
  assert.deepEqual(model.stockItems.map((p) => p.name), ['Brake Shoe', 'Spark Plug']);
});
