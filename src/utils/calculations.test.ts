import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBillTotals,
  evaluatePaymentBreakup,
  computeDailyMetrics,
  calculateExpectedClosingCash,
  calculateCustomerBalance,
  calculateSupplierBalance,
  getLowStockProducts,
  hasDuplicateTransaction,
} from './calculations';
import { getISTDateString, resolveRolloverDate } from './timezone';
import type { Bill, CustomerLedgerEntry, Expense, PaymentRecord, Product, SupplierLedgerEntry } from '../types';

test('IST midnight rollover switches cleanly between 11:59 PM IST and 12:01 AM IST', () => {
  // 2026-12-02 23:59:00 IST is 2026-12-02T18:29:00Z
  const beforeMidnight = new Date('2026-12-02T18:29:00Z');
  // 2026-12-03 00:01:00 IST is 2026-12-02T18:31:00Z
  const afterMidnight = new Date('2026-12-02T18:31:00Z');

  assert.equal(getISTDateString(beforeMidnight), '2026-12-02');
  assert.equal(getISTDateString(afterMidnight), '2026-12-03');

  // If user was on today (Dec 2) and clock passes midnight (Dec 3), dashboard rolls over to Dec 3
  const rollover = resolveRolloverDate('2026-12-02', '2026-12-02', afterMidnight);
  assert.equal(rollover.rolledOver, true);
  assert.equal(rollover.todayIST, '2026-12-03');
  assert.equal(rollover.nextSelectedDate, '2026-12-03');

  // If user was viewing historical date (Nov 25), rollover keeps manual historical filter
  const manualHistory = resolveRolloverDate('2026-12-02', '2026-11-25', afterMidnight);
  assert.equal(manualHistory.rolledOver, true);
  assert.equal(manualHistory.nextSelectedDate, '2026-11-25');
});

test('Non-GST vs GST (CGST + SGST) bill calculations and parts COGS', () => {
  const items = [
    {
      id: 'i1',
      type: 'part' as const,
      productId: 'p1',
      name: 'Bajaj RE Clutch Plate',
      unit: 'set',
      qty: 2,
      rate: 450,
      purchaseRate: 280,
      discount: 50,
      gstRate: 18,
    },
    {
      id: 'i2',
      type: 'labour' as const,
      name: 'Clutch Replacement Labour',
      unit: 'job',
      qty: 1,
      rate: 250,
      purchaseRate: 0,
      discount: 0,
      gstRate: 18,
    },
  ];

  const nonGst = calculateBillTotals(items, 50, false);
  assert.equal(nonGst.subtotal, 1150);
  assert.equal(nonGst.itemDiscountTotal, 50);
  assert.equal(nonGst.billDiscount, 50);
  assert.equal(nonGst.gstTotal, 0);
  assert.equal(nonGst.grandTotal, 1050);
  assert.equal(nonGst.partsCostTotal, 560); // 2 * 280

  const gst = calculateBillTotals(items, 0, true);
  assert.equal(gst.taxableAmount, 1100);
  assert.equal(gst.cgstTotal, 99); // 9% of 1100
  assert.equal(gst.sgstTotal, 99); // 9% of 1100
  assert.equal(gst.gstTotal, 198);
  assert.equal(gst.grandTotal, 1298);
});

test('Split payment & critical UPI verification rule', () => {
  // Example from spec: Total = 1000, Cash = 300, UPI = 400 (verified), Credit = 300
  const verified = evaluatePaymentBreakup(1000, {
    cash: 300,
    upi: 400,
    upiVerified: true,
    card: 0,
    credit: 300,
  });
  assert.equal(verified.totalReceived, 700);
  assert.equal(verified.remainingBalance, 300);
  assert.equal(verified.paymentStatus, 'Partial');

  // If UPI QR was shown but NOT verified, UPI must NOT be counted as Paid!
  const unverified = evaluatePaymentBreakup(1000, {
    cash: 0,
    upi: 1000,
    upiVerified: false,
    card: 0,
    credit: 0,
  });
  assert.equal(unverified.totalReceived, 0);
  assert.equal(unverified.upiUnverifiedAmount, 1000);
  assert.equal(unverified.remainingBalance, 1000);
  assert.equal(unverified.paymentStatus, 'Unpaid');
});

test('Profit calculation uses ONLY sold/used parts COGS and ignores old credit collection as income', () => {
  const billToday: Bill = {
    id: 'b1',
    transactionId: 'tx-1',
    billNumber: 'SG-001',
    date: '2026-12-02',
    dateTime: '2026-12-02T10:00:00Z',
    mode: 'repair',
    isEstimate: false,
    isGst: false,
    customerName: 'Ramesh',
    customerMobile: '9876543210',
    subtotal: 1200,
    itemDiscountTotal: 0,
    billDiscount: 0,
    taxableAmount: 1200,
    cgstTotal: 0,
    sgstTotal: 0,
    gstTotal: 0,
    grandTotal: 1200,
    partsIncome: 700,
    labourIncome: 300,
    outsideWorkIncome: 200,
    partsCostTotal: 420, // Only used parts cost, NOT purchase stock batch cost
    outsideWorkCostPaid: 120,
    paidAmount: 900,
    pendingAmount: 300,
    paymentStatus: 'Partial',
    paymentBreakup: { cash: 500, upi: 400, upiVerified: true, card: 0, credit: 300 },
    status: 'active',
    createdBy: 'owner',
    deletedAt: null,
    createdAt: '2026-12-02T10:00:00Z',
    updatedAt: '2026-12-02T10:00:00Z',
  };

  const billYesterday: Bill = {
    ...billToday,
    id: 'b0',
    transactionId: 'tx-0',
    billNumber: 'SG-000',
    date: '2026-12-01',
  };

  const payments: PaymentRecord[] = [
    {
      id: 'pay1',
      date: '2026-12-02',
      dateTime: '2026-12-02T10:00:00Z',
      direction: 'in',
      category: 'bill_payment',
      billId: 'b1',
      mode: 'cash',
      amount: 500,
      createdBy: 'owner',
      createdAt: '2026-12-02T10:00:00Z',
    },
    {
      id: 'pay2',
      date: '2026-12-02',
      dateTime: '2026-12-02T10:00:00Z',
      direction: 'in',
      category: 'bill_payment',
      billId: 'b1',
      mode: 'upi',
      amount: 400,
      upiVerified: true,
      createdBy: 'owner',
      createdAt: '2026-12-02T10:00:00Z',
    },
    {
      id: 'pay3',
      date: '2026-12-02',
      dateTime: '2026-12-02T11:00:00Z',
      direction: 'in',
      category: 'old_credit_collection',
      customerId: 'c1',
      mode: 'cash',
      amount: 600,
      createdBy: 'owner',
      createdAt: '2026-12-02T11:00:00Z',
    },
  ];

  const expenses: Expense[] = [
    {
      id: 'exp1',
      date: '2026-12-02',
      dateTime: '2026-12-02T12:00:00Z',
      category: 'garage_daily',
      title: 'Tea & Electricity',
      amount: 150,
      paymentMode: 'cash',
      createdBy: 'owner',
      deletedAt: null,
      createdAt: '2026-12-02T12:00:00Z',
    },
  ];

  const metrics = computeDailyMetrics({
    targetDate: '2026-12-02',
    bills: [billYesterday, billToday],
    payments,
    expenses,
    jobCards: [],
    products: [],
    customerLedger: [],
  });

  // Yesterday's bill must NOT leak into today
  assert.equal(metrics.totalBills, 1);
  assert.equal(metrics.grossSales, 1200);
  // Net profit = (700 + 300 + 200) - 420 - 120 - 150 = 510 (old credit 600 NOT added!)
  assert.equal(metrics.netProfit, 510);
  assert.equal(metrics.cashReceived, 1100); // 500 bill cash + 600 old credit cash
  assert.equal(metrics.upiReceived, 400);
  assert.equal(metrics.newCredit, 300);
  assert.equal(metrics.oldCreditCollected, 600);

  // Expected closing cash = Opening (1000) + Cash Received (1100) - Cash Expenses (150) - Cash Paid Out (200) = 1750
  assert.equal(calculateExpectedClosingCash(1000, metrics.cashReceived, metrics.cashExpenses, 200), 1750);

  // Tomorrow (with no entries) starts cleanly at 0
  const nextDay = computeDailyMetrics({
    targetDate: '2026-12-03',
    bills: [billYesterday, billToday],
    payments,
    expenses,
    jobCards: [],
    products: [],
    customerLedger: [],
  });
  assert.equal(nextDay.grossSales, 0);
  assert.equal(nextDay.netProfit, 0);
});

test('Ledgers, low stock order list, and duplicate transaction protection', () => {
  const custLedger: CustomerLedgerEntry[] = [
    { id: '1', customerId: 'c1', date: '2026-12-01', dateTime: '', type: 'bill_credit', debit: 800, credit: 0, createdBy: 'owner' },
    { id: '2', customerId: 'c1', date: '2026-12-02', dateTime: '', type: 'payment', debit: 0, credit: 350, createdBy: 'owner' },
  ];
  assert.equal(calculateCustomerBalance(custLedger).remainingBalance, 450);

  const supLedger: SupplierLedgerEntry[] = [
    { id: '1', supplierId: 's1', date: '2026-12-01', dateTime: '', type: 'purchase', debit: 5000, credit: 0, createdBy: 'owner' },
    { id: '2', supplierId: 's1', date: '2026-12-02', dateTime: '', type: 'payment', debit: 0, credit: 2000, createdBy: 'owner' },
  ];
  assert.equal(calculateSupplierBalance(supLedger).pendingBalance, 3000);

  const products: Product[] = [
    { id: 'p1', name: 'Oil Filter', internalCode: 'SG-01', barcode: '8901', purchasePrice: 60, sellingPrice: 110, stock: 2, compatibleModel: 'Bajaj RE', unit: 'piece', minStock: 5, gstSlab: 18, deletedAt: null, createdAt: '', updatedAt: '' },
    { id: 'p2', name: 'Spark Plug', internalCode: 'SG-02', barcode: '8902', purchasePrice: 70, sellingPrice: 120, stock: 12, compatibleModel: 'Piaggio Ape', unit: 'piece', minStock: 5, gstSlab: 18, deletedAt: null, createdAt: '', updatedAt: '' },
  ];
  const low = getLowStockProducts(products);
  assert.equal(low.length, 1);
  assert.equal(low[0].id, 'p1');
  assert.ok(low[0].suggestedOrderQty >= 8);

  assert.equal(hasDuplicateTransaction([{ transactionId: 'abc-123' } as Bill], 'abc-123'), true);
  assert.equal(hasDuplicateTransaction([{ transactionId: 'abc-123' } as Bill], 'xyz-999'), false);
});

test('Soft-deleted/trashed bills are excluded from Cash, UPI, Card, Sales, and Khata pending dues and return when restored', () => {
  const baseBill: Bill = {
    id: 'b-trash',
    transactionId: 'tx-trash',
    billNumber: 'SG-901',
    date: '2026-12-03',
    dateTime: '2026-12-03T09:00:00Z',
    mode: 'repair',
    isEstimate: false,
    isGst: false,
    customerId: 'c-1',
    customerName: 'Suresh',
    customerMobile: '9999999999',
    subtotal: 1500,
    itemDiscountTotal: 0,
    billDiscount: 0,
    taxableAmount: 1500,
    cgstTotal: 0,
    sgstTotal: 0,
    gstTotal: 0,
    grandTotal: 1500,
    partsIncome: 1000,
    labourIncome: 500,
    outsideWorkIncome: 0,
    partsCostTotal: 600,
    outsideWorkCostPaid: 0,
    paidAmount: 1200,
    pendingAmount: 300,
    paymentStatus: 'Partial',
    paymentBreakup: { cash: 500, upi: 400, upiVerified: true, card: 300, credit: 300 },
    status: 'active',
    createdBy: 'Owner',
    deletedAt: null,
    createdAt: '2026-12-03T09:00:00Z',
    updatedAt: '2026-12-03T09:00:00Z',
  };

  const payments: PaymentRecord[] = [
    { id: 'p1', date: '2026-12-03', dateTime: '', direction: 'in', category: 'bill_payment', billId: 'b-trash', mode: 'cash', amount: 500, createdBy: 'Owner', createdAt: '' },
    { id: 'p2', date: '2026-12-03', dateTime: '', direction: 'in', category: 'bill_payment', billId: 'b-trash', mode: 'upi', amount: 400, upiVerified: true, createdBy: 'Owner', createdAt: '' },
    { id: 'p3', date: '2026-12-03', dateTime: '', direction: 'in', category: 'bill_payment', billId: 'b-trash', mode: 'card', amount: 300, createdBy: 'Owner', createdAt: '' },
  ];

  const ledger: CustomerLedgerEntry[] = [
    { id: 'l1', customerId: 'c-1', date: '2026-12-03', dateTime: '', type: 'bill_credit', billId: 'b-trash', billNumber: 'SG-901', debit: 300, credit: 0, createdBy: 'Owner' },
  ];

  const activeMetrics = computeDailyMetrics({
    targetDate: '2026-12-03',
    bills: [baseBill],
    payments,
    expenses: [],
    jobCards: [],
    products: [],
    customerLedger: ledger,
  });
  assert.equal(activeMetrics.grossSales, 1500);
  assert.equal(activeMetrics.cashReceived, 500);
  assert.equal(activeMetrics.upiReceived, 400);
  assert.equal(activeMetrics.cardReceived, 300);
  assert.equal(activeMetrics.totalPendingCustomerPayments, 300);

  const trashedMetrics = computeDailyMetrics({
    targetDate: '2026-12-03',
    bills: [{ ...baseBill, deletedAt: '2026-12-03T10:00:00Z' }],
    payments,
    expenses: [],
    jobCards: [],
    products: [],
    customerLedger: ledger,
  });
  assert.equal(trashedMetrics.grossSales, 0);
  assert.equal(trashedMetrics.cashReceived, 0);
  assert.equal(trashedMetrics.upiReceived, 0);
  assert.equal(trashedMetrics.cardReceived, 0);
  assert.equal(trashedMetrics.totalPendingCustomerPayments, 0);

  const restoredMetrics = computeDailyMetrics({
    targetDate: '2026-12-03',
    bills: [{ ...baseBill, deletedAt: null }],
    payments,
    expenses: [],
    jobCards: [],
    products: [],
    customerLedger: ledger,
  });
  assert.equal(restoredMetrics.grossSales, 1500);
  assert.equal(restoredMetrics.cashReceived, 500);
  assert.equal(restoredMetrics.upiReceived, 400);
  assert.equal(restoredMetrics.cardReceived, 300);
  assert.equal(restoredMetrics.totalPendingCustomerPayments, 300);
});

test('calculatePartsProfit computes Parts Sale minus Parts Cost accurately for positive, negative, and zero values', async () => {
  const { calculatePartsProfit } = await import('./calculations');
  assert.equal(calculatePartsProfit(700, 420), 280);
  assert.equal(calculatePartsProfit(300, 420), -120);
  assert.equal(calculatePartsProfit(0, 0), 0);
  assert.equal(calculatePartsProfit(150.55, 100.2), 50.35);
});

