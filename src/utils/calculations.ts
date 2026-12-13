import type {
  Bill,
  BillItem,
  CustomerLedgerEntry,
  DailyMetrics,
  Expense,
  JobCard,
  PaymentBreakup,
  PaymentRecord,
  PaymentStatus,
  Product,
  SupplierLedgerEntry,
} from '../types';

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export interface DraftLineInput {
  id: string;
  type: 'part' | 'labour' | 'outside_work';
  productId?: string;
  name: string;
  barcode?: string;
  unit: string;
  qty: number;
  rate: number;
  purchaseRate: number;
  discount: number;
  gstRate: number;
  outsideCostPaid?: number;
}

/**
 * Calculates single line item totals for Non-GST or GST invoices.
 * For GST bills, gstRate (5, 18, 28) is split equally into CGST and SGST.
 */
export function calculateBillLine(
  item: DraftLineInput,
  isGst: boolean
): Omit<BillItem, 'billId'> {
  const qty = Math.max(0, Number(item.qty) || 0);
  const rate = Math.max(0, Number(item.rate) || 0);
  const gross = round2(qty * rate);
  const discount = Math.min(gross, Math.max(0, Number(item.discount) || 0));
  const taxable = round2(gross - discount);
  const effectiveGstRate = isGst ? Math.max(0, Number(item.gstRate) || 0) : 0;
  const halfRate = effectiveGstRate / 2;
  const cgst = isGst ? round2((taxable * halfRate) / 100) : 0;
  const sgst = isGst ? round2((taxable * halfRate) / 100) : 0;
  const lineTotal = round2(taxable + cgst + sgst);

  return {
    id: item.id,
    type: item.type,
    productId: item.productId,
    name: item.name,
    barcode: item.barcode,
    unit: item.unit,
    qty,
    rate,
    purchaseRate: Math.max(0, Number(item.purchaseRate) || 0),
    discount,
    gstRate: effectiveGstRate,
    cgst,
    sgst,
    lineTotal,
    outsideCostPaid: Math.max(0, Number(item.outsideCostPaid) || 0),
  };
}

export interface BillTotalsResult {
  items: Omit<BillItem, 'billId'>[];
  subtotal: number;
  itemDiscountTotal: number;
  billDiscount: number;
  taxableAmount: number;
  cgstTotal: number;
  sgstTotal: number;
  gstTotal: number;
  grandTotal: number;
  partsIncome: number;
  labourIncome: number;
  outsideWorkIncome: number;
  partsCostTotal: number;
  outsideWorkCostPaid: number;
}

/**
 * Calculates complete bill totals, GST breakup, income buckets, and used-parts COGS.
 */
export function calculateBillTotals(
  draftItems: DraftLineInput[],
  billDiscountInput: number,
  isGst: boolean
): BillTotalsResult {
  const computedItems = draftItems.map((d) => calculateBillLine(d, isGst));

  const subtotal = round2(computedItems.reduce((sum, i) => sum + round2(i.qty * i.rate), 0));
  const itemDiscountTotal = round2(computedItems.reduce((sum, i) => sum + i.discount, 0));
  const afterItemDiscount = round2(subtotal - itemDiscountTotal);
  const billDiscount = Math.min(afterItemDiscount, Math.max(0, Number(billDiscountInput) || 0));
  const taxableAmount = round2(afterItemDiscount - billDiscount);

  // If bill-level discount is applied on a GST invoice, proportionally adjust CGST/SGST
  const discountRatio = afterItemDiscount > 0 ? taxableAmount / afterItemDiscount : 1;
  const cgstTotal = isGst
    ? round2(computedItems.reduce((sum, i) => sum + i.cgst, 0) * discountRatio)
    : 0;
  const sgstTotal = isGst
    ? round2(computedItems.reduce((sum, i) => sum + i.sgst, 0) * discountRatio)
    : 0;
  const gstTotal = round2(cgstTotal + sgstTotal);
  const grandTotal = round2(taxableAmount + gstTotal);

  // Income buckets (pro-rated by bill-level discount so income sums accurately to net bill revenue)
  let rawParts = 0;
  let rawLabour = 0;
  let rawOutside = 0;
  let partsCostTotal = 0;
  let outsideWorkCostPaid = 0;

  for (const item of computedItems) {
    const netBeforeTax = round2(item.qty * item.rate - item.discount);
    if (item.type === 'part') {
      rawParts += netBeforeTax;
      partsCostTotal += round2(item.qty * item.purchaseRate);
    } else if (item.type === 'labour') {
      rawLabour += netBeforeTax;
    } else if (item.type === 'outside_work') {
      rawOutside += netBeforeTax;
      outsideWorkCostPaid += round2(item.outsideCostPaid ?? 0);
    }
  }

  const partsIncome = round2(rawParts * discountRatio);
  const labourIncome = round2(rawLabour * discountRatio);
  const outsideWorkIncome = round2(rawOutside * discountRatio);

  return {
    items: computedItems,
    subtotal,
    itemDiscountTotal,
    billDiscount,
    taxableAmount,
    cgstTotal,
    sgstTotal,
    gstTotal,
    grandTotal,
    partsIncome,
    labourIncome,
    outsideWorkIncome,
    partsCostTotal: round2(partsCostTotal),
    outsideWorkCostPaid: round2(outsideWorkCostPaid),
  };
}

export interface PaymentEvaluation {
  cash: number;
  upiVerifiedAmount: number;
  upiUnverifiedAmount: number;
  card: number;
  totalReceived: number;
  remainingBalance: number;
  creditAmount: number;
  paymentStatus: PaymentStatus;
}

/**
 * Evaluates Cash + UPI + Card + Credit split payment.
 * CRITICAL UPI RULE: Displaying a UPI QR code does NOT mark payment as received.
 * Only verified UPI (`upiVerified === true`) counts toward `totalReceived`.
 */
export function evaluatePaymentBreakup(
  grandTotal: number,
  breakup: PaymentBreakup
): PaymentEvaluation {
  const safeTotal = Math.max(0, round2(grandTotal));
  const cash = Math.max(0, round2(breakup.cash || 0));
  const rawUpi = Math.max(0, round2(breakup.upi || 0));
  const upiVerifiedAmount = breakup.upiVerified ? rawUpi : 0;
  const upiUnverifiedAmount = breakup.upiVerified ? 0 : rawUpi;
  const card = Math.max(0, round2(breakup.card || 0));

  const totalReceived = round2(cash + upiVerifiedAmount + card);
  const remainingBalance = Math.max(0, round2(safeTotal - totalReceived));
  const creditAmount = remainingBalance;

  let paymentStatus: PaymentStatus = 'Unpaid';
  if (safeTotal === 0 || remainingBalance <= 0.009) {
    paymentStatus = 'Paid';
  } else if (totalReceived > 0) {
    paymentStatus = 'Partial';
  } else {
    paymentStatus = 'Unpaid';
  }

  return {
    cash,
    upiVerifiedAmount,
    upiUnverifiedAmount,
    card,
    totalReceived,
    remainingBalance,
    creditAmount,
    paymentStatus,
  };
}

/**
 * Customer outstanding balance from ledger entries:
 * Balance = sum(debit) - sum(credit)
 */
export function calculateCustomerBalance(entries: CustomerLedgerEntry[]): {
  totalDue: number;
  totalReceived: number;
  remainingBalance: number;
} {
  let totalDue = 0;
  let totalReceived = 0;
  for (const e of entries) {
    totalDue += Number(e.debit) || 0;
    totalReceived += Number(e.credit) || 0;
  }
  return {
    totalDue: round2(totalDue),
    totalReceived: round2(totalReceived),
    remainingBalance: round2(Math.max(0, totalDue - totalReceived)),
  };
}

/**
 * Supplier outstanding balance from ledger entries:
 * Balance = sum(debit) - sum(credit)
 */
export function calculateSupplierBalance(entries: SupplierLedgerEntry[]): {
  totalPurchases: number;
  totalPaid: number;
  pendingBalance: number;
} {
  let totalPurchases = 0;
  let totalPaid = 0;
  for (const e of entries) {
    totalPurchases += Number(e.debit) || 0;
    totalPaid += Number(e.credit) || 0;
  }
  return {
    totalPurchases: round2(totalPurchases),
    totalPaid: round2(totalPaid),
    pendingBalance: round2(Math.max(0, totalPurchases - totalPaid)),
  };
}

/**
 * Low stock detection and suggested order list.
 */
export function getLowStockProducts(products: Product[]): Array<Product & { suggestedOrderQty: number }> {
  return products
    .filter((p) => !p.deletedAt && p.stock <= p.minStock)
    .map((p) => {
      const target = Math.max(p.minStock * 2, p.minStock + 5);
      const suggestedOrderQty = Math.max(1, Math.ceil(target - p.stock));
      return { ...p, suggestedOrderQty };
    })
    .sort((a, b) => a.stock - b.stock);
}

/**
 * Computes exact date-filtered dashboard & daily closing metrics.
 * STRICT PROFIT RULE (PDF Section 10):
 * - Do NOT subtract full purchase invoice cost on purchase date.
 * - ONLY count `partsCostTotal` (purchase cost of parts actually sold or used in bills on that date).
 * - Do NOT count Old Credit Collection again as new sales income.
 * - Net Profit = (Parts + Labour + Outside Work Income) - Used Parts Purchase Cost - Outside Work Cost Paid - Other Expenses.
 */
export function computeDailyMetrics(params: {
  targetDate: string;
  bills: Bill[];
  payments: PaymentRecord[];
  expenses: Expense[];
  jobCards: JobCard[];
  products: Product[];
  customerLedger: CustomerLedgerEntry[];
}): DailyMetrics {
  const { targetDate, bills, payments, expenses, jobCards, products, customerLedger } = params;

  const trashedBillIds = new Set(
    bills.filter((b) => Boolean(b.deletedAt)).map((b) => b.id)
  );

  const dayBills = bills.filter(
    (b) => !b.deletedAt && !b.isEstimate && b.status === 'active' && b.date === targetDate
  );

  const dayPayments = payments.filter(
    (p) =>
      p.date === targetDate &&
      p.direction === 'in' &&
      !(p.billId && trashedBillIds.has(p.billId))
  );
  const dayExpenses = expenses.filter((e) => !e.deletedAt && e.date === targetDate);

  const totalBills = dayBills.length;
  const grossSales = round2(dayBills.reduce((s, b) => s + b.grandTotal, 0));
  const totalDiscounts = round2(
    dayBills.reduce((s, b) => s + b.itemDiscountTotal + b.billDiscount, 0)
  );
  const partsIncome = round2(dayBills.reduce((s, b) => s + b.partsIncome, 0));
  const labourIncome = round2(dayBills.reduce((s, b) => s + b.labourIncome, 0));
  const outsideWorkIncome = round2(dayBills.reduce((s, b) => s + b.outsideWorkIncome, 0));
  const partsCostUsed = round2(dayBills.reduce((s, b) => s + b.partsCostTotal, 0));
  const billOutsideWorkPaid = round2(dayBills.reduce((s, b) => s + (b.outsideWorkCostPaid || 0), 0));

  const expenseOutsideWorkPaid = round2(
    dayExpenses
      .filter((e) => e.category === 'outside_work_paid')
      .reduce((s, e) => s + e.amount, 0)
  );
  const otherExpenses = round2(
    dayExpenses
      .filter((e) => e.category !== 'outside_work_paid')
      .reduce((s, e) => s + e.amount, 0)
  );

  const outsideWorkCostPaid = round2(billOutsideWorkPaid + expenseOutsideWorkPaid);
  const totalExpenses = round2(expenseOutsideWorkPaid + otherExpenses);
  const cashExpenses = round2(
    dayExpenses.filter((e) => e.paymentMode === 'cash').reduce((s, e) => s + e.amount, 0)
  );

  // Strict Profit Formula from PDF Section 10:
  const totalRevenueForProfit = round2(partsIncome + labourIncome + outsideWorkIncome);
  const netProfit = round2(
    totalRevenueForProfit - partsCostUsed - outsideWorkCostPaid - otherExpenses
  );

  // Payment / collection metrics (kept separate from profit calculation)
  const cashReceived = round2(
    dayPayments.filter((p) => p.mode === 'cash').reduce((s, p) => s + p.amount, 0)
  );
  const upiReceived = round2(
    dayPayments
      .filter((p) => p.mode === 'upi' && p.upiVerified !== false)
      .reduce((s, p) => s + p.amount, 0)
  );
  const cardReceived = round2(
    dayPayments.filter((p) => p.mode === 'card').reduce((s, p) => s + p.amount, 0)
  );
  const newCredit = round2(dayBills.reduce((s, b) => s + b.pendingAmount, 0));
  const oldCreditCollected = round2(
    dayPayments
      .filter((p) => p.category === 'old_credit_collection')
      .reduce((s, p) => s + p.amount, 0)
  );

  // Live operational counts
  const pendingJobCardsCount = jobCards.filter(
    (j) => !j.deletedAt && j.workStatus !== 'Delivered'
  ).length;
  const lowStockCount = getLowStockProducts(products).length;

  // Total pending customer payments across all customers (excluding trashed bills)
  const byCustomer = new Map<string, CustomerLedgerEntry[]>();
  for (const entry of customerLedger) {
    if (entry.billId && trashedBillIds.has(entry.billId)) continue;
    const arr = byCustomer.get(entry.customerId) ?? [];
    arr.push(entry);
    byCustomer.set(entry.customerId, arr);
  }
  let totalPendingCustomerPayments = 0;
  for (const entries of byCustomer.values()) {
    totalPendingCustomerPayments += calculateCustomerBalance(entries).remainingBalance;
  }

  return {
    date: targetDate,
    totalBills,
    grossSales,
    totalDiscounts,
    partsIncome,
    labourIncome,
    outsideWorkIncome,
    partsCostUsed,
    outsideWorkCostPaid,
    otherExpenses,
    totalExpenses,
    netProfit,
    cashReceived,
    upiReceived,
    cardReceived,
    newCredit,
    oldCreditCollected,
    cashExpenses,
    pendingJobCardsCount,
    lowStockCount,
    totalPendingCustomerPayments: round2(totalPendingCustomerPayments),
  };
}

/**
 * Expected Closing Cash formula (PDF Section 10 / 16):
 * Expected Closing Cash = Opening Cash + Cash Received - Cash Expenses - Cash Paid Out
 */
export function calculateExpectedClosingCash(
  openingCash: number,
  cashReceived: number,
  cashExpenses: number,
  cashPaidOut: number
): number {
  return round2(
    (Number(openingCash) || 0) +
      (Number(cashReceived) || 0) -
      (Number(cashExpenses) || 0) -
      (Number(cashPaidOut) || 0)
  );
}

/**
 * Duplicate bill guard helper
 */
export function hasDuplicateTransaction(bills: Bill[], transactionId: string): boolean {
  return bills.some((b) => b.transactionId === transactionId);
}

/**
 * Spare parts profit for the selected date:
 * Parts Profit = Parts Sale - Parts Cost (COGS of sold/used parts)
 */
export function calculatePartsProfit(partsSale: number, partsCostUsed: number): number {
  return round2((Number(partsSale) || 0) - (Number(partsCostUsed) || 0));
}
