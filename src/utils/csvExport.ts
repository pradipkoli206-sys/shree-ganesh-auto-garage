import type { Bill, Expense, Purchase } from '../types';
import { round2 } from './calculations';

export interface CaItrCsvInput {
  garageName: string;
  fromDate: string;
  toDate: string;
  bills: Bill[];
  purchases: Purchase[];
  expenses: Expense[];
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatCsvRow(cells: Array<string | number | null | undefined>): string {
  return cells.map(escapeCsvCell).join(',');
}

export function formatCsvAmount(value: number): string {
  return round2(Number(value) || 0).toFixed(2);
}

export function deriveBillPaymentMode(bill: Bill): string {
  const modes: string[] = [];
  if (bill.paymentBreakup.cash > 0) modes.push('Cash');
  if (bill.paymentBreakup.upi > 0) modes.push('UPI');
  if (bill.paymentBreakup.card > 0) modes.push('Card');
  if (bill.pendingAmount > 0.01) modes.push('Credit');
  if (modes.length === 0) return 'Unpaid';
  return modes.join(' + ');
}

export function formatDateDDMMYYYY(yyyyMmDd: string): string {
  const parts = yyyyMmDd.split('-');
  if (parts.length !== 3) return yyyyMmDd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function buildCaItrCsv(input: CaItrCsvInput): string {
  const { garageName, fromDate, toDate, bills, purchases, expenses } = input;
  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;
  const inRange = (d: string) => d >= start && d <= end;

  const filteredBills = bills
    .filter((b) => !b.deletedAt && !b.isEstimate && b.status === 'active' && inRange(b.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.billNumber.localeCompare(b.billNumber));

  const filteredPurchases = purchases
    .filter((p) => !p.deletedAt && inRange(p.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.invoiceNumber.localeCompare(b.invoiceNumber));

  const filteredExpenses = expenses
    .filter((e) => !e.deletedAt && inRange(e.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));

  const billPartsSum = round2(filteredBills.reduce((s, b) => s + (b.partsIncome || 0), 0));
  const billLabourSum = round2(filteredBills.reduce((s, b) => s + (b.labourIncome || 0), 0));
  const billOutsideSum = round2(filteredBills.reduce((s, b) => s + (b.outsideWorkIncome || 0), 0));
  const billDiscountSum = round2(
    filteredBills.reduce((s, b) => s + (b.itemDiscountTotal || 0) + (b.billDiscount || 0), 0)
  );
  const billGrandSum = round2(filteredBills.reduce((s, b) => s + (b.grandTotal || 0), 0));
  const billPaidSum = round2(filteredBills.reduce((s, b) => s + (b.paidAmount || 0), 0));
  const billPendingSum = round2(filteredBills.reduce((s, b) => s + (b.pendingAmount || 0), 0));

  const purSubtotalSum = round2(filteredPurchases.reduce((s, p) => s + (p.subtotal || 0), 0));
  const purDiscountSum = round2(filteredPurchases.reduce((s, p) => s + (p.discount || 0), 0));
  const purOtherSum = round2(filteredPurchases.reduce((s, p) => s + (p.otherCharges || 0), 0));
  const purTotalSum = round2(filteredPurchases.reduce((s, p) => s + (p.totalAmount || 0), 0));
  const purPaidSum = round2(filteredPurchases.reduce((s, p) => s + (p.paidAmount || 0), 0));
  const purPendingSum = round2(filteredPurchases.reduce((s, p) => s + (p.pendingAmount || 0), 0));

  const expTotalSum = round2(filteredExpenses.reduce((s, e) => s + (e.amount || 0), 0));

  const rows: string[] = [];

  // Report Header & CA/ITR Summary
  rows.push(formatCsvRow([`${garageName} - CA / ITR Accounting Export`]));
  rows.push(
    formatCsvRow([
      'Period',
      `${formatDateDDMMYYYY(start)} to ${formatDateDDMMYYYY(end)}`,
      'Total Bills',
      filteredBills.length,
      'Total Sales (INR)',
      formatCsvAmount(billGrandSum),
      'Total Purchases (INR)',
      formatCsvAmount(purTotalSum),
      'Total Expenses (INR)',
      formatCsvAmount(expTotalSum),
    ])
  );
  rows.push('');

  // SECTION 1: BILLS (SALES REGISTER)
  rows.push(formatCsvRow(['SECTION 1: BILLS (SALES REGISTER)']));
  rows.push(
    formatCsvRow([
      'Date',
      'Bill No',
      'Customer Name',
      'Mobile',
      'Parts Total',
      'Labour Total',
      'Outside Work',
      'Discount',
      'Grand Total',
      'Payment Mode',
      'Paid Amount',
      'Pending Balance',
    ])
  );

  for (const b of filteredBills) {
    const totalDiscount = round2((b.itemDiscountTotal || 0) + (b.billDiscount || 0));
    rows.push(
      formatCsvRow([
        formatDateDDMMYYYY(b.date),
        b.billNumber,
        b.customerName,
        b.customerMobile || '',
        formatCsvAmount(b.partsIncome),
        formatCsvAmount(b.labourIncome),
        formatCsvAmount(b.outsideWorkIncome),
        formatCsvAmount(totalDiscount),
        formatCsvAmount(b.grandTotal),
        deriveBillPaymentMode(b),
        formatCsvAmount(b.paidAmount),
        formatCsvAmount(b.pendingAmount),
      ])
    );
  }

  rows.push(
    formatCsvRow([
      'TOTAL BILLS',
      String(filteredBills.length),
      '',
      '',
      formatCsvAmount(billPartsSum),
      formatCsvAmount(billLabourSum),
      formatCsvAmount(billOutsideSum),
      formatCsvAmount(billDiscountSum),
      formatCsvAmount(billGrandSum),
      '',
      formatCsvAmount(billPaidSum),
      formatCsvAmount(billPendingSum),
    ])
  );
  rows.push('');

  // SECTION 2: PURCHASES
  rows.push(formatCsvRow(['SECTION 2: PURCHASES']));
  rows.push(
    formatCsvRow([
      'Date',
      'Invoice No',
      'Supplier Name',
      'Subtotal',
      'Discount',
      'Other Charges',
      'Total Amount',
      'Payment Mode',
      'Paid Amount',
      'Pending Balance',
    ])
  );

  for (const p of filteredPurchases) {
    rows.push(
      formatCsvRow([
        formatDateDDMMYYYY(p.date),
        p.invoiceNumber,
        p.supplierName,
        formatCsvAmount(p.subtotal),
        formatCsvAmount(p.discount),
        formatCsvAmount(p.otherCharges),
        formatCsvAmount(p.totalAmount),
        p.paymentMode.toUpperCase(),
        formatCsvAmount(p.paidAmount),
        formatCsvAmount(p.pendingAmount),
      ])
    );
  }

  rows.push(
    formatCsvRow([
      'TOTAL PURCHASES',
      String(filteredPurchases.length),
      '',
      formatCsvAmount(purSubtotalSum),
      formatCsvAmount(purDiscountSum),
      formatCsvAmount(purOtherSum),
      formatCsvAmount(purTotalSum),
      '',
      formatCsvAmount(purPaidSum),
      formatCsvAmount(purPendingSum),
    ])
  );
  rows.push('');

  // SECTION 3: EXPENSES
  rows.push(formatCsvRow(['SECTION 3: EXPENSES']));
  rows.push(formatCsvRow(['Date', 'Category', 'Title', 'Payment Mode', 'Amount', 'Notes']));

  for (const e of filteredExpenses) {
    rows.push(
      formatCsvRow([
        formatDateDDMMYYYY(e.date),
        e.category.replace(/_/g, ' '),
        e.title,
        e.paymentMode.toUpperCase(),
        formatCsvAmount(e.amount),
        e.notes || '',
      ])
    );
  }

  rows.push(
    formatCsvRow([
      'TOTAL EXPENSES',
      String(filteredExpenses.length),
      '',
      '',
      formatCsvAmount(expTotalSum),
      '',
    ])
  );

  return rows.join('\r\n');
}

export function downloadCaItrCsv(input: CaItrCsvInput): string {
  const csv = buildCaItrCsv(input);
  const start = input.fromDate <= input.toDate ? input.fromDate : input.toDate;
  const end = input.fromDate <= input.toDate ? input.toDate : input.fromDate;
  const fileName = `CA_ITR_Report_${start}_to_${end}.csv`;

  // UTF-8 BOM ensures Microsoft Excel opens Marathi/Unicode characters cleanly
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fileName;
}
