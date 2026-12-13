import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bill, BillItem, DailyMetrics, Expense, Purchase, PurchaseItem } from '../types';
import {
  buildBillRegisterPdfTable,
  buildDateRangeOrProfitPdfTable,
  buildExpenseReportPdfTable,
  buildProductSalesDateWise,
  buildProductSalesPdfTable,
  buildPurchaseReportPdfTable,
  sortBillsDateWise,
  sortExpensesDateWise,
  sortPurchasesDateWise,
} from './reportHelpers';

function makeBill(overrides: Partial<Bill>): Bill {
  return {
    id: 'b-1',
    billNumber: 'SGAG-2026-0001',
    transactionId: 'tx-1',
    date: '2026-12-03',
    dateTime: '2026-12-03T10:00:00+05:30',
    mode: 'repair',
    isGst: false,
    isEstimate: false,
    customerId: 'c-1',
    customerName: 'Ramesh',
    customerMobile: '9876543210',
    vehicleNumber: 'MH12AB1234',
    vehicleModel: 'Bajaj RE',
    subtotal: 360,
    itemDiscountTotal: 0,
    billDiscount: 0,
    taxableAmount: 360,
    cgstTotal: 0,
    sgstTotal: 0,
    gstTotal: 0,
    grandTotal: 360,
    partsIncome: 360,
    labourIncome: 0,
    outsideWorkIncome: 0,
    partsCostTotal: 240,
    outsideWorkCostPaid: 0,
    paymentBreakup: { cash: 360, upi: 0, upiVerified: false, card: 0, credit: 0 },
    paidAmount: 360,
    pendingAmount: 0,
    paymentStatus: 'Paid',
    status: 'active',
    createdBy: 'owner',
    deletedAt: null,
    createdAt: '2026-12-03T10:00:00+05:30',
    updatedAt: '2026-12-03T10:00:00+05:30',
    ...overrides,
  };
}

function makeItem(overrides: Partial<BillItem>): BillItem {
  return {
    id: 'it-1',
    billId: 'b-1',
    type: 'part',
    productId: 'p-1',
    name: 'Brake Shoe Set',
    unit: 'Piece',
    qty: 2,
    rate: 180,
    purchaseRate: 120,
    discount: 0,
    gstRate: 0,
    cgst: 0,
    sgst: 0,
    lineTotal: 360,
    ...overrides,
  };
}

test('buildProductSalesDateWise keeps sales from different dates separate, sorted date-wise with exact Bill No and totals', () => {
  const bills: Bill[] = [
    makeBill({ id: 'b-3', billNumber: 'SGAG-2026-0003', date: '2026-12-05' }),
    makeBill({ id: 'b-1', billNumber: 'SGAG-2026-0001', date: '2026-12-03' }),
    makeBill({ id: 'b-2', billNumber: 'SGAG-2026-0002', date: '2026-12-04' }),
    makeBill({ id: 'b-trash', billNumber: 'SGAG-2026-0004', date: '2026-12-04', deletedAt: '2026-12-04T12:00:00Z' }),
    makeBill({ id: 'b-est', billNumber: 'EST-001', date: '2026-12-04', isEstimate: true }),
  ];

  const items: BillItem[] = [
    makeItem({ id: 'i-3', billId: 'b-3', name: 'Brake Shoe Set', qty: 3, rate: 180, purchaseRate: 120, lineTotal: 540 }),
    makeItem({ id: 'i-1', billId: 'b-1', name: 'Brake Shoe Set', qty: 2, rate: 180, purchaseRate: 120, lineTotal: 360 }),
    makeItem({ id: 'i-2a', billId: 'b-2', name: 'Brake Shoe Set', qty: 1, rate: 180, purchaseRate: 120, lineTotal: 180 }),
    makeItem({ id: 'i-2b', billId: 'b-2', productId: 'p-2', name: 'Clutch Cable', qty: 2, rate: 90, purchaseRate: 50, lineTotal: 180 }),
    makeItem({ id: 'i-lab', billId: 'b-2', type: 'labour', productId: undefined, name: 'Engine Tuning', qty: 1, rate: 250, purchaseRate: 0, lineTotal: 250 }),
    makeItem({ id: 'i-trash', billId: 'b-trash', name: 'Brake Shoe Set', qty: 5, rate: 180, purchaseRate: 120, lineTotal: 900 }),
    makeItem({ id: 'i-est', billId: 'b-est', name: 'Brake Shoe Set', qty: 4, rate: 180, purchaseRate: 120, lineTotal: 720 }),
  ];

  const result = buildProductSalesDateWise(bills, items);

  // Must NOT merge Brake Shoe Set across 03 Dec, 04 Dec, 05 Dec (4 part rows total, labour/trashed/estimate excluded)
  assert.equal(result.rows.length, 4);

  assert.deepEqual(
    result.rows.map((r) => ({
      dateLabel: r.dateLabel,
      name: r.name,
      billNumber: r.billNumber,
      qty: r.qty,
      sales: r.sales,
      cost: r.cost,
      margin: r.margin,
    })),
    [
      { dateLabel: '03 Dec 2026', name: 'Brake Shoe Set', billNumber: 'SGAG-2026-0001', qty: 2, sales: 360, cost: 240, margin: 120 },
      { dateLabel: '04 Dec 2026', name: 'Brake Shoe Set', billNumber: 'SGAG-2026-0002', qty: 1, sales: 180, cost: 120, margin: 60 },
      { dateLabel: '04 Dec 2026', name: 'Clutch Cable', billNumber: 'SGAG-2026-0002', qty: 2, sales: 180, cost: 100, margin: 80 },
      { dateLabel: '05 Dec 2026', name: 'Brake Shoe Set', billNumber: 'SGAG-2026-0003', qty: 3, sales: 540, cost: 360, margin: 180 },
    ]
  );

  assert.deepEqual(result.totals, {
    totalQty: 8,
    totalSales: 1260,
    totalCost: 820,
    totalMargin: 440,
  });

  // PDF table payload check
  const pdfTable = buildProductSalesPdfTable(result);
  assert.deepEqual(pdfTable.headers, ['Date', 'Product', 'Bill No.', 'Qty Sold', 'Sales', 'Used Cost', 'Margin']);
  assert.equal(pdfTable.rows.length, 4);
  assert.equal(pdfTable.rows[0][0], '03 Dec 2026');
  assert.equal(pdfTable.rows[0][2], 'SGAG-2026-0001');
  assert.equal(pdfTable.rows[3][0], '05 Dec 2026');
  assert.deepEqual(pdfTable.footerRow, ['Grand Total', '4 items', '', '8', '₹1,260', '₹820', '₹440']);
});

test('Date Range, Profit Report, Bill Register, Purchase Report, and Expense Report all include Date column sorted date-wise with Grand Total footer', () => {
  const dailyRows: DailyMetrics[] = [
    {
      date: '2026-12-03',
      totalBills: 1,
      grossSales: 360,
      totalDiscounts: 0,
      partsIncome: 360,
      labourIncome: 0,
      outsideWorkIncome: 0,
      partsCostUsed: 240,
      outsideWorkCostPaid: 0,
      otherExpenses: 50,
      totalExpenses: 50,
      netProfit: 70,
      cashReceived: 360,
      upiReceived: 0,
      cardReceived: 0,
      newCredit: 0,
      oldCreditCollected: 0,
      cashExpenses: 50,
      pendingJobCardsCount: 0,
      lowStockCount: 0,
      totalPendingCustomerPayments: 0,
    },
    {
      date: '2026-12-05',
      totalBills: 2,
      grossSales: 900,
      totalDiscounts: 0,
      partsIncome: 900,
      labourIncome: 0,
      outsideWorkIncome: 0,
      partsCostUsed: 580,
      outsideWorkCostPaid: 0,
      otherExpenses: 100,
      totalExpenses: 100,
      netProfit: 220,
      cashReceived: 900,
      upiReceived: 0,
      cardReceived: 0,
      newCredit: 0,
      oldCreditCollected: 0,
      cashExpenses: 100,
      pendingJobCardsCount: 0,
      lowStockCount: 0,
      totalPendingCustomerPayments: 0,
    },
  ];

  const drPdf = buildDateRangeOrProfitPdfTable(dailyRows);
  assert.equal(drPdf.headers[0], 'Date');
  assert.equal(drPdf.rows[0][0], '03 Dec 2026');
  assert.equal(drPdf.rows[1][0], '05 Dec 2026');
  assert.deepEqual(drPdf.footerRow, ['Grand Total', '3', '₹1,260', '₹820', '₹150', '₹290']);

  const bills = sortBillsDateWise([
    makeBill({ id: 'b2', billNumber: 'SGAG-2026-0002', date: '2026-12-05', grandTotal: 540, paidAmount: 400, pendingAmount: 140 }),
    makeBill({ id: 'b1', billNumber: 'SGAG-2026-0001', date: '2026-12-03', grandTotal: 360, paidAmount: 360, pendingAmount: 0 }),
  ]);
  const brPdf = buildBillRegisterPdfTable(bills);
  assert.equal(brPdf.headers[0], 'Date');
  assert.equal(brPdf.rows[0][0], '03 Dec 2026');
  assert.equal(brPdf.rows[1][0], '05 Dec 2026');
  assert.equal(brPdf.footerRow?.[0], 'Grand Total');
  assert.equal(brPdf.footerRow?.[4], '₹900');

  const purchases: Purchase[] = sortPurchasesDateWise([
    {
      id: 'pur-2',
      invoiceNumber: 'INV-02',
      date: '2026-12-05',
      dateTime: '2026-12-05T11:00:00+05:30',
      supplierId: 's-1',
      supplierName: 'Patel Auto',
      subtotal: 600,
      discount: 0,
      otherCharges: 0,
      totalAmount: 600,
      paidAmount: 600,
      pendingAmount: 0,
      paymentMode: 'cash',
      paymentStatus: 'Paid',
      deletedAt: null,
      createdAt: '2026-12-05T11:00:00+05:30',
      updatedAt: '2026-12-05T11:00:00+05:30',
    },
    {
      id: 'pur-1',
      invoiceNumber: 'INV-01',
      date: '2026-12-03',
      dateTime: '2026-12-03T09:00:00+05:30',
      supplierId: 's-1',
      supplierName: 'Patel Auto',
      subtotal: 400,
      discount: 0,
      otherCharges: 0,
      totalAmount: 400,
      paidAmount: 200,
      pendingAmount: 200,
      paymentMode: 'cash',
      paymentStatus: 'Partial',
      deletedAt: null,
      createdAt: '2026-12-03T09:00:00+05:30',
      updatedAt: '2026-12-03T09:00:00+05:30',
    },
  ]);
  const purchaseItems: PurchaseItem[] = [
    { id: 'pi-1', purchaseId: 'pur-1', productId: 'p-1', productName: 'Brake Shoe Set', qty: 4, purchaseRate: 100, lineTotal: 400 },
    { id: 'pi-2', purchaseId: 'pur-2', productId: 'p-2', productName: 'Clutch Cable', qty: 10, purchaseRate: 60, lineTotal: 600 },
  ];
  const purPdf = buildPurchaseReportPdfTable(purchases, purchaseItems);
  assert.equal(purPdf.headers[0], 'Date');
  assert.equal(purPdf.rows[0][0], '03 Dec 2026');
  assert.equal(purPdf.rows[0][3], 'Brake Shoe Set × 4');
  assert.equal(purPdf.rows[1][0], '05 Dec 2026');
  assert.equal(purPdf.footerRow?.[4], '₹1,000');

  const expenses: Expense[] = sortExpensesDateWise([
    {
      id: 'e-2',
      date: '2026-12-04',
      dateTime: '2026-12-04T15:00:00+05:30',
      category: 'garage_daily',
      title: 'Tea & Snacks',
      amount: 120,
      paymentMode: 'cash',
      createdBy: 'owner',
      deletedAt: null,
      createdAt: '2026-12-04T15:00:00+05:30',
    },
    {
      id: 'e-1',
      date: '2026-12-03',
      dateTime: '2026-12-03T14:00:00+05:30',
      category: 'miscellaneous',
      title: 'Shop Electricity',
      amount: 350,
      paymentMode: 'upi',
      createdBy: 'owner',
      deletedAt: null,
      createdAt: '2026-12-03T14:00:00+05:30',
    },
  ]);
  const expPdf = buildExpenseReportPdfTable(expenses);
  assert.equal(expPdf.headers[0], 'Date');
  assert.equal(expPdf.rows[0][0], '03 Dec 2026');
  assert.equal(expPdf.rows[1][0], '04 Dec 2026');
  assert.equal(expPdf.footerRow?.[4], '₹470');
});
