import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Save, Calendar, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ExpenseCategory } from '../types';
import { calculateExpectedClosingCash, computeDailyMetrics } from '../utils/calculations';
import { formatINR, formatISTDateLabel, formatISTDateTime } from '../utils/timezone';

export const AccountsView: React.FC = () => {
  const {
    data,
    currentUser,
    selectedDate,
    setSelectedDate,
    todayIST,
    notify,
    saveExpense,
    saveDailyClosing,
    softDeleteRecord,
  } = useApp();

  // Expense Form
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('garage_daily');
  const [expAmount, setExpAmount] = useState('');
  const [expMode, setExpMode] = useState<'cash' | 'upi' | 'card'>('cash');
  const [expNotes, setExpNotes] = useState('');

  // Daily Closing Inputs
  const existingSummary = useMemo(
    () => data.dailySummaries.find((s) => s.date === selectedDate),
    [data.dailySummaries, selectedDate]
  );

  const [openingCash, setOpeningCash] = useState<string>(() =>
    existingSummary ? String(existingSummary.openingCash) : '0'
  );
  const [cashPaidOut, setCashPaidOut] = useState<string>(() =>
    existingSummary ? String(existingSummary.cashPaidOut) : '0'
  );
  const [closingNotes, setClosingNotes] = useState<string>(() => existingSummary?.notes ?? '');

  // Keep inputs synced when switching dates
  React.useEffect(() => {
    if (existingSummary) {
      setOpeningCash(String(existingSummary.openingCash));
      setCashPaidOut(String(existingSummary.cashPaidOut));
      setClosingNotes(existingSummary.notes ?? '');
    } else {
      // Carry forward previous saved closing cash as suggested opening cash
      const prev = data.dailySummaries.find((s) => s.date < selectedDate);
      setOpeningCash(prev ? String(prev.expectedClosingCash) : '0');
      setCashPaidOut('0');
      setClosingNotes('');
    }
  }, [data.dailySummaries, existingSummary, selectedDate]);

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

  const dayExpenses = useMemo(
    () => data.expenses.filter((e) => !e.deletedAt && e.date === selectedDate),
    [data.expenses, selectedDate]
  );

  const expectedClosingCash = useMemo(
    () =>
      calculateExpectedClosingCash(
        Number(openingCash) || 0,
        metrics.cashReceived,
        metrics.cashExpenses,
        Number(cashPaidOut) || 0
      ),
    [openingCash, metrics.cashReceived, metrics.cashExpenses, cashPaidOut]
  );

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(expAmount) || 0;
    if (!expTitle.trim() || amt <= 0) {
      notify('error', 'Enter expense title and amount greater than 0.');
      return;
    }
    await saveExpense({
      date: selectedDate,
      dateTime: new Date().toISOString(),
      category: expCategory,
      title: expTitle.trim(),
      amount: amt,
      paymentMode: expMode,
      notes: expNotes.trim(),
      createdBy: currentUser?.name ?? 'Owner',
    });
    setExpTitle('');
    setExpAmount('');
    setExpNotes('');
  };

  const handleSaveClosing = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveDailyClosing({
      date: selectedDate,
      openingCash: Number(openingCash) || 0,
      cashPaidOut: Number(cashPaidOut) || 0,
      expectedClosingCash,
      notes: closingNotes.trim(),
      metrics,
      savedBy: currentUser?.name ?? 'Owner',
      savedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-5">
      {/* Date Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Accounts, Expenses & Daily Closing · {formatISTDateLabel(selectedDate)}
          </h2>
          <p className="text-xs text-slate-500">
            Net Profit counts only COGS of sold/used parts, never purchase-date stock outlays or old credit collection.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex items-center">
            <Calendar className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="date"
              aria-label="Select Accounts Date"
              value={selectedDate}
              max={todayIST}
              onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
              className="h-10 min-w-[185px] sm:min-w-[195px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white font-mono text-sm"
            />
          </div>
          {selectedDate !== todayIST && (
            <button type="button" onClick={() => setSelectedDate(todayIST)} className="h-10 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold">
              Today
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT (6 cols): Daily Closing Report */}
        <form onSubmit={handleSaveClosing} className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Daily Closing Report ({formatISTDateLabel(selectedDate)})</h3>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
          </div>

          <div id="printable-area" className="space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div>Total Bills: <strong className="font-mono">{metrics.totalBills}</strong></div>
              <div>Gross Sales: <strong className="font-mono">{formatINR(metrics.grossSales)}</strong></div>
              <div>Discounts: <strong className="font-mono">{formatINR(metrics.totalDiscounts)}</strong></div>
              <div>Used Parts Cost: <strong className="font-mono">{formatINR(metrics.partsCostUsed)}</strong></div>
              <div>Labour Income: <strong className="font-mono">{formatINR(metrics.labourIncome)}</strong></div>
              <div>Outside Work: <strong className="font-mono">{formatINR(metrics.outsideWorkIncome)}</strong></div>
              <div>Outside Paid: <strong className="font-mono">{formatINR(metrics.outsideWorkCostPaid)}</strong></div>
              <div>Other Expenses: <strong className="font-mono">{formatINR(metrics.otherExpenses)}</strong></div>
            </div>

            <div className="p-3 rounded-xl bg-slate-900 text-white flex items-center justify-between">
              <span className="font-semibold">Day Net Profit</span>
              <span className="text-base font-mono font-bold text-emerald-400 tabular-nums">
                {formatINR(metrics.netProfit)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div>Cash Received: <strong className="font-mono">{formatINR(metrics.cashReceived)}</strong></div>
              <div>UPI Received: <strong className="font-mono">{formatINR(metrics.upiReceived)}</strong></div>
              <div>Card Received: <strong className="font-mono">{formatINR(metrics.cardReceived)}</strong></div>
              <div>New Credit: <strong className="font-mono text-red-700">{formatINR(metrics.newCredit)}</strong></div>
              <div className="col-span-2">
                Old Credit Collected (Separate): <strong className="font-mono text-emerald-700">{formatINR(metrics.oldCreditCollected)}</strong>
              </div>
            </div>

            {/* Cash Drawer Reconciliation */}
            <div className="pt-2 space-y-2.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="opening-cash" className="block text-xs font-medium text-slate-700 mb-1">
                    Opening Cash (₹)
                  </label>
                  <input
                    id="opening-cash"
                    type="number"
                    min={0}
                    value={openingCash}
                    onChange={(e) => setOpeningCash(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="cash-paid-out" className="block text-xs font-medium text-slate-700 mb-1">
                    Cash Paid Out / Drawings (₹)
                  </label>
                  <input
                    id="cash-paid-out"
                    type="number"
                    min={0}
                    value={cashPaidOut}
                    onChange={(e) => setCashPaidOut(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between">
                <div>
                  <div className="font-bold text-amber-950">Expected Closing Cash in Hand</div>
                  <div className="text-[11px] text-amber-800">
                    Opening + Cash Recv ({formatINR(metrics.cashReceived)}) − Cash Exp ({formatINR(metrics.cashExpenses)}) − Paid Out
                  </div>
                </div>
                <div className="text-lg font-mono font-bold text-amber-950 tabular-nums" data-testid="expected-closing-cash">
                  {formatINR(expectedClosingCash)}
                </div>
              </div>

              <input
                type="text"
                value={closingNotes}
                onChange={(e) => setClosingNotes(e.target.value)}
                placeholder="Closing remarks (e.g. Cash matched counter)"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full h-11 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" /> Save Daily Closing Report
          </button>

          {existingSummary && (
            <p className="text-[11px] text-emerald-700 font-medium text-center">
              Last saved on {formatISTDateTime(existingSummary.savedAt)} by {existingSummary.savedBy}
            </p>
          )}
        </form>

        {/* RIGHT (6 cols): Add Expense + Day Expenses + Saved Closing Reports History */}
        <div className="lg:col-span-6 space-y-4">
          <form onSubmit={handleAddExpense} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Record Daily Expense</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="exp-title" className="block text-xs font-medium text-slate-700 mb-1">Expense Title *</label>
                <input id="exp-title" type="text" required value={expTitle} onChange={(e) => setExpTitle(e.target.value)} placeholder="e.g. Lathe work paid, Tea, Transport" className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label htmlFor="exp-cat" className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select id="exp-cat" value={expCategory} onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)} className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm">
                  <option value="garage_daily">Garage Daily Expense</option>
                  <option value="outside_work_paid">Outside Work Paid</option>
                  <option value="transport">Transport / Auto</option>
                  <option value="miscellaneous">Miscellaneous</option>
                </select>
              </div>
              <div>
                <label htmlFor="exp-amt" className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
                <input id="exp-amt" type="number" min={1} required value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm" />
              </div>
              <div>
                <label htmlFor="exp-mode" className="block text-xs font-medium text-slate-700 mb-1">Paid Mode</label>
                <select id="exp-mode" value={expMode} onChange={(e) => setExpMode(e.target.value as 'cash' | 'upi' | 'card')} className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm">
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                </select>
              </div>
              <div>
                <label htmlFor="exp-notes" className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input id="exp-notes" type="text" value={expNotes} onChange={(e) => setExpNotes(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
              </div>
            </div>
            <button type="submit" className="h-10 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4" /> Save Expense
            </button>
          </form>

          {/* Day Expenses List */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-bold text-xs text-slate-900">
              Expenses on {formatISTDateLabel(selectedDate)} ({dayExpenses.length})
            </div>
            {dayExpenses.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">No expenses logged for this date.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {dayExpenses.map((ex) => (
                  <div key={ex.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">{ex.title}</div>
                      <div className="text-slate-500 capitalize">
                        {ex.category.replace(/_/g, ' ')} · {ex.paymentMode.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{formatINR(ex.amount)}</span>
                      <button
                        type="button"
                        onClick={() => softDeleteRecord('expenses', ex.id, ex.title)}
                        aria-label={`Delete expense ${ex.title}`}
                        className="text-slate-400 hover:text-red-600 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Saved Closing Reports Archive */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-bold text-xs text-slate-900">
              Saved Closing Reports ({data.dailySummaries.length})
            </div>
            {data.dailySummaries.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">No closing reports saved yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.dailySummaries.slice(0, 15).map((s) => (
                  <button
                    key={s.date}
                    type="button"
                    onClick={() => setSelectedDate(s.date)}
                    className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-slate-50 text-xs cursor-pointer"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{formatISTDateLabel(s.date)}</div>
                      <div className="text-slate-500">
                        Sales {formatINR(s.metrics.grossSales)} · Profit {formatINR(s.metrics.netProfit)}
                      </div>
                    </div>
                    <div className="text-right font-mono font-bold text-slate-900">
                      Cash {formatINR(s.expectedClosingCash)}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
