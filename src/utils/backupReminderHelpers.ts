import type { Bill, Customer, CustomerLedgerEntry, Expense, Product } from '../types';
import { calculateCustomerBalance, round2 } from './calculations';

export const PDF_BACKUP_STORAGE_KEY = 'sg_last_pdf_backup_at';
export const PDF_BACKUP_REMIND_LATER_KEY = 'sg_pdf_backup_remind_later_until';
export const PDF_BACKUP_INTERVAL_DAYS = 15;
export const PDF_BACKUP_SNOOZE_HOURS = 24;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;

export function parseValidIsoMs(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Resolves the most recent valid PDF backup timestamp across localStorage and Firestore settings.
 */
export function resolveEffectiveLastPdfBackupAt(
  localIso: string | null | undefined,
  settingsIso: string | null | undefined
): string | null {
  const localMs = parseValidIsoMs(localIso);
  const settingsMs = parseValidIsoMs(settingsIso);

  if (localMs !== null && settingsMs !== null) {
    return localMs >= settingsMs ? (localIso as string).trim() : (settingsIso as string).trim();
  }
  if (localMs !== null) return (localIso as string).trim();
  if (settingsMs !== null) return (settingsIso as string).trim();
  return null;
}

export interface PdfBackupReminderState {
  shouldShow: boolean;
  daysSinceLastBackup: number | null;
  reason: 'never_backed_up' | 'overdue_15_days' | 'up_to_date' | 'snoozed';
}

/**
 * Determines whether the 15-day automatic PDF backup banner should be displayed on the Dashboard.
 * - Shows if >= 15 days have passed since last PDF backup, OR if finalized bills exist and no PDF backup has ever been downloaded.
 * - Respects a temporary "Remind Later" snooze without resetting the 15-day backup date.
 */
export function evaluatePdfBackupReminder(params: {
  lastPdfBackupAt: string | null | undefined;
  hasBills: boolean;
  remindLaterUntil?: string | null;
  now?: Date;
  intervalDays?: number;
}): PdfBackupReminderState {
  const nowMs = (params.now ?? new Date()).getTime();
  const intervalDays = params.intervalDays ?? PDF_BACKUP_INTERVAL_DAYS;
  const lastMs = parseValidIsoMs(params.lastPdfBackupAt);
  const daysSinceLastBackup =
    lastMs !== null ? Math.max(0, Math.floor((nowMs - lastMs) / MS_PER_DAY)) : null;

  const snoozeMs = parseValidIsoMs(params.remindLaterUntil);
  if (snoozeMs !== null && nowMs < snoozeMs) {
    return {
      shouldShow: false,
      daysSinceLastBackup,
      reason: 'snoozed',
    };
  }

  if (lastMs === null) {
    if (params.hasBills) {
      return {
        shouldShow: true,
        daysSinceLastBackup: null,
        reason: 'never_backed_up',
      };
    }
    return {
      shouldShow: false,
      daysSinceLastBackup: null,
      reason: 'up_to_date',
    };
  }

  if (daysSinceLastBackup !== null && daysSinceLastBackup >= intervalDays) {
    return {
      shouldShow: true,
      daysSinceLastBackup,
      reason: 'overdue_15_days',
    };
  }

  return {
    shouldShow: false,
    daysSinceLastBackup,
    reason: 'up_to_date',
  };
}

export function computeRemindLaterUntilIso(now: Date = new Date(), hours = PDF_BACKUP_SNOOZE_HOURS): string {
  return new Date(now.getTime() + hours * MS_PER_HOUR).toISOString();
}

export interface FullGarageReportSummary {
  totalBillsCount: number;
  activeBillsCount: number;
  totalSales: number;
  totalPaid: number;
  totalBillPending: number;
  totalKhataPending: number;
  pendingKhataCustomersCount: number;
  totalCustomersCount: number;
  totalStockItemsCount: number;
  totalStockUnits: number;
  totalStockPurchaseValue: number;
  totalStockSellingValue: number;
  lowStockItemsCount: number;
  totalExpenses: number;
}

export interface FullGarageReportModel {
  summary: FullGarageReportSummary;
  bills: Bill[];
  khataRows: Array<{
    customer: Customer;
    totalDue: number;
    totalReceived: number;
    remainingBalance: number;
  }>;
  stockItems: Product[];
}

/**
 * Pure aggregator for the Full Garage Report PDF:
 * Computes summary totals, sorts all active bills date-wise (newest first),
 * builds Customer Khata / Pending Dues rows (pending balances sorted highest first),
 * and lists current active Stock items sorted alphabetically.
 */
export function buildFullGarageReportModel(input: {
  bills: Bill[];
  customers: Customer[];
  customerLedger: CustomerLedgerEntry[];
  products: Product[];
  expenses: Expense[];
}): FullGarageReportModel {
  const trashedBillIds = new Set(input.bills.filter((b) => Boolean(b.deletedAt)).map((b) => b.id));

  const bills = input.bills
    .filter((b) => !b.deletedAt && !b.isEstimate)
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return b.dateTime.localeCompare(a.dateTime);
    });

  const activeNonCancelledBills = bills.filter((b) => b.status === 'active');
  const totalSales = round2(activeNonCancelledBills.reduce((s, b) => s + b.grandTotal, 0));
  const totalPaid = round2(activeNonCancelledBills.reduce((s, b) => s + b.paidAmount, 0));
  const totalBillPending = round2(activeNonCancelledBills.reduce((s, b) => s + b.pendingAmount, 0));

  const activeCustomers = input.customers.filter((c) => !c.deletedAt);
  const khataRows = activeCustomers
    .map((customer) => {
      const entries = input.customerLedger.filter(
        (l) => l.customerId === customer.id && !(l.billId && trashedBillIds.has(l.billId))
      );
      const bal = calculateCustomerBalance(entries);
      return {
        customer,
        totalDue: bal.totalDue,
        totalReceived: bal.totalReceived,
        remainingBalance: bal.remainingBalance,
      };
    })
    .filter((row) => row.remainingBalance > 0.009)
    .sort((a, b) => b.remainingBalance - a.remainingBalance || a.customer.name.localeCompare(b.customer.name));

  const totalKhataPending = round2(khataRows.reduce((s, r) => s + r.remainingBalance, 0));

  const stockItems = input.products
    .filter((p) => !p.deletedAt)
    .sort((a, b) => a.name.localeCompare(b.name));

  const totalStockUnits = round2(stockItems.reduce((s, p) => s + p.stock, 0));
  const totalStockPurchaseValue = round2(
    stockItems.reduce((s, p) => s + p.stock * p.purchasePrice, 0)
  );
  const totalStockSellingValue = round2(
    stockItems.reduce((s, p) => s + p.stock * p.sellingPrice, 0)
  );
  const lowStockItemsCount = stockItems.filter((p) => p.stock <= p.minStock).length;

  const totalExpenses = round2(
    input.expenses.filter((e) => !e.deletedAt).reduce((s, e) => s + e.amount, 0)
  );

  return {
    summary: {
      totalBillsCount: bills.length,
      activeBillsCount: activeNonCancelledBills.length,
      totalSales,
      totalPaid,
      totalBillPending,
      totalKhataPending,
      pendingKhataCustomersCount: khataRows.length,
      totalCustomersCount: activeCustomers.length,
      totalStockItemsCount: stockItems.length,
      totalStockUnits,
      totalStockPurchaseValue,
      totalStockSellingValue,
      lowStockItemsCount,
      totalExpenses,
    },
    bills,
    khataRows,
    stockItems,
  };
}
