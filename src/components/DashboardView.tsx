import React, { useMemo } from 'react';
import {
  Calendar,
  Wrench,
  Package,
  IndianRupee,
  AlertTriangle,
  Eye,
  Image as ImageIcon,
  FileDown,
  Clock,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { calculatePartsProfit, computeDailyMetrics } from '../utils/calculations';
import { formatINR, formatISTDateLabel } from '../utils/timezone';
import { shareBillPngWithFeedback } from '../utils/billImageExport';

export const DashboardView: React.FC = () => {
  const {
    data,
    selectedDate,
    setSelectedDate,
    todayIST,
    t,
    isOwner,
    setActiveSection,
    setBillToPreview,
    notify,
    pdfBackupReminder,
    isDownloadingFullReportPdf,
    downloadFullGarageReportPdf,
    remindPdfBackupLater,
  } = useApp();

  const metrics = useMemo(
    () =>
      computeDailyMetrics({
        targetDate: selectedDate,
        bills: data.bills,
        payments: data.payments,
        expenses: data.expenses,
        jobCards: data.jobCards,
        products: data.products,
        customerLedger: data.customerLedger,
      }),
    [data.bills, data.customerLedger, data.expenses, data.jobCards, data.payments, data.products, selectedDate]
  );

  const dayBills = useMemo(
    () =>
      data.bills.filter(
        (b) => !b.deletedAt && !b.isEstimate && b.date === selectedDate
      ),
    [data.bills, selectedDate]
  );

  const isViewingToday = selectedDate === todayIST;
  const partsProfit = calculatePartsProfit(metrics.partsIncome, metrics.partsCostUsed);

  return (
    <div className="space-y-6">
      {/* 15-Day Automatic Full Report PDF Backup Reminder Banner */}
      {pdfBackupReminder.shouldShow && (
        <div
          role="region"
          aria-label="15-Day PDF Backup Reminder"
          data-testid="pdf-backup-reminder-banner"
          className="bg-amber-50 border-2 border-amber-400 rounded-xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-amber-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <FileDown className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 leading-snug">
                15 days completed! Download your Full Garage Report PDF for safe backup
              </p>
              <p className="text-xs text-amber-900/80 mt-1 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {pdfBackupReminder.daysSinceLastBackup !== null
                    ? `Last PDF backup was ${pdfBackupReminder.daysSinceLastBackup} days ago · Includes Summary, All Bills, Khata & Stock`
                    : 'No PDF backup downloaded yet · Includes Summary, All Bills, Khata & Stock'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 sm:pl-2">
            <button
              type="button"
              disabled={isDownloadingFullReportPdf}
              onClick={() => void downloadFullGarageReportPdf()}
              className="flex-1 sm:flex-none min-h-[42px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <FileDown className="w-4 h-4 shrink-0" />
              <span>{isDownloadingFullReportPdf ? 'Generating PDF...' : 'Download PDF Now'}</span>
            </button>
            <button
              type="button"
              onClick={remindPdfBackupLater}
              className="min-h-[42px] px-3.5 py-2 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/60 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Remind Later
            </button>
          </div>
        </div>
      )}

      {/* Date Selector Bar (IST Midnight Rollover Aware) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {isViewingToday ? "Today's Business Overview" : `Business Overview · ${formatISTDateLabel(selectedDate)}`}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            IST (Asia/Kolkata) · Showing transactions for {formatISTDateLabel(selectedDate)} only
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex items-center">
            <Calendar className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="date"
              aria-label="Select Dashboard Date"
              value={selectedDate}
              max={todayIST}
              onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
              className="h-10 min-w-[185px] sm:min-w-[195px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>
          {!isViewingToday && (
            <button
              type="button"
              onClick={() => setSelectedDate(todayIST)}
              className="h-10 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              {t('today')}
            </button>
          )}
        </div>
      </div>

      {/* Primary Revenue, Cost & Profit Metrics */}
      <section aria-label="Sales and Profit Metrics">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500">{t('todays_sales')}</div>
            <div className="mt-1.5 text-2xl font-bold font-mono text-slate-900 tabular-nums" data-testid="metric-sales">
              {formatINR(metrics.grossSales)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {metrics.totalBills} {metrics.totalBills === 1 ? 'bill' : 'bills'} · Disc {formatINR(metrics.totalDiscounts)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500">{t('todays_labour')}</div>
            <div className="mt-1.5 text-2xl font-bold font-mono text-slate-900 tabular-nums">
              {formatINR(metrics.labourIncome)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Parts Sale: {formatINR(metrics.partsIncome)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500">{t('outside_work')}</div>
            <div className="mt-1.5 text-2xl font-bold font-mono text-slate-900 tabular-nums">
              {formatINR(metrics.outsideWorkIncome)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {isOwner ? `Paid Out: ${formatINR(metrics.outsideWorkCostPaid)}` : 'Billed outside work'}
            </div>
          </div>

          {/* Owner-only Purchase Cost, Expenses & Net Profit */}
          {isOwner && (
            <>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs font-medium text-slate-500">{t('todays_parts_cost')}</div>
                <div className="mt-1.5 text-2xl font-bold font-mono text-slate-900 tabular-nums" data-testid="metric-parts-cost">
                  {formatINR(metrics.partsCostUsed)}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
                  <span className="text-slate-500">Sold / used parts COGS only</span>
                  <span
                    data-testid="metric-parts-profit"
                    className={`font-semibold font-mono tabular-nums whitespace-nowrap ${
                      partsProfit > 0
                        ? 'text-emerald-700'
                        : partsProfit < 0
                          ? 'text-red-600'
                          : 'text-slate-600'
                    }`}
                  >
                    Parts Profit: {formatINR(partsProfit)}
                  </span>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs font-medium text-slate-500">{t('todays_expenses')}</div>
                <div className="mt-1.5 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {formatINR(metrics.totalExpenses)}
                </div>
                <div className="mt-1 text-xs text-slate-500">Cash Exp: {formatINR(metrics.cashExpenses)}</div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-white">
                <div className="text-xs font-medium text-slate-300">{t('todays_net_profit')}</div>
                <div
                  className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
                    metrics.netProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                  data-testid="metric-net-profit"
                >
                  {formatINR(metrics.netProfit)}
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  Income − Used Parts − Expenses
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Payment Channels & Collections (Separate from Profit) */}
      <section aria-label="Payment Channels and Credit">
        <h3 className="text-sm font-bold text-slate-800 mb-2.5">Payment Channels & Credit</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-xs text-slate-500">{t('cash_received')}</div>
            <div className="mt-1 text-lg font-bold font-mono text-slate-900 tabular-nums" data-testid="metric-cash">
              {formatINR(metrics.cashReceived)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-xs text-slate-500">{t('upi_received')}</div>
            <div className="mt-1 text-lg font-bold font-mono text-slate-900 tabular-nums" data-testid="metric-upi">
              {formatINR(metrics.upiReceived)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-xs text-slate-500">{t('card_received')}</div>
            <div className="mt-1 text-lg font-bold font-mono text-slate-900 tabular-nums">
              {formatINR(metrics.cardReceived)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-xs text-slate-500">{t('new_credit')}</div>
            <div className="mt-1 text-lg font-bold font-mono text-red-700 tabular-nums" data-testid="metric-new-credit">
              {formatINR(metrics.newCredit)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5 col-span-2 sm:col-span-1">
            <div className="text-xs text-slate-500">{t('old_credit_collection')}</div>
            <div className="mt-1 text-lg font-bold font-mono text-emerald-700 tabular-nums" data-testid="metric-old-credit">
              {formatINR(metrics.oldCreditCollected)}
            </div>
          </div>
        </div>
      </section>

      {/* Operational Alerts Row */}
      <section aria-label="Operational Alerts">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setActiveSection('job_cards')}
            className="bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div>
              <div className="text-xs font-medium text-slate-500">{t('pending_job_cards')}</div>
              <div className="mt-1 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                {metrics.pendingJobCardsCount}
              </div>
            </div>
            <Wrench className="w-6 h-6 text-slate-400" />
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('products')}
            className="bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div>
              <div className="text-xs font-medium text-slate-500">{t('low_stock_products')}</div>
              <div
                className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
                  metrics.lowStockCount > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {metrics.lowStockCount}
              </div>
            </div>
            {metrics.lowStockCount > 0 ? (
              <AlertTriangle className="w-6 h-6 text-amber-600" />
            ) : (
              <Package className="w-6 h-6 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('khata')}
            className="bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div>
              <div className="text-xs font-medium text-slate-500">{t('pending_customer_payments')}</div>
              <div
                className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
                  metrics.totalPendingCustomerPayments > 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {formatINR(metrics.totalPendingCustomerPayments)}
              </div>
            </div>
            <IndianRupee className="w-6 h-6 text-slate-400" />
          </button>
        </div>
      </section>

      {/* Selected Date's Bills Table */}
      <section aria-label="Selected Day Transactions" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            {isViewingToday ? "Today's Bills" : `Bills on ${formatISTDateLabel(selectedDate)}`} ({dayBills.length})
          </h3>
          <button
            type="button"
            onClick={() => setActiveSection('pos')}
            className="text-xs font-semibold text-amber-700 hover:text-amber-800 cursor-pointer"
          >
            + Create Bill
          </button>
        </div>

        {dayBills.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-500">
              No finalized bills recorded for {formatISTDateLabel(selectedDate)}.
            </p>
            <button
              type="button"
              onClick={() => setActiveSection('pos')}
              className="mt-3 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
            >
              Start POS Billing
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Bill No</th>
                  <th className="px-4 py-2.5 font-medium">Customer / Vehicle</th>
                  <th className="px-4 py-2.5 font-medium">Mode</th>
                  <th className="px-4 py-2.5 font-medium text-right">Total</th>
                  <th className="px-4 py-2.5 font-medium text-right">Paid</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dayBills.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {b.billNumber}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900">{b.customerName}</div>
                      {b.vehicleNumber && (
                        <div className="text-xs text-slate-500 font-mono">
                          {b.vehicleNumber} · {b.vehicleModel}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                      {b.mode === 'repair' ? 'Repair' : 'Parts'} · {b.isGst ? 'GST' : 'Non-GST'}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-right tabular-nums">
                      {formatINR(b.grandTotal)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-right tabular-nums text-slate-700">
                      {formatINR(b.paidAmount)}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          b.status !== 'active'
                            ? 'text-slate-500 line-through'
                            : b.paymentStatus === 'Paid'
                              ? 'text-emerald-700'
                              : b.paymentStatus === 'Partial'
                                ? 'text-amber-700'
                                : 'text-red-700'
                        }
                      >
                        {b.status !== 'active' ? b.status : b.paymentStatus}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const items = data.billItems.filter((i) => i.billId === b.id);
                            void shareBillPngWithFeedback(b, items, data.settings, notify);
                          }}
                          aria-label={`Share Image (PNG) for ${b.billNumber}`}
                          title="Share Image (PNG)"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          <ImageIcon className="w-3.5 h-3.5" /> Share PNG
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const items = data.billItems.filter((i) => i.billId === b.id);
                            setBillToPreview({ bill: b, items });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
