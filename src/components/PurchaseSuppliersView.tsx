import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, IndianRupee, FileDown, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { generateId } from '../db/database';
import type { PaymentMode, Purchase, PurchaseItem, Supplier } from '../types';
import { calculateSupplierBalance, round2 } from '../utils/calculations';
import { formatINR, formatISTDateLabel, getISTDateString } from '../utils/timezone';
import { exportSupplierStatementPDF } from '../utils/pdfExport';
import { formatPurchaseItemsSummary, getItemsForPurchase } from '../utils/purchaseHelpers';
import { NumericInput } from './NumericInput';

type PurchaseTab = 'entry' | 'history' | 'suppliers';

interface DraftPurchaseLine {
  id: string;
  productId: string;
  productName: string;
  qty: number;
  purchaseRate: number;
  newProductDraft?: {
    name: string;
    compatibleModel: string;
    purchasePrice: number;
    sellingPrice: number;
  };
}

export const PurchaseSuppliersView: React.FC = () => {
  const {
    data,
    notify,
    saveSupplier,
    saveProduct,
    createPurchase,
    recordSupplierPayment,
    softDeleteRecord,
    pendingPurchaseImport,
    setPendingPurchaseImport,
  } = useApp();

  const [tab, setTab] = useState<PurchaseTab>('entry');

  // Purchase Entry Form
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => getISTDateString());
  const [lines, setLines] = useState<DraftPurchaseLine[]>([]);
  const [selectedProdId, setSelectedProdId] = useState('');
  const [discount, setDiscount] = useState('0');
  const [otherCharges, setOtherCharges] = useState('0');
  const [paidAmount, setPaidAmount] = useState('0');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash');
  const [notes, setNotes] = useState('');

  // Add Supplier Modal
  const [supModalOpen, setSupModalOpen] = useState(false);
  const [sName, setSName] = useState('');
  const [sMobile, setSMobile] = useState('');
  const [sAddress, setSAddress] = useState('');
  const [sNotes, setSNotes] = useState('');

  // Quick Add New Spare Part Modal
  const [partModalOpen, setPartModalOpen] = useState(false);
  const [npName, setNpName] = useState('');
  const [npModel, setNpModel] = useState('');
  const [npPurchaseRate, setNpPurchaseRate] = useState<number>(0);
  const [npSellingPrice, setNpSellingPrice] = useState<number>(0);
  const [npQty, setNpQty] = useState<number>(1);

  // Supplier Ledger & Payment Modal
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(null);
  const [payModalSup, setPayModalSup] = useState<Supplier | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMode, setPayMode] = useState<'cash' | 'upi' | 'card'>('cash');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Purchase Details Modal (from Purchase History)
  const [detailPurchase, setDetailPurchase] = useState<Purchase | null>(null);

  const activeSuppliers = useMemo(
    () => data.suppliers.filter((s) => !s.deletedAt).sort((a, b) => a.name.localeCompare(b.name)),
    [data.suppliers]
  );
  const activeProducts = useMemo(
    () => data.products.filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name)),
    [data.products]
  );

  // Import from Low Stock Order List
  useEffect(() => {
    if (pendingPurchaseImport && pendingPurchaseImport.length > 0) {
      const imported: DraftPurchaseLine[] = [];
      for (const item of pendingPurchaseImport) {
        const prod = data.products.find((p) => p.id === item.productId && !p.deletedAt);
        if (prod) {
          imported.push({
            id: generateId('pl'),
            productId: prod.id,
            productName: prod.name,
            qty: item.qty,
            purchaseRate: prod.purchasePrice,
          });
        }
      }
      if (imported.length > 0) {
        setLines(imported);
        setTab('entry');
      }
      setPendingPurchaseImport(null);
    }
  }, [data.products, pendingPurchaseImport, setPendingPurchaseImport]);

  const subtotal = useMemo(
    () => round2(lines.reduce((s, l) => s + round2(l.qty * l.purchaseRate), 0)),
    [lines]
  );
  const totalAmount = useMemo(
    () => Math.max(0, round2(subtotal - (Number(discount) || 0) + (Number(otherCharges) || 0))),
    [subtotal, discount, otherCharges]
  );

  const addLineProduct = () => {
    const prod = activeProducts.find((p) => p.id === selectedProdId);
    if (!prod) return;
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === prod.id);
      if (existing) {
        return prev.map((l) => (l.id === existing.id ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...prev,
        {
          id: generateId('pl'),
          productId: prod.id,
          productName: prod.name,
          qty: 1,
          purchaseRate: prod.purchasePrice,
        },
      ];
    });
    setSelectedProdId('');
  };

  const handleQuickAddPart = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = npName.trim();
    if (!cleanName) {
      notify('error', 'Part Name is required.');
      return;
    }
    if (!(npPurchaseRate > 0) || !(npSellingPrice > 0)) {
      notify('error', 'Enter valid Purchase Rate and Selling Price.');
      return;
    }
    const cleanQty = Math.max(1, Math.round(Number(npQty) || 1));
    const cleanModel = npModel.trim() || data.settings.vehicleModels[0] || 'Universal Auto-Rickshaw';

    setLines((prev) => [
      ...prev,
      {
        id: generateId('pl'),
        productId: '',
        productName: cleanName,
        qty: cleanQty,
        purchaseRate: round2(npPurchaseRate),
        newProductDraft: {
          name: cleanName,
          compatibleModel: cleanModel,
          purchasePrice: round2(npPurchaseRate),
          sellingPrice: round2(npSellingPrice),
        },
      },
    ]);

    setNpName('');
    setNpModel('');
    setNpPurchaseRate(0);
    setNpSellingPrice(0);
    setNpQty(1);
    setPartModalOpen(false);
    notify('info', `Added new part "${cleanName}" to purchase list. Stock will update when purchase is saved.`);
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const sup = activeSuppliers.find((s) => s.id === supplierId);
    if (!sup) {
      notify('error', 'Please select or add a supplier.');
      return;
    }
    if (!invoiceNumber.trim()) {
      notify('error', 'Please enter Supplier Invoice Number.');
      return;
    }
    if (lines.length === 0) {
      notify('error', 'Add at least one product to the purchase entry.');
      return;
    }

    const normalizedLines = lines.map((l) => ({
      ...l,
      qty: Math.max(1, Number(l.qty) || 1),
      purchaseRate: Math.max(0, Number(l.purchaseRate) || 0),
    }));
    const finalSubtotal = round2(normalizedLines.reduce((s, l) => s + round2(l.qty * l.purchaseRate), 0));
    const finalTotal = Math.max(0, round2(finalSubtotal - (Number(discount) || 0) + (Number(otherCharges) || 0)));

    const paid = paymentMode === 'credit' ? 0 : Math.min(finalTotal, Math.max(0, Number(paidAmount) || 0));
    const pending = round2(Math.max(0, finalTotal - paid));
    const now = new Date().toISOString();
    const purchaseId = generateId('pur');

    // Auto-create any newly added spare parts in Products & Stock with stock = 0
    // so savePurchaseAtomic atomically adds the purchased quantity to Available Stock.
    const prefix = (data.settings.barcodePrefix || 'SG').toUpperCase();
    let seqOffset = data.products.length + 1;
    const timestampTail = Date.now().toString().slice(-6);
    const resolvedItems: PurchaseItem[] = [];

    for (const l of normalizedLines) {
      let resolvedProductId = l.productId;
      let resolvedProductName = l.productName;

      if (!resolvedProductId && l.newProductDraft) {
        const seqStr = String(seqOffset).padStart(4, '0');
        const internalCode = `${prefix}-${seqStr}`;
        const barcode = `${prefix}${timestampTail}${String(seqOffset).padStart(2, '0')}`;
        seqOffset += 1;

        const createdProd = await saveProduct({
          name: l.newProductDraft.name,
          internalCode,
          barcode,
          purchasePrice: l.purchaseRate,
          sellingPrice: l.newProductDraft.sellingPrice,
          stock: 0,
          compatibleModel: l.newProductDraft.compatibleModel,
          unit: data.settings.productUnits[0] || 'Piece',
          minStock: 5,
          description: '',
          gstSlab: data.settings.defaultGstSlab,
        });
        resolvedProductId = createdProd.id;
        resolvedProductName = createdProd.name;
      }

      resolvedItems.push({
        id: generateId('pi'),
        purchaseId,
        productId: resolvedProductId,
        productName: resolvedProductName,
        qty: l.qty,
        purchaseRate: l.purchaseRate,
        lineTotal: round2(l.qty * l.purchaseRate),
      });
    }

    const purchase: Purchase = {
      id: purchaseId,
      invoiceNumber: invoiceNumber.trim(),
      date: purchaseDate,
      dateTime: now,
      supplierId: sup.id,
      supplierName: sup.name,
      subtotal: finalSubtotal,
      discount: Number(discount) || 0,
      otherCharges: Number(otherCharges) || 0,
      totalAmount: finalTotal,
      paidAmount: paid,
      pendingAmount: pending,
      paymentStatus: pending <= 0.01 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid',
      paymentMode,
      notes: notes.trim(),
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await createPurchase(purchase, resolvedItems);
    setInvoiceNumber('');
    setLines([]);
    setDiscount('0');
    setOtherCharges('0');
    setPaidAmount('0');
    setNotes('');
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sName.trim() || !sMobile.trim()) {
      notify('error', 'Supplier Name and Mobile are required.');
      return;
    }
    const created = await saveSupplier({ name: sName, mobile: sMobile, address: sAddress, notes: sNotes });
    setSupplierId(created.id);
    setSelectedSupplierId(created.id);
    setSName('');
    setSMobile('');
    setSAddress('');
    setSNotes('');
    setSupModalOpen(false);
  };

  const handleSupplierPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalSup || !(Number(payAmt) > 0)) {
      notify('error', 'Enter a valid payment amount.');
      return;
    }
    await recordSupplierPayment({
      supplierId: payModalSup.id,
      amount: Number(payAmt),
      mode: payMode,
      reference: payRef,
      notes: payNotes,
    });
    setPayModalSup(null);
    setPayAmt('');
    setPayRef('');
    setPayNotes('');
  };

  const selectedSupplier = activeSuppliers.find((s) => s.id === selectedSupplierId) ?? null;
  const selectedSupplierLedger = useMemo(
    () => (selectedSupplier ? data.supplierLedger.filter((l) => l.supplierId === selectedSupplier.id) : []),
    [data.supplierLedger, selectedSupplier]
  );
  const selectedSupplierBalance = useMemo(
    () => calculateSupplierBalance(selectedSupplierLedger),
    [selectedSupplierLedger]
  );

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setTab('entry')}
            className={`h-9 px-3 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'entry' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            Purchase Entry
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`h-9 px-3 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'history' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            History ({data.purchases.filter((p) => !p.deletedAt).length})
          </button>
          <button
            type="button"
            onClick={() => setTab('suppliers')}
            className={`h-9 px-3 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'suppliers' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            Suppliers ({activeSuppliers.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => setSupModalOpen(true)}
          className="h-10 px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Add Supplier
        </button>
      </div>

      {/* TAB 1: PURCHASE ENTRY */}
      {tab === 'entry' && (
        <form onSubmit={handleSavePurchase} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="pur-supplier" className="block text-xs font-medium text-slate-700 mb-1">
                Supplier *
              </label>
              <div className="flex gap-1.5">
                <select
                  id="pur-supplier"
                  required
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="flex-1 h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  <option value="">-- Select Supplier --</option>
                  {activeSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.mobile})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setSupModalOpen(true)}
                  aria-label="Quick add supplier"
                  className="h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-700"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="pur-inv" className="block text-xs font-medium text-slate-700 mb-1">
                Supplier Invoice Number *
              </label>
              <input
                id="pur-inv"
                type="text"
                required
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="e.g. INV-2026-881"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>

            <div>
              <label htmlFor="pur-date" className="block text-xs font-medium text-slate-700 mb-1">
                Purchase Date
              </label>
              <input
                id="pur-date"
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
          </div>

          {/* Add Product Line */}
          <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-200">
            <div className="flex gap-1.5 flex-1 min-w-0">
              <select
                aria-label="Select product to purchase"
                value={selectedProdId}
                onChange={(e) => setSelectedProdId(e.target.value)}
                className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="">-- Select Spare Part to Add --</option>
                {activeProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.compatibleModel}) · Stock: {p.stock} · Last Rate: {formatINR(p.purchasePrice)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setPartModalOpen(true)}
                aria-label="Quick add new spare part"
                title="Add New Spare Part"
                data-testid="quick-add-part-btn"
                className="h-10 px-2.5 shrink-0 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={addLineProduct}
              className="h-10 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              + Add Part
            </button>
          </div>

          {/* Purchase Items Table — mobile-friendly column widths so Part Name never clips */}
          {lines.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl" data-testid="purchase-items-table">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] sm:text-xs text-slate-500">
                  <tr>
                    <th className="px-2.5 sm:px-3 py-2 min-w-[125px]">Part Name</th>
                    <th className="px-1.5 sm:px-3 py-2 text-right w-16">Qty</th>
                    <th className="px-1.5 sm:px-3 py-2 text-right w-20">Rate (₹)</th>
                    <th className="px-2 sm:px-3 py-2 text-right whitespace-nowrap">Total</th>
                    <th className="px-1.5 py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-2.5 sm:px-3 py-2 font-medium text-slate-900 min-w-[125px] break-words">
                        <div>{l.productName}</div>
                        {l.newProductDraft && (
                          <div className="text-[11px] font-normal text-amber-700">
                            New Part · {l.newProductDraft.compatibleModel} · Sell {formatINR(l.newProductDraft.sellingPrice)}
                          </div>
                        )}
                      </td>
                      <td className="px-1.5 sm:px-3 py-2 text-right">
                        <NumericInput
                          id={`pur-qty-${l.id}`}
                          ariaLabel={`Purchase quantity for ${l.productName}`}
                          value={l.qty}
                          min={1}
                          allowDecimal={false}
                          onValueChange={(nextQty) =>
                            setLines((prev) =>
                              prev.map((x) => (x.id === l.id ? { ...x, qty: nextQty } : x))
                            )
                          }
                          className="w-14 sm:w-20 h-9 px-1.5 sm:px-2 rounded border border-slate-300 text-right font-mono text-xs sm:text-sm"
                        />
                      </td>
                      <td className="px-1.5 sm:px-3 py-2 text-right">
                        <NumericInput
                          id={`pur-rate-${l.id}`}
                          ariaLabel={`Purchase rate for ${l.productName}`}
                          value={l.purchaseRate}
                          min={0}
                          allowDecimal={true}
                          onValueChange={(nextRate) =>
                            setLines((prev) =>
                              prev.map((x) => (x.id === l.id ? { ...x, purchaseRate: nextRate } : x))
                            )
                          }
                          className="w-16 sm:w-24 h-9 px-1.5 sm:px-2 rounded border border-slate-300 text-right font-mono text-xs sm:text-sm"
                        />
                      </td>
                      <td className="px-2 sm:px-3 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                        {formatINR(l.qty * l.purchaseRate)}
                      </td>
                      <td className="px-1.5 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((x) => x.id !== l.id))}
                          aria-label={`Remove ${l.productName}`}
                          className="text-slate-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Charges & Payment */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-200 items-end">
            <div>
              <label htmlFor="pur-disc" className="block text-xs text-slate-600 mb-1">Discount (₹)</label>
              <input id="pur-disc" type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-sm" />
            </div>
            <div>
              <label htmlFor="pur-other" className="block text-xs text-slate-600 mb-1">Transport / Other (₹)</label>
              <input id="pur-other" type="number" min={0} value={otherCharges} onChange={(e) => setOtherCharges(e.target.value)} className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-sm" />
            </div>
            <div>
              <label htmlFor="pur-mode" className="block text-xs text-slate-600 mb-1">Payment Mode</label>
              <select
                id="pur-mode"
                value={paymentMode}
                onChange={(e) => {
                  const m = e.target.value as PaymentMode;
                  setPaymentMode(m);
                  if (m === 'credit') setPaidAmount('0');
                  else if (Number(paidAmount) === 0) setPaidAmount(String(totalAmount));
                }}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="credit">Credit (Supplier Due)</option>
              </select>
            </div>
            <div>
              <label htmlFor="pur-paid" className="block text-xs text-slate-600 mb-1">Paid Now (₹)</label>
              <input
                id="pur-paid"
                type="number"
                min={0}
                disabled={paymentMode === 'credit'}
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-sm disabled:bg-slate-100"
              />
            </div>
            <div className="col-span-2 sm:col-span-1 text-right">
              <div className="text-xs text-slate-500">Purchase Total</div>
              <div className="text-xl font-bold font-mono text-slate-900 tabular-nums">{formatINR(totalAmount)}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <p className="text-xs text-slate-500">
              Saving purchase automatically increases product stock and logs supplier ledger (does NOT deduct full purchase cost from today's profit).
            </p>
            <button
              type="submit"
              className="h-11 px-6 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold cursor-pointer"
            >
              Save Purchase & Increase Stock
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: PURCHASE HISTORY */}
      {tab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Purchase History</h2>
              <p className="text-xs text-slate-500">Tap any purchase row to view full itemized bill details.</p>
            </div>
          </div>
          {data.purchases.filter((p) => !p.deletedAt).length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No purchases recorded yet.</div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left" data-testid="purchase-history-table">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="px-3 sm:px-4 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3 sm:px-4 py-2.5 whitespace-nowrap">Invoice No</th>
                    <th className="px-3 sm:px-4 py-2.5 min-w-[115px]">Supplier</th>
                    <th className="px-3 sm:px-4 py-2.5 min-w-[160px]">Items &amp; Qty</th>
                    <th className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap">Total</th>
                    <th className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap">Paid</th>
                    <th className="px-3 sm:px-4 py-2.5 whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.purchases
                    .filter((p) => !p.deletedAt)
                    .map((p) => {
                      const itemsSummary = formatPurchaseItemsSummary(p.id, data.purchaseItems);
                      return (
                        <tr
                          key={p.id}
                          onClick={() => setDetailPurchase(p)}
                          data-testid={`purchase-history-row-${p.id}`}
                          className="hover:bg-amber-50/70 transition-colors cursor-pointer"
                        >
                          <td className="px-3 sm:px-4 py-2.5 text-xs whitespace-nowrap">{formatISTDateLabel(p.date)}</td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDetailPurchase(p);
                              }}
                              className="font-mono font-semibold text-amber-800 hover:underline text-left cursor-pointer"
                            >
                              {p.invoiceNumber}
                            </button>
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 min-w-[115px]">{p.supplierName}</td>
                          <td className="px-3 sm:px-4 py-2.5 text-xs text-slate-700 min-w-[160px]">
                            {itemsSummary}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                            {formatINR(p.totalAmount)}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatINR(p.paidAmount)}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 text-xs font-semibold whitespace-nowrap">
                            <span
                              className={
                                p.paymentStatus === 'Paid'
                                  ? 'text-emerald-700'
                                  : p.paymentStatus === 'Partial'
                                    ? 'text-amber-700'
                                    : 'text-red-700'
                              }
                            >
                              {p.paymentStatus}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SUPPLIERS & LEDGER */}
      {tab === 'suppliers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 font-bold text-sm text-slate-900">
              Suppliers ({activeSuppliers.length})
            </div>
            {activeSuppliers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">No suppliers added yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeSuppliers.map((s) => {
                  const bal = calculateSupplierBalance(data.supplierLedger.filter((l) => l.supplierId === s.id));
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedSupplierId(s.id)}
                      className={`w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer ${
                        selectedSupplierId === s.id ? 'bg-amber-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{s.name}</div>
                        <div className="text-xs font-mono text-slate-500">{s.mobile}</div>
                      </div>
                      <div className="text-right">
                        <div className={`text-xs font-mono font-bold tabular-nums ${bal.pendingBalance > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                          {bal.pendingBalance > 0 ? `Payable ${formatINR(bal.pendingBalance)}` : 'Settled'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            {!selectedSupplier ? (
              <p className="text-sm text-slate-500 text-center py-8">Select a supplier to view purchases, payments, and ledger.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{selectedSupplier.name}</h3>
                    <p className="text-xs font-mono text-slate-500">
                      {selectedSupplier.mobile} {selectedSupplier.address ? `· ${selectedSupplier.address}` : ''}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPayModalSup(selectedSupplier)}
                      className="h-9 px-3 rounded-lg bg-amber-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <IndianRupee className="w-3.5 h-3.5" /> Record Payment
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void exportSupplierStatementPDF(
                          selectedSupplier,
                          selectedSupplierLedger,
                          selectedSupplierBalance,
                          data.settings
                        )
                      }
                      className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <FileDown className="w-3.5 h-3.5" /> PDF
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await softDeleteRecord('suppliers', selectedSupplier.id, selectedSupplier.name);
                        setSelectedSupplierId(null);
                      }}
                      className="h-9 px-2.5 rounded-lg border border-red-200 text-red-700 text-xs"
                      aria-label={`Trash supplier ${selectedSupplier.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Total Purchases</div>
                    <div className="font-mono font-bold tabular-nums">{formatINR(selectedSupplierBalance.totalPurchases)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Payments Made</div>
                    <div className="font-mono font-bold text-emerald-700 tabular-nums">{formatINR(selectedSupplierBalance.totalPaid)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Pending Payable</div>
                    <div className="font-mono font-bold text-red-700 tabular-nums">{formatINR(selectedSupplierBalance.pendingBalance)}</div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Type / Ref</th>
                        <th className="px-3 py-2 text-right">Purchase (+)</th>
                        <th className="px-3 py-2 text-right">Paid (-)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedSupplierLedger.map((l) => (
                        <tr key={l.id}>
                          <td className="px-3 py-2 whitespace-nowrap">{formatISTDateLabel(l.date)}</td>
                          <td className="px-3 py-2">
                            <span className="capitalize">{l.type}</span>
                            {l.reference ? ` (${l.reference})` : ''}
                            {l.mode ? ` · ${l.mode.toUpperCase()}` : ''}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-red-700">{l.debit > 0 ? formatINR(l.debit) : '-'}</td>
                          <td className="px-3 py-2 text-right font-mono text-emerald-700">{l.credit > 0 ? formatINR(l.credit) : '-'}</td>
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

      {/* Add Supplier Modal */}
      {supModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Add Supplier">
          <form onSubmit={handleSaveSupplier} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Add Supplier</h3>
              <button type="button" onClick={() => setSupModalOpen(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <div>
              <label htmlFor="sup-name" className="block text-xs font-medium text-slate-700 mb-1">Supplier Name *</label>
              <input id="sup-name" type="text" required value={sName} onChange={(e) => setSName(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label htmlFor="sup-mob" className="block text-xs font-medium text-slate-700 mb-1">Mobile *</label>
              <input id="sup-mob" type="tel" required value={sMobile} onChange={(e) => setSMobile(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="sup-addr" className="block text-xs font-medium text-slate-700 mb-1">Address</label>
              <input id="sup-addr" type="text" value={sAddress} onChange={(e) => setSAddress(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label htmlFor="sup-notes" className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
              <input id="sup-notes" type="text" value={sNotes} onChange={(e) => setSNotes(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSupModalOpen(false)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold">Cancel</button>
              <button type="submit" className="h-10 px-5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer">Save Supplier</button>
            </div>
          </form>
        </div>
      )}

      {/* Supplier Payment Modal */}
      {payModalSup && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Record Supplier Payment">
          <form onSubmit={handleSupplierPayment} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Pay Supplier · {payModalSup.name}</h3>
              <button type="button" onClick={() => setPayModalSup(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <div>
              <label htmlFor="sp-amt" className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
              <input id="sp-amt" type="number" min={1} required value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm" />
            </div>
            <div>
              <label htmlFor="sp-mode" className="block text-xs font-medium text-slate-700 mb-1">Payment Mode</label>
              <select id="sp-mode" value={payMode} onChange={(e) => setPayMode(e.target.value as 'cash' | 'upi' | 'card')} className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm">
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
              </select>
            </div>
            <div>
              <label htmlFor="sp-ref" className="block text-xs font-medium text-slate-700 mb-1">Reference / UTR / Bill No</label>
              <input id="sp-ref" type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label htmlFor="sp-notes" className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
              <input id="sp-notes" type="text" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayModalSup(null)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold">Cancel</button>
              <button type="submit" className="h-10 px-5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer">Save Payment</button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Add New Spare Part Modal */}
      {partModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add New Spare Part"
        >
          <form
            onSubmit={handleQuickAddPart}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-3.5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Add New Spare Part</h3>
              <button
                type="button"
                onClick={() => setPartModalOpen(false)}
                aria-label="Close"
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label htmlFor="qp-name" className="block text-xs font-medium text-slate-700 mb-1">
                Part Name *
              </label>
              <input
                id="qp-name"
                type="text"
                required
                value={npName}
                onChange={(e) => setNpName(e.target.value)}
                placeholder="e.g. Rear Brake Cable"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label htmlFor="qp-model" className="block text-xs font-medium text-slate-700 mb-1">
                Compatible Vehicle Model
              </label>
              <input
                id="qp-model"
                type="text"
                list="quick-part-models"
                value={npModel}
                onChange={(e) => setNpModel(e.target.value)}
                placeholder="e.g. Bajaj RE Compact"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
              <datalist id="quick-part-models">
                {data.settings.vehicleModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="qp-buy" className="block text-xs font-medium text-slate-700 mb-1">
                  Purchase Rate (₹) *
                </label>
                <NumericInput
                  id="qp-buy"
                  ariaLabel="New part purchase rate"
                  value={npPurchaseRate}
                  min={0}
                  allowDecimal={true}
                  onValueChange={setNpPurchaseRate}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="qp-sell" className="block text-xs font-medium text-slate-700 mb-1">
                  Selling Price (₹) *
                </label>
                <NumericInput
                  id="qp-sell"
                  ariaLabel="New part selling price"
                  value={npSellingPrice}
                  min={0}
                  allowDecimal={true}
                  onValueChange={setNpSellingPrice}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="qp-qty" className="block text-xs font-medium text-slate-700 mb-1">
                Quantity *
              </label>
              <NumericInput
                id="qp-qty"
                ariaLabel="New part purchase quantity"
                value={npQty}
                min={1}
                allowDecimal={false}
                onValueChange={setNpQty}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
              />
            </div>

            <p className="text-[11px] text-slate-500">
              Auto-generates product code &amp; barcode and adds this quantity to Available Stock when you save the purchase.
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPartModalOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="quick-add-part-submit"
                className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                Add to Purchase
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Purchase Details Modal */}
      {detailPurchase && (() => {
        const detailItems = getItemsForPurchase(detailPurchase.id, data.purchaseItems);
        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Purchase Details ${detailPurchase.invoiceNumber}`}
            data-testid="purchase-details-modal"
          >
            <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Purchase Details</h3>
                  <p className="text-xs font-mono text-slate-500">
                    Invoice: {detailPurchase.invoiceNumber} · {detailPurchase.paymentStatus}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailPurchase(null)}
                  aria-label="Close Purchase Details"
                  className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {/* Metadata */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div>
                    <div className="text-slate-500">Invoice No</div>
                    <div className="font-mono font-bold text-slate-900 mt-0.5">{detailPurchase.invoiceNumber}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Date</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{formatISTDateLabel(detailPurchase.date)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Supplier</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{detailPurchase.supplierName}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Payment Mode</div>
                    <div className="font-semibold uppercase text-slate-900 mt-0.5">{detailPurchase.paymentMode}</div>
                  </div>
                </div>

                {/* Full Itemized Table */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="w-full overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm text-left">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                        <tr>
                          <th className="px-3 py-2.5 font-medium">Part Name</th>
                          <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Qty</th>
                          <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Purchase Rate</th>
                          <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detailItems.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="px-3 py-5 text-center text-xs text-slate-500">
                              No line items recorded for this purchase.
                            </td>
                          </tr>
                        ) : (
                          detailItems.map((it) => (
                            <tr key={it.id}>
                              <td className="px-3 py-2.5 font-medium text-slate-900">{it.productName}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">{it.qty}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatINR(it.purchaseRate)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                {formatINR(it.lineTotal)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Totals & Payment Summary */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5 text-xs sm:text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Subtotal</span>
                    <span className="font-mono tabular-nums">{formatINR(detailPurchase.subtotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Discount</span>
                    <span className="font-mono tabular-nums text-emerald-700">
                      {detailPurchase.discount > 0 ? `-${formatINR(detailPurchase.discount)}` : formatINR(0)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Transport / Other Charges</span>
                    <span className="font-mono tabular-nums">
                      {detailPurchase.otherCharges > 0 ? `+${formatINR(detailPurchase.otherCharges)}` : formatINR(0)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-300 text-sm sm:text-base font-bold text-slate-900">
                    <span>Grand Total</span>
                    <span className="font-mono tabular-nums">{formatINR(detailPurchase.totalAmount)}</span>
                  </div>
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-600">Paid Amount</span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      {formatINR(detailPurchase.paidAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Pending Balance</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        detailPurchase.pendingAmount > 0 ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {formatINR(detailPurchase.pendingAmount)}
                    </span>
                  </div>
                  {detailPurchase.notes && (
                    <div className="pt-2 border-t border-slate-200 text-xs text-slate-600">
                      <span className="font-semibold text-slate-700">Notes:</span> {detailPurchase.notes}
                    </div>
                  )}
                </div>
              </div>

              <div className="px-4 sm:px-5 py-3 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setDetailPurchase(null)}
                  className="h-10 px-5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
