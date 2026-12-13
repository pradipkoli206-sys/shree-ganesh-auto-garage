import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Mic,
  MicOff,
  Barcode,
  AlertTriangle,
  Copy,
  FileDown,
  Truck,
  ArrowUpDown,
  Edit3,
  Trash2,
  X,
  History,
  ShoppingBag,
  FileSpreadsheet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { generateId } from '../db/database';
import { useVoiceSearch } from '../hooks/useVoiceSearch';
import type { PaymentMode, Product, Purchase, PurchaseItem, StockMovementType } from '../types';
import { getLowStockProducts, round2 } from '../utils/calculations';
import { formatINR, formatISTDateTime, getISTDateString } from '../utils/timezone';
import { exportLowStockOrderPDF } from '../utils/pdfExport';
import {
  buildPurchaseGoogleSheetsPayload,
  buildPurchaseHistoryData,
  exportPurchaseHistoryExcel,
  sendPurchaseToGoogleSheetsInBackground,
} from '../utils/purchaseExcelExport';
import { loadShopCloudConfigFromStorage } from '../utils/shopCloudConfig';
import { BarcodeStickerModal, BarcodeSVG } from './BarcodeTools';

type StockTab = 'products' | 'purchases' | 'low_stock' | 'movements';

export const ProductsStockView: React.FC = () => {
  const {
    data,
    lang,
    isOwner,
    notify,
    saveProduct,
    saveSupplier,
    createPurchase,
    adjustStock,
    softDeleteRecord,
    setPendingPurchaseImport,
    setActiveSection,
  } = useApp();

  const [tab, setTab] = useState<StockTab>('products');
  const [query, setQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [stickerProduct, setStickerProduct] = useState<Product | null>(null);

  // Add / Edit Product Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [pName, setPName] = useState('');
  const [pCode, setPCode] = useState('');
  const [pBarcode, setPBarcode] = useState('');
  const [pPurchasePrice, setPPurchasePrice] = useState('');
  const [pSellingPrice, setPSellingPrice] = useState('');
  const [pStock, setPStock] = useState('0');
  const [pModel, setPModel] = useState(data.settings.vehicleModels[0] ?? 'Bajaj RE');
  const [pUnit, setPUnit] = useState(data.settings.productUnits[0] ?? 'Piece');
  const [pMinStock, setPMinStock] = useState('5');
  const [pGstSlab, setPGstSlab] = useState(String(data.settings.defaultGstSlab));
  const [pDesc, setPDesc] = useState('');
  const [openingReason, setOpeningReason] = useState('');

  // Stock Adjustment Modal
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustType, setAdjustType] = useState<StockMovementType>('damage');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustDirection, setAdjustDirection] = useState<'in' | 'out'>('out');
  const [adjustReason, setAdjustReason] = useState('');

  // Editable Order Qty map for Low Stock Order List
  const [orderQtyMap, setOrderQtyMap] = useState<Record<string, number>>({});

  // Add Purchase Entry Modal (Stock Tab)
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purSaving, setPurSaving] = useState(false);
  const [purDate, setPurDate] = useState(() => getISTDateString());
  const [purSupplierName, setPurSupplierName] = useState('');
  const [purBillNo, setPurBillNo] = useState('');
  const [purPartName, setPurPartName] = useState('');
  const [purQty, setPurQty] = useState('1');
  const [purCostRate, setPurCostRate] = useState('');
  const [purSellingRate, setPurSellingRate] = useState('');
  const [purPaidAmount, setPurPaidAmount] = useState('');
  const [purPaymentMode, setPurPaymentMode] = useState<'cash' | 'upi' | 'card'>('cash');

  const { isSupported: voiceSupported, listening, startListening, stopListening } = useVoiceSearch(
    lang,
    (text) => setQuery(text)
  );

  const activeProducts = useMemo(
    () => data.products.filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name)),
    [data.products]
  );

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeProducts;
    return activeProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.internalCode.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.compatibleModel.toLowerCase().includes(q)
    );
  }, [activeProducts, query]);

  const lowStockItems = useMemo(() => getLowStockProducts(activeProducts), [activeProducts]);

  const activeSuppliers = useMemo(
    () => data.suppliers.filter((s) => !s.deletedAt).sort((a, b) => a.name.localeCompare(b.name)),
    [data.suppliers]
  );

  const purchaseHistory = useMemo(
    () => buildPurchaseHistoryData(data.purchases, data.purchaseItems),
    [data.purchases, data.purchaseItems]
  );

  const matchedPurchaseProduct = useMemo(() => {
    const trimmed = purPartName.trim().toLowerCase();
    if (!trimmed) return null;
    return activeProducts.find((p) => p.name.trim().toLowerCase() === trimmed) ?? null;
  }, [activeProducts, purPartName]);

  const parsedPurQty = Math.max(0, Number(purQty) || 0);
  const parsedPurCostRate = Math.max(0, Number(purCostRate) || 0);
  const calculatedPurTotal = round2(parsedPurQty * parsedPurCostRate);
  const parsedPurPaid = Math.max(0, Number(purPaidAmount) || 0);
  const calculatedPurPending = round2(Math.max(0, calculatedPurTotal - parsedPurPaid));

  const generateNextCodeAndBarcode = () => {
    const nextNum = data.products.length + 1;
    const prefix = data.settings.barcodePrefix || 'SGAP';
    const code = `${prefix}${String(nextNum).padStart(4, '0')}`;
    const barcode = `${prefix}${Date.now().toString().slice(-6)}${String(nextNum).padStart(2, '0')}`;
    return { code, barcode };
  };

  const openAddForm = () => {
    const { code, barcode } = generateNextCodeAndBarcode();
    setEditingId(undefined);
    setPName('');
    setPCode(code);
    setPBarcode(barcode);
    setPPurchasePrice('');
    setPSellingPrice('');
    setPStock('0');
    setPModel(data.settings.vehicleModels[0] ?? 'Bajaj RE');
    setPUnit(data.settings.productUnits[0] ?? 'Piece');
    setPMinStock('5');
    setPGstSlab(String(data.settings.defaultGstSlab));
    setPDesc('');
    setOpeningReason('Opening stock');
    setFormOpen(true);
  };

  const openEditForm = (prod: Product) => {
    setEditingId(prod.id);
    setPName(prod.name);
    setPCode(prod.internalCode);
    setPBarcode(prod.barcode);
    setPPurchasePrice(String(prod.purchasePrice));
    setPSellingPrice(String(prod.sellingPrice));
    setPStock(String(prod.stock));
    setPModel(prod.compatibleModel);
    setPUnit(prod.unit);
    setPMinStock(String(prod.minStock));
    setPGstSlab(String(prod.gstSlab));
    setPDesc(prod.description ?? '');
    setFormOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim() || !pCode.trim() || !pBarcode.trim()) {
      notify('error', 'Product Name, Internal Code, and Barcode are required.');
      return;
    }
    if (Number(pSellingPrice) < 0 || Number(pPurchasePrice) < 0) {
      notify('error', 'Prices cannot be negative.');
      return;
    }
    const saved = await saveProduct(
      {
        name: pName,
        internalCode: pCode,
        barcode: pBarcode,
        purchasePrice: Number(pPurchasePrice) || 0,
        sellingPrice: Number(pSellingPrice) || 0,
        stock: Number(pStock) || 0,
        compatibleModel: pModel,
        unit: pUnit,
        minStock: Number(pMinStock) || 0,
        gstSlab: Number(pGstSlab) || 0,
        description: pDesc,
      },
      editingId,
      openingReason
    );
    setFormOpen(false);
    if (selectedProduct && selectedProduct.id === saved.id) {
      setSelectedProduct(saved);
    }
  };

  const handleStockAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const rawQty = Math.abs(Number(adjustQty) || 0);
    if (rawQty <= 0) {
      notify('error', 'Enter a valid quantity greater than 0.');
      return;
    }
    if (!adjustReason.trim()) {
      notify('error', 'Reason is mandatory for stock adjustments.');
      return;
    }
    const isOut =
      adjustType === 'damage' ||
      adjustType === 'missing' ||
      adjustType === 'purchase_return' ||
      (adjustType === 'manual_adjustment' && adjustDirection === 'out');
    const signedQty = isOut ? -rawQty : rawQty;

    try {
      await adjustStock(adjustTarget.id, adjustType, signedQty, adjustReason);
      setAdjustTarget(null);
      setAdjustReason('');
      setAdjustQty('1');
      if (selectedProduct && selectedProduct.id === adjustTarget.id) {
        setSelectedProduct((prev) => (prev ? { ...prev, stock: prev.stock + signedQty } : null));
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Stock adjustment failed');
    }
  };

  const getOrderQty = (p: Product & { suggestedOrderQty: number }) =>
    orderQtyMap[p.id] ?? p.suggestedOrderQty;

  const handleCopyOrderList = async () => {
    const lines = [
      `${data.settings.garageName} - Low Stock Order List`,
      ...lowStockItems.map(
        (p, idx) =>
          `${idx + 1}. ${p.name} (${p.compatibleModel}) - Qty: ${getOrderQty(p)} ${p.unit} [Current Stock: ${p.stock}]`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      notify('success', 'Low stock order list copied to clipboard.');
    } catch {
      notify('error', 'Clipboard access blocked. Use Export PDF instead.');
    }
  };

  const handleImportToPurchase = () => {
    if (lowStockItems.length === 0) return;
    setPendingPurchaseImport(
      lowStockItems.map((p) => ({
        productId: p.id,
        qty: getOrderQty(p),
      }))
    );
    setActiveSection('purchases');
    notify('info', `Imported ${lowStockItems.length} low-stock item(s) into Purchase Entry.`);
  };

  const openAddPurchaseModal = () => {
    const today = getISTDateString();
    const nextCount = data.purchases.length + 1;
    setPurDate(today);
    setPurSupplierName('');
    setPurBillNo(`PUR-${today.replace(/-/g, '')}-${String(nextCount).padStart(3, '0')}`);
    setPurPartName('');
    setPurQty('1');
    setPurCostRate('');
    setPurSellingRate('');
    setPurPaidAmount('');
    setPurPaymentMode('cash');
    setPurchaseModalOpen(true);
  };

  const handleSelectExistingPurchasePart = (productId: string) => {
    if (!productId) {
      setPurPartName('');
      setPurCostRate('');
      setPurSellingRate('');
      return;
    }
    const found = activeProducts.find((p) => p.id === productId);
    if (!found) return;
    setPurPartName(found.name);
    setPurCostRate(found.purchasePrice > 0 ? String(found.purchasePrice) : '');
    setPurSellingRate(found.sellingPrice > 0 ? String(found.sellingPrice) : '');
  };

  const handlePartNameInputChange = (value: string) => {
    setPurPartName(value);
    const trimmed = value.trim().toLowerCase();
    const found = activeProducts.find((p) => p.name.trim().toLowerCase() === trimmed);
    if (found) {
      if (!purCostRate && found.purchasePrice > 0) setPurCostRate(String(found.purchasePrice));
      if (!purSellingRate && found.sellingPrice > 0) setPurSellingRate(String(found.sellingPrice));
    }
  };

  const handleSaveStockPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (purSaving) return;

    const supplierNameTrimmed = purSupplierName.trim();
    const billNoTrimmed = purBillNo.trim();
    const partNameTrimmed = purPartName.trim();
    const qtyNum = round2(Number(purQty) || 0);
    const costRateNum = round2(Number(purCostRate) || 0);
    const sellingRateNum = purSellingRate.trim() !== '' ? round2(Number(purSellingRate) || 0) : 0;

    if (!supplierNameTrimmed) {
      notify('error', 'Please enter Supplier / Wholesaler Name.');
      return;
    }
    if (!billNoTrimmed) {
      notify('error', 'Please enter Supplier Bill No.');
      return;
    }
    if (!partNameTrimmed) {
      notify('error', 'Please select or enter a Part Name.');
      return;
    }
    if (qtyNum <= 0) {
      notify('error', 'Quantity Purchased must be greater than 0.');
      return;
    }
    if (costRateNum < 0) {
      notify('error', 'Purchase Cost Rate cannot be negative.');
      return;
    }
    if (sellingRateNum < 0) {
      notify('error', 'Selling Rate cannot be negative.');
      return;
    }

    setPurSaving(true);
    try {
      // 1. Resolve or create Supplier
      let supplier = activeSuppliers.find(
        (s) => s.name.trim().toLowerCase() === supplierNameTrimmed.toLowerCase()
      );
      if (!supplier) {
        supplier = await saveSupplier({
          name: supplierNameTrimmed,
          mobile: '',
          address: '',
          notes: '',
        });
      }

      // 2. Resolve or create Product (and apply optional Selling Rate update before atomic purchase)
      let targetProduct = activeProducts.find(
        (p) => p.name.trim().toLowerCase() === partNameTrimmed.toLowerCase()
      );

      if (!targetProduct) {
        const { code, barcode } = generateNextCodeAndBarcode();
        targetProduct = await saveProduct({
          name: partNameTrimmed,
          internalCode: code,
          barcode,
          purchasePrice: costRateNum,
          sellingPrice: sellingRateNum > 0 ? sellingRateNum : costRateNum,
          stock: 0,
          compatibleModel: data.settings.vehicleModels[0] ?? 'Universal / All Models',
          unit: data.settings.productUnits[0] ?? 'Piece',
          minStock: 5,
          gstSlab: Number(data.settings.defaultGstSlab) || 0,
          description: '',
        });
      } else if (sellingRateNum > 0 && sellingRateNum !== targetProduct.sellingPrice) {
        targetProduct = await saveProduct(
          {
            name: targetProduct.name,
            internalCode: targetProduct.internalCode,
            barcode: targetProduct.barcode,
            purchasePrice: targetProduct.purchasePrice,
            sellingPrice: sellingRateNum,
            stock: targetProduct.stock,
            compatibleModel: targetProduct.compatibleModel,
            unit: targetProduct.unit,
            minStock: targetProduct.minStock,
            gstSlab: targetProduct.gstSlab,
            description: targetProduct.description ?? '',
          },
          targetProduct.id
        );
      }

      // 3. Build atomic Purchase + PurchaseItem & save to IndexedDB + Cloud Firestore
      const now = new Date().toISOString();
      const totalAmount = round2(qtyNum * costRateNum);
      const paidAmount = round2(Math.min(totalAmount, Math.max(0, Number(purPaidAmount) || 0)));
      const pendingAmount = round2(Math.max(0, totalAmount - paidAmount));
      const paymentStatus: Purchase['paymentStatus'] =
        pendingAmount <= 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid';
      const paymentMode: PaymentMode = paidAmount <= 0 ? 'credit' : purPaymentMode;

      const purchaseId = generateId('pur');
      const purchaseRecord: Purchase = {
        id: purchaseId,
        invoiceNumber: billNoTrimmed,
        date: purDate || getISTDateString(),
        dateTime: now,
        supplierId: supplier.id,
        supplierName: supplier.name,
        subtotal: totalAmount,
        discount: 0,
        otherCharges: 0,
        totalAmount,
        paidAmount,
        pendingAmount,
        paymentStatus,
        paymentMode,
        notes: '',
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      const purchaseItem: PurchaseItem = {
        id: generateId('pitm'),
        purchaseId,
        productId: targetProduct.id,
        productName: targetProduct.name,
        qty: qtyNum,
        purchaseRate: costRateNum,
        lineTotal: totalAmount,
      };

      await createPurchase(purchaseRecord, [purchaseItem]);

      // 4. Send purchase row in background to configured Google Apps Script URL
      const sheetPayload = buildPurchaseGoogleSheetsPayload({
        purchase: purchaseRecord,
        partName: targetProduct.name,
        qty: qtyNum,
        purchaseRate: costRateNum,
        sellingRate: sellingRateNum > 0 ? sellingRateNum : undefined,
      });
      const webhookUrl =
        data.settings.cloudSyncWebhookUrl?.trim() ||
        loadShopCloudConfigFromStorage()?.googleSheetsUrl?.trim() ||
        '';
      void sendPurchaseToGoogleSheetsInBackground(webhookUrl, sheetPayload);

      setPurchaseModalOpen(false);
      setTab('purchases');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save purchase entry.');
    } finally {
      setPurSaving(false);
    }
  };

  const handleExportPurchaseExcel = () => {
    if (purchaseHistory.rows.length === 0) {
      notify('info', 'No purchases to export yet.');
      return;
    }
    const filename = exportPurchaseHistoryExcel(
      data.purchases,
      data.purchaseItems,
      data.settings.garageName
    );
    notify('success', `Downloaded ${filename}`);
  };

  // Fresh reference for selectedProduct from live state
  const liveSelectedProduct = selectedProduct
    ? activeProducts.find((p) => p.id === selectedProduct.id) ?? null
    : null;

  return (
    <div className="space-y-4 min-w-0">
      {/* Header Tabs & Add Action */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 min-w-0">
        <div
          className="grid grid-cols-2 sm:inline-flex items-stretch sm:items-center gap-1 bg-slate-100 p-1 rounded-lg w-full sm:w-auto min-w-0"
          data-testid="products-tab-bar"
        >
          <button
            type="button"
            onClick={() => setTab('products')}
            className={`min-h-[38px] sm:h-9 px-2 sm:px-3 py-1 rounded-md text-[11px] sm:text-xs font-semibold leading-tight text-center sm:whitespace-nowrap cursor-pointer flex items-center justify-center gap-1 min-w-0 ${
              tab === 'products' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            <span>Products & Stock ({activeProducts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('purchases')}
            data-testid="tab-purchase-history"
            className={`min-h-[38px] sm:h-9 px-2 sm:px-3 py-1 rounded-md text-[11px] sm:text-xs font-semibold leading-tight text-center sm:whitespace-nowrap cursor-pointer flex items-center justify-center gap-1 min-w-0 ${
              tab === 'purchases' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            <ShoppingBag className="hidden sm:inline w-3.5 h-3.5 shrink-0" />
            <span>Purchase History ({purchaseHistory.rows.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('low_stock')}
            className={`min-h-[38px] sm:h-9 px-2 sm:px-3 py-1 rounded-md text-[11px] sm:text-xs font-semibold leading-tight text-center sm:whitespace-nowrap cursor-pointer flex items-center justify-center gap-1 min-w-0 ${
              tab === 'low_stock' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            <AlertTriangle className="hidden sm:inline w-3.5 h-3.5 shrink-0" />
            <span>Low Stock Order ({lowStockItems.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('movements')}
            className={`min-h-[38px] sm:h-9 px-2 sm:px-3 py-1 rounded-md text-[11px] sm:text-xs font-semibold leading-tight text-center sm:whitespace-nowrap cursor-pointer flex items-center justify-center gap-1 min-w-0 ${
              tab === 'movements' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            <History className="hidden sm:inline w-3.5 h-3.5 shrink-0" />
            <span>History ({data.stockMovements.length})</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={openAddPurchaseModal}
            data-testid="open-add-purchase-btn"
            className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer w-full sm:w-auto"
          >
            <ShoppingBag className="w-4 h-4" /> Add Purchase
          </button>
          <button
            type="button"
            onClick={openAddForm}
            className="h-10 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer w-full sm:w-auto"
          >
            <Plus className="w-4 h-4" /> Add Product
          </button>
        </div>
      </div>

      {/* TAB 1: PRODUCT & STOCK LIST (CRITICAL RULE: ZERO PRODUCT PHOTOS HERE!) */}
      {tab === 'products' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0" data-testid="product-list-container">
          <div className="p-3.5 border-b border-slate-200 flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search products"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search part name, internal code, barcode, or vehicle model..."
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            {voiceSupported && (
              <button
                type="button"
                onClick={listening ? stopListening : startListening}
                aria-label="Voice search products"
                className={`h-10 px-3 rounded-lg border flex items-center gap-1 text-xs font-semibold cursor-pointer ${
                  listening
                    ? 'bg-red-600 text-white border-red-600'
                    : 'border-slate-300 bg-slate-50 text-slate-700'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-500">No products added yet. Add spare parts to start billing & stock tracking.</p>
              <button
                type="button"
                onClick={openAddForm}
                className="mt-3 h-10 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
              >
                + Add First Product
              </button>
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left" data-testid="products-table">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="px-3 sm:px-4 py-2.5 font-medium min-w-[140px]">Part Name & Model</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium whitespace-nowrap">Code / Barcode</th>
                    {isOwner && <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Purchase</th>}
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Selling</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Stock</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const isLow = p.stock <= p.minStock;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-3 sm:px-4 py-3 min-w-[140px]">
                          <button
                            type="button"
                            onClick={() => setSelectedProduct(p)}
                            className="text-left group cursor-pointer"
                          >
                            <div className="font-semibold text-slate-900 group-hover:text-amber-700">
                              {p.name}
                            </div>
                            <div className="text-xs text-slate-500">
                              {p.compatibleModel} · {p.unit}
                            </div>
                          </button>
                        </td>
                        <td className="px-3 sm:px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                          <div>{p.internalCode}</div>
                          <div className="text-slate-500">{p.barcode}</div>
                        </td>
                        {isOwner && (
                          <td className="px-3 sm:px-4 py-3 font-mono text-right tabular-nums text-slate-600 whitespace-nowrap">
                            {formatINR(p.purchasePrice)}
                          </td>
                        )}
                        <td className="px-3 sm:px-4 py-3 font-mono font-semibold text-right tabular-nums text-slate-900 whitespace-nowrap">
                          {formatINR(p.sellingPrice)}
                        </td>
                        <td className="px-3 sm:px-4 py-3 font-mono text-right tabular-nums whitespace-nowrap">
                          <span className={isLow ? 'text-amber-700 font-bold' : 'text-slate-900 font-semibold'}>
                            {p.stock} {p.unit}
                          </span>
                          {isLow && <div className="text-[11px] text-amber-700">Low (Min {p.minStock})</div>}
                        </td>
                        <td className="px-3 sm:px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedProduct(p)}
                              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                            >
                              Details
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustTarget(p);
                                setAdjustType('damage');
                                setAdjustQty('1');
                                setAdjustReason('');
                              }}
                              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 flex items-center gap-1 cursor-pointer"
                            >
                              <ArrowUpDown className="w-3.5 h-3.5" /> Adjust
                            </button>
                            <button
                              type="button"
                              onClick={() => setStickerProduct(p)}
                              aria-label={`Print barcode stickers for ${p.name}`}
                              className="h-8 px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                            >
                              <Barcode className="w-4 h-4" />
                            </button>
                          </div>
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

      {/* TAB 2: LOW STOCK ORDER LIST */}
      {tab === 'low_stock' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0">
          <div className="p-3.5 sm:p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Low Stock Order List</h2>
              <p className="text-xs text-slate-500">
                Edit quantities, copy or export PDF, or import into Purchase Entry. Never auto-sent to suppliers.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={lowStockItems.length === 0}
                onClick={handleCopyOrderList}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy List
              </button>
              <button
                type="button"
                disabled={lowStockItems.length === 0}
                onClick={() =>
                  exportLowStockOrderPDF(
                    lowStockItems.map((p) => ({ ...p, orderQty: getOrderQty(p) })),
                    data.settings
                  )
                }
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" /> Export PDF
              </button>
              {isOwner && (
                <button
                  type="button"
                  disabled={lowStockItems.length === 0}
                  onClick={handleImportToPurchase}
                  className="h-9 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Truck className="w-3.5 h-3.5" /> Import to Purchase Entry
                </button>
              )}
            </div>
          </div>

          {lowStockItems.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              All products are above their minimum stock threshold.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="px-3 sm:px-4 py-2.5 font-medium min-w-[130px]">Product</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium whitespace-nowrap">Model</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Current Stock</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Min Stock</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Order Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lowStockItems.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 sm:px-4 py-2.5 min-w-[130px]">
                        <div className="font-semibold text-slate-900">{p.name}</div>
                        <div className="text-xs font-mono text-slate-500">{p.barcode}</div>
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">{p.compatibleModel}</td>
                      <td className="px-3 sm:px-4 py-2.5 text-right font-mono font-bold text-amber-700 whitespace-nowrap">
                        {p.stock} {p.unit}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 text-right font-mono text-slate-600 whitespace-nowrap">{p.minStock}</td>
                      <td className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap">
                        <input
                          type="number"
                          min={1}
                          aria-label={`Order quantity for ${p.name}`}
                          value={getOrderQty(p)}
                          onChange={(e) =>
                            setOrderQtyMap((prev) => ({
                              ...prev,
                              [p.id]: Math.max(1, Number(e.target.value) || 1),
                            }))
                          }
                          className="w-20 h-9 px-2 rounded-lg border border-slate-300 text-right font-mono text-sm"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: COMPLETE STOCK MOVEMENT HISTORY */}
      {tab === 'movements' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0">
          <div className="p-3.5 sm:p-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Stock Movement History</h2>
          </div>
          {data.stockMovements.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No stock movements logged yet.</div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="px-3 sm:px-4 py-2.5 font-medium whitespace-nowrap">Date & Time</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium min-w-[130px]">Product</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium whitespace-nowrap">Type</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Change</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Stock After</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium min-w-[140px]">Reason / Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.stockMovements.slice(0, 100).map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 sm:px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                        {formatISTDateTime(m.dateTime)}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 font-medium text-slate-900 min-w-[130px]">{m.productName}</td>
                      <td className="px-3 sm:px-4 py-2.5 text-xs text-slate-600 capitalize whitespace-nowrap">
                        {m.type.replace(/_/g, ' ')}
                      </td>
                      <td
                        className={`px-3 sm:px-4 py-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                          m.qtyChange > 0 ? 'text-emerald-700' : m.qtyChange < 0 ? 'text-red-700' : 'text-slate-600'
                        }`}
                      >
                        {m.qtyChange > 0 ? `+${m.qtyChange}` : m.qtyChange}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {m.stockAfter}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 text-xs text-slate-600 min-w-[140px]">{m.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PURCHASE HISTORY & EXCEL (.XLSX) EXPORT */}
      {tab === 'purchases' && (
        <div
          className="bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0"
          data-testid="stock-purchase-history"
        >
          <div className="p-3.5 sm:p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Spare Parts Purchase History</h2>
              <p className="text-xs text-slate-500">
                All wholesaler / supplier stock purchases saved to Cloud Firestore & Google Sheets.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openAddPurchaseModal}
                className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Purchase
              </button>
              <button
                type="button"
                disabled={purchaseHistory.rows.length === 0}
                onClick={handleExportPurchaseExcel}
                data-testid="export-purchase-excel-btn"
                className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel (.xlsx)
              </button>
            </div>
          </div>

          {purchaseHistory.rows.length > 0 && (
            <div className="grid grid-cols-3 gap-2 sm:gap-3 p-3.5 bg-slate-50 border-b border-slate-200">
              <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                <div className="text-[11px] text-slate-500 font-medium">Total Purchased</div>
                <div className="font-mono font-bold text-sm sm:text-base text-slate-900 tabular-nums mt-0.5">
                  {formatINR(purchaseHistory.totals.totalAmount)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                <div className="text-[11px] text-slate-500 font-medium">Amount Paid</div>
                <div className="font-mono font-bold text-sm sm:text-base text-emerald-700 tabular-nums mt-0.5">
                  {formatINR(purchaseHistory.totals.totalPaid)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                <div className="text-[11px] text-slate-500 font-medium">Pending Balance</div>
                <div className="font-mono font-bold text-sm sm:text-base text-amber-700 tabular-nums mt-0.5">
                  {formatINR(purchaseHistory.totals.totalPending)}
                </div>
              </div>
            </div>
          )}

          {purchaseHistory.rows.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-500">
                No spare parts purchases recorded yet. Click "Add Purchase" to log your first stock purchase.
              </p>
              <button
                type="button"
                onClick={openAddPurchaseModal}
                className="mt-3 h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                + Add First Purchase
              </button>
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left" data-testid="purchase-history-table">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="px-3 sm:px-4 py-2.5 font-medium whitespace-nowrap">Date</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium whitespace-nowrap">Bill No</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium min-w-[130px]">Supplier</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium min-w-[160px]">Part(s) & Qty</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Cost Rate</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Total</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Paid</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Pending</th>
                    <th className="px-3 sm:px-4 py-2.5 font-medium text-right whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purchaseHistory.rows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-3 sm:px-4 py-2.5 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {row.date}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {row.invoiceNumber}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 font-medium text-slate-900 min-w-[130px]">
                        {row.supplierName}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 text-slate-700 min-w-[160px]">
                        {row.partsSummary}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 font-mono text-right tabular-nums text-slate-600 whitespace-nowrap">
                        {formatINR(row.purchaseRate)}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 font-mono font-semibold text-right tabular-nums text-slate-900 whitespace-nowrap">
                        {formatINR(row.totalAmount)}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 font-mono text-right tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatINR(row.paidAmount)}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 font-mono font-semibold text-right tabular-nums whitespace-nowrap">
                        <span className={row.pendingAmount > 0 ? 'text-amber-700' : 'text-slate-500'}>
                          {formatINR(row.pendingAmount)}
                        </span>
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                            row.paymentStatus === 'Paid'
                              ? 'bg-emerald-50 text-emerald-700'
                              : row.paymentStatus === 'Partial'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {row.paymentStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-semibold text-slate-900">
                  <tr>
                    <td colSpan={3} className="px-3 sm:px-4 py-2.5 text-xs uppercase tracking-wide">
                      Total ({purchaseHistory.totals.purchaseCount} Purchases)
                    </td>
                    <td className="px-3 sm:px-4 py-2.5 text-xs font-mono text-slate-700">
                      Total Qty: {purchaseHistory.totals.totalQty}
                    </td>
                    <td className="px-3 sm:px-4 py-2.5" />
                    <td className="px-3 sm:px-4 py-2.5 font-mono text-right tabular-nums whitespace-nowrap">
                      {formatINR(purchaseHistory.totals.totalAmount)}
                    </td>
                    <td className="px-3 sm:px-4 py-2.5 font-mono text-right tabular-nums text-emerald-700 whitespace-nowrap">
                      {formatINR(purchaseHistory.totals.totalPaid)}
                    </td>
                    <td className="px-3 sm:px-4 py-2.5 font-mono text-right tabular-nums text-amber-700 whitespace-nowrap">
                      {formatINR(purchaseHistory.totals.totalPending)}
                    </td>
                    <td className="px-3 sm:px-4 py-2.5" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PRODUCT DETAILS MODAL */}
      {liveSelectedProduct && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Product Details: ${liveSelectedProduct.name}`}
          data-testid="product-details-modal"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Product Details</h3>
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                aria-label="Close Product Details"
                className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="space-y-3">
                <div>
                  <h4 className="text-lg font-bold text-slate-900">{liveSelectedProduct.name}</h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Code: <span className="font-mono">{liveSelectedProduct.internalCode}</span> · Model:{' '}
                    {liveSelectedProduct.compatibleModel} · Unit: {liveSelectedProduct.unit}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-sm">
                  {isOwner && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-xs text-slate-500">Purchase Price (Owner)</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                        {formatINR(liveSelectedProduct.purchasePrice)}
                      </div>
                    </div>
                  )}
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-xs text-slate-500">Selling Price</div>
                    <div className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                      {formatINR(liveSelectedProduct.sellingPrice)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-xs text-slate-500">Available Stock</div>
                    <div className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                      {liveSelectedProduct.stock} {liveSelectedProduct.unit}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-xs text-slate-500">Min Stock / GST</div>
                    <div className="font-mono font-semibold text-slate-800 mt-0.5 tabular-nums">
                      Min {liveSelectedProduct.minStock} · {liveSelectedProduct.gstSlab}%
                    </div>
                  </div>
                </div>

                {liveSelectedProduct.description && (
                  <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
                    {liveSelectedProduct.description}
                  </div>
                )}

                {/* Code 128 Barcode Preview */}
                <div className="p-3 rounded-xl border border-slate-200 bg-white flex flex-col items-center">
                  <BarcodeSVG value={liveSelectedProduct.barcode} height={42} width={1.5} />
                  <button
                    type="button"
                    onClick={() => setStickerProduct(liveSelectedProduct)}
                    className="mt-2 h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Barcode className="w-3.5 h-3.5" /> Print Barcode Stickers
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => openEditForm(liveSelectedProduct)}
                    className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit Product
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustTarget(liveSelectedProduct);
                      setAdjustType('manual_adjustment');
                      setAdjustQty('1');
                      setAdjustReason('');
                    }}
                    className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5" /> Adjust Stock
                  </button>
                </div>

                {isOwner && (
                  <button
                    type="button"
                    onClick={async () => {
                      await softDeleteRecord('products', liveSelectedProduct.id, liveSelectedProduct.name);
                      setSelectedProduct(null);
                    }}
                    className="h-9 px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Move to Trash
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT PRODUCT MODAL */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit Product' : 'Add New Product'}
        >
          <form
            onSubmit={handleSaveProduct}
            className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingId ? 'Edit Product' : 'Add New Spare Part / Product'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Close Product Form"
                className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label htmlFor="prod-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Product Name *
                </label>
                <input
                  id="prod-name"
                  type="text"
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="e.g. Bajaj RE Clutch Plate Set"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label htmlFor="prod-code" className="block text-xs font-medium text-slate-700 mb-1">
                  Internal Product Code *
                </label>
                <input
                  id="prod-code"
                  type="text"
                  required
                  value={pCode}
                  onChange={(e) => setPCode(e.target.value.toUpperCase())}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono uppercase"
                />
              </div>

              <div>
                <label htmlFor="prod-barcode" className="block text-xs font-medium text-slate-700 mb-1">
                  Code 128 Barcode *
                </label>
                <input
                  id="prod-barcode"
                  type="text"
                  required
                  value={pBarcode}
                  onChange={(e) => setPBarcode(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              {isOwner && (
                <div>
                  <label htmlFor="prod-purchase-price" className="block text-xs font-medium text-slate-700 mb-1">
                    Purchase Price (₹) (Owner Only)
                  </label>
                  <input
                    id="prod-purchase-price"
                    type="number"
                    min={0}
                    step="0.01"
                    value={pPurchasePrice}
                    onChange={(e) => setPPurchasePrice(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
              )}

              <div>
                <label htmlFor="prod-selling-price" className="block text-xs font-medium text-slate-700 mb-1">
                  Selling Price (₹) *
                </label>
                <input
                  id="prod-selling-price"
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={pSellingPrice}
                  onChange={(e) => setPSellingPrice(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="prod-stock" className="block text-xs font-medium text-slate-700 mb-1">
                  {editingId ? 'Current Stock (Use Adjust Stock for changes)' : 'Opening Stock'}
                </label>
                <input
                  id="prod-stock"
                  type="number"
                  min={0}
                  disabled={!!editingId}
                  value={pStock}
                  onChange={(e) => setPStock(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono disabled:bg-slate-100"
                />
              </div>

              <div>
                <label htmlFor="prod-min-stock" className="block text-xs font-medium text-slate-700 mb-1">
                  Minimum Stock Alert
                </label>
                <input
                  id="prod-min-stock"
                  type="number"
                  min={0}
                  value={pMinStock}
                  onChange={(e) => setPMinStock(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="prod-model" className="block text-xs font-medium text-slate-700 mb-1">
                  Compatible Vehicle Model
                </label>
                <input
                  id="prod-model"
                  type="text"
                  list="prod-vehicle-models"
                  value={pModel}
                  onChange={(e) => setPModel(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
                <datalist id="prod-vehicle-models">
                  {data.settings.vehicleModels.map((m) => (
                    <option key={m} value={m} />
                  ))}
                  <option value="Universal / All Models" />
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="prod-unit" className="block text-xs font-medium text-slate-700 mb-1">
                    Unit
                  </label>
                  <select
                    id="prod-unit"
                    value={pUnit}
                    onChange={(e) => setPUnit(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    {data.settings.productUnits.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="prod-gst" className="block text-xs font-medium text-slate-700 mb-1">
                    GST Slab %
                  </label>
                  <select
                    id="prod-gst"
                    value={pGstSlab}
                    onChange={(e) => setPGstSlab(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono"
                  >
                    <option value="0">0%</option>
                    {data.settings.taxSlabs.map((s) => (
                      <option key={s} value={s}>
                        {s}%
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!editingId && Number(pStock) > 0 && (
                <div className="sm:col-span-2">
                  <label htmlFor="prod-opening-reason" className="block text-xs font-medium text-slate-700 mb-1">
                    Opening Stock Reason
                  </label>
                  <input
                    id="prod-opening-reason"
                    type="text"
                    value={openingReason}
                    onChange={(e) => setOpeningReason(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              )}

              <div className="sm:col-span-2">
                <label htmlFor="prod-desc" className="block text-xs font-medium text-slate-700 mb-1">
                  Description / Notes
                </label>
                <textarea
                  id="prod-desc"
                  rows={2}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Product
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STOCK ADJUSTMENT MODAL */}
      {adjustTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Stock Adjustment"
        >
          <form
            onSubmit={handleStockAdjustment}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">Adjust Stock · {adjustTarget.name}</h3>
              <p className="text-xs text-slate-500">
                Current Stock: {adjustTarget.stock} {adjustTarget.unit}
              </p>
            </div>

            <div>
              <label htmlFor="adj-type" className="block text-xs font-medium text-slate-700 mb-1">
                Adjustment Type
              </label>
              <select
                id="adj-type"
                value={adjustType}
                onChange={(e) => setAdjustType(e.target.value as StockMovementType)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="damage">Damaged Goods (-)</option>
                <option value="missing">Missing Stock (-)</option>
                <option value="opening">Opening Stock (+)</option>
                <option value="manual_adjustment">Manual Adjustment (+/-)</option>
                <option value="purchase_return">Purchase Return (-)</option>
              </select>
            </div>

            {adjustType === 'manual_adjustment' && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAdjustDirection('in')}
                  className={`flex-1 h-9 rounded-lg text-xs font-semibold border ${
                    adjustDirection === 'in'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'border-slate-300 text-slate-700'
                  }`}
                >
                  Increase Stock (+)
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustDirection('out')}
                  className={`flex-1 h-9 rounded-lg text-xs font-semibold border ${
                    adjustDirection === 'out'
                      ? 'bg-red-600 text-white border-red-600'
                      : 'border-slate-300 text-slate-700'
                  }`}
                >
                  Decrease Stock (-)
                </button>
              </div>
            )}

            <div>
              <label htmlFor="adj-qty" className="block text-xs font-medium text-slate-700 mb-1">
                Quantity
              </label>
              <input
                id="adj-qty"
                type="number"
                min={1}
                required
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
              />
            </div>

            <div>
              <label htmlFor="adj-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Mandatory Reason *
              </label>
              <input
                id="adj-reason"
                type="text"
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="e.g. Broken seal found during shelf audit"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
              >
                Save Adjustment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD SPARE PARTS PURCHASE ENTRY MODAL */}
      {purchaseModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Spare Parts Purchase Entry"
          data-testid="stock-purchase-modal"
        >
          <form
            onSubmit={handleSaveStockPurchase}
            className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Add Spare Parts Purchase</h3>
                <p className="text-xs text-slate-500">
                  Adds stock automatically, updates purchase cost, and syncs to Firestore & Sheets.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPurchaseModalOpen(false)}
                aria-label="Close Purchase Form"
                className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-3.5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="pur-date" className="block text-xs font-medium text-slate-700 mb-1">
                  Purchase Date *
                </label>
                <input
                  id="pur-date"
                  type="date"
                  required
                  value={purDate}
                  onChange={(e) => setPurDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="pur-bill-no" className="block text-xs font-medium text-slate-700 mb-1">
                  Supplier Bill No *
                </label>
                <input
                  id="pur-bill-no"
                  type="text"
                  required
                  value={purBillNo}
                  onChange={(e) => setPurBillNo(e.target.value)}
                  placeholder="e.g. SUP-1042"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="pur-supplier" className="block text-xs font-medium text-slate-700 mb-1">
                  Supplier / Wholesaler Name *
                </label>
                <input
                  id="pur-supplier"
                  type="text"
                  required
                  list="stock-suppliers-list"
                  value={purSupplierName}
                  onChange={(e) => setPurSupplierName(e.target.value)}
                  placeholder="Select existing wholesaler or type supplier name..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                />
                <datalist id="stock-suppliers-list">
                  {activeSuppliers.map((s) => (
                    <option key={s.id} value={s.name} />
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="pur-part-select" className="block text-xs font-medium text-slate-700 mb-1">
                  Select Existing Stock Item (Optional)
                </label>
                <select
                  id="pur-part-select"
                  value={matchedPurchaseProduct?.id ?? ''}
                  onChange={(e) => handleSelectExistingPurchasePart(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  <option value="">-- Pick from existing stock or type new part below --</option>
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Stock: {p.stock} {p.unit} · Cost: {formatINR(p.purchasePrice)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="pur-part-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Part Name *
                </label>
                <input
                  id="pur-part-name"
                  type="text"
                  required
                  list="stock-parts-list"
                  value={purPartName}
                  onChange={(e) => handlePartNameInputChange(e.target.value)}
                  placeholder="e.g. Bajaj RE Brake Shoe Set"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                />
                <datalist id="stock-parts-list">
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
                {purPartName.trim() && (
                  <p
                    className={`mt-1 text-[11px] font-medium ${
                      matchedPurchaseProduct ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {matchedPurchaseProduct
                      ? `Existing stock item · Current Stock: ${matchedPurchaseProduct.stock} ${matchedPurchaseProduct.unit} → will become ${round2(matchedPurchaseProduct.stock + parsedPurQty)} ${matchedPurchaseProduct.unit}`
                      : `New spare part · Will be created in Stock automatically with Qty ${parsedPurQty}`}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="pur-qty" className="block text-xs font-medium text-slate-700 mb-1">
                  Quantity Purchased *
                </label>
                <input
                  id="pur-qty"
                  type="number"
                  min={0.01}
                  step="any"
                  required
                  value={purQty}
                  onChange={(e) => setPurQty(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="pur-cost-rate" className="block text-xs font-medium text-slate-700 mb-1">
                  Purchase Cost Rate / Unit (₹) *
                </label>
                <input
                  id="pur-cost-rate"
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={purCostRate}
                  onChange={(e) => setPurCostRate(e.target.value)}
                  placeholder="0.00"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="pur-selling-rate" className="block text-xs font-medium text-slate-700 mb-1">
                  Selling Rate / Unit (₹) (Optional Update)
                </label>
                <input
                  id="pur-selling-rate"
                  type="number"
                  min={0}
                  step="0.01"
                  value={purSellingRate}
                  onChange={(e) => setPurSellingRate(e.target.value)}
                  placeholder="Leave blank to keep current selling rate"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              {/* Totals & Payment Box */}
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600">Total Purchase Amount</span>
                  <span
                    data-testid="pur-total-amount"
                    className="font-mono text-base font-bold text-slate-900 tabular-nums"
                  >
                    {formatINR(calculatedPurTotal)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="pur-paid-amount" className="text-xs font-medium text-slate-700">
                        Amount Paid (₹)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPurPaidAmount(String(calculatedPurTotal))}
                          className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                        >
                          Full Paid
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          type="button"
                          onClick={() => setPurPaidAmount('0')}
                          className="text-[11px] font-semibold text-amber-700 hover:underline cursor-pointer"
                        >
                          Credit
                        </button>
                      </div>
                    </div>
                    <input
                      id="pur-paid-amount"
                      type="number"
                      min={0}
                      max={calculatedPurTotal || undefined}
                      step="0.01"
                      value={purPaidAmount}
                      onChange={(e) => setPurPaidAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="pur-pay-mode" className="block text-xs font-medium text-slate-700 mb-1">
                      Payment Mode
                    </label>
                    <select
                      id="pur-pay-mode"
                      value={purPaymentMode}
                      onChange={(e) => setPurPaymentMode(e.target.value as 'cash' | 'upi' | 'card')}
                      disabled={parsedPurPaid <= 0}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 text-sm"
                    >
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="card">Card</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-slate-200">
                  <span className="text-xs font-semibold text-slate-600">Pending Supplier Balance</span>
                  <span
                    data-testid="pur-pending-balance"
                    className={`font-mono text-base font-bold tabular-nums ${
                      calculatedPurPending > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatINR(calculatedPurPending)}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPurchaseModalOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={purSaving}
                data-testid="save-stock-purchase-btn"
                className="h-10 px-5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {purSaving ? 'Saving...' : 'Save Purchase & Add Stock'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Barcode Sticker Print Modal */}
      <BarcodeStickerModal
        product={stickerProduct}
        garageName={data.settings.garageName}
        onClose={() => setStickerProduct(null)}
      />
    </div>
  );
};
