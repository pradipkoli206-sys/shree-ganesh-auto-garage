import * as XLSX from 'xlsx';
import type { Purchase, PurchaseItem } from '../types';
import { round2 } from './calculations';
import { formatPurchaseItemsSummary, getItemsForPurchase } from './purchaseHelpers';
import { getISTDateString } from './timezone';

export interface PurchaseHistoryRow {
  id: string;
  date: string;
  invoiceNumber: string;
  supplierName: string;
  partsSummary: string;
  totalQty: number;
  purchaseRate: number;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  paymentStatus: Purchase['paymentStatus'];
  items: PurchaseItem[];
}

export interface PurchaseHistoryTotals {
  purchaseCount: number;
  totalQty: number;
  totalAmount: number;
  totalPaid: number;
  totalPending: number;
}

export interface PurchaseGoogleSheetsPayload {
  type: 'purchase';
  sheetName: 'Purchases';
  id: string;
  date: string;
  invoiceNumber: string;
  supplierName: string;
  partName: string;
  qty: number;
  purchaseRate: number;
  sellingRate: number | '';
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  paymentStatus: Purchase['paymentStatus'];
  createdAt: string;
}

export const PURCHASE_EXCEL_HEADERS = [
  'Date',
  'Supplier Bill No',
  'Supplier / Wholesaler',
  'Part Name(s)',
  'Qty',
  'Purchase Rate (₹)',
  'Total Amount (₹)',
  'Amount Paid (₹)',
  'Pending Balance (₹)',
  'Status',
] as const;

/**
 * Build sorted Purchase History rows and grand totals from active purchases and items.
 */
export function buildPurchaseHistoryData(
  purchases: Purchase[],
  purchaseItems: PurchaseItem[]
): { rows: PurchaseHistoryRow[]; totals: PurchaseHistoryTotals } {
  const active = purchases
    .filter((p) => !p.deletedAt)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  let totalQtyAll = 0;
  let totalAmountAll = 0;
  let totalPaidAll = 0;
  let totalPendingAll = 0;

  const rows: PurchaseHistoryRow[] = active.map((purchase) => {
    const items = getItemsForPurchase(purchase.id, purchaseItems);
    const qty = round2(items.reduce((sum, item) => sum + item.qty, 0));
    const purchaseRate =
      items.length === 1
        ? round2(items[0].purchaseRate)
        : qty > 0
          ? round2(purchase.subtotal / qty)
          : 0;

    totalQtyAll = round2(totalQtyAll + qty);
    totalAmountAll = round2(totalAmountAll + purchase.totalAmount);
    totalPaidAll = round2(totalPaidAll + purchase.paidAmount);
    totalPendingAll = round2(totalPendingAll + purchase.pendingAmount);

    return {
      id: purchase.id,
      date: purchase.date,
      invoiceNumber: purchase.invoiceNumber,
      supplierName: purchase.supplierName,
      partsSummary: formatPurchaseItemsSummary(purchase.id, purchaseItems),
      totalQty: qty,
      purchaseRate,
      totalAmount: round2(purchase.totalAmount),
      paidAmount: round2(purchase.paidAmount),
      pendingAmount: round2(purchase.pendingAmount),
      paymentStatus: purchase.paymentStatus,
      items,
    };
  });

  return {
    rows,
    totals: {
      purchaseCount: rows.length,
      totalQty: totalQtyAll,
      totalAmount: totalAmountAll,
      totalPaid: totalPaidAll,
      totalPending: totalPendingAll,
    },
  };
}

/**
 * Build payload for background Google Apps Script sync (type: "purchase" -> "Purchases" tab).
 */
export function buildPurchaseGoogleSheetsPayload(params: {
  purchase: Purchase;
  partName: string;
  qty: number;
  purchaseRate: number;
  sellingRate?: number;
}): PurchaseGoogleSheetsPayload {
  return {
    type: 'purchase',
    sheetName: 'Purchases',
    id: params.purchase.id,
    date: params.purchase.date,
    invoiceNumber: params.purchase.invoiceNumber,
    supplierName: params.purchase.supplierName,
    partName: params.partName,
    qty: round2(params.qty),
    purchaseRate: round2(params.purchaseRate),
    sellingRate:
      typeof params.sellingRate === 'number' && Number.isFinite(params.sellingRate) && params.sellingRate > 0
        ? round2(params.sellingRate)
        : '',
    totalAmount: round2(params.purchase.totalAmount),
    paidAmount: round2(params.purchase.paidAmount),
    pendingAmount: round2(params.purchase.pendingAmount),
    paymentStatus: params.purchase.paymentStatus,
    createdAt: params.purchase.createdAt,
  };
}

/**
 * Fire-and-forget background POST to Google Apps Script Web App URL.
 * Uses text/plain to avoid CORS preflight failures on Apps Script endpoints.
 */
export async function sendPurchaseToGoogleSheetsInBackground(
  webhookUrl: string | undefined,
  payload: PurchaseGoogleSheetsPayload
): Promise<boolean> {
  const url = webhookUrl?.trim();
  if (!url || typeof fetch === 'undefined') return false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Build a formatted Microsoft Excel (.xlsx) workbook for Purchase History with column widths and totals row.
 */
export function buildPurchaseHistoryWorkbook(
  purchases: Purchase[],
  purchaseItems: PurchaseItem[]
): XLSX.WorkBook {
  const { rows, totals } = buildPurchaseHistoryData(purchases, purchaseItems);

  const sheetData: Array<Array<string | number>> = [
    [...PURCHASE_EXCEL_HEADERS],
    ...rows.map((r) => [
      r.date,
      r.invoiceNumber,
      r.supplierName,
      r.partsSummary,
      r.totalQty,
      r.purchaseRate,
      r.totalAmount,
      r.paidAmount,
      r.pendingAmount,
      r.paymentStatus,
    ]),
    [
      'TOTAL',
      `${totals.purchaseCount} Purchase${totals.purchaseCount === 1 ? '' : 's'}`,
      '',
      '',
      totals.totalQty,
      '',
      totals.totalAmount,
      totals.totalPaid,
      totals.totalPending,
      '',
    ],
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 13 }, // Date
    { wch: 18 }, // Supplier Bill No
    { wch: 26 }, // Supplier / Wholesaler
    { wch: 32 }, // Part Name(s)
    { wch: 10 }, // Qty
    { wch: 16 }, // Purchase Rate
    { wch: 17 }, // Total Amount
    { wch: 16 }, // Amount Paid
    { wch: 18 }, // Pending Balance
    { wch: 12 }, // Status
  ];

  // Apply clean numeric formatting to currency columns (F, G, H, I -> cols 5..8)
  const lastRowIndex = sheetData.length - 1;
  for (let r = 1; r <= lastRowIndex; r++) {
    for (const c of [5, 6, 7, 8]) {
      const cellRef = XLSX.utils.encode_cell({ r, c });
      const cell = ws[cellRef];
      if (cell && typeof cell.v === 'number') {
        cell.z = '#,##0.00';
      }
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Purchase History');
  return wb;
}

/**
 * Trigger browser download of the Purchase History Excel (.xlsx) file.
 */
export function exportPurchaseHistoryExcel(
  purchases: Purchase[],
  purchaseItems: PurchaseItem[],
  garageName?: string
): string {
  const wb = buildPurchaseHistoryWorkbook(purchases, purchaseItems);
  const safePrefix = (garageName || 'Garage')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Garage';
  const filename = `${safePrefix}_Purchase_History_${getISTDateString()}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}
