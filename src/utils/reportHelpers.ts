import type { Bill, BillItem, DailyMetrics, Expense, Purchase, PurchaseItem } from '../types';
import { round2 } from './calculations';
import { formatPurchaseItemsSummary } from './purchaseHelpers';
import { formatINR, formatISTDateLabel } from './timezone';

export interface ProductSalesDateRow {
  id: string;
  date: string;
  dateLabel: string;
  productId?: string;
  name: string;
  billId: string;
  billNumber: string;
  qty: number;
  sales: number;
  cost: number;
  margin: number;
}

export interface ProductSalesReportResult {
  rows: ProductSalesDateRow[];
  totals: {
    totalQty: number;
    totalSales: number;
    totalCost: number;
    totalMargin: number;
  };
}

export interface PdfTableReportPayload {
  headers: string[];
  rows: string[][];
  footerRow?: string[];
  rightAlignCols?: number[];
}

/**
 * Builds date-wise Product Sales rows WITHOUT merging sales across different dates or bills.
 * Sorted chronologically by Date ascending (e.g. 03 Dec 2026, 04 Dec 2026, 05 Dec 2026),
 * then by Bill Number, then by Product Name.
 */
export function buildProductSalesDateWise(
  activeBillsInRange: Bill[],
  billItems: BillItem[]
): ProductSalesReportResult {
  const billById = new Map<string, Bill>();
  for (const b of activeBillsInRange) {
    if (!b.deletedAt && !b.isEstimate && b.status === 'active') {
      billById.set(b.id, b);
    }
  }

  const rows: ProductSalesDateRow[] = [];
  for (const it of billItems) {
    if (it.type !== 'part') continue;
    const bill = billById.get(it.billId);
    if (!bill) continue;

    const qty = Number(it.qty) || 0;
    const sales = round2(Number(it.lineTotal) || 0);
    const cost = round2(qty * (Number(it.purchaseRate) || 0));
    const margin = round2(sales - cost);

    rows.push({
      id: it.id,
      date: bill.date,
      dateLabel: formatISTDateLabel(bill.date),
      productId: it.productId,
      name: it.name,
      billId: bill.id,
      billNumber: bill.billNumber || '-',
      qty,
      sales,
      cost,
      margin,
    });
  }

  rows.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const billCmp = a.billNumber.localeCompare(b.billNumber);
    if (billCmp !== 0) return billCmp;
    return a.name.localeCompare(b.name);
  });

  const totalQty = round2(rows.reduce((sum, r) => sum + r.qty, 0));
  const totalSales = round2(rows.reduce((sum, r) => sum + r.sales, 0));
  const totalCost = round2(rows.reduce((sum, r) => sum + r.cost, 0));
  const totalMargin = round2(totalSales - totalCost);

  return {
    rows,
    totals: {
      totalQty,
      totalSales,
      totalCost,
      totalMargin,
    },
  };
}

/**
 * Chronologically sorts active bills by Date ascending, then Bill Number ascending.
 */
export function sortBillsDateWise(bills: Bill[]): Bill[] {
  return [...bills].sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    return (a.billNumber || '').localeCompare(b.billNumber || '');
  });
}

/**
 * Chronologically sorts purchases by Date ascending, then Invoice Number ascending.
 */
export function sortPurchasesDateWise(purchases: Purchase[]): Purchase[] {
  return [...purchases].sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    return (a.invoiceNumber || '').localeCompare(b.invoiceNumber || '');
  });
}

/**
 * Chronologically sorts expenses by Date ascending, then DateTime ascending.
 */
export function sortExpensesDateWise(expenses: Expense[]): Expense[] {
  return [...expenses].sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    return (a.dateTime || '').localeCompare(b.dateTime || '');
  });
}

/**
 * Builds the exact PDF table headers, body rows, and Grand Total footer row for Product Sales.
 */
export function buildProductSalesPdfTable(report: ProductSalesReportResult): PdfTableReportPayload {
  return {
    headers: ['Date', 'Product', 'Bill No.', 'Qty Sold', 'Sales', 'Used Cost', 'Margin'],
    rows: report.rows.map((r) => [
      r.dateLabel,
      r.name,
      r.billNumber || '-',
      String(r.qty),
      formatINR(r.sales),
      formatINR(r.cost),
      formatINR(r.margin),
    ]),
    footerRow:
      report.rows.length > 0
        ? [
            'Grand Total',
            `${report.rows.length} item${report.rows.length === 1 ? '' : 's'}`,
            '',
            String(report.totals.totalQty),
            formatINR(report.totals.totalSales),
            formatINR(report.totals.totalCost),
            formatINR(report.totals.totalMargin),
          ]
        : undefined,
    rightAlignCols: [3, 4, 5, 6],
  };
}

/**
 * Builds the exact PDF table headers, body rows, and Grand Total footer row for Date Range & Profit Report.
 */
export function buildDateRangeOrProfitPdfTable(dateGroupedRows: DailyMetrics[]): PdfTableReportPayload {
  const totalBills = dateGroupedRows.reduce((s, d) => s + d.totalBills, 0);
  const totalSales = round2(dateGroupedRows.reduce((s, d) => s + d.grossSales, 0));
  const totalPartsCost = round2(dateGroupedRows.reduce((s, d) => s + d.partsCostUsed, 0));
  const totalExpenses = round2(dateGroupedRows.reduce((s, d) => s + d.totalExpenses, 0));
  const totalProfit = round2(dateGroupedRows.reduce((s, d) => s + d.netProfit, 0));

  return {
    headers: ['Date', 'Bills', 'Sales', 'Used Parts Cost', 'Expenses', 'Net Profit'],
    rows: dateGroupedRows.map((d) => [
      formatISTDateLabel(d.date),
      String(d.totalBills),
      formatINR(d.grossSales),
      formatINR(d.partsCostUsed),
      formatINR(d.totalExpenses),
      formatINR(d.netProfit),
    ]),
    footerRow:
      dateGroupedRows.length > 0
        ? [
            'Grand Total',
            String(totalBills),
            formatINR(totalSales),
            formatINR(totalPartsCost),
            formatINR(totalExpenses),
            formatINR(totalProfit),
          ]
        : undefined,
    rightAlignCols: [1, 2, 3, 4, 5],
  };
}

/**
 * Builds the exact PDF table headers, body rows, and Grand Total footer row for Bill Register.
 */
export function buildBillRegisterPdfTable(sortedBills: Bill[]): PdfTableReportPayload {
  const totalSales = round2(sortedBills.reduce((s, b) => s + b.grandTotal, 0));
  const totalPaid = round2(sortedBills.reduce((s, b) => s + b.paidAmount, 0));
  const totalPending = round2(sortedBills.reduce((s, b) => s + b.pendingAmount, 0));

  return {
    headers: ['Date', 'Bill No', 'Customer', 'Vehicle', 'Total', 'Paid', 'Pending', 'Status'],
    rows: sortedBills.map((b) => [
      formatISTDateLabel(b.date),
      b.billNumber,
      b.customerName,
      b.vehicleNumber || '-',
      formatINR(b.grandTotal),
      formatINR(b.paidAmount),
      formatINR(b.pendingAmount),
      b.paymentStatus,
    ]),
    footerRow:
      sortedBills.length > 0
        ? [
            'Grand Total',
            `${sortedBills.length} bill${sortedBills.length === 1 ? '' : 's'}`,
            '',
            '',
            formatINR(totalSales),
            formatINR(totalPaid),
            formatINR(totalPending),
            '',
          ]
        : undefined,
    rightAlignCols: [4, 5, 6],
  };
}

/**
 * Builds the exact PDF table headers, body rows, and Grand Total footer row for Purchase Report.
 */
export function buildPurchaseReportPdfTable(
  sortedPurchases: Purchase[],
  purchaseItems: PurchaseItem[]
): PdfTableReportPayload {
  const totalPur = round2(sortedPurchases.reduce((s, p) => s + p.totalAmount, 0));
  const totalPaid = round2(sortedPurchases.reduce((s, p) => s + p.paidAmount, 0));
  const totalPending = round2(sortedPurchases.reduce((s, p) => s + p.pendingAmount, 0));

  return {
    headers: ['Date', 'Invoice', 'Supplier', 'Items & Qty', 'Total', 'Paid', 'Pending'],
    rows: sortedPurchases.map((p) => [
      formatISTDateLabel(p.date),
      p.invoiceNumber,
      p.supplierName,
      formatPurchaseItemsSummary(p.id, purchaseItems),
      formatINR(p.totalAmount),
      formatINR(p.paidAmount),
      formatINR(p.pendingAmount),
    ]),
    footerRow:
      sortedPurchases.length > 0
        ? [
            'Grand Total',
            `${sortedPurchases.length} bill${sortedPurchases.length === 1 ? '' : 's'}`,
            '',
            '',
            formatINR(totalPur),
            formatINR(totalPaid),
            formatINR(totalPending),
          ]
        : undefined,
    rightAlignCols: [4, 5, 6],
  };
}

/**
 * Builds the exact PDF table headers, body rows, and Grand Total footer row for Expense Report.
 */
export function buildExpenseReportPdfTable(sortedExpenses: Expense[]): PdfTableReportPayload {
  const totalExp = round2(sortedExpenses.reduce((s, e) => s + e.amount, 0));

  return {
    headers: ['Date', 'Category', 'Title', 'Mode', 'Amount'],
    rows: sortedExpenses.map((e) => [
      formatISTDateLabel(e.date),
      e.category.replace(/_/g, ' '),
      e.title,
      e.paymentMode.toUpperCase(),
      formatINR(e.amount),
    ]),
    footerRow:
      sortedExpenses.length > 0
        ? [
            'Grand Total',
            `${sortedExpenses.length} entr${sortedExpenses.length === 1 ? 'y' : 'ies'}`,
            '',
            '',
            formatINR(totalExp),
          ]
        : undefined,
    rightAlignCols: [4],
  };
}
