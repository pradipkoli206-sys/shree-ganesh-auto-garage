import type { Bill, Customer, CustomerLedgerEntry } from '../types';
import { calculateCustomerBalance, round2 } from './calculations';

export interface PendingKhataSummary {
  customer: Customer;
  entries: CustomerLedgerEntry[];
  balance: {
    totalDue: number;
    totalReceived: number;
    remainingBalance: number;
  };
}

/**
 * Builds the Khata / Udhari customer list strictly containing ONLY active customers
 * with a remaining pending balance strictly greater than ₹0, sorted highest due first.
 */
export function buildPendingKhataSummaries(
  customers: Customer[],
  customerLedger: CustomerLedgerEntry[],
  bills: Bill[]
): PendingKhataSummary[] {
  const inactiveBillIds = new Set(
    bills.filter((b) => Boolean(b.deletedAt) || b.status === 'cancelled').map((b) => b.id)
  );

  return customers
    .filter((c) => !c.deletedAt)
    .map((customer) => {
      const entries = customerLedger.filter(
        (l) => l.customerId === customer.id && (!l.billId || !inactiveBillIds.has(l.billId))
      );
      const balance = calculateCustomerBalance(entries);
      return { customer, entries, balance };
    })
    .filter((item) => item.balance.remainingBalance > 0)
    .sort((a, b) => b.balance.remainingBalance - a.balance.remainingBalance);
}

/**
 * Sums total pending dues across all pending Khata summaries.
 */
export function calculateTotalPendingDues(summaries: PendingKhataSummary[]): number {
  return round2(summaries.reduce((sum, item) => sum + item.balance.remainingBalance, 0));
}

/**
 * Resolves the currently selected pending Khata customer.
 * Never auto-selects any customer (returns null if selectedCustomerId is null)
 * and never returns a ₹0 balance customer (returns null once paid off).
 */
export function resolveSelectedKhataSummary(
  pendingSummaries: PendingKhataSummary[],
  selectedCustomerId: string | null
): PendingKhataSummary | null {
  if (!selectedCustomerId) return null;
  const match = pendingSummaries.find((item) => item.customer.id === selectedCustomerId);
  if (!match || match.balance.remainingBalance <= 0) return null;
  return match;
}
