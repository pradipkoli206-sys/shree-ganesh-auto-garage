import type { Bill, BillItem, GarageSettings } from '../types';
import { round2 } from './calculations';
import { formatOwnerMobileLine } from './shopCloudConfig';
import { formatINR, formatISTDateTime } from './timezone';

export interface BillUpiQrSpec {
  shouldShowQr: boolean;
  upiUri: string;
  amount: number;
  caption: string;
}

export interface BillImageRow {
  index: number;
  name: string;
  typeLabel: 'Part' | 'Labour' | 'Outside';
  qtyText: string;
  rateText: string;
  gstText: string;
  amountText: string;
  discountText: string;
}

export interface BillImageModel {
  garageName: string;
  ownerName: string;
  address: string;
  mobile: string;
  contactLine: string;
  gstin: string;
  docTitle: string;
  billNumber: string;
  dateTimeText: string;
  statusText: string;
  statusTone: 'emerald' | 'amber' | 'red' | 'slate';
  customerName: string;
  customerMobile: string;
  vehicleNumber: string;
  vehicleModel: string;
  hasParts: boolean;
  isGst: boolean;
  isEstimate: boolean;
  rows: BillImageRow[];
  subtotalText: string;
  discountText: string;
  cgstText: string;
  sgstText: string;
  grandTotalText: string;
  paymentStatus: string;
  cashText: string;
  upiText: string;
  cardText: string;
  paidText: string;
  pendingAmount: number;
  pendingText: string;
  qr: BillUpiQrSpec;
  invoiceFooter: string;
}

export function buildBillImageFilename(bill: Pick<Bill, 'billNumber'>): string {
  const safe = (bill.billNumber || 'Bill')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${safe || 'Bill'}.png`;
}

export function buildBillUpiQrSpec(
  bill: Pick<Bill, 'billNumber' | 'grandTotal' | 'pendingAmount' | 'isEstimate' | 'status'>,
  settings: Pick<GarageSettings, 'upiId' | 'garageName'>
): BillUpiQrSpec {
  const upiId = (settings.upiId || '').trim();
  const payeeName = (settings.garageName || 'Auto Garage').trim();
  const isPayableBill = bill.status === 'active';
  const amount = bill.pendingAmount > 0 ? round2(bill.pendingAmount) : round2(bill.grandTotal);

  if (!upiId || !isPayableBill || amount <= 0) {
    return {
      shouldShowQr: false,
      upiUri: '',
      amount: 0,
      caption: '',
    };
  }

  const pa = encodeURIComponent(upiId);
  const pn = encodeURIComponent(payeeName);
  const tn = encodeURIComponent(`Bill ${bill.billNumber}`);
  const upiUri = `upi://pay?pa=${pa}&pn=${pn}&am=${amount.toFixed(2)}&cu=INR&tn=${tn}`;
  const caption =
    bill.pendingAmount > 0
      ? `Scan to Pay Due: ${formatINR(amount)}`
      : `Scan to Pay via UPI (${formatINR(amount)})`;

  return {
    shouldShowQr: true,
    upiUri,
    amount,
    caption,
  };
}

export function buildBillImageModel(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings
): BillImageModel {
  const hasParts = items.some((it) => it.type === 'part');
  const docTitle = bill.isEstimate
    ? 'REPAIR ESTIMATE'
    : bill.isGst
      ? 'TAX INVOICE (GST)'
      : 'CASH MEMO / BILL';

  const statusText =
    bill.status !== 'active'
      ? bill.status.toUpperCase()
      : bill.isEstimate
        ? 'ESTIMATE'
        : bill.paymentStatus.toUpperCase();

  const statusTone: BillImageModel['statusTone'] =
    bill.status !== 'active'
      ? 'slate'
      : bill.isEstimate
        ? 'amber'
        : bill.paymentStatus === 'Paid'
          ? 'emerald'
          : bill.paymentStatus === 'Partial'
            ? 'amber'
            : 'red';

  const totalDiscount = round2((bill.itemDiscountTotal || 0) + (bill.billDiscount || 0));

  const upiSuffix =
    bill.paymentBreakup.upi > 0
      ? bill.paymentBreakup.upiVerified
        ? ' (Verified)'
        : ' (Unverified)'
      : '';

  const rows: BillImageRow[] = items.map((it, idx) => ({
    index: idx + 1,
    name: it.name,
    typeLabel: it.type === 'part' ? 'Part' : it.type === 'labour' ? 'Labour' : 'Outside',
    qtyText: it.type === 'part' ? `${it.qty} ${it.unit}` : '—',
    rateText: formatINR(it.rate),
    gstText: `${it.gstRate}%`,
    amountText: formatINR(it.lineTotal),
    discountText: it.discount > 0 ? `Disc: -${formatINR(it.discount)}` : '',
  }));

  return {
    garageName: settings.garageName || 'Auto Garage',
    ownerName: (settings.ownerName || '').trim(),
    address: settings.address || '',
    mobile: settings.mobile || '-',
    contactLine: formatOwnerMobileLine(settings.ownerName, settings.mobile),
    gstin: bill.isGst && settings.gstin ? settings.gstin : '',
    docTitle,
    billNumber: bill.billNumber,
    dateTimeText: formatISTDateTime(bill.dateTime),
    statusText,
    statusTone,
    customerName: bill.customerName || 'Walk-in Customer',
    customerMobile: bill.customerMobile || '',
    vehicleNumber: bill.vehicleNumber || '',
    vehicleModel: bill.vehicleModel || '',
    hasParts,
    isGst: bill.isGst,
    isEstimate: bill.isEstimate,
    rows,
    subtotalText: formatINR(bill.subtotal),
    discountText: totalDiscount > 0 ? `-${formatINR(totalDiscount)}` : '',
    cgstText: formatINR(bill.cgstTotal),
    sgstText: formatINR(bill.sgstTotal),
    grandTotalText: formatINR(bill.grandTotal),
    paymentStatus: bill.paymentStatus,
    cashText: formatINR(bill.paymentBreakup.cash),
    upiText: `${formatINR(bill.paymentBreakup.upi)}${upiSuffix}`,
    cardText: formatINR(bill.paymentBreakup.card),
    paidText: formatINR(bill.paidAmount),
    pendingAmount: bill.pendingAmount,
    pendingText: formatINR(bill.pendingAmount),
    qr: buildBillUpiQrSpec(bill, settings),
    invoiceFooter: settings.invoiceFooter || '',
  };
}

export type ShareFileOutcome = 'shared' | 'downloaded' | 'cancelled';
export type ShareImageOutcome = ShareFileOutcome;

export interface ShareNavigatorLike {
  share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
  canShare?: (data: { files?: File[] }) => boolean;
}

function isAbortError(err: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

/**
 * Triggers native mobile share sheet with the PNG File (`files: [pngFile]`) so the user can pick WhatsApp directly.
 * Runs synchronously up to `nav.share(...)` so browser transient user activation is never lost.
 * Falls back cleanly to downloading the PNG when native file sharing is unsupported or fails.
 */
export async function shareOrDownloadPngFile(
  pngBlob: Blob,
  fileName: string,
  nav: ShareNavigatorLike | undefined,
  downloadFallback: (blob: Blob, filename: string) => void
): Promise<ShareImageOutcome> {
  if (typeof File !== 'undefined' && nav && typeof nav.share === 'function') {
    const pngFile = new File([pngBlob], fileName, { type: 'image/png' });
    const canShareFiles =
      typeof nav.canShare !== 'function' || nav.canShare({ files: [pngFile] });
    if (canShareFiles) {
      try {
        // Pass ONLY { files: [pngFile] } so WhatsApp appears cleanly in Android/iOS native share sheets
        await nav.share({ files: [pngFile] });
        return 'shared';
      } catch (err) {
        if (isAbortError(err)) {
          return 'cancelled';
        }
      }
    }
  }

  downloadFallback(pngBlob, fileName);
  return 'downloaded';
}

/**
 * Triggers native mobile share sheet with the PDF File (`application/pdf`) via
 * `navigator.share({ files: [pdfFile], title: billTitle })` so WhatsApp opens directly.
 * Only falls back to downloading if `navigator.share` is unavailable or `navigator.canShare({ files })` is false.
 */
export async function shareOrDownloadPdfFile(
  pdfBlob: Blob,
  fileName: string,
  billTitle: string,
  nav: ShareNavigatorLike | undefined,
  downloadFallback: (blob: Blob, filename: string) => void
): Promise<ShareFileOutcome> {
  const canUseShareApi = typeof File !== 'undefined' && Boolean(nav) && typeof nav?.share === 'function';
  if (!canUseShareApi || !nav?.share) {
    downloadFallback(pdfBlob, fileName);
    return 'downloaded';
  }

  const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });
  const canShareFiles =
    typeof nav.canShare !== 'function' || nav.canShare({ files: [pdfFile] });

  if (!canShareFiles) {
    downloadFallback(pdfBlob, fileName);
    return 'downloaded';
  }

  try {
    await nav.share({ files: [pdfFile], title: billTitle });
    return 'shared';
  } catch (err) {
    if (isAbortError(err)) {
      return 'cancelled';
    }
    // Some Android WebViews reject combining `title` with `files` via TypeError; retry with files-only
    if (err instanceof TypeError) {
      try {
        await nav.share({ files: [pdfFile] });
        return 'shared';
      } catch (retryErr) {
        if (isAbortError(retryErr)) {
          return 'cancelled';
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

export interface ClipboardEnvLike {
  clipboard?: {
    writeText?: (text: string) => Promise<void>;
  };
  execCommandCopy?: (text: string) => boolean;
}

export function copyTextWithTextareaFallback(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  let textarea: HTMLTextAreaElement | null = null;
  try {
    textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    if (textarea && textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
  }
}

/**
 * Copies the customer's mobile number to the clipboard right before WhatsApp bill sharing,
 * without blocking transient user-gesture activation for `navigator.share()`.
 * Uses `navigator.clipboard.writeText` with a hidden textarea + `document.execCommand('copy')` fallback.
 * Does nothing (and never throws) when no mobile number is saved on the bill.
 */
export function copyCustomerMobileForShare(
  customerMobile: string | null | undefined,
  onCopied?: (mobile: string) => void,
  env?: ClipboardEnvLike
): Promise<boolean> {
  const mobile = (customerMobile ?? '').trim();
  if (!mobile) {
    return Promise.resolve(false);
  }

  const clipboard =
    env && 'clipboard' in env
      ? env.clipboard
      : typeof navigator !== 'undefined'
        ? navigator.clipboard
        : undefined;
  const fallbackCopy = env?.execCommandCopy ?? copyTextWithTextareaFallback;

  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      return Promise.resolve(clipboard.writeText(mobile))
        .then(() => {
          onCopied?.(mobile);
          return true;
        })
        .catch(() => {
          const ok = fallbackCopy(mobile);
          if (ok) onCopied?.(mobile);
          return ok;
        });
    } catch {
      const ok = fallbackCopy(mobile);
      if (ok) onCopied?.(mobile);
      return Promise.resolve(ok);
    }
  }

  const ok = fallbackCopy(mobile);
  if (ok) onCopied?.(mobile);
  return Promise.resolve(ok);
}

