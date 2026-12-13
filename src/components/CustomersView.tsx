import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Mic,
  MicOff,
  Car,
  FileDown,
  Trash2,
  Edit3,
  X,
  Eye,
  Image as ImageIcon,
  ArrowLeft,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useVoiceSearch } from '../hooks/useVoiceSearch';
import type { Customer } from '../types';
import { calculateCustomerBalance } from '../utils/calculations';
import { formatINR, formatISTDateLabel } from '../utils/timezone';
import { exportCustomerStatementPDF } from '../utils/pdfExport';
import { shareBillPngWithFeedback } from '../utils/billImageExport';

export const CustomersView: React.FC = () => {
  const {
    data,
    lang,
    isOwner,
    notify,
    saveCustomer,
    saveVehicle,
    softDeleteRecord,
    selectedCustomerIdForView,
    setSelectedCustomerIdForView,
    setBillToPreview,
  } = useApp();

  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(selectedCustomerIdForView);

  // Add/Edit Customer Modal
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editingCustomerId, setEditingCustomerId] = useState<string | undefined>(undefined);
  const [cName, setCName] = useState('');
  const [cMobile, setCMobile] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cNotes, setCNotes] = useState('');

  // Add Vehicle Modal
  const [vehModalOpen, setVehModalOpen] = useState(false);
  const [vNumber, setVNumber] = useState('');
  const [vModel, setVModel] = useState(data.settings.vehicleModels[0] ?? 'Bajaj RE');
  const [vReg, setVReg] = useState('');
  const [vNotes, setVNotes] = useState('');

  useEffect(() => {
    if (selectedCustomerIdForView) {
      setSelectedId(selectedCustomerIdForView);
      setSelectedCustomerIdForView(null);
    }
  }, [selectedCustomerIdForView, setSelectedCustomerIdForView]);

  // Ensure selected customer details always appear right at the top of the viewport with zero scrolling needed
  useEffect(() => {
    if (selectedId && typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [selectedId]);

  const handleSelectCustomer = (customerId: string) => {
    setSelectedId((prev) => (prev === customerId ? null : customerId));
  };

  const handleCloseDetails = () => {
    setSelectedId(null);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  };

  const { isSupported: voiceSupported, listening, startListening, stopListening } = useVoiceSearch(
    lang,
    (text) => setQuery(text)
  );

  const activeCustomers = useMemo(
    () => data.customers.filter((c) => !c.deletedAt).sort((a, b) => a.name.localeCompare(b.name)),
    [data.customers]
  );

  const filteredCustomers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeCustomers;
    const matchedVehCustIds = new Set(
      data.vehicles
        .filter((v) => !v.deletedAt && (v.vehicleNumber.toLowerCase().includes(q) || v.model.toLowerCase().includes(q)))
        .map((v) => v.customerId)
    );
    return activeCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q) ||
        matchedVehCustIds.has(c.id)
    );
  }, [activeCustomers, data.vehicles, query]);

  const selectedCustomer: Customer | null = useMemo(
    () => activeCustomers.find((c) => c.id === selectedId) ?? null,
    [activeCustomers, selectedId]
  );

  const trashedBillIds = useMemo(
    () => new Set(data.bills.filter((b) => b.deletedAt || b.status === 'cancelled').map((b) => b.id)),
    [data.bills]
  );

  const customerProfileData = useMemo(() => {
    if (!selectedCustomer) return null;
    const vehicles = data.vehicles.filter((v) => !v.deletedAt && v.customerId === selectedCustomer.id);
    const bills = data.bills.filter((b) => !b.deletedAt && b.customerId === selectedCustomer.id);
    const jobCards = data.jobCards.filter((j) => !j.deletedAt && j.customerId === selectedCustomer.id);
    const ledger = data.customerLedger.filter(
      (l) => l.customerId === selectedCustomer.id && (!l.billId || !trashedBillIds.has(l.billId))
    );
    const payments = data.payments.filter(
      (p) => p.customerId === selectedCustomer.id && (!p.billId || !trashedBillIds.has(p.billId))
    );
    const balance = calculateCustomerBalance(ledger);
    return { vehicles, bills, jobCards, ledger, payments, balance };
  }, [data.bills, data.customerLedger, data.jobCards, data.payments, data.vehicles, selectedCustomer, trashedBillIds]);

  const openAddCustomer = () => {
    setEditingCustomerId(undefined);
    setCName('');
    setCMobile('');
    setCAddress('');
    setCNotes('');
    setCustModalOpen(true);
  };

  const openEditCustomer = (c: Customer) => {
    setEditingCustomerId(c.id);
    setCName(c.name);
    setCMobile(c.mobile);
    setCAddress(c.address ?? '');
    setCNotes(c.notes ?? '');
    setCustModalOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim() || !cMobile.trim()) {
      notify('error', 'Customer Name and Mobile Number are required.');
      return;
    }
    const saved = await saveCustomer(
      { name: cName, mobile: cMobile, address: cAddress, notes: cNotes },
      editingCustomerId
    );
    setSelectedId(saved.id);
    setCustModalOpen(false);
  };

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || !vNumber.trim()) {
      notify('error', 'Vehicle Number is required.');
      return;
    }
    await saveVehicle({
      customerId: selectedCustomer.id,
      vehicleNumber: vNumber,
      model: vModel,
      registrationDetails: vReg,
      notes: vNotes,
    });
    setVNumber('');
    setVReg('');
    setVNotes('');
    setVehModalOpen(false);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Left List (5 cols) — Hidden on mobile when a customer is selected so details show immediately at top */}
      <div
        data-testid="customers-list-panel"
        className={`lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden ${
          selectedCustomer ? 'hidden lg:block' : 'block'
        }`}
      >
        <div className="p-3.5 border-b border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Customers ({activeCustomers.length})</h2>
            <button
              type="button"
              onClick={openAddCustomer}
              className="h-9 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Customer
            </button>
          </div>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search customers by name, mobile, or vehicle number"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name, mobile, or vehicle no..."
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            {voiceSupported && (
              <button
                type="button"
                onClick={listening ? stopListening : startListening}
                aria-label="Voice search customers"
                className={`h-10 px-3 rounded-lg border ${
                  listening ? 'bg-red-600 text-white border-red-600' : 'border-slate-300 bg-slate-50 text-slate-700'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>

        {filteredCustomers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No customers found.</div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[68vh] overflow-y-auto">
            {filteredCustomers.map((c) => {
              const vehs = data.vehicles.filter((v) => !v.deletedAt && v.customerId === c.id);
              const bal = calculateCustomerBalance(
                data.customerLedger.filter((l) => l.customerId === c.id && (!l.billId || !trashedBillIds.has(l.billId)))
              );
              const active = c.id === selectedId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSelectCustomer(c.id)}
                  className={`w-full px-4 py-3 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active ? 'bg-amber-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{c.name}</div>
                    <div className="text-xs text-slate-500 font-mono">{c.mobile}</div>
                    {vehs.length > 0 && (
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {vehs.map((v) => `${v.vehicleNumber} (${v.model})`).join(', ')}
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    {bal.remainingBalance > 0 ? (
                      <div className="text-xs font-mono font-bold text-red-700 tabular-nums">
                        Due {formatINR(bal.remainingBalance)}
                      </div>
                    ) : (
                      <div className="text-xs text-emerald-700 font-medium">Clear</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Customer Profile (7 cols) — Full-width at top on mobile when selected; hidden on mobile when unselected */}
      <div
        data-testid="customer-detail-panel"
        className={`lg:col-span-7 min-w-0 space-y-4 ${selectedCustomer ? 'block' : 'hidden lg:block'}`}
      >
        {!selectedCustomer || !customerProfileData ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Select a customer to view vehicles, bills, job cards, service history, and Khata ledger.
          </div>
        ) : (
          <>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
              {/* Top Back / Close Bar */}
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                <button
                  type="button"
                  onClick={handleCloseDetails}
                  data-testid="back-to-customers-btn"
                  className="h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" /> Back to Customers
                </button>
                <span className="text-[11px] text-slate-400">Tap header to close</span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <button
                  type="button"
                  onClick={handleCloseDetails}
                  data-testid="customer-detail-header-btn"
                  aria-label={`Close ${selectedCustomer.name} details and return to Customers`}
                  title="Tap to close and return to Customers list"
                  className="w-full sm:w-auto sm:flex-1 text-left rounded-lg -m-1.5 p-1.5 hover:bg-slate-50 transition-colors cursor-pointer min-w-0"
                >
                  <h2 className="text-lg font-bold text-slate-900">{selectedCustomer.name}</h2>
                  <p className="text-xs text-slate-600 font-mono">{selectedCustomer.mobile}</p>
                  {selectedCustomer.address && <p className="text-xs text-slate-500 mt-0.5">{selectedCustomer.address}</p>}
                  {selectedCustomer.notes && <p className="text-xs text-slate-500 mt-0.5">Note: {selectedCustomer.notes}</p>}
                </button>
                <div className="flex flex-wrap gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditCustomer(selectedCustomer)}
                    className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportCustomerStatementPDF(
                        selectedCustomer,
                        customerProfileData.ledger,
                        customerProfileData.balance,
                        data.settings
                      )
                    }
                    className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" /> Statement PDF
                  </button>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={async () => {
                        await softDeleteRecord('customers', selectedCustomer.id, selectedCustomer.name);
                        setSelectedId(null);
                      }}
                      className="h-9 px-2.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Trash
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">Total Credit Due</div>
                  <div className="font-mono font-bold text-slate-900 tabular-nums">
                    {formatINR(customerProfileData.balance.totalDue)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">Total Received</div>
                  <div className="font-mono font-bold text-emerald-700 tabular-nums">
                    {formatINR(customerProfileData.balance.totalReceived)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">Pending Balance</div>
                  <div className="font-mono font-bold text-red-700 tabular-nums">
                    {formatINR(customerProfileData.balance.remainingBalance)}
                  </div>
                </div>
              </div>
            </div>

            {/* Linked Vehicles */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Car className="w-4 h-4 text-slate-500" /> Vehicles ({customerProfileData.vehicles.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setVehModalOpen(true)}
                  className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                >
                  + Add Vehicle
                </button>
              </div>
              {customerProfileData.vehicles.length === 0 ? (
                <p className="text-xs text-slate-500">No vehicles linked to this customer yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {customerProfileData.vehicles.map((v) => (
                    <div key={v.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs">
                      <div className="font-mono font-bold text-slate-900">{v.vehicleNumber}</div>
                      <div className="text-slate-600">{v.model}</div>
                      {v.registrationDetails && <div className="text-slate-500 mt-0.5">{v.registrationDetails}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Bills & Service History */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Bills ({customerProfileData.bills.length}) & Job Cards ({customerProfileData.jobCards.length})
              </h3>
              {customerProfileData.bills.length === 0 ? (
                <p className="text-xs text-slate-500">No bills yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {customerProfileData.bills.map((b) => (
                    <div key={b.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-mono font-semibold text-slate-900">
                          {b.billNumber} {b.vehicleNumber ? `· ${b.vehicleNumber}` : ''}
                        </div>
                        <div className="text-slate-500">
                          {formatISTDateLabel(b.date)} · {b.paymentStatus}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold tabular-nums mr-1">{formatINR(b.grandTotal)}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const items = data.billItems.filter((i) => i.billId === b.id);
                            void shareBillPngWithFeedback(b, items, data.settings, notify);
                          }}
                          aria-label={`Share Image (PNG) for ${b.billNumber}`}
                          title="Share Image (PNG)"
                          className="h-7 px-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <ImageIcon className="w-3 h-3" /> PNG
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const items = data.billItems.filter((i) => i.billId === b.id);
                            setBillToPreview({ bill: b, items });
                          }}
                          className="h-7 px-2 rounded border border-slate-200 text-slate-700 flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" /> View
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Customer Ledger */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">Customer Ledger ({customerProfileData.ledger.length})</h3>
              {customerProfileData.ledger.length === 0 ? (
                <p className="text-xs text-slate-500">No credit ledger entries yet.</p>
              ) : (
                <div className="w-full overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-2.5 sm:px-3 py-2 whitespace-nowrap">Date</th>
                        <th className="px-2.5 sm:px-3 py-2">Type / Ref</th>
                        <th className="px-2.5 sm:px-3 py-2 text-right whitespace-nowrap">Due (+)</th>
                        <th className="px-2.5 sm:px-3 py-2 text-right whitespace-nowrap">Paid (-)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {customerProfileData.ledger.map((l) => (
                        <tr key={l.id}>
                          <td className="px-2.5 sm:px-3 py-2 whitespace-nowrap">{formatISTDateLabel(l.date)}</td>
                          <td className="px-2.5 sm:px-3 py-2">
                            <span className="capitalize">{l.type.replace(/_/g, ' ')}</span>
                            {l.billNumber ? ` (${l.billNumber})` : ''}
                            {l.notes ? ` · ${l.notes}` : ''}
                          </td>
                          <td className="px-2.5 sm:px-3 py-2 text-right font-mono text-red-700 whitespace-nowrap">
                            {l.debit > 0 ? formatINR(l.debit) : '-'}
                          </td>
                          <td className="px-2.5 sm:px-3 py-2 text-right font-mono text-emerald-700 whitespace-nowrap">
                            {l.credit > 0 ? formatINR(l.credit) : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Add/Edit Customer Modal */}
      {custModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Customer Form">
          <form onSubmit={handleSaveCustomer} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">{editingCustomerId ? 'Edit Customer' : 'Add Customer'}</h3>
              <button type="button" onClick={() => setCustModalOpen(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <div>
              <label htmlFor="c-name" className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
              <input id="c-name" type="text" required value={cName} onChange={(e) => setCName(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label htmlFor="c-mobile" className="block text-xs font-medium text-slate-700 mb-1">Mobile Number *</label>
              <input id="c-mobile" type="tel" required value={cMobile} onChange={(e) => setCMobile(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="c-address" className="block text-xs font-medium text-slate-700 mb-1">Address (Optional)</label>
              <input id="c-address" type="text" value={cAddress} onChange={(e) => setCAddress(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label htmlFor="c-notes" className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
              <input id="c-notes" type="text" value={cNotes} onChange={(e) => setCNotes(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCustModalOpen(false)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold">Cancel</button>
              <button type="submit" className="h-10 px-5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer">Save Customer</button>
            </div>
          </form>
        </div>
      )}

      {/* Add Vehicle Modal */}
      {vehModalOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Add Vehicle Form">
          <form onSubmit={handleAddVehicle} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Add Vehicle for {selectedCustomer.name}</h3>
              <button type="button" onClick={() => setVehModalOpen(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <div>
              <label htmlFor="v-num" className="block text-xs font-medium text-slate-700 mb-1">Vehicle Number *</label>
              <input id="v-num" type="text" required value={vNumber} onChange={(e) => setVNumber(e.target.value.toUpperCase())} placeholder="MH12CD8901" className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono uppercase" />
            </div>
            <div>
              <label htmlFor="v-model" className="block text-xs font-medium text-slate-700 mb-1">Vehicle Model *</label>
              <input id="v-model" type="text" list="cust-veh-models" required value={vModel} onChange={(e) => setVModel(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
              <datalist id="cust-veh-models">
                {data.settings.vehicleModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="v-reg" className="block text-xs font-medium text-slate-700 mb-1">Registration / Identification Details</label>
              <input id="v-reg" type="text" value={vReg} onChange={(e) => setVReg(e.target.value)} placeholder="CNG / LPG / Chassis info" className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label htmlFor="v-notes" className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
              <input id="v-notes" type="text" value={vNotes} onChange={(e) => setVNotes(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setVehModalOpen(false)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold">Cancel</button>
              <button type="submit" className="h-10 px-5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer">Save Vehicle</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
