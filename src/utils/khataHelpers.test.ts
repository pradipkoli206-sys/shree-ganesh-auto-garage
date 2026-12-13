import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bill, Customer, CustomerLedgerEntry } from '../types';
import {
  buildPendingKhataSummaries,
  calculateTotalPendingDues,
  resolveSelectedKhataSummary,
} from './khataHelpers';

const makeCustomer = (id: string, name: string, deletedAt: string | null = null): Customer => ({
  id,
  name,
  mobile: '9822000001',
  address: '',
  deletedAt,
  createdAt: '2026-12-01T10:00:00+05:30',
  updatedAt: '2026-12-01T10:00:00+05:30',
});

const makeLedger = (
  id: string,
  customerId: string,
  debit: number,
  credit: number,
  billId?: string
): CustomerLedgerEntry => ({
  id,
  customerId,
  date: '2026-12-05',
  dateTime: '2026-12-05T10:00:00+05:30',
  type: debit > 0 ? 'bill_credit' : 'payment',
  debit,
  credit,
  billId,
  createdBy: 'owner',
});

const makeBill = (id: string, status: 'active' | 'cancelled' = 'active', deletedAt: string | null = null): Bill => ({
  id,
  transactionId: `tx_${id}`,
  billNumber: `SG-2026-${id}`,
  date: '2026-12-05',
  dateTime: '2026-12-05T10:00:00+05:30',
  mode: 'repair',
  isEstimate: false,
  isGst: false,
  customerName: 'Test',
  customerMobile: '9822000001',
  subtotal: 500,
  itemDiscountTotal: 0,
  billDiscount: 0,
  taxableAmount: 500,
  cgstTotal: 0,
  sgstTotal: 0,
  gstTotal: 0,
  grandTotal: 500,
  partsIncome: 300,
  labourIncome: 200,
  outsideWorkIncome: 0,
  partsCostTotal: 200,
  outsideWorkCostPaid: 0,
  paidAmount: 0,
  pendingAmount: 500,
  paymentStatus: 'Unpaid',
  paymentBreakup: { cash: 0, upi: 0, upiVerified: false, card: 0, credit: 500 },
  status,
  createdBy: 'owner',
  deletedAt,
  createdAt: '2026-12-05T10:00:00+05:30',
  updatedAt: '2026-12-05T10:00:00+05:30',
});

test('buildPendingKhataSummaries includes ONLY active customers with remainingBalance > 0, sorted descending', () => {
  const customers: Customer[] = [
    makeCustomer('c_zero_no_entries', 'No Ledger Customer'),
    makeCustomer('c_paid_off', 'Fully Paid Customer'),
    makeCustomer('c_small_due', 'Suresh Small Due'),
    makeCustomer('c_big_due', 'Ramesh Big Due'),
    makeCustomer('c_cancelled_bill', 'Cancelled Bill Customer'),
    makeCustomer('c_deleted_cust', 'Deleted Customer', '2026-12-05T12:00:00+05:30'),
  ];

  const bills: Bill[] = [
    makeBill('b_active', 'active', null),
    makeBill('b_cancelled', 'cancelled', null),
  ];

  const ledger: CustomerLedgerEntry[] = [
    makeLedger('l1', 'c_paid_off', 500, 0, 'b_active'),
    makeLedger('l2', 'c_paid_off', 0, 500, 'b_active'),
    makeLedger('l3', 'c_small_due', 300, 0, 'b_active'),
    makeLedger('l4', 'c_small_due', 0, 50),
    makeLedger('l5', 'c_big_due', 1000, 0, 'b_active'),
    makeLedger('l6', 'c_big_due', 0, 250),
    makeLedger('l7', 'c_cancelled_bill', 600, 0, 'b_cancelled'),
    makeLedger('l8', 'c_deleted_cust', 900, 0, 'b_active'),
  ];

  const summaries = buildPendingKhataSummaries(customers, ledger, bills);
  assert.deepEqual(
    summaries.map((s) => ({ id: s.customer.id, remaining: s.balance.remainingBalance })),
    [
      { id: 'c_big_due', remaining: 750 },
      { id: 'c_small_due', remaining: 250 },
    ]
  );
  assert.equal(calculateTotalPendingDues(summaries), 1000);
});

test('resolveSelectedKhataSummary never auto-selects when null and clears selection when balance reaches 0', () => {
  const customers = [makeCustomer('c1', 'Ramesh'), makeCustomer('c2', 'Suresh')];
  const bills = [makeBill('b1')];
  const ledger = [
    makeLedger('l1', 'c1', 500, 0, 'b1'),
    makeLedger('l2', 'c2', 300, 0, 'b1'),
  ];

  const pendingBefore = buildPendingKhataSummaries(customers, ledger, bills);

  // Never auto-selects when selectedCustomerId is null
  assert.equal(resolveSelectedKhataSummary(pendingBefore, null), null);

  // Returns selected customer when tapped
  const selected = resolveSelectedKhataSummary(pendingBefore, 'c1');
  assert.ok(selected);
  assert.equal(selected.customer.id, 'c1');
  assert.equal(selected.balance.remainingBalance, 500);

  // Once c1 pays full ₹500, c1 disappears from pending list and selection resolves to null (never displays ₹0 customer)
  const pendingAfterFullPayment = buildPendingKhataSummaries(
    customers,
    [...ledger, makeLedger('l3', 'c1', 0, 500, 'b1')],
    bills
  );
  assert.equal(pendingAfterFullPayment.length, 1);
  assert.equal(resolveSelectedKhataSummary(pendingAfterFullPayment, 'c1'), null);
  assert.equal(calculateTotalPendingDues(pendingAfterFullPayment), 300);
});
