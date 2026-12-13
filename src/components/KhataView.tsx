import React, { useMemo, useState } from 'react';
import { IndianRupee, FileDown, Printer, X, PlusCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Customer } from '../types';
import { calculateCustomerBalance } from '../utils/calculations';
import {
  buildPendingKhataSummaries,
  calculateTotalPendingDues,
  resolveSelectedKhataSummary,
} from '../utils/khataHelpers';
import { formatINR, formatISTDateLabel, formatISTDateTime } from '../utils/timezone';
import { exportCustomerStatementPDF } from '../utils/pdfExport';

export const KhataView: React.FC = () => {
  const { data, notify, recordCustomerCreditPayment, recordCustomerManualAdjustment, isOwner } = useApp();

  const [selectedCustId, setSelectedCustId] = useState<string | null>(null);

  // Receive Old Credit Modal
  const [payModalCust, setPayModalCust] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'cash' | 'upi' | 'card'>('cash');
  const [upiVerified, setUpiVerified] = useState(false);
  const [linkedBillId, setLinkedBillId] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Manual Adjustment Modal
  const [adjModalCust, setAdjModalCust] = useState<Customer | null>(null);
  const [adjType, setAdjType] = useState<'debit' | 'credit'>('debit');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');

  // Receipt Preview after payment
  const [receiptData, setReceiptData] = useState<{
    customerName: string;
    mobile: string;
    amount: number;
    mode: string;
    dateTime: string;
    remainingAfter: number;
    billNumber?: string;
  } | null>(null);

  const trashedBillIds = useMemo(
    () => new Set(data.bills.filter((b) => b.deletedAt || b.status === 'cancelled').map((b) => b.id)),
    [data.bills]
  );

  const pendingSummaries = useMemo(
    () => buildPendingKhataSummaries(data.customers, data.customerLedger, data.bills),
    [data.bills, data.customerLedger, data.customers]
  );

  const totalPendingAll = useMemo(
    () => calculateTotalPendingDues(pendingSummaries),
    [pendingSummaries]
  );

  const selectedSummary = useMemo(
    () => resolveSelectedKhataSummary(pendingSummaries, selectedCustId),
    [pendingSummaries, selectedCustId]
  );

  const unpaidBillsForPayModal = useMemo(() => {
    if (!payModalCust) return [];
    return data.bills.filter(
      (b) => !b.deletedAt && !b.isEstimate && b.status === 'active' && b.customerId === payModalCust.id && b.pendingAmount > 0
    );
  }, [data.bills, payModalCust]);

  const handleReceivePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalCust) return;
    const amt = Number(payAmount) || 0;
    if (amt <= 0) {
      notify('error', 'Enter a valid amount greater than 0.');
      return;
    }
    if (payMode === 'upi' && !upiVerified) {
      notify('error', 'Tick UPI verification only after confirming actual receipt.');
      return;
    }
    const billObj = unpaidBillsForPayModal.find((b) => b.id === linkedBillId);
    const currentEntries = data.customerLedger.filter(
      (l) => l.customerId === payModalCust.id && (!l.billId || !trashedBillIds.has(l.billId))
    );
    const beforeBal = calculateCustomerBalance(currentEntries).remainingBalance;
    const remainingAfter = Math.max(0, beforeBal - amt);

    try {
      await recordCustomerCreditPayment({
        customerId: payModalCust.id,
        amount: amt,
        mode: payMode,
        upiVerified: payMode === 'upi' ? upiVerified : undefined,
        billId: billObj?.id,
        billNumber: billObj?.billNumber,
        notes: payNotes,
      });

      setReceiptData({
        customerName: payModalCust.name,
        mobile: payModalCust.mobile,
        amount: amt,
        mode: payMode.toUpperCase(),
        dateTime: new Date().toISOString(),
        remainingAfter,
        billNumber: billObj?.billNumber,
      });

      if (remainingAfter <= 0 && selectedCustId === payModalCust.id) {
        setSelectedCustId(null);
      }

      setPayModalCust(null);
      setPayAmount('');
      setUpiVerified(false);
      setLinkedBillId('');
      setPayNotes('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save payment');
    }
  };

  const handleManualAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjModalCust) return;
    const amt = Number(adjAmount) || 0;
    if (amt <= 0 || !adjReason.trim()) {
      notify('error', 'Amount and mandatory reason are required.');
      return;
    }
    await recordCustomerManualAdjustment({
      customerId: adjModalCust.id,
      debit: adjType === 'debit' ? amt : 0,
      credit: adjType === 'credit' ? amt : 0,
      reason: adjReason,
    });
    setAdjModalCust(null);
    setAdjAmount('');
    setAdjReason('');
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <h2 className="text-sm font-bold text-slate-900">Customer Khata / Udhari Management</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Total Pending Customer Dues:{' '}
          <strong className="font-mono text-red-700 tabular-nums" data-testid="khata-total-pending">
            {formatINR(totalPendingAll)}
          </strong>
        </p>
      </div>

      {pendingSummaries.length === 0 ? (
        <div
          data-testid="khata-empty-state"
          className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500"
        >
          No pending udhari right now.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Pending Dues List */}
          <div
            data-testid="khata-pending-list"
            className="lg:col-span-5 min-w-0 bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="divide-y divide-slate-100">
              {pendingSummaries.map(({ customer, balance }) => (
                <button
                  key={customer.id}
                  type="button"
                  onClick={() => setSelectedCustId(customer.id)}
                  className={`w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer ${
                    selectedSummary?.customer.id === customer.id ? 'bg-amber-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 pr-3">
                    <div className="text-sm font-semibold text-slate-900 truncate">{customer.name}</div>
                    <div className="text-xs font-mono text-slate-500">{customer.mobile}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-mono font-bold tabular-nums text-red-700">
                      {formatINR(balance.remainingBalance)}
                    </div>
                    <div className="text-[11px] text-slate-500">Due {formatINR(balance.totalDue)}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Right Customer Ledger — shown only when a customer with pending dues is selected (desktop keeps prompt) */}
          <div
            data-testid="khata-detail-panel"
            className={`lg:col-span-7 min-w-0 bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-4 ${
              selectedSummary ? 'block' : 'hidden lg:block'
            }`}
          >
            {!selectedSummary ? (
              <p className="text-sm text-slate-500 text-center py-8">
                Select a customer with pending dues to view their Khata details.
              </p>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900">{selectedSummary.customer.name}</h3>
                    <p className="text-xs font-mono text-slate-500">{selectedSummary.customer.mobile}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setPayModalCust(selectedSummary.customer);
                      setPayAmount(
                        selectedSummary.balance.remainingBalance > 0
                          ? String(selectedSummary.balance.remainingBalance)
                          : ''
                      );
                    }}
                    className="h-9 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <IndianRupee className="w-3.5 h-3.5" /> Receive Credit Payment
                  </button>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setAdjModalCust(selectedSummary.customer)}
                      className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <PlusCircle className="w-3.5 h-3.5" /> Adjust
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      exportCustomerStatementPDF(
                        selectedSummary.customer,
                        selectedSummary.entries,
                        selectedSummary.balance,
                        data.settings
                      )
                    }
                    className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" /> Statement PDF
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2 sm:p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Total Due</div>
                  <div className="font-mono text-xs sm:text-sm font-bold tabular-nums truncate">{formatINR(selectedSummary.balance.totalDue)}</div>
                </div>
                <div className="p-2 sm:p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Received</div>
                  <div className="font-mono text-xs sm:text-sm font-bold text-emerald-700 tabular-nums truncate">
                    {formatINR(selectedSummary.balance.totalReceived)}
                  </div>
                </div>
                <div className="p-2 sm:p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Remaining</div>
                  <div className="font-mono text-xs sm:text-sm font-bold text-red-700 tabular-nums truncate" data-testid="khata-remaining-balance">
                    {formatINR(selectedSummary.balance.remainingBalance)}
                  </div>
                </div>
              </div>

              <div className="w-full overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left" data-testid="khata-ledger-table">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-2 sm:px-3 py-2 whitespace-nowrap">Date</th>
                      <th className="px-2 sm:px-3 py-2">Details</th>
                      <th className="hidden sm:table-cell px-3 py-2 whitespace-nowrap">Mode</th>
                      <th className="px-2 sm:px-3 py-2 text-right whitespace-nowrap">Due (+)</th>
                      <th className="px-2 sm:px-3 py-2 text-right whitespace-nowrap">Received (-)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedSummary.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="px-2 sm:px-3 py-2 whitespace-nowrap text-[11px] sm:text-xs">{formatISTDateLabel(e.date)}</td>
                        <td className="px-2 sm:px-3 py-2 min-w-0">
                          <div className="font-semibold capitalize leading-snug break-words">
                            {e.type.replace(/_/g, ' ')}
                            {e.billNumber ? <span className="font-mono"> · {e.billNumber}</span> : null}
                          </div>
                          {e.mode ? (
                            <div className="sm:hidden text-[10px] uppercase font-semibold text-slate-500 mt-0.5">
                              {e.mode}
                            </div>
                          ) : null}
                          {e.notes ? <div className="text-[11px] text-slate-500 break-words">{e.notes}</div> : null}
                        </td>
                        <td className="hidden sm:table-cell px-3 py-2 uppercase text-slate-600 whitespace-nowrap">{e.mode || '-'}</td>
                        <td className="px-2 sm:px-3 py-2 text-right font-mono text-red-700 tabular-nums whitespace-nowrap">
                          {e.debit > 0 ? formatINR(e.debit) : '-'}
                        </td>
                        <td className="px-2 sm:px-3 py-2 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                          {e.credit > 0 ? formatINR(e.credit) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Receive Old Credit Payment Modal */}
      {payModalCust && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Receive Customer Credit Payment">
          <form onSubmit={handleReceivePayment} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Receive Udhari · {payModalCust.name}</h3>
              <button type="button" onClick={() => setPayModalCust(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>

            <div>
              <label htmlFor="khata-amt" className="block text-xs font-medium text-slate-700 mb-1">Amount Received (₹) *</label>
              <input id="khata-amt" type="number" min={1} step="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm" />
            </div>

            <div>
              <label htmlFor="khata-mode" className="block text-xs font-medium text-slate-700 mb-1">Payment Mode *</label>
              <select
                id="khata-mode"
                value={payMode}
                onChange={(e) => {
                  setPayMode(e.target.value as 'cash' | 'upi' | 'card');
                  setUpiVerified(false);
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Debit / Credit Card</option>
              </select>
            </div>

            {payMode === 'upi' && (
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 cursor-pointer">
                <input type="checkbox" checked={upiVerified} onChange={(e) => setUpiVerified(e.target.checked)} className="w-4 h-4" />
                <span>I confirm UPI payment has been verified & received</span>
              </label>
            )}

            {unpaidBillsForPayModal.length > 0 && (
              <div>
                <label htmlFor="khata-bill" className="block text-xs font-medium text-slate-700 mb-1">Link to Original Bill (Optional)</label>
                <select id="khata-bill" value={linkedBillId} onChange={(e) => setLinkedBillId(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm">
                  <option value="">General Account Payment</option>
                  {unpaidBillsForPayModal.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.billNumber} · Pending {formatINR(b.pendingAmount)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="khata-notes" className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
              <input id="khata-notes" type="text" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="Partial / full settlement" className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayModalCust(null)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold">Cancel</button>
              <button type="submit" className="h-10 px-5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer">Save & Generate Receipt</button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Khata Adjustment Modal */}
      {adjModalCust && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Manual Khata Adjustment">
          <form onSubmit={handleManualAdjustment} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Manual Adjustment · {adjModalCust.name}</h3>
              <button type="button" onClick={() => setAdjModalCust(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setAdjType('debit')} className={`flex-1 h-9 rounded-lg border text-xs font-semibold ${adjType === 'debit' ? 'bg-red-600 text-white border-red-600' : 'border-slate-300'}`}>Add Old Opening Due (+)</button>
              <button type="button" onClick={() => setAdjType('credit')} className={`flex-1 h-9 rounded-lg border text-xs font-semibold ${adjType === 'credit' ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300'}`}>Waive / Credit (-)</button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
              <input type="number" min={1} required value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mandatory Reason *</label>
              <input type="text" required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="e.g. Opening register balance before software" className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjModalCust(null)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold">Cancel</button>
              <button type="submit" className="h-10 px-5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer">Save Adjustment</button>
            </div>
          </form>
        </div>
      )}

      {/* Payment Receipt Modal */}
      {receiptData && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Payment Receipt">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-5 space-y-4 shadow-xl">
            <div id="printable-area" className="space-y-2 text-center font-mono text-xs">
              <div className="text-sm font-bold uppercase">{data.settings.garageName}</div>
              <div className="text-slate-600">PAYMENT RECEIPT (KHATA)</div>
              <div className="border-t border-b border-dashed border-slate-300 py-2 text-left space-y-1">
                <div>Customer: <strong>{receiptData.customerName}</strong></div>
                <div>Mobile: {receiptData.mobile}</div>
                <div>Date: {formatISTDateTime(receiptData.dateTime)}</div>
                {receiptData.billNumber && <div>Ref Bill: {receiptData.billNumber}</div>}
                <div>Mode: {receiptData.mode}</div>
                <div className="text-sm font-bold text-emerald-700 pt-1">
                  Received: {formatINR(receiptData.amount)}
                </div>
                <div>Remaining Balance: {formatINR(receiptData.remainingAfter)}</div>
              </div>
              <div className="text-[10px] text-slate-500">Thank you!</div>
            </div>
            <div className="flex justify-end gap-2 no-print">
              <button type="button" onClick={() => setReceiptData(null)} className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold">Close</button>
              <button type="button" onClick={() => window.print()} className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                <Printer className="w-3.5 h-3.5" /> Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
