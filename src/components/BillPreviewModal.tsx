import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Printer,
  FileDown,
  MessageCircle,
  Image as ImageIcon,
  RotateCcw,
  Ban,
  ArrowRight,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Bill, BillItem } from '../types';
import { formatINR, formatISTDateTime } from '../utils/timezone';
import {
  buildBillPDFBlob,
  exportBillPDF,
  preloadPdfFonts,
  shareBillPdfWithFeedback,
} from '../utils/pdfExport';
import { renderBillToPngBlobSync, shareBillPngWithFeedback } from '../utils/billImageExport';
import { formatOwnerMobileLine } from '../utils/shopCloudConfig';

interface BillPreviewModalProps {
  bill: Bill;
  items: BillItem[];
  onClose: () => void;
  onConvertEstimate?: (bill: Bill, items: BillItem[]) => void;
}

export const BillPreviewModal: React.FC<BillPreviewModalProps> = ({
  bill,
  items,
  onClose,
  onConvertEstimate,
}) => {
  const { data, isOwner, returnOrCancelBill, softDeleteRecord, notify } = useApp();
  const [layout, setLayout] = useState<'thermal_80' | 'thermal_58' | 'a4'>(data.settings.printLayout);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [showReturnModal, setShowReturnModal] = useState<'return' | 'cancel' | null>(null);
  const [reason, setReason] = useState('');
  const [saleableMap, setSaleableMap] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(items.map((it) => [it.id, true]))
  );
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, number>>(() =>
    Object.fromEntries(items.map((it) => [it.id, it.qty]))
  );
  const [busy, setBusy] = useState(false);

  // Pre-warm PDF fonts + PNG/PDF blobs in the background when the modal opens so
  // tapping "Share Image (PNG)" or "WhatsApp PDF" calls navigator.share() synchronously
  // in the exact user tap event without ever losing browser user-gesture activation.
  const preparedPngBlobRef = useRef<Blob | null>(null);
  const preparedPdfBlobRef = useRef<Blob | null>(null);

  useEffect(() => {
    let cancelled = false;
    preparedPngBlobRef.current = null;
    preparedPdfBlobRef.current = null;

    // Pre-generate PNG blob quickly off the click path
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      try {
        preparedPngBlobRef.current = renderBillToPngBlobSync(bill, items, data.settings);
      } catch {
        preparedPngBlobRef.current = null;
      }
    }, 0);

    // Preload DejaVu fonts and pre-generate full ₹-enabled Bill PDF blob
    void preloadPdfFonts()
      .then(() => buildBillPDFBlob(bill, items, data.settings))
      .then((blob) => {
        if (!cancelled) {
          preparedPdfBlobRef.current = blob;
        }
      })
      .catch(() => {
        if (!cancelled) {
          preparedPdfBlobRef.current = null;
        }
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [bill, items, data.settings]);

  // Only show Qty column when at least one Spare Part is present; Labour & Outside Work never display Qty
  const hasParts = items.some((it) => it.type === 'part');

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportBillPDF(bill, items, data.settings);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not export Bill PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleWhatsAppSharePdf = () => {
    void shareBillPdfWithFeedback(
      bill,
      items,
      data.settings,
      notify,
      preparedPdfBlobRef.current
    );
  };

  const handleSharePng = () => {
    void shareBillPngWithFeedback(
      bill,
      items,
      data.settings,
      notify,
      preparedPngBlobRef.current
    );
  };

  const handleReturnOrCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showReturnModal) return;
    if (!reason.trim()) {
      notify('error', 'Please enter a reason for return/cancellation.');
      return;
    }
    setBusy(true);
    try {
      const returnItems = items
        .map((it) => {
          const qty = showReturnModal === 'cancel' ? it.qty : Math.min(it.qty, Math.max(0, Number(returnQtyMap[it.id]) || 0));
          const unitShare = it.qty > 0 ? it.lineTotal / it.qty : 0;
          return {
            billItemId: it.id,
            productId: it.productId,
            name: it.name,
            qty,
            saleable: showReturnModal === 'cancel' ? true : saleableMap[it.id] !== false,
            refundAmount: Math.round(unitShare * qty * 100) / 100,
          };
        })
        .filter((x) => x.qty > 0);

      await returnOrCancelBill({
        billId: bill.id,
        action: showReturnModal,
        returnItems,
        reason: reason.trim(),
      });
      setShowReturnModal(null);
      onClose();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Bill Preview ${bill.billNumber}`}
    >
      <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Top Controls */}
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 font-mono">{bill.billNumber}</h3>
            <span className="text-xs text-slate-500">
              · {bill.isEstimate ? 'Estimate' : bill.isGst ? 'GST Invoice' : 'Cash Memo'} · {bill.paymentStatus}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg text-xs">
              {([
                ['thermal_58', '58mm'],
                ['thermal_80', '80mm'],
                ['a4', 'A4'],
              ] as const).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setLayout(val)}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    layout === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Bill Preview"
              className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Print ({layout === 'a4' ? 'A4' : 'Thermal'})
          </button>

          <button
            type="button"
            disabled={exportingPdf}
            onClick={handleExportPdf}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <FileDown className="w-3.5 h-3.5" /> {exportingPdf ? 'Generating...' : 'Export PDF'}
          </button>

          <button
            type="button"
            onClick={handleSharePng}
            data-testid="share-bill-png-btn"
            className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <ImageIcon className="w-3.5 h-3.5" /> Share Image (PNG)
          </button>

          <button
            type="button"
            onClick={handleWhatsAppSharePdf}
            data-testid="whatsapp-share-pdf-btn"
            className="h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5" /> WhatsApp PDF
          </button>

          {bill.isEstimate && onConvertEstimate && (
            <button
              type="button"
              onClick={() => onConvertEstimate(bill, items)}
              className="h-9 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" /> Convert to Final Bill
            </button>
          )}

          {!bill.isEstimate && bill.status === 'active' && (
            <>
              <button
                type="button"
                onClick={() => setShowReturnModal('return')}
                className="h-9 px-3 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Return / Exchange
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => setShowReturnModal('cancel')}
                  className="h-9 px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" /> Cancel & Reverse
                </button>
              )}
            </>
          )}

          {isOwner && (
            <button
              type="button"
              onClick={async () => {
                await softDeleteRecord('bills', bill.id, bill.billNumber);
                onClose();
              }}
              className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-red-50 text-red-700 text-xs font-medium flex items-center gap-1 ml-auto cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Trash
            </button>
          )}
        </div>

        {/* Printable Invoice Area — items-start + h-fit shrink-0 keeps Grand Total & Payment Breakup inside white box */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100 flex justify-center items-start">
          <div
            id="printable-area"
            className={`bg-white border border-slate-200 shadow-xs text-slate-900 h-fit shrink-0 ${
              layout === 'thermal_58'
                ? 'w-[260px] p-3.5 pb-5 text-[11px] font-mono'
                : layout === 'thermal_80'
                  ? 'w-[340px] p-4 pb-5 text-xs font-mono'
                  : 'w-full max-w-2xl p-6 pb-7 text-sm'
            }`}
          >
            {/* Header */}
            <div className={layout === 'a4' ? 'flex justify-between items-start border-b border-slate-200 pb-4' : 'text-center border-b border-dashed border-slate-400 pb-2.5'}>
              <div>
                <div className={layout === 'a4' ? 'text-xl font-bold' : 'text-sm font-bold uppercase'}>
                  {data.settings.garageName}
                </div>
                {data.settings.address && (
                  <div className="text-slate-600 mt-0.5">{data.settings.address}</div>
                )}
                <div className="text-slate-600" data-testid="bill-owner-mobile-line">
                  {formatOwnerMobileLine(data.settings.ownerName, data.settings.mobile, '')}
                </div>
                {bill.isGst && data.settings.gstin && (
                  <div className="font-semibold mt-0.5">GSTIN: {data.settings.gstin}</div>
                )}
              </div>
              <div className={layout === 'a4' ? 'text-right' : 'mt-2 pt-2 border-t border-dashed border-slate-300'}>
                <div className="font-bold">
                  {bill.isEstimate ? 'REPAIR ESTIMATE' : bill.isGst ? 'TAX INVOICE (GST)' : 'CASH MEMO'}
                </div>
                <div className="font-mono font-semibold">{bill.billNumber}</div>
                <div className="text-slate-600">{formatISTDateTime(bill.dateTime)}</div>
                {bill.status !== 'active' && (
                  <div className="font-bold text-red-700 uppercase mt-0.5">{bill.status}</div>
                )}
              </div>
            </div>

            {/* Customer / Vehicle Info */}
            <div className="py-2.5 border-b border-dashed border-slate-300 flex flex-wrap justify-between gap-2">
              <div>
                <div>
                  <span className="text-slate-500">Customer:</span>{' '}
                  <span className="font-semibold">{bill.customerName}</span>
                </div>
                {bill.customerMobile && (
                  <div>
                    <span className="text-slate-500">Mobile:</span> {bill.customerMobile}
                  </div>
                )}
              </div>
              {(bill.vehicleNumber || bill.vehicleModel) && (
                <div className={layout === 'a4' ? 'text-right' : ''}>
                  <div>
                    <span className="text-slate-500">Vehicle:</span>{' '}
                    <span className="font-semibold font-mono">{bill.vehicleNumber || '-'}</span>
                  </div>
                  {bill.vehicleModel && <div className="text-slate-600">{bill.vehicleModel}</div>}
                </div>
              )}
            </div>

            {/* Items Table — Qty shown strictly for Spare Parts */}
            <table className="w-full my-3 border-collapse">
              <thead>
                <tr className="border-b border-slate-300 text-left text-slate-600">
                  <th className="py-1 pr-2">Item / Work</th>
                  {hasParts && <th className="py-1 px-1 text-right">Qty</th>}
                  <th className="py-1 px-1 text-right">Rate</th>
                  {bill.isGst && <th className="py-1 px-1 text-right">GST</th>}
                  <th className="py-1 pl-1 text-right">Amt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((it) => (
                  <tr key={it.id}>
                    <td className="py-1.5 pr-2">
                      <div className="font-medium">{it.name}</div>
                      {it.discount > 0 && (
                        <div className="text-[10px] text-slate-500">Disc: -{formatINR(it.discount)}</div>
                      )}
                    </td>
                    {hasParts && (
                      <td className="py-1.5 px-1 text-right tabular-nums whitespace-nowrap">
                        {it.type === 'part' ? it.qty : '—'}
                      </td>
                    )}
                    <td className="py-1.5 px-1 text-right tabular-nums whitespace-nowrap">
                      {formatINR(it.rate)}
                    </td>
                    {bill.isGst && (
                      <td className="py-1.5 px-1 text-right tabular-nums whitespace-nowrap">
                        {it.gstRate}%
                      </td>
                    )}
                    <td className="py-1.5 pl-1 text-right font-semibold tabular-nums whitespace-nowrap">
                      {formatINR(it.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals */}
            <div className="border-t border-dashed border-slate-400 pt-2.5 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal</span>
                <span className="tabular-nums">{formatINR(bill.subtotal)}</span>
              </div>
              {bill.itemDiscountTotal + bill.billDiscount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Total Discount</span>
                  <span className="tabular-nums">-{formatINR(bill.itemDiscountTotal + bill.billDiscount)}</span>
                </div>
              )}
              {bill.isGst && (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-600">CGST</span>
                    <span className="tabular-nums">{formatINR(bill.cgstTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">SGST</span>
                    <span className="tabular-nums">{formatINR(bill.sgstTotal)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-base font-bold pt-1 border-t border-slate-300" data-testid="receipt-grand-total">
                <span>Grand Total</span>
                <span className="tabular-nums">{formatINR(bill.grandTotal)}</span>
              </div>
            </div>

            {/* Payment Breakup */}
            {!bill.isEstimate && (
              <div className="mt-3 pt-2.5 border-t border-dashed border-slate-300 space-y-1" data-testid="receipt-payment-breakup">
                <div className="font-semibold text-slate-700">Payment Breakup ({bill.paymentStatus})</div>
                <div className="grid grid-cols-2 gap-1 text-slate-600">
                  <span>Cash: {formatINR(bill.paymentBreakup.cash)}</span>
                  <span>
                    UPI: {formatINR(bill.paymentBreakup.upi)}
                    {bill.paymentBreakup.upi > 0
                      ? bill.paymentBreakup.upiVerified
                        ? ' (Verified)'
                        : ' (Unverified)'
                      : ''}
                  </span>
                  <span>Card: {formatINR(bill.paymentBreakup.card)}</span>
                  <span className="font-semibold text-slate-900">
                    Paid: {formatINR(bill.paidAmount)}
                  </span>
                </div>
                {bill.pendingAmount > 0 && (
                  <div className="font-bold text-red-700">
                    Pending / Udhari Balance: {formatINR(bill.pendingAmount)}
                  </div>
                )}
              </div>
            )}

            {/* Footer */}
            <div className="mt-4 pt-2.5 border-t border-dashed border-slate-300 text-center text-slate-500 text-[10px]">
              <div>{data.settings.invoiceFooter}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Return / Exchange or Cancel Reversal Dialog */}
      {showReturnModal && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleReturnOrCancel}
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 shadow-xl space-y-4"
          >
            <h4 className="text-base font-bold text-slate-900">
              {showReturnModal === 'cancel' ? 'Cancel Bill & Reverse Stock/Ledger' : 'Return / Exchange Items'}
            </h4>
            <p className="text-xs text-slate-600">
              Original bill history is preserved. Reversal entries will be created automatically in Stock Movements and Customer Ledger.
            </p>

            {showReturnModal === 'return' && (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {items.map((it) => (
                  <div key={it.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900 truncate">{it.name}</div>
                      <div className="text-slate-500">
                        {it.type === 'part' ? `Billed Qty: ${it.qty}` : `Amount: ${formatINR(it.lineTotal)}`}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={it.qty}
                      value={returnQtyMap[it.id] ?? 0}
                      onChange={(e) =>
                        setReturnQtyMap((prev) => ({
                          ...prev,
                          [it.id]: Math.max(0, Math.min(it.qty, Number(e.target.value) || 0)),
                        }))
                      }
                      aria-label={`Return quantity for ${it.name}`}
                      className="w-16 h-8 px-2 rounded border border-slate-300 font-mono text-center"
                    />
                    {it.type === 'part' && (
                      <label className="flex items-center gap-1 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={saleableMap[it.id] !== false}
                          onChange={(e) =>
                            setSaleableMap((prev) => ({ ...prev, [it.id]: e.target.checked }))
                          }
                        />
                        <span>Saleable</span>
                      </label>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div>
              <label htmlFor="reversal-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Mandatory Reason
              </label>
              <input
                id="reversal-reason"
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Wrong part size / customer cancelled job"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReturnModal(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                {busy ? 'Processing...' : showReturnModal === 'cancel' ? 'Confirm Cancel' : 'Confirm Return'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
