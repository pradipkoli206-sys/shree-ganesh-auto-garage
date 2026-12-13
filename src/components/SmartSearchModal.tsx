import React, { useMemo, useState } from 'react';
import { Mic, MicOff, Search, X, User, Car, Receipt, Wrench } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useVoiceSearch } from '../hooks/useVoiceSearch';
import { formatINR, formatISTDateLabel } from '../utils/timezone';

interface SmartSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export const SmartSearchModal: React.FC<SmartSearchModalProps> = ({ open, onClose }) => {
  const {
    data,
    lang,
    setActiveSection,
    setSelectedCustomerIdForView,
    setBillToPreview,
    isMechanic,
  } = useApp();
  const [query, setQuery] = useState('');

  const { isSupported, listening, error, startListening, stopListening } = useVoiceSearch(
    lang,
    (text) => setQuery(text)
  );

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { customers: [], vehicles: [], bills: [], jobCards: [] };

    const activeCustomers = data.customers.filter((c) => !c.deletedAt);
    const activeVehicles = data.vehicles.filter((v) => !v.deletedAt);
    const activeBills = data.bills.filter((b) => !b.deletedAt);
    const activeJobCards = data.jobCards.filter((j) => !j.deletedAt);

    const matchingVehicles = activeVehicles.filter(
      (v) => v.vehicleNumber.toLowerCase().includes(q) || v.model.toLowerCase().includes(q)
    );
    const vehicleCustIds = new Set(matchingVehicles.map((v) => v.customerId));

    const matchingCustomers = activeCustomers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.mobile.toLowerCase().includes(q) ||
          vehicleCustIds.has(c.id)
      )
      .slice(0, 6);

    const matchingBills = isMechanic
      ? []
      : activeBills
          .filter(
            (b) =>
              b.billNumber.toLowerCase().includes(q) ||
              b.customerName.toLowerCase().includes(q) ||
              b.customerMobile.toLowerCase().includes(q) ||
              (b.vehicleNumber ?? '').toLowerCase().includes(q)
          )
          .slice(0, 6);

    const matchingJobCards = activeJobCards
      .filter(
        (j) =>
          j.jobCardNumber.toLowerCase().includes(q) ||
          j.customerName.toLowerCase().includes(q) ||
          j.customerMobile.toLowerCase().includes(q) ||
          j.vehicleNumber.toLowerCase().includes(q)
      )
      .slice(0, 6);

    return {
      customers: matchingCustomers,
      vehicles: matchingVehicles.slice(0, 6),
      bills: matchingBills,
      jobCards: matchingJobCards,
    };
  }, [data.bills, data.customers, data.jobCards, data.vehicles, isMechanic, query]);

  if (!open) return null;

  const hasAny =
    results.customers.length > 0 ||
    results.vehicles.length > 0 ||
    results.bills.length > 0 ||
    results.jobCards.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-start justify-center p-4 pt-12 sm:pt-20"
      role="dialog"
      aria-modal="true"
      aria-label="Smart Search"
    >
      <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customer name, mobile, vehicle no. (MH12...), bill or job card..."
            className="flex-1 h-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {isSupported && (
            <button
              type="button"
              onClick={listening ? stopListening : startListening}
              aria-label={listening ? 'Stop Voice Search' : 'Start Voice Search'}
              className={`min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center transition-colors ${
                listening ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Smart Search"
            className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && <div className="px-4 py-2 bg-red-50 text-xs text-red-700">{error}</div>}

        <div className="max-h-[70vh] overflow-y-auto p-4 space-y-5">
          {!query.trim() ? (
            <p className="text-sm text-slate-500 text-center py-8">
              Type or speak a customer name, mobile number, vehicle registration number, bill number, or job card number.
            </p>
          ) : !hasAny ? (
            <p className="text-sm text-slate-500 text-center py-8">
              No matching customers, vehicles, bills, or job cards found for "{query}".
            </p>
          ) : (
            <>
              {results.customers.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-2 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5" /> Customers
                  </h3>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {results.customers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomerIdForView(c.id);
                          setActiveSection('customers');
                          onClose();
                        }}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-slate-50"
                      >
                        <div>
                          <div className="text-sm font-medium text-slate-900">{c.name}</div>
                          <div className="text-xs text-slate-500 font-mono">{c.mobile}</div>
                        </div>
                        <span className="text-xs font-medium text-amber-700">Open Profile</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.vehicles.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-2 flex items-center gap-1.5">
                    <Car className="w-3.5 h-3.5" /> Vehicles
                  </h3>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {results.vehicles.map((v) => {
                      const owner = data.customers.find((c) => c.id === v.customerId);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            setSelectedCustomerIdForView(v.customerId);
                            setActiveSection('customers');
                            onClose();
                          }}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-slate-50"
                        >
                          <div>
                            <div className="text-sm font-semibold font-mono text-slate-900">{v.vehicleNumber}</div>
                            <div className="text-xs text-slate-500">
                              {v.model} {owner ? `· ${owner.name}` : ''}
                            </div>
                          </div>
                          <span className="text-xs font-medium text-amber-700">History</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {results.bills.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-2 flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5" /> Bills
                  </h3>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {results.bills.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          const items = data.billItems.filter((i) => i.billId === b.id);
                          setBillToPreview({ bill: b, items });
                          onClose();
                        }}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-slate-50"
                      >
                        <div>
                          <div className="text-sm font-semibold font-mono text-slate-900">
                            {b.billNumber} · {b.customerName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {formatISTDateLabel(b.date)} · {b.paymentStatus}
                            {b.vehicleNumber ? ` · ${b.vehicleNumber}` : ''}
                          </div>
                        </div>
                        <span className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                          {formatINR(b.grandTotal)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.jobCards.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-2 flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5" /> Job Cards
                  </h3>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {results.jobCards.map((j) => (
                      <button
                        key={j.id}
                        type="button"
                        onClick={() => {
                          setActiveSection('job_cards');
                          onClose();
                        }}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-slate-50"
                      >
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            {j.jobCardNumber} · {j.vehicleNumber}
                          </div>
                          <div className="text-xs text-slate-500">
                            {j.customerName} · {j.workStatus} · {j.approvalStatus}
                          </div>
                        </div>
                        <span className="text-xs font-medium text-amber-700">View</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
