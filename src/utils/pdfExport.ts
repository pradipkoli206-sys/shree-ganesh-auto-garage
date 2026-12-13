import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { DatabaseSnapshot } from '../db/database';
import type {
  Bill,
  BillItem,
  Customer,
  CustomerLedgerEntry,
  GarageSettings,
  Product,
  Supplier,
  SupplierLedgerEntry,
} from '../types';
import { calculateCustomerBalance, calculateSupplierBalance, round2 } from './calculations';
import { formatISTDateLabel, formatISTDateTime, getISTDateString } from './timezone';
import {
  copyCustomerMobileForShare,
  shareOrDownloadPdfFile,
  type ShareFileOutcome,
} from './billImageHelpers';
import { buildFullGarageReportModel } from './backupReminderHelpers';
import { formatOwnerMobileLine, sanitizeGarageFilenamePrefix } from './shopCloudConfig';

// Cached base64 strings for bundled DejaVuSans (contains U+20B9 Rupee symbol ₹)
let cachedFonts: { regular: string; bold: string } | null = null;
let fontLoadPromise: Promise<{ regular: string; bold: string } | null> | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function loadDejaVuFonts(): Promise<{ regular: string; bold: string } | null> {
  if (cachedFonts) return cachedFonts;
  if (typeof fetch !== 'function') return null;
  if (!fontLoadPromise) {
    fontLoadPromise = (async () => {
      try {
        const [regRes, boldRes] = await Promise.all([
          fetch('/fonts/DejaVuSans.ttf'),
          fetch('/fonts/DejaVuSans-Bold.ttf'),
        ]);
        if (!regRes.ok || !boldRes.ok) return null;
        const [regBuf, boldBuf] = await Promise.all([
          regRes.arrayBuffer(),
          boldRes.arrayBuffer(),
        ]);
        cachedFonts = {
          regular: arrayBufferToBase64(regBuf),
          bold: arrayBufferToBase64(boldBuf),
        };
        return cachedFonts;
      } catch {
        return null;
      }
    })();
  }
  return fontLoadPromise;
}

export function preloadPdfFonts(): Promise<{ regular: string; bold: string } | null> {
  return loadDejaVuFonts();
}

function applyDocFontSync(
  doc: jsPDF,
  fonts: { regular: string; bold: string } | null
): { fontName: string; hasRupee: boolean } {
  if (fonts) {
    doc.addFileToVFS('DejaVuSans.ttf', fonts.regular);
    doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
    doc.addFileToVFS('DejaVuSans-Bold.ttf', fonts.bold);
    doc.addFont('DejaVuSans-Bold.ttf', 'DejaVuSans', 'bold');
    doc.setFont('DejaVuSans', 'normal');
    return { fontName: 'DejaVuSans', hasRupee: true };
  }
  doc.setFont('helvetica', 'normal');
  return { fontName: 'helvetica', hasRupee: false };
}

async function setupDocFont(doc: jsPDF): Promise<{ fontName: string; hasRupee: boolean }> {
  const fonts = await loadDejaVuFonts();
  return applyDocFontSync(doc, fonts);
}

function triggerPdfBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function formatPdfINR(value: number, hasRupee = true): string {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Math.round((safe + Number.EPSILON) * 100) / 100;
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.005;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(rounded));
  const prefix = hasRupee ? '₹' : 'Rs. ';
  return `${rounded < 0 ? '-' : ''}${prefix}${formatted}`;
}

function normalizeCurrencyCell(val: string, hasRupee: boolean): string {
  if (hasRupee) return val;
  return val.replace(/₹\s?/g, 'Rs. ');
}

interface SummaryCardItem {
  label: string;
  value: string;
  tone?: 'slate' | 'emerald' | 'red' | 'amber';
}

function drawGarageHeader(
  doc: jsPDF,
  settings: GarageSettings,
  documentTitle: string,
  rightLines: string[],
  fontName: string,
  showGstin = false
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 4, 'F');

  doc.setFont(fontName, 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.garageName || 'Auto Garage', margin, 16);

  doc.setFont(fontName, 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  let leftY = 22.5;
  if (settings.address) {
    const addrLines = doc.splitTextToSize(settings.address, pageWidth * 0.54);
    doc.text(addrLines, margin, leftY);
    leftY += addrLines.length * 4.8;
  }
  const contactParts = [formatOwnerMobileLine(settings.ownerName, settings.mobile)];
  if (showGstin && settings.gstin) {
    contactParts.push(`GSTIN: ${settings.gstin}`);
  }
  const contactLines = doc.splitTextToSize(contactParts.join('  |  '), pageWidth * 0.56);
  doc.text(contactLines, margin, leftY);
  leftY += contactLines.length * 4.8 + 0.5;

  doc.setFont(fontName, 'bold');
  doc.setFontSize(13);
  doc.setTextColor(180, 83, 9);
  doc.text(documentTitle, pageWidth - margin, 16, { align: 'right' });

  doc.setFont(fontName, 'normal');
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  let rightY = 22.5;
  for (const line of rightLines) {
    doc.text(line, pageWidth - margin, rightY, { align: 'right' });
    rightY += 5;
  }

  const bottomY = Math.max(leftY, rightY) + 2;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.5);
  doc.line(margin, bottomY, pageWidth - margin, bottomY);
  doc.setTextColor(15, 23, 42);

  return bottomY + 5;
}

function drawSummaryCards(
  doc: jsPDF,
  startY: number,
  cards: SummaryCardItem[],
  fontName: string
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const gap = 4;
  const totalWidth = pageWidth - margin * 2;
  const cardWidth = (totalWidth - gap * (cards.length - 1)) / cards.length;
  const cardHeight = 19;

  cards.forEach((card, idx) => {
    const x = margin + idx * (cardWidth + gap);
    const bg: [number, number, number] =
      card.tone === 'emerald'
        ? [236, 253, 245]
        : card.tone === 'red'
          ? [254, 242, 242]
          : card.tone === 'amber'
            ? [255, 251, 235]
            : [248, 250, 252];
    const border: [number, number, number] =
      card.tone === 'emerald'
        ? [167, 243, 208]
        : card.tone === 'red'
          ? [254, 202, 202]
          : card.tone === 'amber'
            ? [253, 230, 138]
            : [226, 232, 240];
    const valColor: [number, number, number] =
      card.tone === 'emerald'
        ? [4, 120, 87]
        : card.tone === 'red'
          ? [185, 28, 28]
          : card.tone === 'amber'
            ? [180, 83, 9]
            : [15, 23, 42];

    doc.setFillColor(...bg);
    doc.setDrawColor(...border);
    doc.setLineWidth(0.4);
    doc.roundedRect(x, startY, cardWidth, cardHeight, 2.5, 2.5, 'FD');

    doc.setFont(fontName, 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(card.label, x + 4, startY + 6.5);

    doc.setFont(fontName, 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...valColor);
    doc.text(card.value, x + 4, startY + 14.5);
  });

  doc.setTextColor(15, 23, 42);
  return startY + cardHeight + 6;
}

function getLastTableY(doc: jsPDF, fallback: number): number {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (doc as any).lastAutoTable?.finalY ?? fallback;
}

function populateBillPDFDoc(
  doc: jsPDF,
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings,
  fontName: string,
  hasRupee: boolean
): jsPDF {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const fmt = (v: number) => formatPdfINR(v, hasRupee);

  const title = bill.isEstimate
    ? 'REPAIR ESTIMATE'
    : bill.isGst
      ? 'TAX INVOICE (GST)'
      : 'CASH MEMO / BILL';

  let y = drawGarageHeader(
    doc,
    settings,
    title,
    [
      `Bill No: ${bill.billNumber}`,
      `Date: ${formatISTDateTime(bill.dateTime)}`,
      `Status: ${bill.paymentStatus}${bill.status !== 'active' ? ` (${bill.status.toUpperCase()})` : ''}`,
    ],
    fontName,
    bill.isGst
  );

  // Customer & Vehicle details card
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, pageWidth - margin * 2, 18, 2.5, 2.5, 'FD');

  doc.setFont(fontName, 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Customer: ${bill.customerName || 'Walk-in Customer'}`, margin + 4, y + 6.5);

  doc.setFont(fontName, 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`Mobile: ${bill.customerMobile || '-'}`, margin + 4, y + 13.5);

  if (bill.vehicleNumber || bill.vehicleModel) {
    doc.setFont(fontName, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`Vehicle: ${bill.vehicleNumber || '-'}`, pageWidth - margin - 4, y + 6.5, { align: 'right' });
    doc.setFont(fontName, 'normal');
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    if (bill.vehicleModel) {
      doc.text(bill.vehicleModel, pageWidth - margin - 4, y + 13.5, { align: 'right' });
    }
  }

  y += 23;

  // Items Table — Qty shown ONLY for Spare Parts; completely omitted when bill has no spare parts
  const hasParts = items.some((it) => it.type === 'part');
  const hasDiscounts = items.some((it) => it.discount > 0);

  const headRow: string[] = ['#', 'Item / Work', 'Type'];
  if (hasParts) headRow.push('Qty');
  headRow.push('Rate');
  if (hasDiscounts) headRow.push('Disc');
  if (bill.isGst) headRow.push('GST %', 'Tax');
  headRow.push('Amount');

  const bodyRows = items.map((it, idx) => {
    const row: string[] = [
      String(idx + 1),
      it.name,
      it.type === 'part' ? 'Part' : it.type === 'labour' ? 'Labour' : 'Outside',
    ];
    if (hasParts) {
      row.push(it.type === 'part' ? `${it.qty} ${it.unit}` : '—');
    }
    row.push(fmt(it.rate));
    if (hasDiscounts) row.push(it.discount > 0 ? fmt(it.discount) : '—');
    if (bill.isGst) row.push(`${it.gstRate}%`, fmt(it.cgst + it.sgst));
    row.push(fmt(it.lineTotal));
    return row;
  });

  const colStyles: Record<number, { halign?: 'left' | 'right' | 'center'; cellWidth?: number }> = {
    0: { halign: 'center', cellWidth: 10 },
  };
  let colIdx = 3;
  if (hasParts) {
    colStyles[colIdx] = { halign: 'right' };
    colIdx += 1;
  }
  colStyles[colIdx] = { halign: 'right' };
  colIdx += 1;
  if (hasDiscounts) {
    colStyles[colIdx] = { halign: 'right' };
    colIdx += 1;
  }
  if (bill.isGst) {
    colStyles[colIdx] = { halign: 'right' };
    colStyles[colIdx + 1] = { halign: 'right' };
    colIdx += 2;
  }
  colStyles[colIdx] = { halign: 'right' };

  autoTable(doc, {
    startY: y,
    head: [headRow],
    body: bodyRows,
    theme: 'grid',
    styles: {
      font: fontName,
      fontSize: 10,
      cellPadding: 3.5,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.3,
    },
    headStyles: {
      font: fontName,
      fontStyle: 'bold',
      fontSize: 10,
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: colStyles,
  });

  let blockY = getLastTableY(doc, y + 40) + 7;
  if (blockY > 215) {
    doc.addPage();
    blockY = 18;
  }

  blockY = drawSummaryCards(
    doc,
    blockY,
    [
      { label: 'Grand Total', value: fmt(bill.grandTotal), tone: 'slate' },
      { label: 'Paid Amount', value: fmt(bill.paidAmount), tone: 'emerald' },
      {
        label: 'Pending Balance',
        value: fmt(bill.pendingAmount),
        tone: bill.pendingAmount > 0 ? 'red' : 'slate',
      },
    ],
    fontName
  );

  const colGap = 6;
  const halfW = (pageWidth - margin * 2 - colGap) / 2;
  const boxH = bill.isGst ? 38 : 31;

  // Left: Payment Breakup
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, blockY, halfW, boxH, 2.5, 2.5, 'FD');

  doc.setFont(fontName, 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Payment Breakup (${bill.paymentStatus})`, margin + 4, blockY + 6.5);

  doc.setFont(fontName, 'normal');
  doc.setFontSize(9.8);
  doc.setTextColor(51, 65, 85);
  let py = blockY + 13;
  doc.text(`Cash: ${fmt(bill.paymentBreakup.cash)}`, margin + 4, py);
  py += 5.5;
  const upiSuffix =
    bill.paymentBreakup.upi > 0
      ? bill.paymentBreakup.upiVerified
        ? ' (Verified)'
        : ' (Unverified)'
      : '';
  doc.text(`UPI: ${fmt(bill.paymentBreakup.upi)}${upiSuffix}`, margin + 4, py);
  py += 5.5;
  doc.text(`Card: ${fmt(bill.paymentBreakup.card)}`, margin + 4, py);
  if (bill.pendingAmount > 0) {
    py += 5.5;
    doc.setFont(fontName, 'bold');
    doc.setTextColor(185, 28, 28);
    doc.text(`Credit / Udhari: ${fmt(bill.pendingAmount)}`, margin + 4, py);
  }

  // Right: Totals Breakup
  const rightX = margin + halfW + colGap;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(rightX, blockY, halfW, boxH, 2.5, 2.5, 'FD');

  let ry = blockY + 7;
  doc.setFont(fontName, 'normal');
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  doc.text('Subtotal:', rightX + 4, ry);
  doc.text(fmt(bill.subtotal), rightX + halfW - 4, ry, { align: 'right' });
  ry += 6;

  const totalDisc = round2(bill.itemDiscountTotal + bill.billDiscount);
  if (totalDisc > 0) {
    doc.text('Total Discount:', rightX + 4, ry);
    doc.text(`-${fmt(totalDisc)}`, rightX + halfW - 4, ry, { align: 'right' });
    ry += 6;
  }

  if (bill.isGst) {
    doc.text('CGST:', rightX + 4, ry);
    doc.text(fmt(bill.cgstTotal), rightX + halfW - 4, ry, { align: 'right' });
    ry += 5.5;
    doc.text('SGST:', rightX + 4, ry);
    doc.text(fmt(bill.sgstTotal), rightX + halfW - 4, ry, { align: 'right' });
    ry += 6;
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(rightX + 4, ry - 2, rightX + halfW - 4, ry - 2);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('Grand Total:', rightX + 4, ry + 3.5);
  doc.text(fmt(bill.grandTotal), rightX + halfW - 4, ry + 3.5, { align: 'right' });

  // Invoice Footer (UPI ID is intentionally never printed on bills or PDFs)
  const footerY = blockY + boxH + 8;
  if (settings.invoiceFooter) {
    doc.setFont(fontName, 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    const footerLines = doc.splitTextToSize(settings.invoiceFooter, pageWidth - margin * 2);
    doc.text(footerLines, pageWidth / 2, footerY, { align: 'center' });
  }

  return doc;
}

/**
 * Builds the clean, mobile-readable Bill PDF (used by both Export PDF and WhatsApp Share PDF).
 * Omits Qty completely for Labour & Outside Work (keeps Qty strictly for Spare Parts).
 */
export async function buildBillPDFDoc(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const { fontName, hasRupee } = await setupDocFont(doc);
  return populateBillPDFDoc(doc, bill, items, settings, fontName, hasRupee);
}

/**
 * Synchronously builds a Bill PDF Blob using cached DejaVuSans fonts (or helvetica fallback),
 * avoiding async awaits so navigator.share() preserves transient user-gesture activation.
 */
export function buildBillPDFBlobSync(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const { fontName, hasRupee } = applyDocFontSync(doc, cachedFonts);
  populateBillPDFDoc(doc, bill, items, settings, fontName, hasRupee);
  return doc.output('blob');
}

export async function buildBillPDFBlob(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings
): Promise<Blob> {
  const doc = await buildBillPDFDoc(bill, items, settings);
  return doc.output('blob');
}

export async function exportBillPDF(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings
): Promise<void> {
  const doc = await buildBillPDFDoc(bill, items, settings);
  doc.save(`${bill.billNumber}.pdf`);
}

export async function shareBillPDFViaWhatsApp(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings,
  preRenderedBlob?: Blob | null
): Promise<ShareFileOutcome> {
  const fileName = `${bill.billNumber}.pdf`;
  // Use pre-rendered PDF Blob or synchronous generation so navigator.share() runs immediately inside the tap gesture
  const pdfBlob = preRenderedBlob ?? buildBillPDFBlobSync(bill, items, settings);

  return shareOrDownloadPdfFile(
    pdfBlob,
    fileName,
    bill.billNumber,
    typeof navigator !== 'undefined' ? navigator : undefined,
    triggerPdfBlobDownload
  );
}

export async function shareBillPdfWithFeedback(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings,
  notify: (type: 'success' | 'error' | 'info', message: string) => void,
  preRenderedBlob?: Blob | null
): Promise<ShareFileOutcome | 'error'> {
  try {
    void copyCustomerMobileForShare(bill.customerMobile, (mobile) => {
      notify('info', `Number copied: ${mobile}`);
    });
    const outcome = await shareBillPDFViaWhatsApp(bill, items, settings, preRenderedBlob);
    if (outcome === 'shared') {
      notify('success', `Bill ${bill.billNumber} PDF shared.`);
    } else if (outcome === 'downloaded') {
      notify('info', `Bill ${bill.billNumber}.pdf downloaded. Attach and send it on WhatsApp.`);
    }
    return outcome;
  } catch (err) {
    notify('error', err instanceof Error ? err.message : 'Could not share Bill PDF.');
    return 'error';
  }
}

export async function exportCustomerStatementPDF(
  customer: Customer,
  entries: CustomerLedgerEntry[],
  balance: { totalDue: number; totalReceived: number; remainingBalance: number },
  settings: GarageSettings
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const { fontName, hasRupee } = await setupDocFont(doc);
  const fmt = (v: number) => formatPdfINR(v, hasRupee);

  let y = drawGarageHeader(
    doc,
    settings,
    'CUSTOMER KHATA STATEMENT',
    [
      `Customer: ${customer.name}`,
      `Mobile: ${customer.mobile || '-'}`,
      `Date: ${formatISTDateTime()}`,
    ],
    fontName
  );

  y = drawSummaryCards(
    doc,
    y,
    [
      { label: 'Total Due', value: fmt(balance.totalDue), tone: 'slate' },
      { label: 'Total Received', value: fmt(balance.totalReceived), tone: 'emerald' },
      {
        label: 'Pending Balance',
        value: fmt(balance.remainingBalance),
        tone: balance.remainingBalance > 0 ? 'red' : 'emerald',
      },
    ],
    fontName
  );

  autoTable(doc, {
    startY: y,
    head: [['Date', 'Details / Bill Ref', 'Mode', 'Due (+)', 'Received (-)']],
    body: entries.map((e) => [
      formatISTDateLabel(e.date),
      [
        e.type.replace(/_/g, ' '),
        e.billNumber ? `(${e.billNumber})` : '',
        e.notes || e.reason ? `- ${e.notes || e.reason}` : '',
      ]
        .filter(Boolean)
        .join(' '),
      e.mode ? e.mode.toUpperCase() : '—',
      e.debit > 0 ? fmt(e.debit) : '—',
      e.credit > 0 ? fmt(e.credit) : '—',
    ]),
    theme: 'grid',
    styles: { font: fontName, fontSize: 10, cellPadding: 3.5, textColor: [15, 23, 42] },
    headStyles: { font: fontName, fontStyle: 'bold', fontSize: 10, fillColor: [15, 23, 42], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' } },
  });

  doc.save(`Khata_${customer.name.replace(/\s+/g, '_')}.pdf`);
}

export async function exportSupplierStatementPDF(
  supplier: Supplier,
  entries: SupplierLedgerEntry[],
  balance: { totalPurchases: number; totalPaid: number; pendingBalance: number },
  settings: GarageSettings
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const { fontName, hasRupee } = await setupDocFont(doc);
  const fmt = (v: number) => formatPdfINR(v, hasRupee);

  let y = drawGarageHeader(
    doc,
    settings,
    'SUPPLIER STATEMENT',
    [
      `Supplier: ${supplier.name}`,
      `Mobile: ${supplier.mobile || '-'}`,
      `Date: ${formatISTDateTime()}`,
    ],
    fontName
  );

  y = drawSummaryCards(
    doc,
    y,
    [
      { label: 'Total Purchases', value: fmt(balance.totalPurchases), tone: 'slate' },
      { label: 'Total Paid', value: fmt(balance.totalPaid), tone: 'emerald' },
      {
        label: 'Pending Payable',
        value: fmt(balance.pendingBalance),
        tone: balance.pendingBalance > 0 ? 'red' : 'emerald',
      },
    ],
    fontName
  );

  autoTable(doc, {
    startY: y,
    head: [['Date', 'Type / Reference', 'Mode', 'Purchase (+)', 'Paid (-)']],
    body: entries.map((e) => [
      formatISTDateLabel(e.date),
      [e.type, e.reference ? `(${e.reference})` : '', e.notes ? `- ${e.notes}` : '']
        .filter(Boolean)
        .join(' '),
      e.mode ? e.mode.toUpperCase() : '—',
      e.debit > 0 ? fmt(e.debit) : '—',
      e.credit > 0 ? fmt(e.credit) : '—',
    ]),
    theme: 'grid',
    styles: { font: fontName, fontSize: 10, cellPadding: 3.5, textColor: [15, 23, 42] },
    headStyles: { font: fontName, fontStyle: 'bold', fontSize: 10, fillColor: [15, 23, 42], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' } },
  });

  doc.save(`Supplier_${supplier.name.replace(/\s+/g, '_')}.pdf`);
}

export async function exportLowStockOrderPDF(
  items: Array<Product & { orderQty: number }>,
  settings: GarageSettings
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const { fontName, hasRupee } = await setupDocFont(doc);
  const fmt = (v: number) => formatPdfINR(v, hasRupee);

  const totalOrderUnits = items.reduce((s, p) => s + p.orderQty, 0);
  const estOrderValue = round2(items.reduce((s, p) => s + p.orderQty * p.purchasePrice, 0));

  let y = drawGarageHeader(
    doc,
    settings,
    'LOW STOCK ORDER LIST',
    [`Generated: ${formatISTDateTime()}`, `Items to Order: ${items.length}`],
    fontName
  );

  y = drawSummaryCards(
    doc,
    y,
    [
      { label: 'Low Stock Items', value: String(items.length), tone: 'amber' },
      { label: 'Total Units to Order', value: String(totalOrderUnits), tone: 'slate' },
      { label: 'Est. Purchase Cost', value: fmt(estOrderValue), tone: 'slate' },
    ],
    fontName
  );

  autoTable(doc, {
    startY: y,
    head: [['#', 'Part Name', 'Model', 'Stock', 'Min', 'Order Qty', 'Est. Cost']],
    body: items.map((p, idx) => [
      String(idx + 1),
      `${p.name}\n${p.internalCode || ''}`,
      p.compatibleModel || '—',
      `${p.stock} ${p.unit}`,
      String(p.minStock),
      `${p.orderQty} ${p.unit}`,
      fmt(round2(p.orderQty * p.purchasePrice)),
    ]),
    theme: 'grid',
    styles: { font: fontName, fontSize: 10, cellPadding: 3.5, textColor: [15, 23, 42] },
    headStyles: { font: fontName, fontStyle: 'bold', fontSize: 10, fillColor: [15, 23, 42], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
    },
  });

  doc.save(`Low_Stock_Order_${getISTDateString()}.pdf`);
}

export async function exportTableReportPDF(
  title: string,
  subtitle: string,
  headers: string[],
  rows: string[][],
  filename: string,
  settings: GarageSettings,
  summaryCards?: SummaryCardItem[],
  options?: {
    footerRow?: string[];
    rightAlignCols?: number[];
  }
): Promise<void> {
  const doc = new jsPDF({
    orientation: headers.length > 6 ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const { fontName, hasRupee } = await setupDocFont(doc);

  let y = drawGarageHeader(
    doc,
    settings,
    title.toUpperCase(),
    [subtitle, `Generated: ${formatISTDateTime()}`],
    fontName
  );

  if (summaryCards && summaryCards.length > 0) {
    y = drawSummaryCards(
      doc,
      y,
      summaryCards.map((c) => ({ ...c, value: normalizeCurrencyCell(c.value, hasRupee) })),
      fontName
    );
  }

  const normalizedRows = rows.map((r) => r.map((cell) => normalizeCurrencyCell(cell, hasRupee)));
  const normalizedFooter = options?.footerRow?.map((cell) => normalizeCurrencyCell(cell, hasRupee));

  const rightAlignSet = new Set(options?.rightAlignCols ?? []);
  const tableFontSize = headers.length > 6 ? 9.5 : 10;

  autoTable(doc, {
    startY: y,
    head: [headers],
    body: normalizedRows,
    foot: normalizedFooter ? [normalizedFooter] : undefined,
    showFoot: 'lastPage',
    theme: 'grid',
    styles: {
      font: fontName,
      fontSize: tableFontSize,
      cellPadding: 3.2,
      textColor: [15, 23, 42],
    },
    headStyles: {
      font: fontName,
      fontStyle: 'bold',
      fontSize: tableFontSize,
      fillColor: [15, 23, 42],
      textColor: 255,
    },
    footStyles: {
      font: fontName,
      fontStyle: 'bold',
      fontSize: tableFontSize,
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    didParseCell: (hookData) => {
      if (rightAlignSet.has(hookData.column.index)) {
        hookData.cell.styles.halign = 'right';
      }
    },
  });

  doc.save(filename);
}

/**
 * Generates a clean, phone-readable PDF summary of all garage records
 * (Products & Stock, Customers & Khata, Suppliers, Bills, Job Cards, Expenses).
 */
export async function exportReadableBackupPDF(snapshot: DatabaseSnapshot): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const { fontName, hasRupee } = await setupDocFont(doc);
  const fmt = (v: number) => formatPdfINR(v, hasRupee);
  const margin = 14;

  const activeProducts = snapshot.products.filter((p) => !p.deletedAt);
  const activeCustomers = snapshot.customers.filter((c) => !c.deletedAt);
  const activeSuppliers = snapshot.suppliers.filter((s) => !s.deletedAt);
  const trashedBillIds = new Set(snapshot.bills.filter((b) => Boolean(b.deletedAt)).map((b) => b.id));
  const activeBills = snapshot.bills.filter((b) => !b.deletedAt && !b.isEstimate);
  const activeJobCards = snapshot.jobCards.filter((j) => !j.deletedAt);
  const activeExpenses = snapshot.expenses.filter((e) => !e.deletedAt);

  const stockValue = round2(activeProducts.reduce((s, p) => s + p.stock * p.purchasePrice, 0));
  const totalSales = round2(
    activeBills.filter((b) => b.status === 'active').reduce((s, b) => s + b.grandTotal, 0)
  );
  const totalCustomerPending = round2(
    activeCustomers.reduce((sum, c) => {
      const entries = snapshot.customerLedger.filter(
        (l) => l.customerId === c.id && !(l.billId && trashedBillIds.has(l.billId))
      );
      return sum + calculateCustomerBalance(entries).remainingBalance;
    }, 0)
  );
  const totalSupplierPayable = round2(
    activeSuppliers.reduce((sum, s) => {
      const entries = snapshot.supplierLedger.filter((l) => l.supplierId === s.id);
      return sum + calculateSupplierBalance(entries).pendingBalance;
    }, 0)
  );
  const totalExpenses = round2(activeExpenses.reduce((s, e) => s + e.amount, 0));

  let y = drawGarageHeader(
    doc,
    snapshot.settings,
    'READABLE BACKUP SUMMARY',
    [`Exported: ${formatISTDateTime()}`, 'Offline Business Snapshot'],
    fontName
  );

  y = drawSummaryCards(
    doc,
    y,
    [
      { label: `Total Sales (${activeBills.length} Bills)`, value: fmt(totalSales), tone: 'slate' },
      { label: `Stock Value (${activeProducts.length} Parts)`, value: fmt(stockValue), tone: 'emerald' },
      {
        label: 'Customer Khata Pending',
        value: fmt(totalCustomerPending),
        tone: totalCustomerPending > 0 ? 'red' : 'emerald',
      },
    ],
    fontName
  );

  y = drawSummaryCards(
    doc,
    y,
    [
      { label: `Suppliers (${activeSuppliers.length}) Payable`, value: fmt(totalSupplierPayable), tone: 'amber' },
      { label: 'Active Job Cards', value: String(activeJobCards.length), tone: 'slate' },
      { label: `Expenses (${activeExpenses.length})`, value: fmt(totalExpenses), tone: 'slate' },
    ],
    fontName
  );

  let isFirstSection = true;
  const addSection = (
    sectionTitle: string,
    head: string[],
    body: string[][],
    emptyLabel: string,
    colStyles?: Record<number, { halign?: 'left' | 'right' | 'center' }>
  ) => {
    let curY = isFirstSection ? y + 3 : getLastTableY(doc, y) + 11;
    isFirstSection = false;
    if (curY > 245) {
      doc.addPage();
      curY = 18;
    }

    doc.setFont(fontName, 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(sectionTitle, margin, curY);

    autoTable(doc, {
      startY: curY + 3.5,
      head: [head],
      body: body.length > 0 ? body : [[emptyLabel, ...Array(head.length - 1).fill('')]],
      theme: 'grid',
      styles: { font: fontName, fontSize: 9.5, cellPadding: 3, textColor: [15, 23, 42] },
      headStyles: { font: fontName, fontStyle: 'bold', fontSize: 9.5, fillColor: [15, 23, 42], textColor: 255 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: colStyles,
    });
    y = getLastTableY(doc, curY + 20);
  };

  addSection(
    `1. Products & Stock (${activeProducts.length})`,
    ['Part Name', 'Code', 'Stock', 'Buy Rate', 'Sell Rate', 'Value'],
    activeProducts.map((p) => [
      p.name,
      p.internalCode || '—',
      `${p.stock} ${p.unit}`,
      fmt(p.purchasePrice),
      fmt(p.sellingPrice),
      fmt(round2(p.stock * p.purchasePrice)),
    ]),
    'No active products recorded.',
    { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } }
  );

  addSection(
    `2. Customers & Khata (${activeCustomers.length})`,
    ['Customer Name', 'Mobile', 'Total Due', 'Received', 'Pending'],
    activeCustomers.map((c) => {
      const entries = snapshot.customerLedger.filter(
        (l) => l.customerId === c.id && !(l.billId && trashedBillIds.has(l.billId))
      );
      const bal = calculateCustomerBalance(entries);
      return [
        c.name,
        c.mobile || '—',
        fmt(bal.totalDue),
        fmt(bal.totalReceived),
        fmt(bal.remainingBalance),
      ];
    }),
    'No customers recorded.',
    { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } }
  );

  addSection(
    `3. Suppliers (${activeSuppliers.length})`,
    ['Supplier Name', 'Mobile', 'Purchases', 'Paid', 'Pending'],
    activeSuppliers.map((s) => {
      const bal = calculateSupplierBalance(snapshot.supplierLedger.filter((l) => l.supplierId === s.id));
      return [
        s.name,
        s.mobile || '—',
        fmt(bal.totalPurchases),
        fmt(bal.totalPaid),
        fmt(bal.pendingBalance),
      ];
    }),
    'No suppliers recorded.',
    { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } }
  );

  addSection(
    `4. Bills (${activeBills.length})`,
    ['Date', 'Bill No', 'Customer', 'Total', 'Paid', 'Pending', 'Status'],
    activeBills.map((b) => [
      formatISTDateLabel(b.date),
      b.billNumber,
      b.customerName,
      fmt(b.grandTotal),
      fmt(b.paidAmount),
      fmt(b.pendingAmount),
      b.status !== 'active' ? b.status : b.paymentStatus,
    ]),
    'No bills recorded.',
    { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } }
  );

  addSection(
    `5. Job Cards (${activeJobCards.length})`,
    ['Date', 'Job Card', 'Customer', 'Vehicle', 'Mechanic', 'Status'],
    activeJobCards.map((j) => [
      formatISTDateLabel(j.date),
      j.jobCardNumber,
      j.customerName,
      j.vehicleNumber || '—',
      j.assignedMechanic || '—',
      j.workStatus,
    ]),
    'No job cards recorded.'
  );

  addSection(
    `6. Expenses (${activeExpenses.length})`,
    ['Date', 'Category', 'Title', 'Mode', 'Amount'],
    activeExpenses.map((e) => [
      formatISTDateLabel(e.date),
      e.category.replace(/_/g, ' '),
      e.title,
      e.paymentMode.toUpperCase(),
      fmt(e.amount),
    ]),
    'No expenses recorded.',
    { 4: { halign: 'right' } }
  );

  const prefix = sanitizeGarageFilenamePrefix(snapshot.settings.garageName);
  doc.save(`${prefix}_Readable_Backup_${getISTDateString()}.pdf`);
}

/**
 * Generates a clean, print-ready A4 Full Garage Report PDF from Firestore/local records
 * containing: Summary Totals, All Bills, Customer Khata / Pending Dues, and Current Stock Items.
 */
export async function exportFullGarageReportPDF(input: {
  bills: Bill[];
  customers: Customer[];
  customerLedger: CustomerLedgerEntry[];
  products: Product[];
  expenses: import('../types').Expense[];
  settings: GarageSettings;
}): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const { fontName, hasRupee } = await setupDocFont(doc);
  const fmt = (v: number) => formatPdfINR(v, hasRupee);
  const margin = 14;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const report = buildFullGarageReportModel({
    bills: input.bills,
    customers: input.customers,
    customerLedger: input.customerLedger,
    products: input.products,
    expenses: input.expenses,
  });

  const { summary, bills, khataRows, stockItems } = report;

  let y = drawGarageHeader(
    doc,
    input.settings,
    'FULL GARAGE REPORT',
    [
      `Generated: ${formatISTDateTime()}`,
      `Bills: ${summary.totalBillsCount}  |  Stock Parts: ${summary.totalStockItemsCount}`,
      `Pending Khata: ${summary.pendingKhataCustomersCount} customer(s)`,
    ],
    fontName
  );

  // Summary Totals (2 print-ready rows)
  y = drawSummaryCards(
    doc,
    y,
    [
      {
        label: `Total Sales (${summary.activeBillsCount} Active ${summary.activeBillsCount === 1 ? 'Bill' : 'Bills'})`,
        value: fmt(summary.totalSales),
        tone: 'slate',
      },
      { label: 'Total Collected (Paid)', value: fmt(summary.totalPaid), tone: 'emerald' },
      {
        label: 'Total Khata Pending Dues',
        value: fmt(summary.totalKhataPending),
        tone: summary.totalKhataPending > 0 ? 'red' : 'emerald',
      },
    ],
    fontName
  );

  y = drawSummaryCards(
    doc,
    y,
    [
      {
        label: `Stock Value (${summary.totalStockItemsCount} ${summary.totalStockItemsCount === 1 ? 'Part' : 'Parts'})`,
        value: fmt(summary.totalStockPurchaseValue),
        tone: 'slate',
      },
      {
        label: 'Low Stock Parts',
        value: String(summary.lowStockItemsCount),
        tone: summary.lowStockItemsCount > 0 ? 'amber' : 'emerald',
      },
      { label: 'Total Expenses', value: fmt(summary.totalExpenses), tone: 'slate' },
    ],
    fontName
  );

  let isFirstSection = true;
  const addSection = (params: {
    title: string;
    head: string[];
    body: string[][];
    foot?: string[];
    emptyLabel: string;
    colStyles?: Record<number, { halign?: 'left' | 'right' | 'center'; cellWidth?: number }>;
  }) => {
    let curY = isFirstSection ? y + 2 : getLastTableY(doc, y) + 10;
    isFirstSection = false;
    if (curY > 240) {
      doc.addPage();
      curY = 18;
    }

    doc.setFont(fontName, 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(15, 23, 42);
    doc.text(params.title, margin, curY);

    autoTable(doc, {
      startY: curY + 3.5,
      margin: { left: margin, right: margin, bottom: 16 },
      head: [params.head],
      body:
        params.body.length > 0
          ? params.body
          : [[params.emptyLabel, ...Array(params.head.length - 1).fill('')]],
      foot: params.foot ? [params.foot] : undefined,
      showFoot: 'lastPage',
      theme: 'grid',
      styles: {
        font: fontName,
        fontSize: 9,
        cellPadding: 2.8,
        textColor: [15, 23, 42],
        lineColor: [226, 232, 240],
        lineWidth: 0.25,
      },
      headStyles: {
        font: fontName,
        fontStyle: 'bold',
        fontSize: 9,
        fillColor: [15, 23, 42],
        textColor: 255,
      },
      footStyles: {
        font: fontName,
        fontStyle: 'bold',
        fontSize: 9,
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: params.colStyles,
    });
    y = getLastTableY(doc, curY + 20);
  };

  // 1. All Bills
  addSection({
    title: `1. All Bills (${bills.length})`,
    head: ['Date', 'Bill No', 'Customer / Vehicle', 'Type', 'Total', 'Paid', 'Pending', 'Status'],
    body: bills.map((b) => [
      formatISTDateLabel(b.date),
      b.billNumber,
      b.vehicleNumber ? `${b.customerName} (${b.vehicleNumber})` : b.customerName,
      b.mode === 'repair' ? 'Repair' : 'Parts',
      fmt(b.grandTotal),
      fmt(b.paidAmount),
      fmt(b.pendingAmount),
      b.status !== 'active' ? b.status : b.paymentStatus,
    ]),
    foot:
      bills.length > 0
        ? [
            'TOTAL',
            `${summary.activeBillsCount} active`,
            '',
            '',
            fmt(summary.totalSales),
            fmt(summary.totalPaid),
            fmt(summary.totalBillPending),
            '',
          ]
        : undefined,
    emptyLabel: 'No bills recorded yet.',
    colStyles: {
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
    },
  });

  // 2. Customer Khata / Pending Dues
  const khataTotalDue = round2(khataRows.reduce((s, r) => s + r.totalDue, 0));
  const khataTotalReceived = round2(khataRows.reduce((s, r) => s + r.totalReceived, 0));
  addSection({
    title: `2. Customer Khata / Pending Dues (${khataRows.length})`,
    head: ['Customer Name', 'Mobile', 'Total Due', 'Received', 'Pending Dues'],
    body: khataRows.map((row) => [
      row.customer.name,
      row.customer.mobile || '—',
      fmt(row.totalDue),
      fmt(row.totalReceived),
      fmt(row.remainingBalance),
    ]),
    foot:
      khataRows.length > 0
        ? [
            'TOTAL PENDING KHATA',
            `${khataRows.length} customer(s)`,
            fmt(khataTotalDue),
            fmt(khataTotalReceived),
            fmt(summary.totalKhataPending),
          ]
        : undefined,
    emptyLabel: 'No pending customer udhari / dues right now.',
    colStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
  });

  // 3. Current Stock Items
  addSection({
    title: `3. Current Stock Items (${stockItems.length})`,
    head: ['Part Name', 'Code', 'Model', 'Stock', 'Buy Rate', 'Sell Rate', 'Stock Value'],
    body: stockItems.map((p) => [
      p.name,
      p.internalCode || '—',
      p.compatibleModel || '—',
      `${p.stock} ${p.unit}`,
      fmt(p.purchasePrice),
      fmt(p.sellingPrice),
      fmt(round2(p.stock * p.purchasePrice)),
    ]),
    foot:
      stockItems.length > 0
        ? [
            'TOTAL STOCK',
            `${stockItems.length} parts`,
            '',
            `${summary.totalStockUnits} units`,
            '',
            '',
            fmt(summary.totalStockPurchaseValue),
          ]
        : undefined,
    emptyLabel: 'No active stock items recorded.',
    colStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
    },
  });

  // Print-ready footer with page numbers on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont(fontName, 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${input.settings.garageName || 'Auto Garage'} · Full Backup Report`,
      margin,
      pageHeight - 7.5
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 7.5, {
      align: 'right',
    });
  }

  const filePrefix = sanitizeGarageFilenamePrefix(input.settings.garageName);
  doc.save(`${filePrefix}_Full_Report_${getISTDateString()}.pdf`);
}

export function buildWhatsAppBillText(bill: Bill, items: BillItem[], settings: GarageSettings): string {
  const contactLine =
    settings.ownerName?.trim() || settings.mobile?.trim()
      ? formatOwnerMobileLine(settings.ownerName, settings.mobile)
      : '';
  const lines = [
    `*${settings.garageName}*`,
    contactLine,
    `${bill.isEstimate ? 'Estimate' : bill.isGst ? 'GST Invoice' : 'Cash Memo'}: *${bill.billNumber}*`,
    `Date: ${formatISTDateTime(bill.dateTime)}`,
    `Customer: ${bill.customerName}`,
    bill.vehicleNumber ? `Vehicle: ${bill.vehicleNumber} (${bill.vehicleModel || ''})` : '',
    '------------------------',
    ...items.map((it) =>
      it.type === 'part'
        ? `${it.name} x${it.qty} = ${formatPdfINR(it.lineTotal, true)}`
        : `${it.name} = ${formatPdfINR(it.lineTotal, true)}`
    ),
    '------------------------',
    bill.isGst ? `GST (CGST+SGST): ${formatPdfINR(bill.gstTotal, true)}` : '',
    `*Grand Total: ${formatPdfINR(bill.grandTotal, true)}*`,
    `Paid: ${formatPdfINR(bill.paidAmount, true)} | Pending: ${formatPdfINR(bill.pendingAmount, true)}`,
    `Status: ${bill.paymentStatus}`,
    settings.invoiceFooter,
  ].filter(Boolean);
  return lines.join('\n');
}
