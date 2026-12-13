import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCaItrCsv, deriveBillPaymentMode, escapeCsvCell } from './csvExport';
import type { Bill, Expense, Purchase } from '../types';

function makeBill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: 'b1',
    transactionId: 'tx1',
    billNumber: 'SG-260415-0001',
    date: '2026-04-15',
    dateTime: '2026-04-15T10:00:00.000Z',
    mode: 'repair',
    isEstimate: false,
    isGst: false,
    customerName: 'Ramesh, Patil',
    customerMobile: '7774918239',
    subtotal: 1200,
    itemDiscountTotal: 50,
    billDiscount: 50,
    taxableAmount: 1100,
    cgstTotal: 0,
    sgstTotal: 0,
    gstTotal: 0,
    grandTotal: 1100,
    partsIncome: 600,
    labourIncome: 400,
    outsideWorkIncome: 200,
    partsCostTotal: 350,
    outsideWorkCostPaid: 100,
    paidAmount: 800,
    pendingAmount: 300,
    paymentStatus: 'Partial',
    paymentBreakup: { cash: 500, upi: 300, upiVerified: true, card: 0, credit: 300 },
    status: 'active',
    notes: '',
    createdBy: 'Owner',
    deletedAt: null,
    createdAt: '2026-04-15T10:00:00.000Z',
    updatedAt: '2026-04-15T10:00:00.000Z',
    ...overrides,
  };
}

function makePurchase(overrides: Partial<Purchase> = {}): Purchase {
  return {
    id: 'p1',
    invoiceNumber: 'INV-2026-101',
    date: '2026-05-10',
    dateTime: '2026-05-10T09:00:00.000Z',
    supplierId: 'sup1',
    supplierName: 'Bajaj Genuine Parts',
    subtotal: 5000,
    discount: 200,
    otherCharges: 100,
    totalAmount: 4900,
    paidAmount: 4000,
    pendingAmount: 900,
    paymentStatus: 'Partial',
    paymentMode: 'upi',
    notes: '',
    deletedAt: null,
    createdAt: '2026-05-10T09:00:00.000Z',
    updatedAt: '2026-05-10T09:00:00.000Z',
    ...overrides,
  };
}

function makeExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'e1',
    date: '2027-03-31',
    dateTime: '2027-03-31T18:00:00.000Z',
    category: 'garage_daily',
    title: 'March Garage Rent',
    amount: 8500,
    paymentMode: 'cash',
    notes: 'Paid to owner',
    createdBy: 'Owner',
    deletedAt: null,
    createdAt: '2027-03-31T18:00:00.000Z',
    ...overrides,
  };
}

test('escapeCsvCell properly quotes commas, quotes, and newlines', () => {
  assert.equal(escapeCsvCell('Simple'), 'Simple');
  assert.equal(escapeCsvCell('Ramesh, Patil'), '"Ramesh, Patil"');
  assert.equal(escapeCsvCell('He said "OK"'), '"He said ""OK"""');
  assert.equal(escapeCsvCell('Line1\nLine2'), '"Line1\nLine2"');
});

test('deriveBillPaymentMode summarizes split and credit modes cleanly', () => {
  const splitBill = makeBill();
  assert.equal(deriveBillPaymentMode(splitBill), 'Cash + UPI + Credit');

  const cashOnly = makeBill({
    paidAmount: 1100,
    pendingAmount: 0,
    paymentBreakup: { cash: 1100, upi: 0, upiVerified: false, card: 0, credit: 0 },
  });
  assert.equal(deriveBillPaymentMode(cashOnly), 'Cash');
});

test('buildCaItrCsv exports Financial Year range with exact Bills columns, Purchases, and Expenses while excluding trashed/estimates/out-of-range', () => {
  const csv = buildCaItrCsv({
    garageName: 'Demo Auto Garage',
    fromDate: '2026-04-01',
    toDate: '2027-03-31',
    bills: [
      makeBill(),
      // Soft-deleted bill — must be excluded
      makeBill({ id: 'b-del', billNumber: 'SG-DEL', deletedAt: '2026-04-16T00:00:00.000Z' }),
      // Estimate — must be excluded
      makeBill({ id: 'b-est', billNumber: 'EST-001', isEstimate: true }),
      // Out of range (before FY start) — must be excluded
      makeBill({ id: 'b-old', billNumber: 'SG-OLD', date: '2026-03-31' }),
    ],
    purchases: [
      makePurchase(),
      makePurchase({ id: 'p-del', invoiceNumber: 'INV-DEL', deletedAt: '2026-05-11T00:00:00.000Z' }),
      makePurchase({ id: 'p-future', invoiceNumber: 'INV-NEXTFY', date: '2027-04-01' }),
    ],
    expenses: [
      makeExpense(),
      makeExpense({ id: 'e-del', title: 'Deleted Exp', deletedAt: '2027-03-31T19:00:00.000Z' }),
    ],
  });

  // Check required Bills header columns in exact order
  assert.ok(
    csv.includes(
      'Date,Bill No,Customer Name,Mobile,Parts Total,Labour Total,Outside Work,Discount,Grand Total,Payment Mode,Paid Amount,Pending Balance'
    )
  );
  // Check included FY bill row (escaped comma in customer name + combined discount 100.00)
  assert.ok(
    csv.includes(
      '15/04/2026,SG-260415-0001,"Ramesh, Patil",7774918239,600.00,400.00,200.00,100.00,1100.00,Cash + UPI + Credit,800.00,300.00'
    )
  );
  // Check excluded bills are absent
  assert.equal(csv.includes('SG-DEL'), false);
  assert.equal(csv.includes('EST-001'), false);
  assert.equal(csv.includes('SG-OLD'), false);

  // Check Purchases section
  assert.ok(csv.includes('SECTION 2: PURCHASES'));
  assert.ok(csv.includes('10/05/2026,INV-2026-101,Bajaj Genuine Parts,5000.00,200.00,100.00,4900.00,UPI,4000.00,900.00'));
  assert.equal(csv.includes('INV-DEL'), false);
  assert.equal(csv.includes('INV-NEXTFY'), false);

  // Check Expenses section
  assert.ok(csv.includes('SECTION 3: EXPENSES'));
  assert.ok(csv.includes('31/03/2027,garage daily,March Garage Rent,CASH,8500.00,Paid to owner'));
  assert.equal(csv.includes('Deleted Exp'), false);
});
