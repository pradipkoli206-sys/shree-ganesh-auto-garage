import React, { useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet, Eye, Image as ImageIcon } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  calculateCustomerBalance,
  calculateSupplierBalance,
  computeDailyMetrics,
  round2,
} from '../utils/calculations';
import { formatINR, formatISTDateLabel } from '../utils/timezone';
import { exportTableReportPDF } from '../utils/pdfExport';
import { shareBillPngWithFeedback } from '../utils/billImageExport';
import { downloadCaItrCsv } from '../utils/csvExport';
import { formatPurchaseItemsSummary } from '../utils/purchaseHelpers';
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
} from '../utils/reportHelpers';

type ReportType =
  | 'daily_summary'
  | 'date_range'
  | 'bill_register'
  | 'product_sales'
  | 'stock_report'
  | 'purchase_report'
  | 'customer_ledger'
  | 'supplier_ledger'
  | 'job_card_report'
  | 'expense_report'
  | 'profit_report';

const REPORT_TABS: Array<{ id: ReportType; label: string }> = [
  { id: 'daily_summary', label: 'Daily Summary' },
  { id: 'date_range', label: 'Date Range' },
  { id: 'bill_register', label: 'Bill Register' },
  { id: 'product_sales', label: 'Product Sales' },
  { id: 'stock_report', label: 'Stock Report' },
  { id: 'purchase_report', label: 'Purchase Report' },
  { id: 'customer_ledger', label: 'Customer Ledger' },
  { id: 'supplier_ledger', label: 'Supplier Ledger' },
  { id: 'job_card_report', label: 'Job Card Report' },
  { id: 'expense_report', label: 'Expense Report' },
  { id: 'profit_report', label: 'Profit Report' },
];

export const ReportsView: React.FC = () => {
  const { data, todayIST, setBillToPreview, notify } = useApp();
  const [reportType, setReportType] = useState<ReportType>('daily_summary');
  const [fromDate, setFromDate] = useState<string>(todayIST);
  const [toDate, setToDate] = useState<string>(todayIST);

  const inRange = (d: string) => d >= fromDate && d <= toDate;

  const activeBillsInRange = useMemo(
    () =>
      sortBillsDateWise(
        data.bills.filter(
          (b) => !b.deletedAt && !b.isEstimate && b.status === 'active' && inRange(b.date)
        )
      ),
    [data.bills, fromDate, toDate]
  );

  const dailySummaryMetrics = useMemo(
    () =>
      computeDailyMetrics({
        targetDate: fromDate,
        bills: data.bills,
        payments: data.payments,
        expenses: data.expenses,
        jobCards: data.jobCards,
        products: data.products,
        customerLedger: data.customerLedger,
      }),
    [data.bills, data.customerLedger, data.expenses, data.jobCards, data.payments, data.products, fromDate]
  );

  const trashedBillIds = useMemo(
    () => new Set(data.bills.filter((b) => b.deletedAt || b.status === 'cancelled').map((b) => b.id)),
    [data.bills]
  );

  // Date-wise grouped rows for Date Range & Profit Reports
  const dateGroupedRows = useMemo(() => {
    const dates = new Set<string>();
    data.bills.filter((b) => !b.deletedAt && !b.isEstimate && b.status === 'active' && inRange(b.date)).forEach((b) => dates.add(b.date));
    data.expenses.filter((e) => !e.deletedAt && inRange(e.date)).forEach((e) => dates.add(e.date));
    data.payments
      .filter((p) => inRange(p.date) && (!p.billId || !trashedBillIds.has(p.billId)))
      .forEach((p) => dates.add(p.date));
    return Array.from(dates)
      .sort()
      .map((date) =>
        computeDailyMetrics({
          targetDate: date,
          bills: data.bills,
          payments: data.payments,
          expenses: data.expenses,
          jobCards: data.jobCards,
          products: data.products,
          customerLedger: data.customerLedger,
        })
      );
  }, [data.bills, data.customerLedger, data.expenses, data.jobCards, data.payments, data.products, fromDate, toDate, trashedBillIds]);

  // Date-wise Product Sales (never merges different dates into a single combined row)
  const productSalesReport = useMemo(
    () => buildProductSalesDateWise(activeBillsInRange, data.billItems),
    [activeBillsInRange, data.billItems]
  );

  const activeProducts = useMemo(() => data.products.filter((p) => !p.deletedAt), [data.products]);
  const purchasesInRange = useMemo(
    () => sortPurchasesDateWise(data.purchases.filter((p) => !p.deletedAt && inRange(p.date))),
    [data.purchases, fromDate, toDate]
  );
  const expensesInRange = useMemo(
    () => sortExpensesDateWise(data.expenses.filter((e) => !e.deletedAt && inRange(e.date))),
    [data.expenses, fromDate, toDate]
  );
  const jobCardsInRange = useMemo(
    () =>
      [...data.jobCards.filter((j) => !j.deletedAt && inRange(j.date))].sort((a, b) =>
        a.date.localeCompare(b.date)
      ),
    [data.jobCards, fromDate, toDate]
  );

  const dateGroupedTotals = useMemo(
    () => ({
      totalBills: dateGroupedRows.reduce((s, d) => s + d.totalBills, 0),
      grossSales: round2(dateGroupedRows.reduce((s, d) => s + d.grossSales, 0)),
      partsCostUsed: round2(dateGroupedRows.reduce((s, d) => s + d.partsCostUsed, 0)),
      totalExpenses: round2(dateGroupedRows.reduce((s, d) => s + d.totalExpenses, 0)),
      netProfit: round2(dateGroupedRows.reduce((s, d) => s + d.netProfit, 0)),
    }),
    [dateGroupedRows]
  );

  const billRegisterTotals = useMemo(
    () => ({
      total: round2(activeBillsInRange.reduce((s, b) => s + b.grandTotal, 0)),
      paid: round2(activeBillsInRange.reduce((s, b) => s + b.paidAmount, 0)),
      pending: round2(activeBillsInRange.reduce((s, b) => s + b.pendingAmount, 0)),
    }),
    [activeBillsInRange]
  );

  const purchaseTotals = useMemo(
    () => ({
      total: round2(purchasesInRange.reduce((s, p) => s + p.totalAmount, 0)),
      paid: round2(purchasesInRange.reduce((s, p) => s + p.paidAmount, 0)),
      pending: round2(purchasesInRange.reduce((s, p) => s + p.pendingAmount, 0)),
    }),
    [purchasesInRange]
  );

  const expenseTotal = useMemo(
    () => round2(expensesInRange.reduce((s, e) => s + e.amount, 0)),
    [expensesInRange]
  );

  const handleExportPDF = () => {
    const rangeLabel = reportType === 'daily_summary' ? formatISTDateLabel(fromDate) : `${formatISTDateLabel(fromDate)} to ${formatISTDateLabel(toDate)}`;
    if (reportType === 'daily_summary') {
      exportTableReportPDF(
        'Daily Summary Report',
        rangeLabel,
        ['Metric', 'Amount'],
        [
          ['Total Bills', String(dailySummaryMetrics.totalBills)],
          ['Gross Sales', formatINR(dailySummaryMetrics.grossSales)],
          ['Used Parts Cost (COGS)', formatINR(dailySummaryMetrics.partsCostUsed)],
          ['Labour Income', formatINR(dailySummaryMetrics.labourIncome)],
          ['Outside Work Income', formatINR(dailySummaryMetrics.outsideWorkIncome)],
          ['Total Expenses', formatINR(dailySummaryMetrics.totalExpenses)],
          ['Net Profit', formatINR(dailySummaryMetrics.netProfit)],
          ['Cash Received', formatINR(dailySummaryMetrics.cashReceived)],
          ['UPI Received', formatINR(dailySummaryMetrics.upiReceived)],
          ['Card Received', formatINR(dailySummaryMetrics.cardReceived)],
          ['New Credit', formatINR(dailySummaryMetrics.newCredit)],
          ['Old Credit Collected', formatINR(dailySummaryMetrics.oldCreditCollected)],
        ],
        `Daily_Summary_${fromDate}.pdf`,
        data.settings,
        [
          { label: 'Gross Sales', value: formatINR(dailySummaryMetrics.grossSales), tone: 'slate' },
          { label: 'Total Expenses', value: formatINR(dailySummaryMetrics.totalExpenses), tone: 'amber' },
          { label: 'Net Profit', value: formatINR(dailySummaryMetrics.netProfit), tone: dailySummaryMetrics.netProfit >= 0 ? 'emerald' : 'red' },
        ]
      );
    } else if (reportType === 'bill_register') {
      const pdfTable = buildBillRegisterPdfTable(activeBillsInRange);
      exportTableReportPDF(
        'Bill Register',
        rangeLabel,
        pdfTable.headers,
        pdfTable.rows,
        `Bill_Register_${fromDate}_${toDate}.pdf`,
        data.settings,
        [
          { label: 'Total Billed', value: formatINR(billRegisterTotals.total), tone: 'slate' },
          { label: 'Total Paid', value: formatINR(billRegisterTotals.paid), tone: 'emerald' },
          { label: 'Pending Dues', value: formatINR(billRegisterTotals.pending), tone: billRegisterTotals.pending > 0 ? 'red' : 'slate' },
        ],
        { footerRow: pdfTable.footerRow, rightAlignCols: pdfTable.rightAlignCols }
      );
    } else if (reportType === 'product_sales') {
      const pdfTable = buildProductSalesPdfTable(productSalesReport);
      exportTableReportPDF(
        'Product Sales Report',
        rangeLabel,
        pdfTable.headers,
        pdfTable.rows,
        `Product_Sales_${fromDate}_${toDate}.pdf`,
        data.settings,
        [
          { label: 'Part Sales', value: formatINR(productSalesReport.totals.totalSales), tone: 'slate' },
          { label: 'Parts Cost', value: formatINR(productSalesReport.totals.totalCost), tone: 'amber' },
          { label: 'Gross Margin', value: formatINR(productSalesReport.totals.totalMargin), tone: 'emerald' },
        ],
        { footerRow: pdfTable.footerRow, rightAlignCols: pdfTable.rightAlignCols }
      );
    } else if (reportType === 'stock_report') {
      const totalVal = round2(activeProducts.reduce((s, p) => s + p.stock * p.purchasePrice, 0));
      const lowCount = activeProducts.filter((p) => p.stock <= p.minStock).length;
      exportTableReportPDF(
        'Stock Valuation Report',
        `As of ${formatISTDateLabel(todayIST)}`,
        ['Product', 'Code', 'Stock', 'Min', 'Purchase Rate', 'Stock Value'],
        activeProducts.map((p) => [
          p.name,
          p.internalCode || p.barcode,
          `${p.stock} ${p.unit}`,
          String(p.minStock),
          formatINR(p.purchasePrice),
          formatINR(round2(p.stock * p.purchasePrice)),
        ]),
        `Stock_Report_${todayIST}.pdf`,
        data.settings,
        [
          { label: 'Total Products', value: String(activeProducts.length), tone: 'slate' },
          { label: 'Low Stock Items', value: String(lowCount), tone: lowCount > 0 ? 'amber' : 'emerald' },
          { label: 'Stock Valuation', value: formatINR(totalVal), tone: 'slate' },
        ]
      );
    } else if (reportType === 'purchase_report') {
      const pdfTable = buildPurchaseReportPdfTable(purchasesInRange, data.purchaseItems);
      exportTableReportPDF(
        'Purchase Report',
        rangeLabel,
        pdfTable.headers,
        pdfTable.rows,
        `Purchase_Report_${fromDate}_${toDate}.pdf`,
        data.settings,
        [
          { label: 'Total Purchases', value: formatINR(purchaseTotals.total), tone: 'slate' },
          { label: 'Total Paid', value: formatINR(purchaseTotals.paid), tone: 'emerald' },
          { label: 'Pending Payable', value: formatINR(purchaseTotals.pending), tone: purchaseTotals.pending > 0 ? 'red' : 'slate' },
        ],
        { footerRow: pdfTable.footerRow, rightAlignCols: pdfTable.rightAlignCols }
      );
    } else if (reportType === 'customer_ledger') {
      let totalDueAll = 0;
      let totalRecAll = 0;
      let totalPendAll = 0;
      const rows = data.customers
        .filter((c) => !c.deletedAt)
        .map((c) => {
          const bal = calculateCustomerBalance(
            data.customerLedger.filter((l) => l.customerId === c.id && (!l.billId || !trashedBillIds.has(l.billId)))
          );
          totalDueAll = round2(totalDueAll + bal.totalDue);
          totalRecAll = round2(totalRecAll + bal.totalReceived);
          totalPendAll = round2(totalPendAll + bal.remainingBalance);
          return [
            c.name,
            c.mobile,
            formatINR(bal.totalDue),
            formatINR(bal.totalReceived),
            formatINR(bal.remainingBalance),
          ];
        });
      exportTableReportPDF(
        'Customer Ledger Summary',
        'All active customers',
        ['Customer', 'Mobile', 'Total Due', 'Received', 'Pending'],
        rows,
        `Customer_Ledger_${todayIST}.pdf`,
        data.settings,
        [
          { label: 'Total Due', value: formatINR(totalDueAll), tone: 'slate' },
          { label: 'Total Received', value: formatINR(totalRecAll), tone: 'emerald' },
          { label: 'Pending Dues', value: formatINR(totalPendAll), tone: totalPendAll > 0 ? 'red' : 'slate' },
        ]
      );
    } else if (reportType === 'supplier_ledger') {
      let totalPurAll = 0;
      let totalPaidAll = 0;
      let totalPendAll = 0;
      const rows = data.suppliers
        .filter((s) => !s.deletedAt)
        .map((s) => {
          const bal = calculateSupplierBalance(data.supplierLedger.filter((l) => l.supplierId === s.id));
          totalPurAll = round2(totalPurAll + bal.totalPurchases);
          totalPaidAll = round2(totalPaidAll + bal.totalPaid);
          totalPendAll = round2(totalPendAll + bal.pendingBalance);
          return [
            s.name,
            s.mobile,
            formatINR(bal.totalPurchases),
            formatINR(bal.totalPaid),
            formatINR(bal.pendingBalance),
          ];
        });
      exportTableReportPDF(
        'Supplier Ledger Summary',
        'All active suppliers',
        ['Supplier', 'Mobile', 'Purchases', 'Paid', 'Pending'],
        rows,
        `Supplier_Ledger_${todayIST}.pdf`,
        data.settings,
        [
          { label: 'Total Purchases', value: formatINR(totalPurAll), tone: 'slate' },
          { label: 'Total Paid', value: formatINR(totalPaidAll), tone: 'emerald' },
          { label: 'Pending Payable', value: formatINR(totalPendAll), tone: totalPendAll > 0 ? 'red' : 'slate' },
        ]
      );
    } else if (reportType === 'job_card_report') {
      exportTableReportPDF(
        'Job Card Report',
        rangeLabel,
        ['Date', 'Job Card', 'Customer', 'Vehicle', 'Mechanic', 'Approval', 'Status'],
        jobCardsInRange.map((j) => [
          formatISTDateLabel(j.date),
          j.jobCardNumber,
          j.customerName,
          j.vehicleNumber,
          j.assignedMechanic,
          j.approvalStatus,
          j.workStatus,
        ]),
        `Job_Card_Report_${fromDate}_${toDate}.pdf`,
        data.settings,
        [{ label: 'Total Job Cards', value: String(jobCardsInRange.length), tone: 'slate' }]
      );
    } else if (reportType === 'expense_report') {
      const pdfTable = buildExpenseReportPdfTable(expensesInRange);
      exportTableReportPDF(
        'Expense Report',
        rangeLabel,
        pdfTable.headers,
        pdfTable.rows,
        `Expense_Report_${fromDate}_${toDate}.pdf`,
        data.settings,
        [
          { label: 'Expense Entries', value: String(expensesInRange.length), tone: 'slate' },
          { label: 'Total Expenses', value: formatINR(expenseTotal), tone: 'red' },
        ],
        { footerRow: pdfTable.footerRow, rightAlignCols: pdfTable.rightAlignCols }
      );
    } else {
      const pdfTable = buildDateRangeOrProfitPdfTable(dateGroupedRows);
      exportTableReportPDF(
        reportType === 'profit_report' ? 'Profit Report' : 'Date Range Report',
        rangeLabel,
        pdfTable.headers,
        pdfTable.rows,
        `${reportType}_${fromDate}_${toDate}.pdf`,
        data.settings,
        [
          { label: 'Total Sales', value: formatINR(dateGroupedTotals.grossSales), tone: 'slate' },
          { label: 'Total Expenses', value: formatINR(dateGroupedTotals.totalExpenses), tone: 'amber' },
          { label: 'Net Profit', value: formatINR(dateGroupedTotals.netProfit), tone: dateGroupedTotals.netProfit >= 0 ? 'emerald' : 'red' },
        ],
        { footerRow: pdfTable.footerRow, rightAlignCols: pdfTable.rightAlignCols }
      );
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Report Type Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {REPORT_TABS.map((rt) => (
            <button
              key={rt.id}
              type="button"
              onClick={() => setReportType(rt.id)}
              className={`h-9 px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                reportType === rt.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {rt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <div>
              <label htmlFor="rep-from" className="block text-[11px] text-slate-500">
                {reportType === 'daily_summary' ? 'Date' : 'From Date'}
              </label>
              <input
                id="rep-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-9 min-w-[160px] px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
              />
            </div>
            {reportType !== 'daily_summary' && reportType !== 'stock_report' && (
              <div>
                <label htmlFor="rep-to" className="block text-[11px] text-slate-500">
                  To Date
                </label>
                <input
                  id="rep-to"
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-9 min-w-[160px] px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(reportType === 'date_range' || reportType === 'bill_register') && (
              <button
                type="button"
                data-testid="export-ca-itr-csv-btn"
                onClick={() => {
                  const fileName = downloadCaItrCsv({
                    garageName: data.settings.garageName,
                    fromDate,
                    toDate,
                    bills: data.bills,
                    purchases: data.purchases,
                    expenses: data.expenses,
                  });
                  notify('success', `Exported ${fileName} for CA / ITR.`);
                }}
                className="h-9 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" /> Export Excel / CSV (CA / ITR)
              </button>
            )}

            <button
              type="button"
              onClick={handleExportPDF}
              className="h-9 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-4 h-4" /> Export Report PDF
            </button>
          </div>
        </div>
      </div>

      {/* Report Output Body */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0">
        {reportType === 'daily_summary' && (
          <div className="p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {[
              ['Total Bills', String(dailySummaryMetrics.totalBills)],
              ['Gross Sales', formatINR(dailySummaryMetrics.grossSales)],
              ['Discounts', formatINR(dailySummaryMetrics.totalDiscounts)],
              ['Used Parts Cost', formatINR(dailySummaryMetrics.partsCostUsed)],
              ['Labour Income', formatINR(dailySummaryMetrics.labourIncome)],
              ['Outside Work', formatINR(dailySummaryMetrics.outsideWorkIncome)],
              ['Total Expenses', formatINR(dailySummaryMetrics.totalExpenses)],
              ['Net Profit', formatINR(dailySummaryMetrics.netProfit)],
              ['Cash Received', formatINR(dailySummaryMetrics.cashReceived)],
              ['UPI Received', formatINR(dailySummaryMetrics.upiReceived)],
              ['Card Received', formatINR(dailySummaryMetrics.cardReceived)],
              ['New Credit', formatINR(dailySummaryMetrics.newCredit)],
              ['Old Credit Collected', formatINR(dailySummaryMetrics.oldCreditCollected)],
            ].map(([label, val]) => (
              <div key={label} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="mt-1 text-lg font-mono font-bold text-slate-900 tabular-nums">{val}</div>
              </div>
            ))}
          </div>
        )}

        {(reportType === 'date_range' || reportType === 'profit_report') && (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left" data-testid="report-table">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Date</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Bills</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Sales</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Parts Cost</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Expenses</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Net Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dateGroupedRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-xs text-slate-500">No transactions in selected date range.</td>
                  </tr>
                ) : (
                  dateGroupedRows.map((d) => (
                    <tr key={d.date}>
                      <td className="px-2.5 sm:px-4 py-2.5 font-medium whitespace-nowrap">{formatISTDateLabel(d.date)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{d.totalBills}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(d.grossSales)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(d.partsCostUsed)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(d.totalExpenses)}</td>
                      <td className={`px-2.5 sm:px-4 py-2.5 text-right font-mono font-bold whitespace-nowrap ${d.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                        {formatINR(d.netProfit)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {dateGroupedRows.length > 0 && (
                <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-bold text-slate-900">
                  <tr>
                    <td className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Grand Total</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{dateGroupedTotals.totalBills}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(dateGroupedTotals.grossSales)}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(dateGroupedTotals.partsCostUsed)}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(dateGroupedTotals.totalExpenses)}</td>
                    <td className={`px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap ${dateGroupedTotals.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                      {formatINR(dateGroupedTotals.netProfit)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {reportType === 'bill_register' && (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left" data-testid="report-table">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Date</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Bill No</th>
                  <th className="px-2.5 sm:px-4 py-2.5 min-w-[125px]">Customer / Vehicle</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Total</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Paid</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Pending</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeBillsInRange.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-xs text-slate-500">No bills in selected date range.</td>
                  </tr>
                ) : (
                  activeBillsInRange.map((b) => (
                    <tr key={b.id}>
                      <td className="px-2.5 sm:px-4 py-2.5 text-xs whitespace-nowrap">{formatISTDateLabel(b.date)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 font-mono font-semibold whitespace-nowrap">{b.billNumber}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 min-w-[125px]">{b.customerName} {b.vehicleNumber ? `· ${b.vehicleNumber}` : ''}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono font-semibold whitespace-nowrap">{formatINR(b.grandTotal)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(b.paidAmount)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono text-red-700 whitespace-nowrap">{formatINR(b.pendingAmount)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void shareBillPngWithFeedback(
                                b,
                                data.billItems.filter((i) => i.billId === b.id),
                                data.settings,
                                notify
                              )
                            }
                            aria-label={`Share Image (PNG) for ${b.billNumber}`}
                            title="Share Image (PNG)"
                            className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ImageIcon className="w-3 h-3" /> Share PNG
                          </button>
                          <button
                            type="button"
                            onClick={() => setBillToPreview({ bill: b, items: data.billItems.filter((i) => i.billId === b.id) })}
                            className="px-2 py-1 rounded border border-slate-200 text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" /> View
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {activeBillsInRange.length > 0 && (
                <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-bold text-slate-900">
                  <tr>
                    <td className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Grand Total</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-xs font-medium text-slate-600 whitespace-nowrap">
                      {activeBillsInRange.length} bill{activeBillsInRange.length === 1 ? '' : 's'}
                    </td>
                    <td className="px-2.5 sm:px-4 py-2.5" />
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(billRegisterTotals.total)}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(billRegisterTotals.paid)}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono text-red-700 whitespace-nowrap">{formatINR(billRegisterTotals.pending)}</td>
                    <td className="px-2.5 sm:px-4 py-2.5" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {reportType === 'product_sales' && (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left" data-testid="report-table">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Date</th>
                  <th className="px-2.5 sm:px-4 py-2.5 min-w-[125px]">Product</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Bill No.</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Qty Sold</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Sales</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Used Cost</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {productSalesReport.rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-xs text-slate-500">
                      No product sales in selected date range.
                    </td>
                  </tr>
                ) : (
                  productSalesReport.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-2.5 sm:px-4 py-2.5 text-xs font-medium whitespace-nowrap">{r.dateLabel}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 font-medium min-w-[125px]">{r.name}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">{r.billNumber}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{r.qty}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(r.sales)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(r.cost)}</td>
                      <td
                        className={`px-2.5 sm:px-4 py-2.5 text-right font-mono font-bold whitespace-nowrap ${
                          r.margin >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatINR(r.margin)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {productSalesReport.rows.length > 0 && (
                <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-bold text-slate-900">
                  <tr>
                    <td className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Grand Total</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-xs font-medium text-slate-600 whitespace-nowrap">
                      {productSalesReport.rows.length} item{productSalesReport.rows.length === 1 ? '' : 's'}
                    </td>
                    <td className="px-2.5 sm:px-4 py-2.5" />
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">
                      {productSalesReport.totals.totalQty}
                    </td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">
                      {formatINR(productSalesReport.totals.totalSales)}
                    </td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">
                      {formatINR(productSalesReport.totals.totalCost)}
                    </td>
                    <td
                      className={`px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap ${
                        productSalesReport.totals.totalMargin >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatINR(productSalesReport.totals.totalMargin)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {reportType === 'stock_report' && (
          <div>
            <div className="px-3 sm:px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
              Total Stock Valuation (Purchase Cost):{' '}
              <span className="font-mono text-slate-900">
                {formatINR(activeProducts.reduce((s, p) => s + p.stock * p.purchasePrice, 0))}
              </span>
            </div>
            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left" data-testid="report-table">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="px-2.5 sm:px-4 py-2.5 min-w-[125px]">Product</th>
                    <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Code</th>
                    <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Stock</th>
                    <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Min</th>
                    <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Purchase Rate</th>
                    <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Valuation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeProducts.map((p) => (
                    <tr key={p.id}>
                      <td className="px-2.5 sm:px-4 py-2.5 font-medium min-w-[125px]">{p.name}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 font-mono text-xs whitespace-nowrap">{p.internalCode}</td>
                      <td className={`px-2.5 sm:px-4 py-2.5 text-right font-mono font-bold whitespace-nowrap ${p.stock <= p.minStock ? 'text-amber-700' : ''}`}>
                        {p.stock} {p.unit}
                      </td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{p.minStock}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(p.purchasePrice)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono font-semibold whitespace-nowrap">{formatINR(p.stock * p.purchasePrice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {reportType === 'purchase_report' && (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left" data-testid="report-table">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Date</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Invoice</th>
                  <th className="px-2.5 sm:px-4 py-2.5 min-w-[115px]">Supplier</th>
                  <th className="px-2.5 sm:px-4 py-2.5 min-w-[155px]">Items &amp; Qty</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Total</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Paid</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchasesInRange.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-xs text-slate-500">No purchases in selected date range.</td>
                  </tr>
                ) : (
                  purchasesInRange.map((p) => (
                    <tr key={p.id}>
                      <td className="px-2.5 sm:px-4 py-2.5 text-xs whitespace-nowrap">{formatISTDateLabel(p.date)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 font-mono whitespace-nowrap">{p.invoiceNumber}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 min-w-[115px]">{p.supplierName}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-xs text-slate-700 min-w-[155px]">
                        {formatPurchaseItemsSummary(p.id, data.purchaseItems)}
                      </td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(p.totalAmount)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(p.paidAmount)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono text-red-700 whitespace-nowrap">{formatINR(p.pendingAmount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              {purchasesInRange.length > 0 && (
                <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-bold text-slate-900">
                  <tr>
                    <td className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Grand Total</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-xs font-medium text-slate-600 whitespace-nowrap">
                      {purchasesInRange.length} bill{purchasesInRange.length === 1 ? '' : 's'}
                    </td>
                    <td className="px-2.5 sm:px-4 py-2.5" />
                    <td className="px-2.5 sm:px-4 py-2.5" />
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(purchaseTotals.total)}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(purchaseTotals.paid)}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono text-red-700 whitespace-nowrap">{formatINR(purchaseTotals.pending)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {reportType === 'customer_ledger' && (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left" data-testid="report-table">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-2.5 sm:px-4 py-2.5 min-w-[115px]">Customer</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Mobile</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Total Due</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Received</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.customers
                  .filter((c) => !c.deletedAt)
                  .map((c) => {
                    const bal = calculateCustomerBalance(
                      data.customerLedger.filter((l) => l.customerId === c.id && (!l.billId || !trashedBillIds.has(l.billId)))
                    );
                    return (
                      <tr key={c.id}>
                        <td className="px-2.5 sm:px-4 py-2.5 font-medium min-w-[115px]">{c.name}</td>
                        <td className="px-2.5 sm:px-4 py-2.5 font-mono text-xs whitespace-nowrap">{c.mobile}</td>
                        <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(bal.totalDue)}</td>
                        <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono text-emerald-700 whitespace-nowrap">{formatINR(bal.totalReceived)}</td>
                        <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono font-bold text-red-700 whitespace-nowrap">{formatINR(bal.remainingBalance)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        {reportType === 'supplier_ledger' && (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left" data-testid="report-table">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-2.5 sm:px-4 py-2.5 min-w-[115px]">Supplier</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Mobile</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Purchases</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Paid</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.suppliers
                  .filter((s) => !s.deletedAt)
                  .map((s) => {
                    const bal = calculateSupplierBalance(data.supplierLedger.filter((l) => l.supplierId === s.id));
                    return (
                      <tr key={s.id}>
                        <td className="px-2.5 sm:px-4 py-2.5 font-medium min-w-[115px]">{s.name}</td>
                        <td className="px-2.5 sm:px-4 py-2.5 font-mono text-xs whitespace-nowrap">{s.mobile}</td>
                        <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(bal.totalPurchases)}</td>
                        <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono text-emerald-700 whitespace-nowrap">{formatINR(bal.totalPaid)}</td>
                        <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono font-bold text-red-700 whitespace-nowrap">{formatINR(bal.pendingBalance)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        {reportType === 'job_card_report' && (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left" data-testid="report-table">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Date</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Job Card</th>
                  <th className="px-2.5 sm:px-4 py-2.5 min-w-[125px]">Customer / Vehicle</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Mechanic</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Approval</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Work Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobCardsInRange.map((j) => (
                  <tr key={j.id}>
                    <td className="px-2.5 sm:px-4 py-2.5 text-xs whitespace-nowrap">{formatISTDateLabel(j.date)}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 font-mono font-semibold whitespace-nowrap">{j.jobCardNumber}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 min-w-[125px]">{j.customerName} · {j.vehicleNumber}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-xs whitespace-nowrap">{j.assignedMechanic}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-xs font-semibold whitespace-nowrap">{j.approvalStatus}</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-xs font-semibold whitespace-nowrap">{j.workStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {reportType === 'expense_report' && (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left" data-testid="report-table">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Date</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Category</th>
                  <th className="px-2.5 sm:px-4 py-2.5 min-w-[115px]">Title</th>
                  <th className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Mode</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right whitespace-nowrap">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expensesInRange.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-xs text-slate-500">
                      No expenses in selected date range.
                    </td>
                  </tr>
                ) : (
                  expensesInRange.map((e) => (
                    <tr key={e.id}>
                      <td className="px-2.5 sm:px-4 py-2.5 text-xs whitespace-nowrap">{formatISTDateLabel(e.date)}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-xs capitalize whitespace-nowrap">{e.category.replace(/_/g, ' ')}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 font-medium min-w-[115px]">{e.title}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-xs uppercase whitespace-nowrap">{e.paymentMode}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono font-semibold whitespace-nowrap">{formatINR(e.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              {expensesInRange.length > 0 && (
                <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-bold text-slate-900">
                  <tr>
                    <td className="px-2.5 sm:px-4 py-2.5 whitespace-nowrap">Grand Total</td>
                    <td className="px-2.5 sm:px-4 py-2.5 text-xs font-medium text-slate-600 whitespace-nowrap">
                      {expensesInRange.length} entr{expensesInRange.length === 1 ? 'y' : 'ies'}
                    </td>
                    <td className="px-2.5 sm:px-4 py-2.5" />
                    <td className="px-2.5 sm:px-4 py-2.5" />
                    <td className="px-2.5 sm:px-4 py-2.5 text-right font-mono whitespace-nowrap">{formatINR(expenseTotal)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
