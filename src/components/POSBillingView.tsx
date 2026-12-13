import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Camera,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  QrCode,
  Search,
  Trash2,
  CheckCircle2,
  AlertCircle,
  FileText,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useVoiceSearch } from '../hooks/useVoiceSearch';
import { generateId } from '../db/database';
import type { Bill, BillItem, BillMode, HeldBill, Product } from '../types';
import { calculateBillTotals, type DraftLineInput, evaluatePaymentBreakup } from '../utils/calculations';
import { getFastMovingParts, getPosDropdownParts } from '../utils/posPartHelpers';
import { formatINR, getISTDateString } from '../utils/timezone';
import { CameraScannerModal } from './BarcodeTools';
import { NumericInput } from './NumericInput';

export const POSBillingView: React.FC = () => {
  const {
    data,
    currentUser,
    lang,
    t,
    isOwner,
    notify,
    saveSettings,
    createBill,
    saveCustomer,
    saveVehicle,
    saveHeldBill,
    deleteHeldBill,
    jobCardToBill,
    setJobCardToBill,
    setBillToPreview,
    posQuickAction,
    setPosQuickAction,
  } = useApp();

  const [isGst, setIsGst] = useState<boolean>(
    data.settings.gstEnabled && data.settings.defaultBillType === 'gst'
  );
  const [isEstimate, setIsEstimate] = useState<boolean>(false);
  const [transactionId, setTransactionId] = useState<string>(() => generateId('tx'));

  // Customer Details (Customer Name starts empty with Walk-in Customer placeholder & fallback on save)
  const [customerId, setCustomerId] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerMobile, setCustomerMobile] = useState<string>('');
  const [vehicleId, setVehicleId] = useState<string>('');
  const [vehicleNumber, setVehicleNumber] = useState<string>('');
  const [vehicleModel, setVehicleModel] = useState<string>('');
  const [linkedJobCardId, setLinkedJobCardId] = useState<string | undefined>(undefined);

  // Search / Barcode
  const [partQuery, setPartQuery] = useState('');
  const [partDropdownOpen, setPartDropdownOpen] = useState(false);
  const partSearchBoxRef = useRef<HTMLDivElement | null>(null);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  // Cart Items
  const [items, setItems] = useState<DraftLineInput[]>([]);
  const [billDiscount, setBillDiscount] = useState<number>(0);
  const [notes, setNotes] = useState('');

  // Custom Labour / Outside Work inputs + Inline Quick Button creator
  const [customWorkName, setCustomWorkName] = useState('');
  const [customWorkType, setCustomWorkType] = useState<'labour' | 'outside_work'>('labour');
  const [customWorkRate, setCustomWorkRate] = useState('');
  const [customOutsidePaid, setCustomOutsidePaid] = useState('');
  const [newQuickLabel, setNewQuickLabel] = useState('');
  const [newQuickType, setNewQuickType] = useState<'labour' | 'outside_work'>('labour');
  const customWorkAmtRef = useRef<HTMLInputElement | null>(null);

  // Payment Split State (CRITICAL: upiVerified defaults to FALSE!)
  const [cashAmt, setCashAmt] = useState<string>('');
  const [upiAmt, setUpiAmt] = useState<string>('');
  const [upiVerified, setUpiVerified] = useState<boolean>(false);
  const [cardAmt, setCardAmt] = useState<string>('');
  const [showUpiQr, setShowUpiQr] = useState<boolean>(false);
  const [upiQrDataUrl, setUpiQrDataUrl] = useState<string>('');

  // Tabs for Held Bills / Recent Estimates
  const [showHeldDrawer, setShowHeldDrawer] = useState(false);
  const [showEstimatesDrawer, setShowEstimatesDrawer] = useState(false);

  // Duplicate Bill Protection lock
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);

  const { isSupported: voiceSupported, listening, startListening, stopListening } = useVoiceSearch(
    lang,
    (transcript) => {
      setPartQuery(transcript);
      setPartDropdownOpen(true);
    }
  );

  // Close the spare-parts dropdown cleanly when tapping outside or pressing Escape
  useEffect(() => {
    if (!partDropdownOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (partSearchBoxRef.current && !partSearchBoxRef.current.contains(e.target as Node)) {
        setPartDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPartDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [partDropdownOpen]);

  // Clear posQuickAction handoff (unified screen already contains both Parts & Repair)
  useEffect(() => {
    if (posQuickAction) {
      setPosQuickAction(null);
    }
  }, [posQuickAction, setPosQuickAction]);

  // Handle Job Card -> Unified Bill handoff
  useEffect(() => {
    if (jobCardToBill) {
      setIsEstimate(false);
      setCustomerId(jobCardToBill.customerId);
      setCustomerName(jobCardToBill.customerName);
      setCustomerMobile(jobCardToBill.customerMobile);
      setVehicleId(jobCardToBill.vehicleId ?? '');
      setVehicleNumber(jobCardToBill.vehicleNumber);
      setVehicleModel(jobCardToBill.vehicleModel);
      setLinkedJobCardId(jobCardToBill.id);

      const prefillLines: DraftLineInput[] = [];
      if (jobCardToBill.estLabour > 0) {
        prefillLines.push({
          id: generateId('line'),
          type: 'labour',
          name: `Repair Labour (${jobCardToBill.complaint.slice(0, 40)})`,
          unit: 'job',
          qty: 1,
          rate: jobCardToBill.estLabour,
          purchaseRate: 0,
          discount: 0,
          gstRate: data.settings.defaultGstSlab,
        });
      }
      if (jobCardToBill.estOutsideWork > 0) {
        prefillLines.push({
          id: generateId('line'),
          type: 'outside_work',
          name: 'Outside Workshop Charges',
          unit: 'job',
          qty: 1,
          rate: jobCardToBill.estOutsideWork,
          purchaseRate: 0,
          discount: 0,
          gstRate: data.settings.defaultGstSlab,
          outsideCostPaid: 0,
        });
      }
      for (const extra of jobCardToBill.extraWorkItems.filter((ew) => ew.approved)) {
        prefillLines.push({
          id: generateId('line'),
          type: 'labour',
          name: `Approved Extra Work: ${extra.description}`,
          unit: 'job',
          qty: 1,
          rate: extra.estimatedCost,
          purchaseRate: 0,
          discount: 0,
          gstRate: data.settings.defaultGstSlab,
        });
      }
      setItems(prefillLines);
      setTransactionId(generateId('tx'));
      setJobCardToBill(null);
      notify('info', `Loaded Job Card ${jobCardToBill.jobCardNumber} into Bill.`);
    }
  }, [data.settings.defaultGstSlab, jobCardToBill, notify, setJobCardToBill]);

  const activeProducts = useMemo(
    () => data.products.filter((p) => !p.deletedAt),
    [data.products]
  );
  const activeCustomers = useMemo(
    () => data.customers.filter((c) => !c.deletedAt),
    [data.customers]
  );
  const savedEstimates = useMemo(
    () => data.bills.filter((b) => !b.deletedAt && b.isEstimate),
    [data.bills]
  );

  // Tapping the search input immediately shows ALL available stock parts (scrollable);
  // typing filters by name, code, barcode, or compatible model.
  // CRITICAL PHOTO RULE: Search results show text, code, stock & price ONLY — NEVER product photos!
  const trimmedPartQuery = partQuery.trim();
  const dropdownProducts = useMemo(
    () => getPosDropdownParts(data.products, data.bills, data.billItems, partQuery),
    [data.products, data.bills, data.billItems, partQuery]
  );

  // Top 8 most frequently billed or stocked spare parts for 1-tap quick add
  const fastMovingParts = useMemo(
    () => getFastMovingParts(data.products, data.bills, data.billItems, 8),
    [data.products, data.bills, data.billItems]
  );

  const cartQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of items) {
      if (line.type === 'part' && line.productId) {
        map.set(line.productId, (map.get(line.productId) ?? 0) + line.qty);
      }
    }
    return map;
  }, [items]);

  const totals = useMemo(
    () => calculateBillTotals(items, billDiscount, isGst),
    [items, billDiscount, isGst]
  );

  const paymentEval = useMemo(
    () =>
      evaluatePaymentBreakup(totals.grandTotal, {
        cash: Number(cashAmt) || 0,
        upi: Number(upiAmt) || 0,
        upiVerified,
        card: Number(cardAmt) || 0,
        credit: 0,
      }),
    [totals.grandTotal, cashAmt, upiAmt, upiVerified, cardAmt]
  );

  // Derive bill mode automatically from bill contents & vehicle details
  const derivedMode: BillMode = useMemo(() => {
    const hasWork = items.some((i) => i.type === 'labour' || i.type === 'outside_work');
    return hasWork || Boolean(vehicleNumber.trim()) || Boolean(linkedJobCardId) ? 'repair' : 'parts';
  }, [items, linkedJobCardId, vehicleNumber]);

  // Generate dynamic UPI QR image whenever QR panel is shown
  useEffect(() => {
    const amountForQr = Number(upiAmt) > 0 ? Number(upiAmt) : totals.grandTotal;
    const configuredUpiId = (data.settings.upiId || '').trim();
    if (!showUpiQr || amountForQr <= 0 || !configuredUpiId) {
      setUpiQrDataUrl('');
      return;
    }
    const pa = encodeURIComponent(configuredUpiId);
    const pn = encodeURIComponent(data.settings.garageName || 'Auto Garage');
    const upiUri = `upi://pay?pa=${pa}&pn=${pn}&am=${amountForQr.toFixed(2)}&cu=INR`;
    QRCode.toDataURL(upiUri, { width: 200, margin: 1 })
      .then((url) => setUpiQrDataUrl(url))
      .catch(() => setUpiQrDataUrl(''));
  }, [showUpiQr, upiAmt, totals.grandTotal, data.settings.upiId, data.settings.garageName]);

  const addProductToCart = (prod: Product) => {
    const allowNeg = isOwner && data.settings.allowNegativeStockOverride;
    const existing = items.find((i) => i.type === 'part' && i.productId === prod.id);
    const nextQty = (existing?.qty ?? 0) + 1;

    if (!isEstimate && nextQty > prod.stock && !allowNeg) {
      notify('error', `Insufficient stock for ${prod.name} (Available: ${prod.stock}).`);
      return;
    }

    if (existing) {
      setItems((prev) =>
        prev.map((i) => (i.id === existing.id ? { ...i, qty: nextQty } : i))
      );
    } else {
      setItems((prev) => [
        ...prev,
        {
          id: generateId('line'),
          type: 'part',
          productId: prod.id,
          name: prod.name,
          barcode: prod.barcode,
          unit: prod.unit,
          qty: 1,
          rate: prod.sellingPrice,
          purchaseRate: prod.purchasePrice,
          discount: 0,
          gstRate: prod.gstSlab || data.settings.defaultGstSlab,
        },
      ]);
    }
  };

  const handleBarcodeLookup = (codeRaw: string) => {
    const code = codeRaw.trim().toLowerCase();
    if (!code) return;
    const found = activeProducts.find(
      (p) => p.barcode.toLowerCase() === code || p.internalCode.toLowerCase() === code
    );
    if (!found) {
      notify('error', `No product found for barcode "${codeRaw}".`);
      return;
    }
    addProductToCart(found);
    setBarcodeInput('');
    notify('success', `Added ${found.name} (${formatINR(found.sellingPrice)})`);
  };

  const addWorkLine = (label: string, rate: number, type: 'labour' | 'outside_work', outsideCostPaid = 0) => {
    setItems((prev) => [
      ...prev,
      {
        id: generateId('line'),
        type,
        name: label,
        unit: 'job',
        qty: 1,
        rate,
        purchaseRate: 0,
        discount: 0,
        gstRate: data.settings.defaultGstSlab,
        outsideCostPaid,
      },
    ]);
  };

  const handleSelectQuickButton = (label: string, type: 'labour' | 'outside_work') => {
    setCustomWorkName(label);
    setCustomWorkType(type);
    setCustomWorkRate('');
    setCustomOutsidePaid('');
    requestAnimationFrame(() => {
      customWorkAmtRef.current?.focus();
    });
  };

  const handleAddCustomQuickButton = async () => {
    const label = newQuickLabel.trim();
    if (!label) {
      notify('error', 'Enter a work name for the quick button.');
      return;
    }
    const nextSettings = {
      ...data.settings,
      repairQuickButtons: [
        ...data.settings.repairQuickButtons,
        { id: generateId('rq'), label, rate: 0, type: newQuickType },
      ],
    };
    await saveSettings(nextSettings);
    setNewQuickLabel('');
  };

  const handleRemoveQuickButton = async (id: string) => {
    const nextSettings = {
      ...data.settings,
      repairQuickButtons: data.settings.repairQuickButtons.filter((b) => b.id !== id),
    };
    await saveSettings(nextSettings);
  };

  const updateLine = (id: string, patch: Partial<DraftLineInput>) => {
    const allowNeg = isOwner && data.settings.allowNegativeStockOverride;
    let clampedPatch = patch;
    let stockErrorMessage: string | null = null;

    const currentLine = items.find((l) => l.id === id);
    if (
      currentLine &&
      patch.qty !== undefined &&
      currentLine.type === 'part' &&
      currentLine.productId &&
      !isEstimate &&
      !allowNeg
    ) {
      const prod = activeProducts.find((p) => p.id === currentLine.productId);
      if (prod && patch.qty > prod.stock) {
        stockErrorMessage = `Max available stock for ${prod.name} is ${prod.stock}.`;
        clampedPatch = { ...patch, qty: prod.stock };
      }
    }

    setItems((prev) =>
      prev.map((line) => (line.id === id ? { ...line, ...clampedPatch } : line))
    );

    if (stockErrorMessage) {
      notify('error', stockErrorMessage);
    }
  };

  const resetBillDraft = () => {
    setCustomerId('');
    setCustomerName('');
    setCustomerMobile('');
    setVehicleId('');
    setVehicleNumber('');
    setVehicleModel('');
    setItems([]);
    setBillDiscount(0);
    setCashAmt('');
    setUpiAmt('');
    setUpiVerified(false);
    setCardAmt('');
    setShowUpiQr(false);
    setNotes('');
    setLinkedJobCardId(undefined);
    setIsEstimate(false);
    setTransactionId(generateId('tx'));
  };

  const handleQuickPayMode = (quickMode: 'cash' | 'upi' | 'card' | 'credit') => {
    const totalStr = totals.grandTotal > 0 ? String(totals.grandTotal) : '';
    if (quickMode === 'cash') {
      setCashAmt(totalStr);
      setUpiAmt('');
      setUpiVerified(false);
      setCardAmt('');
      setShowUpiQr(false);
    } else if (quickMode === 'upi') {
      setCashAmt('');
      setUpiAmt(totalStr);
      setUpiVerified(false); // Never auto-mark verified just by selecting UPI!
      setCardAmt('');
      setShowUpiQr(true);
    } else if (quickMode === 'card') {
      setCashAmt('');
      setUpiAmt('');
      setUpiVerified(false);
      setCardAmt(totalStr);
      setShowUpiQr(false);
    } else {
      setCashAmt('');
      setUpiAmt('');
      setUpiVerified(false);
      setCardAmt('');
      setShowUpiQr(false);
    }
  };

  const handleHoldBill = async () => {
    if (items.length === 0) {
      notify('error', 'Add at least one item before holding the bill.');
      return;
    }
    const held: HeldBill = {
      id: generateId('hold'),
      label: `${customerName.trim() || 'Walk-in Customer'}${vehicleNumber ? ` (${vehicleNumber})` : ''} · ${formatINR(totals.grandTotal)}`,
      savedAt: new Date().toISOString(),
      mode: derivedMode,
      isEstimate,
      isGst,
      customerId: customerId || undefined,
      customerName: customerName.trim(),
      customerMobile,
      vehicleId: vehicleId || undefined,
      vehicleNumber,
      vehicleModel,
      jobCardId: linkedJobCardId,
      billDiscount,
      notes,
      items: totals.items,
    };
    await saveHeldBill(held);
    resetBillDraft();
  };

  const resumeHeld = async (held: HeldBill) => {
    setIsEstimate(held.isEstimate);
    setIsGst(held.isGst);
    setCustomerId(held.customerId ?? '');
    setCustomerName(held.customerName === 'Walk-in Customer' ? '' : held.customerName);
    setCustomerMobile(held.customerMobile);
    setVehicleId(held.vehicleId ?? '');
    setVehicleNumber(held.vehicleNumber ?? '');
    setVehicleModel(held.vehicleModel ?? '');
    setLinkedJobCardId(held.jobCardId);
    setBillDiscount(held.billDiscount);
    setNotes(held.notes ?? '');
    setItems(held.items);
    setTransactionId(generateId('tx'));
    await deleteHeldBill(held.id);
    setShowHeldDrawer(false);
    notify('info', 'Held bill resumed.');
  };

  const loadEstimateAsFinalBill = (est: Bill) => {
    const estItems = data.billItems.filter((i) => i.billId === est.id);
    setIsEstimate(false);
    setIsGst(est.isGst);
    setCustomerId(est.customerId ?? '');
    setCustomerName(est.customerName === 'Walk-in Customer' ? '' : est.customerName);
    setCustomerMobile(est.customerMobile);
    setVehicleId(est.vehicleId ?? '');
    setVehicleNumber(est.vehicleNumber ?? '');
    setVehicleModel(est.vehicleModel ?? '');
    setLinkedJobCardId(est.jobCardId);
    setBillDiscount(est.billDiscount);
    setNotes(`Converted from Estimate ${est.billNumber}`);
    setItems(
      estItems.map((i) => ({
        id: generateId('line'),
        type: i.type,
        productId: i.productId,
        name: i.name,
        barcode: i.barcode,
        unit: i.unit,
        qty: i.type === 'part' ? Math.max(1, i.qty) : 1,
        rate: i.rate,
        purchaseRate: i.purchaseRate,
        discount: i.discount,
        gstRate: i.gstRate,
        outsideCostPaid: i.outsideCostPaid,
      }))
    );
    setTransactionId(generateId('tx'));
    setShowEstimatesDrawer(false);
    notify('info', `Loaded Estimate ${est.billNumber} ready to save as Final Bill.`);
  };

  const handleSaveBill = async (saveAsEstimate: boolean) => {
    if (savingRef.current) return; // Duplicate-click guard
    if (items.length === 0) {
      notify('error', 'Please add at least one product or repair service.');
      return;
    }

    // Normalize any empty / <1 part Qty safely to 1 on save, and keep labour/outside qty = 1
    const normalizedItems: DraftLineInput[] = items.map((it) => ({
      ...it,
      qty: it.type === 'part' ? Math.max(1, Number(it.qty) || 1) : 1,
    }));
    const finalTotals = calculateBillTotals(normalizedItems, billDiscount, isGst);
    const finalPayEval = evaluatePaymentBreakup(finalTotals.grandTotal, {
      cash: Number(cashAmt) || 0,
      upi: Number(upiAmt) || 0,
      upiVerified,
      card: Number(cardAmt) || 0,
      credit: 0,
    });

    // If unpaid credit > 0 on final bill, require a real customer name + mobile so Khata ledger links cleanly
    if (!saveAsEstimate && finalPayEval.remainingBalance > 0) {
      if (!customerId && (!customerName.trim() || customerName.trim() === 'Walk-in Customer' || !customerMobile.trim())) {
        notify('error', 'Select or enter Customer Name & Mobile Number for Credit / Udhari bills.');
        return;
      }
    }

    savingRef.current = true;
    setSaving(true);
    try {
      let resolvedCustomerId = customerId;
      let resolvedVehicleId = vehicleId;

      // Auto-create customer record if user typed a new customer name + mobile
      if (!resolvedCustomerId && customerName.trim() && customerName.trim() !== 'Walk-in Customer' && customerMobile.trim()) {
        const existingCust = activeCustomers.find((c) => c.mobile === customerMobile.trim());
        if (existingCust) {
          resolvedCustomerId = existingCust.id;
        } else {
          const created = await saveCustomer({
            name: customerName.trim(),
            mobile: customerMobile.trim(),
          });
          resolvedCustomerId = created.id;
        }
      }

      // Preserve vehicle link if carried over from a Job Card
      if (resolvedCustomerId && vehicleNumber.trim() && !resolvedVehicleId) {
        const existingVeh = data.vehicles.find(
          (v) => !v.deletedAt && v.vehicleNumber.toUpperCase() === vehicleNumber.trim().toUpperCase()
        );
        if (existingVeh) {
          resolvedVehicleId = existingVeh.id;
        } else {
          const createdVeh = await saveVehicle({
            customerId: resolvedCustomerId,
            vehicleNumber: vehicleNumber.trim().toUpperCase(),
            model: vehicleModel || 'Bajaj RE',
          });
          resolvedVehicleId = createdVeh.id;
        }
      }

      const now = new Date().toISOString();
      const today = getISTDateString();
      const seqNum = data.bills.length + 1;
      const prefix = saveAsEstimate ? 'EST' : data.settings.billPrefix || 'SG';
      const billNumber = `${prefix}-${today.replace(/-/g, '').slice(2)}-${String(seqNum).padStart(4, '0')}`;
      const billId = generateId('bill');

      const finalBill: Bill = {
        id: billId,
        transactionId,
        billNumber,
        date: today,
        dateTime: now,
        mode: derivedMode,
        isEstimate: saveAsEstimate,
        isGst,
        customerId: resolvedCustomerId || undefined,
        customerName: customerName.trim() || 'Walk-in Customer',
        customerMobile: customerMobile.trim(),
        vehicleId: resolvedVehicleId || undefined,
        vehicleNumber: vehicleNumber.trim() ? vehicleNumber.trim().toUpperCase() : undefined,
        vehicleModel: vehicleModel.trim() || undefined,
        jobCardId: linkedJobCardId,
        subtotal: finalTotals.subtotal,
        itemDiscountTotal: finalTotals.itemDiscountTotal,
        billDiscount: finalTotals.billDiscount,
        taxableAmount: finalTotals.taxableAmount,
        cgstTotal: finalTotals.cgstTotal,
        sgstTotal: finalTotals.sgstTotal,
        gstTotal: finalTotals.gstTotal,
        grandTotal: finalTotals.grandTotal,
        partsIncome: finalTotals.partsIncome,
        labourIncome: finalTotals.labourIncome,
        outsideWorkIncome: finalTotals.outsideWorkIncome,
        partsCostTotal: finalTotals.partsCostTotal,
        outsideWorkCostPaid: finalTotals.outsideWorkCostPaid,
        paidAmount: saveAsEstimate ? 0 : finalPayEval.totalReceived,
        pendingAmount: saveAsEstimate ? finalTotals.grandTotal : finalPayEval.remainingBalance,
        paymentStatus: saveAsEstimate ? 'Unpaid' : finalPayEval.paymentStatus,
        paymentBreakup: {
          cash: saveAsEstimate ? 0 : finalPayEval.cash,
          upi: saveAsEstimate ? 0 : Number(upiAmt) || 0,
          upiVerified: saveAsEstimate ? false : upiVerified,
          card: saveAsEstimate ? 0 : finalPayEval.card,
          credit: saveAsEstimate ? finalTotals.grandTotal : finalPayEval.creditAmount,
        },
        status: 'active',
        notes: notes.trim(),
        createdBy: currentUser?.name ?? 'Owner',
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      const billItems: BillItem[] = finalTotals.items.map((it) => ({
        ...it,
        billId,
      }));

      await createBill(finalBill, billItems);
      setBillToPreview({ bill: finalBill, items: billItems });
      resetBillDraft();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save bill');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top GST, Held & Estimates Control Strip (Unified POS — no Parts vs Repair toggle) */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setIsGst(false)}
            className={`h-9 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              !isGst ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {t('non_gst_memo')}
          </button>
          <button
            type="button"
            onClick={() => setIsGst(true)}
            className={`h-9 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              isGst ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {t('gst_invoice')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHeldDrawer((v) => !v)}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> Held ({data.heldBills.length})
          </button>

          <button
            type="button"
            onClick={() => setShowEstimatesDrawer((v) => !v)}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" /> Estimates ({savedEstimates.length})
          </button>
        </div>
      </div>

      {/* Held Bills Drawer */}
      {showHeldDrawer && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-amber-900">Held Bills</h3>
            <button type="button" onClick={() => setShowHeldDrawer(false)} className="text-xs text-amber-800 underline">
              Close
            </button>
          </div>
          {data.heldBills.length === 0 ? (
            <p className="text-xs text-amber-800">No held bills right now.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {data.heldBills.map((h) => (
                <div key={h.id} className="bg-white border border-amber-200 rounded-lg p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">{h.label}</div>
                    <div className="text-[11px] text-slate-500">{h.items.length} items</div>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => resumeHeld(h)}
                      className="h-8 px-2.5 rounded bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                    >
                      Resume
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteHeldBill(h.id)}
                      aria-label={`Delete held bill ${h.label}`}
                      className="h-8 px-2 rounded border border-slate-200 text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Saved Estimates Drawer */}
      {showEstimatesDrawer && (
        <div className="bg-slate-100 border border-slate-200 rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">Saved Estimates</h3>
            <button type="button" onClick={() => setShowEstimatesDrawer(false)} className="text-xs text-slate-700 underline">
              Close
            </button>
          </div>
          {savedEstimates.length === 0 ? (
            <p className="text-xs text-slate-600">No saved estimates yet.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {savedEstimates.map((est) => (
                <div key={est.id} className="bg-white border border-slate-200 rounded-lg p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {est.billNumber} · {est.customerName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {est.vehicleNumber || 'Parts / Service'} · {formatINR(est.grandTotal)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadEstimateAsFinalBill(est)}
                    className="h-8 px-2.5 rounded bg-amber-600 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Convert to Bill
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main 2-Column Unified POS Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN (7 cols): Customer/Vehicle + Product/Barcode Search + Repair Quick Buttons */}
        <div className="lg:col-span-7 space-y-4 min-w-0">
          {/* Customer Details */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3" data-testid="pos-customer-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Customer Details</h2>
              <select
                aria-label="Select existing customer"
                value={customerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCustomerId(id);
                  const found = activeCustomers.find((c) => c.id === id);
                  if (found) {
                    setCustomerName(found.name);
                    setCustomerMobile(found.mobile);
                  } else {
                    setCustomerName('');
                    setCustomerMobile('');
                  }
                }}
                className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 max-w-[200px]"
              >
                <option value="">Walk-in / New Customer</option>
                {activeCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.mobile})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="pos-cust-name" className="block text-xs font-medium text-slate-600 mb-1">
                  Customer Name
                </label>
                <input
                  id="pos-cust-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Walk-in Customer"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm placeholder:text-slate-400"
                />
              </div>
              <div>
                <label htmlFor="pos-cust-mobile" className="block text-xs font-medium text-slate-600 mb-1">
                  Mobile Number
                </label>
                <input
                  id="pos-cust-mobile"
                  type="tel"
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value)}
                  placeholder="10-digit mobile"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono placeholder:text-slate-400"
                />
              </div>
            </div>
          </div>

          {/* Barcode Scan + Voice Search + Product Picker (STRICTLY NO PRODUCT PHOTOS!) */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3" data-testid="pos-product-picker">
            <h2 className="text-sm font-bold text-slate-900">Add Spare Parts (Scan / Search)</h2>

            {/* Barcode Entry + Camera Scan — fits cleanly inside 390px mobile screen without overflow */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleBarcodeLookup(barcodeInput);
              }}
              className="flex items-center gap-1.5 sm:gap-2 w-full min-w-0"
              data-testid="pos-barcode-row"
            >
              <input
                type="text"
                aria-label="Scan or enter barcode"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="Scan or type barcode..."
                className="flex-1 min-w-0 h-11 px-2.5 sm:px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
              <button
                type="submit"
                className="h-11 px-2.5 sm:px-3.5 shrink-0 rounded-lg bg-slate-900 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Find Code
              </button>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                aria-label="Open Camera Barcode Scanner"
                className="h-11 w-11 sm:w-auto sm:px-3 shrink-0 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Camera</span>
              </button>
            </form>

            {/* Name Search + Voice Search + Tap-to-Open Scrollable Available Stock Dropdown */}
            <div ref={partSearchBoxRef} className="space-y-2">
              <div className="flex items-center gap-1.5 sm:gap-2 w-full min-w-0">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    aria-label="Search parts by name or model"
                    data-testid="pos-part-search-input"
                    value={partQuery}
                    onFocus={() => setPartDropdownOpen(true)}
                    onClick={() => setPartDropdownOpen(true)}
                    onChange={(e) => {
                      setPartQuery(e.target.value);
                      setPartDropdownOpen(true);
                    }}
                    placeholder="Search part name, code, or model..."
                    className="w-full h-11 pl-9 pr-8 rounded-lg border border-slate-300 text-sm"
                  />
                  {partQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setPartQuery('');
                        setPartDropdownOpen(true);
                      }}
                      aria-label="Clear part search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {voiceSupported && (
                  <button
                    type="button"
                    onClick={listening ? stopListening : startListening}
                    aria-label={listening ? 'Stop voice search' : 'Voice search parts'}
                    className={`h-11 px-3 shrink-0 rounded-lg flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${
                      listening
                        ? 'bg-red-600 text-white'
                        : 'border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    <span className="hidden sm:inline">{listening ? 'Listening...' : 'Voice'}</span>
                  </button>
                )}
              </div>

              {/* Scrollable Dropdown — opens immediately on tap even before typing any letters */}
              {(partDropdownOpen || trimmedPartQuery !== '') && (
                <div
                  data-testid="pos-part-search-results"
                  className="border border-slate-200 rounded-xl bg-white shadow-sm overflow-hidden"
                >
                  <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
                    <span className="font-semibold">
                      {trimmedPartQuery === ''
                        ? `Available Stock Parts (${dropdownProducts.length})`
                        : `Matching Parts (${dropdownProducts.length})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPartDropdownOpen(false)}
                      className="font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  {dropdownProducts.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 px-3 text-center">
                      {trimmedPartQuery === ''
                        ? 'No spare parts currently in stock.'
                        : `No matching spare parts found for "${trimmedPartQuery}".`}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto overscroll-contain">
                      {dropdownProducts.map((prod) => {
                        const inCartQty = cartQtyByProductId.get(prod.id) ?? 0;
                        return (
                          <button
                            key={prod.id}
                            type="button"
                            data-testid={`pos-dropdown-part-${prod.id}`}
                            onClick={() => {
                              addProductToCart(prod);
                              setPartQuery('');
                              setPartDropdownOpen(false);
                            }}
                            className="w-full min-h-[52px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-amber-50/60 active:bg-amber-50 transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 truncate flex items-center gap-1.5">
                                <span className="truncate">{prod.name}</span>
                                {inCartQty > 0 && (
                                  <span className="shrink-0 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                    ×{inCartQty}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                                <span className="font-mono">{prod.internalCode || prod.barcode}</span>
                                {prod.compatibleModel && (
                                  <>
                                    <span>·</span>
                                    <span>{prod.compatibleModel}</span>
                                  </>
                                )}
                                <span>·</span>
                                <span
                                  className={
                                    prod.stock <= 0
                                      ? 'text-red-600 font-semibold'
                                      : prod.stock <= prod.minStock
                                        ? 'text-amber-700 font-semibold'
                                        : 'text-emerald-700 font-medium'
                                  }
                                >
                                  Stock: {prod.stock} {prod.unit}
                                </span>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-sm font-bold font-mono text-slate-900 tabular-nums">
                                {formatINR(prod.sellingPrice)}
                              </div>
                              <div className="text-[11px] font-semibold text-amber-700">
                                {inCartQty > 0 ? '+1 More' : '+ Add'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Fast-Moving Parts (1-Tap Add) — Top 8 Most Frequently Billed or Stocked Spare Parts */}
            {fastMovingParts.length > 0 && (
              <div className="pt-2.5 border-t border-slate-100 space-y-2" data-testid="fast-moving-parts-section">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-800">Fast-Moving Parts (1-Tap Add)</h3>
                  <span className="text-[11px] text-slate-500">Tap to add +1</span>
                </div>
                <div
                  data-testid="fast-moving-parts-row"
                  className="flex items-stretch gap-2 overflow-x-auto pb-1 -mx-0.5 px-0.5"
                >
                  {fastMovingParts.map((prod) => {
                    const inCartQty = cartQtyByProductId.get(prod.id) ?? 0;
                    return (
                      <button
                        key={prod.id}
                        type="button"
                        data-testid={`fast-part-btn-${prod.id}`}
                        onClick={() => addProductToCart(prod)}
                        className={`shrink-0 min-w-[118px] max-w-[164px] px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                          inCartQty > 0
                            ? 'border-amber-400 bg-amber-50/80 hover:bg-amber-50'
                            : 'border-slate-200 bg-slate-50 hover:bg-amber-50 hover:border-amber-300'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900 truncate">{prod.name}</div>
                        <div className="mt-0.5 flex items-center justify-between gap-1.5">
                          <span className="text-xs font-bold font-mono text-amber-700 tabular-nums">
                            {formatINR(prod.sellingPrice)}
                          </span>
                          {inCartQty > 0 ? (
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-600 text-white">
                              ×{inCartQty}
                            </span>
                          ) : (
                            <span className="text-[10px] font-medium text-slate-500 font-mono">
                              Qty {prod.stock}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Repair Quick Buttons & Custom Labour / Outside Work (Always available on Unified POS) */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Repair Quick Buttons (Labour & Outside Work)</h2>
              <span className="text-[11px] text-slate-500">Tap to fill & enter amount</span>
            </div>

            {/* Quick Buttons Grid — NO fixed prices; includes inline remove X button */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" data-testid="repair-quick-buttons">
              {data.settings.repairQuickButtons.map((btn) => (
                <div
                  key={btn.id}
                  className="relative flex items-stretch rounded-lg border border-slate-200 bg-slate-50 hover:bg-amber-50 hover:border-amber-300 transition-colors overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectQuickButton(btn.label, btn.type)}
                    className="flex-1 min-w-0 min-h-[46px] pl-3 pr-2 py-2 text-left cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-slate-900 truncate">{btn.label}</div>
                    <div className="text-[11px] text-slate-500">
                      {btn.type === 'labour' ? 'Labour' : 'Outside'}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveQuickButton(btn.id)}
                    aria-label={`Remove quick button ${btn.label}`}
                    className="px-2 text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {/* Inline Add New Quick Button */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 pt-2 border-t border-slate-100">
              <input
                type="text"
                aria-label="New quick button work name"
                value={newQuickLabel}
                onChange={(e) => setNewQuickLabel(e.target.value)}
                placeholder="Add quick button (e.g. Bore Welding)"
                className="flex-1 min-w-[140px] h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
              />
              <select
                aria-label="New quick button type"
                value={newQuickType}
                onChange={(e) => setNewQuickType(e.target.value as 'labour' | 'outside_work')}
                className="h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="labour">Labour</option>
                <option value="outside_work">Outside</option>
              </select>
              <button
                type="button"
                data-testid="add-quick-button-btn"
                onClick={handleAddCustomQuickButton}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Save Button
              </button>
            </div>

            {/* Manual Work / Charge Entry */}
            <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
              <div className="sm:col-span-4">
                <label htmlFor="custom-work-name" className="block text-xs text-slate-600 mb-1">
                  Work / Service Name
                </label>
                <input
                  id="custom-work-name"
                  type="text"
                  value={customWorkName}
                  onChange={(e) => setCustomWorkName(e.target.value)}
                  placeholder="e.g. Crank repair"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="custom-work-type" className="block text-xs text-slate-600 mb-1">
                  Type
                </label>
                <select
                  id="custom-work-type"
                  value={customWorkType}
                  onChange={(e) => setCustomWorkType(e.target.value as 'labour' | 'outside_work')}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="labour">Labour</option>
                  <option value="outside_work">Outside</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="custom-work-amt" className="block text-xs text-slate-600 mb-1">
                  Amount (₹)
                </label>
                <input
                  ref={customWorkAmtRef}
                  id="custom-work-amt"
                  type="number"
                  min={0}
                  value={customWorkRate}
                  onChange={(e) => setCustomWorkRate(e.target.value)}
                  placeholder="Enter ₹"
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              {customWorkType === 'outside_work' && (
                <div className="sm:col-span-2">
                  <label htmlFor="custom-outside-paid" className="block text-xs text-slate-600 mb-1">
                    Paid Out (₹)
                  </label>
                  <input
                    id="custom-outside-paid"
                    type="number"
                    min={0}
                    value={customOutsidePaid}
                    onChange={(e) => setCustomOutsidePaid(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
              )}
              <div className={customWorkType === 'outside_work' ? 'sm:col-span-2' : 'sm:col-span-4'}>
                <button
                  type="button"
                  onClick={() => {
                    if (!customWorkName.trim() || !(Number(customWorkRate) > 0)) {
                      notify('error', 'Enter work description and amount.');
                      return;
                    }
                    addWorkLine(
                      customWorkName.trim(),
                      Number(customWorkRate),
                      customWorkType,
                      customWorkType === 'outside_work' ? Number(customOutsidePaid) || 0 : 0
                    );
                    setCustomWorkName('');
                    setCustomWorkRate('');
                    setCustomOutsidePaid('');
                  }}
                  className="w-full h-10 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add Work
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (5 cols): Active Cart, Totals, Split Payment, UPI QR & Save */}
        <div className="lg:col-span-5 space-y-4 min-w-0">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Bill Items ({items.length})</h2>
              <button
                type="button"
                onClick={handleHoldBill}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" /> {t('hold_bill')}
              </button>
            </div>

            {items.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                Cart is empty. Scan a barcode, search a part, or add labour / outside work.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1" data-testid="pos-bill-items">
                {items.map((line, idx) => {
                  const computed = totals.items[idx];
                  const isPart = line.type === 'part';
                  return (
                    <div
                      key={line.id}
                      data-testid={`bill-item-${line.type}`}
                      className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">{line.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {isPart ? 'Spare Part' : line.type === 'labour' ? 'Labour' : 'Outside Work'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((x) => x.id !== line.id))}
                          aria-label={`Remove ${line.name}`}
                          className="text-slate-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className={`grid ${isPart ? 'grid-cols-4' : 'grid-cols-3'} gap-1.5 items-end`}>
                        {/* Qty input ONLY for Spare Parts — completely removed for Labour & Outside Work */}
                        {isPart && (
                          <div>
                            <label htmlFor={`line-qty-${line.id}`} className="block text-[10px] text-slate-500">
                              Qty
                            </label>
                            <NumericInput
                              id={`line-qty-${line.id}`}
                              ariaLabel={`Quantity for ${line.name}`}
                              value={line.qty}
                              min={1}
                              max={
                                line.productId &&
                                !isEstimate &&
                                !(isOwner && data.settings.allowNegativeStockOverride)
                                  ? activeProducts.find((p) => p.id === line.productId)?.stock
                                  : undefined
                              }
                              allowDecimal={false}
                              onExceedMax={(_attempted, maxStock) => {
                                notify('error', `Max available stock for ${line.name} is ${maxStock}.`);
                              }}
                              onValueChange={(nextQty) => updateLine(line.id, { qty: nextQty })}
                              className="w-full h-8 px-2 rounded border border-slate-300 bg-white text-xs font-mono"
                            />
                          </div>
                        )}
                        <div>
                          <label htmlFor={`line-rate-${line.id}`} className="block text-[10px] text-slate-500">
                            {isPart ? 'Rate ₹' : 'Amount ₹'}
                          </label>
                          <NumericInput
                            id={`line-rate-${line.id}`}
                            ariaLabel={`${isPart ? 'Rate' : 'Amount'} for ${line.name}`}
                            value={line.rate}
                            min={0}
                            allowDecimal={true}
                            onValueChange={(nextRate) => updateLine(line.id, { rate: nextRate })}
                            className="w-full h-8 px-2 rounded border border-slate-300 bg-white text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor={`line-disc-${line.id}`} className="block text-[10px] text-slate-500">
                            Disc ₹
                          </label>
                          <NumericInput
                            id={`line-disc-${line.id}`}
                            ariaLabel={`Discount for ${line.name}`}
                            value={line.discount}
                            min={0}
                            allowDecimal={true}
                            onValueChange={(nextDiscount) => updateLine(line.id, { discount: nextDiscount })}
                            className="w-full h-8 px-2 rounded border border-slate-300 bg-white text-xs font-mono"
                          />
                        </div>
                        {isGst ? (
                          <div>
                            <label className="block text-[10px] text-slate-500">GST %</label>
                            <select
                              value={line.gstRate}
                              onChange={(e) => updateLine(line.id, { gstRate: Number(e.target.value) })}
                              className="w-full h-8 px-1 rounded border border-slate-300 bg-white text-xs font-mono"
                            >
                              <option value={0}>0%</option>
                              {data.settings.taxSlabs.map((slab) => (
                                <option key={slab} value={slab}>
                                  {slab}%
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <div className="text-right font-mono text-xs font-bold text-slate-900 pb-1.5 tabular-nums">
                            {formatINR(computed?.lineTotal ?? 0)}
                          </div>
                        )}
                      </div>
                      {isGst && (
                        <div className="flex justify-between text-[11px] text-slate-600 font-mono">
                          <span>
                            CGST {formatINR(computed?.cgst ?? 0)} + SGST {formatINR(computed?.sgst ?? 0)}
                          </span>
                          <span className="font-bold text-slate-900">{formatINR(computed?.lineTotal ?? 0)}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Totals Breakdown */}
            <div className="pt-3 border-t border-slate-200 space-y-2 text-sm">
              <div className="flex items-center justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatINR(totals.subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-slate-600">
                <label htmlFor="bill-level-discount">Bill Discount (₹)</label>
                <NumericInput
                  id="bill-level-discount"
                  ariaLabel="Bill Discount"
                  value={billDiscount}
                  min={0}
                  allowDecimal={true}
                  onValueChange={(nextDisc) => setBillDiscount(nextDisc)}
                  className="w-24 h-8 px-2 rounded border border-slate-300 text-right font-mono text-sm text-slate-900"
                />
              </div>
              {isGst && (
                <>
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>CGST</span>
                    <span className="font-mono tabular-nums">{formatINR(totals.cgstTotal)}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>SGST</span>
                    <span className="font-mono tabular-nums">{formatINR(totals.sgstTotal)}</span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between text-lg font-bold text-slate-900 pt-2 border-t border-slate-200">
                <span>Grand Total</span>
                <span className="font-mono tabular-nums" data-testid="pos-grand-total">
                  {formatINR(totals.grandTotal)}
                </span>
              </div>
            </div>
          </div>

          {/* Payment Split & UPI Verification Panel */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Payment (Single / Split)</h3>
              <div className="flex gap-1">
                {(['cash', 'upi', 'card', 'credit'] as const).map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => handleQuickPayMode(pm)}
                    className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold uppercase text-slate-700 cursor-pointer"
                  >
                    {pm}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="pay-cash" className="block text-xs text-slate-600 mb-1">
                  Cash (₹)
                </label>
                <input
                  id="pay-cash"
                  type="number"
                  min={0}
                  value={cashAmt}
                  onChange={(e) => setCashAmt(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="pay-upi" className="block text-xs text-slate-600 mb-1">
                  UPI (₹)
                </label>
                <input
                  id="pay-upi"
                  type="number"
                  min={0}
                  value={upiAmt}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setUpiAmt(nextVal);
                    if (Number(nextVal) > 0) {
                      setShowUpiQr(true);
                    } else {
                      setUpiVerified(false);
                      setShowUpiQr(false);
                    }
                  }}
                  placeholder="0"
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="pay-card" className="block text-xs text-slate-600 mb-1">
                  Card (₹)
                </label>
                <input
                  id="pay-card"
                  type="number"
                  min={0}
                  value={cardAmt}
                  onChange={(e) => setCardAmt(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
            </div>

            {/* Dynamic UPI QR + Large "Paid ✓" Toggle Verification Button */}
            {(Number(upiAmt) > 0 || showUpiQr) && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4" /> UPI Payment Verification
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowUpiQr((v) => !v)}
                    className="text-xs font-semibold text-amber-800 underline cursor-pointer"
                  >
                    {showUpiQr ? 'Hide QR' : 'Show UPI QR'}
                  </button>
                </div>

                {showUpiQr && upiQrDataUrl && (
                  <div className="flex flex-col items-center bg-white p-3 rounded-lg border border-amber-200">
                    <img
                      src={upiQrDataUrl}
                      alt={`UPI QR Code for ${data.settings.upiId}`}
                      className="w-40 h-40"
                    />
                    <div className="text-xs font-mono font-semibold text-slate-800 mt-1">
                      {data.settings.upiId} · {formatINR(Number(upiAmt) || totals.grandTotal)}
                    </div>
                  </div>
                )}

                <p className="text-[11px] text-amber-900 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{t('upi_rule_warning')}</span>
                </p>

                <button
                  type="button"
                  data-testid="upi-paid-toggle"
                  aria-pressed={upiVerified}
                  onClick={() => setUpiVerified((v) => !v)}
                  className={`w-full h-12 rounded-xl border-2 font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    upiVerified
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 shadow-xs'
                      : 'bg-slate-200 hover:bg-slate-300 text-slate-700 border-slate-300'
                  }`}
                >
                  <span>Paid ✓</span>
                  <span className={`text-xs font-medium ${upiVerified ? 'text-emerald-100' : 'text-slate-500'}`}>
                    {upiVerified ? '(Verified)' : '(Tap to Verify UPI)'}
                  </span>
                </button>
              </div>
            )}

            {/* Live Payment Summary */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Total Verified Received</span>
                <span className="font-mono font-bold text-emerald-700 tabular-nums" data-testid="pos-total-received">
                  {formatINR(paymentEval.totalReceived)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Remaining Balance (Credit / Udhari)</span>
                <span className="font-mono font-bold text-red-700 tabular-nums" data-testid="pos-remaining-balance">
                  {formatINR(paymentEval.remainingBalance)}
                </span>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-200">
                <span className="text-slate-600">Payment Status</span>
                <span className="font-bold text-slate-900" data-testid="pos-payment-status">
                  {paymentEval.paymentStatus}
                </span>
              </div>
            </div>

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional bill notes..."
              className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs"
            />

            {/* Primary Save Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveBill(true)}
                className="h-12 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-4 h-4" /> {t('save_estimate')}
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveBill(false)}
                className="h-12 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                {saving ? (
                  <span>Saving locally...</span>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> {t('save_final_bill')} ({formatINR(totals.grandTotal)})
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Camera Barcode Scanner */}
      <CameraScannerModal
        open={scannerOpen}
        onScan={(code) => handleBarcodeLookup(code)}
        onClose={() => setScannerOpen(false)}
      />
    </div>
  );
};
