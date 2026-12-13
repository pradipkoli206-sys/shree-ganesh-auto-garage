import QRCode from 'qrcode';
import type { Bill, BillItem, GarageSettings } from '../types';
import {
  buildBillImageFilename,
  buildBillImageModel,
  copyCustomerMobileForShare,
  shareOrDownloadPngFile,
  type ShareImageOutcome,
} from './billImageHelpers';

const FONT_SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';
const FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = (text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Break extremely long single tokens cleanly
      if (ctx.measureText(word).width > maxWidth) {
        let slice = '';
        for (const ch of word) {
          if (ctx.measureText(slice + ch).width > maxWidth && slice) {
            lines.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        current = slice;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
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

function dataUrlToBlob(dataUrl: string, mimeType = 'image/png'): Blob {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

interface QrMatrixData {
  size: number;
  get: (row: number, col: number) => number;
}

function drawQrMatrix(
  ctx: CanvasRenderingContext2D,
  modules: QrMatrixData,
  x: number,
  y: number,
  drawSize: number
): void {
  const quiet = 1;
  const totalCount = modules.size + quiet * 2;
  const cell = drawSize / totalCount;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, drawSize, drawSize);
  ctx.fillStyle = '#0f172a';
  for (let r = 0; r < modules.size; r += 1) {
    for (let c = 0; c < modules.size; c += 1) {
      if (modules.get(r, c)) {
        const rx = Math.floor(x + (c + quiet) * cell);
        const ry = Math.floor(y + (r + quiet) * cell);
        const rw = Math.ceil(x + (c + quiet + 1) * cell) - rx;
        const rh = Math.ceil(y + (r + quiet + 1) * cell) - ry;
        ctx.fillRect(rx, ry, rw, rh);
      }
    }
  }
}

/**
 * Synchronously renders a crisp, high-resolution (1080px wide) HTML5 Canvas PNG receipt image
 * containing Garage Name, Address, Phone, Bill No., Date, Customer/Vehicle Info,
 * Items & Labour table, Totals, Payment Breakup, and scannable UPI QR Code.
 * Synchronous execution guarantees browser transient user activation is preserved for navigator.share().
 */
export function renderBillToPngBlobSync(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings
): Blob {
  const model = buildBillImageModel(bill, items, settings);

  const W = 1080;
  const PAD = 52;
  const CONTENT_W = W - PAD * 2;

  // Scratch canvas strictly for exact text wrapping measurements before allocating final height
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = W;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Could not initialize canvas for bill image.');

  // Generate QR matrix synchronously if applicable
  let qrModules: QrMatrixData | null = null;
  if (model.qr.shouldShowQr) {
    try {
      const qr = QRCode.create(model.qr.upiUri, { errorCorrectionLevel: 'M' });
      qrModules = qr.modules as unknown as QrMatrixData;
    } catch {
      qrModules = null;
    }
  }

  // Measure header left text
  const headerLeftW = CONTENT_W * 0.58;
  mctx.font = `700 38px ${FONT_SANS}`;
  const garageNameLines = wrapText(mctx, model.garageName, headerLeftW);
  mctx.font = `400 22px ${FONT_SANS}`;
  const addressLines = wrapText(mctx, model.address, headerLeftW);
  mctx.font = `600 22px ${FONT_SANS}`;
  const contactLines = wrapText(mctx, model.contactLine, headerLeftW);

  const leftHeaderH =
    garageNameLines.length * 46 +
    (addressLines.length > 0 ? addressLines.length * 30 + 6 : 0) +
    Math.max(1, contactLines.length) * 30 +
    6 +
    (model.gstin ? 30 : 0);
  const rightHeaderH = 148;
  const headerBlockH = Math.max(leftHeaderH, rightHeaderH) + 28;

  // Customer / Vehicle card height
  const hasVehicle = Boolean(model.vehicleNumber || model.vehicleModel);
  const custCardH = hasVehicle ? 116 : 96;

  // Compute table column positions
  // Columns: # | Item / Work | [Qty] | Rate | [GST] | Amount
  const colX = {
    idx: PAD,
    item: PAD + 52,
    qty: 0,
    rate: 0,
    gst: 0,
    amt: PAD + CONTENT_W,
  };

  const amtW = 165;
  const gstW = model.isGst ? 84 : 0;
  const rateW = 140;
  const qtyW = model.hasParts ? 118 : 0;

  colX.gst = colX.amt - amtW;
  colX.rate = colX.gst - gstW;
  colX.qty = colX.rate - rateW;
  const itemColMaxW = Math.max(220, (model.hasParts ? colX.qty - qtyW : colX.rate - rateW) - colX.item - 16);

  // Measure each item row height
  mctx.font = `600 23px ${FONT_SANS}`;
  const rowLayouts = model.rows.map((row) => {
    const nameLines = wrapText(mctx, row.name, itemColMaxW);
    const lineCount = Math.max(1, nameLines.length);
    const hasSubline = true; // Type badge + optional discount
    const rowH = Math.max(66, 20 + lineCount * 30 + (hasSubline ? 24 : 0) + 14);
    return { row, nameLines, rowH };
  });

  const tableHeadH = 54;
  const tableBodyH =
    rowLayouts.length > 0
      ? rowLayouts.reduce((s, r) => s + r.rowH, 0)
      : 72;

  // Totals box height
  let totalsLinesCount = 1; // Subtotal
  if (model.discountText) totalsLinesCount += 1;
  if (model.isGst) totalsLinesCount += 2; // CGST + SGST
  const totalsBlockH = totalsLinesCount * 36 + 78;

  // Bottom Payment + QR row height
  const showBottomCard = !model.isEstimate || Boolean(qrModules);
  const bottomCardH = showBottomCard ? (qrModules ? 306 : 190) : 0;

  // Footer height
  mctx.font = `400 20px ${FONT_SANS}`;
  const footerLines = wrapText(mctx, model.invoiceFooter, CONTENT_W - 24);
  const footerH = footerLines.length > 0 ? footerLines.length * 28 + 44 : 28;

  const totalHeight =
    18 + // top accent bar
    36 + // top padding
    headerBlockH +
    22 +
    custCardH +
    26 +
    tableHeadH +
    tableBodyH +
    24 +
    totalsBlockH +
    (showBottomCard ? 26 + bottomCardH : 0) +
    26 +
    footerH +
    32;

  // Allocate final crisp canvas
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = Math.ceil(totalHeight);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas rendering context.');

  // White background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Top Navy + Amber Accent Bar
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, W, 14);
  ctx.fillStyle = '#d97706';
  ctx.fillRect(0, 14, W, 4);

  let y = 54;

  // --- HEADER LEFT: Garage Name, Address, Phone ---
  let leftY = y;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 38px ${FONT_SANS}`;
  for (const line of garageNameLines) {
    ctx.fillText(line, PAD, leftY);
    leftY += 46;
  }

  if (addressLines.length > 0) {
    leftY += 6;
    ctx.fillStyle = '#475569';
    ctx.font = `400 22px ${FONT_SANS}`;
    for (const line of addressLines) {
      ctx.fillText(line, PAD, leftY);
      leftY += 30;
    }
  }

  ctx.fillStyle = '#334155';
  ctx.font = `600 22px ${FONT_SANS}`;
  leftY += 4;
  for (const cLine of contactLines) {
    ctx.fillText(cLine, PAD, leftY);
    leftY += 30;
  }
  leftY += 2;

  if (model.gstin) {
    ctx.fillStyle = '#0f172a';
    ctx.font = `600 21px ${FONT_MONO}`;
    ctx.fillText(`GSTIN: ${model.gstin}`, PAD, leftY);
    leftY += 30;
  }

  // --- HEADER RIGHT: Doc Title, Bill No, Date, Status Badge ---
  const rightX = PAD + CONTENT_W;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#b45309';
  ctx.font = `700 26px ${FONT_SANS}`;
  ctx.fillText(model.docTitle, rightX, y + 2);

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 28px ${FONT_MONO}`;
  ctx.fillText(model.billNumber, rightX, y + 38);

  ctx.fillStyle = '#475569';
  ctx.font = `400 20px ${FONT_SANS}`;
  ctx.fillText(model.dateTimeText, rightX, y + 76);

  // Status badge pill
  ctx.font = `700 18px ${FONT_SANS}`;
  const badgeTextW = ctx.measureText(model.statusText).width;
  const badgeW = badgeTextW + 28;
  const badgeH = 34;
  const badgeX = rightX - badgeW;
  const badgeY = y + 108;

  const badgeColors =
    model.statusTone === 'emerald'
      ? { bg: '#ecfdf5', border: '#6ee7b7', text: '#047857' }
      : model.statusTone === 'amber'
        ? { bg: '#fffbeb', border: '#fcd34d', text: '#b45309' }
        : model.statusTone === 'red'
          ? { bg: '#fef2f2', border: '#fca5a5', text: '#b91c1c' }
          : { bg: '#f1f5f9', border: '#cbd5e1', text: '#334155' };

  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 8);
  ctx.fillStyle = badgeColors.bg;
  ctx.fill();
  ctx.strokeStyle = badgeColors.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = badgeColors.text;
  ctx.textAlign = 'center';
  ctx.fillText(model.statusText, badgeX + badgeW / 2, badgeY + 8);

  // Divider line
  y += headerBlockH;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, y - 10);
  ctx.lineTo(PAD + CONTENT_W, y - 10);
  ctx.stroke();

  // --- CUSTOMER & VEHICLE INFO CARD ---
  y += 12;
  drawRoundedRect(ctx, PAD, y, CONTENT_W, custCardH, 14);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = `600 17px ${FONT_SANS}`;
  ctx.fillText('BILL TO', PAD + 22, y + 16);

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 26px ${FONT_SANS}`;
  ctx.fillText(model.customerName, PAD + 22, y + 40);

  if (model.customerMobile) {
    ctx.fillStyle = '#475569';
    ctx.font = `500 20px ${FONT_MONO}`;
    ctx.fillText(`Mob: ${model.customerMobile}`, PAD + 22, y + 74);
  }

  if (hasVehicle) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748b';
    ctx.font = `600 17px ${FONT_SANS}`;
    ctx.fillText('VEHICLE', rightX - 22, y + 16);

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 25px ${FONT_MONO}`;
    ctx.fillText(model.vehicleNumber || '-', rightX - 22, y + 42);

    if (model.vehicleModel) {
      ctx.fillStyle = '#475569';
      ctx.font = `400 20px ${FONT_SANS}`;
      ctx.fillText(model.vehicleModel, rightX - 22, y + 76);
    }
  }

  y += custCardH + 26;

  // --- ITEMS & LABOUR TABLE ---
  // Table Header
  drawRoundedRect(ctx, PAD, y, CONTENT_W, tableHeadH, 10);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 20px ${FONT_SANS}`;
  const headTextY = y + 16;

  ctx.textAlign = 'center';
  ctx.fillText('#', colX.idx + 24, headTextY);
  ctx.textAlign = 'left';
  ctx.fillText('Item / Work', colX.item, headTextY);

  ctx.textAlign = 'right';
  if (model.hasParts) {
    ctx.fillText('Qty', colX.qty, headTextY);
  }
  ctx.fillText('Rate', colX.rate, headTextY);
  if (model.isGst) {
    ctx.fillText('GST', colX.gst, headTextY);
  }
  ctx.fillText('Amount', colX.amt - 16, headTextY);

  y += tableHeadH;

  // Table Body
  if (rowLayouts.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.font = `400 22px ${FONT_SANS}`;
    ctx.fillText('No bill items', PAD + CONTENT_W / 2, y + 24);
    y += 72;
  } else {
    rowLayouts.forEach(({ row, nameLines, rowH }, idx) => {
      if (idx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(PAD, y, CONTENT_W, rowH);
      }

      // Row divider
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD, y + rowH);
      ctx.lineTo(PAD + CONTENT_W, y + rowH);
      ctx.stroke();

      const rowTop = y + 16;
      ctx.fillStyle = '#64748b';
      ctx.font = `600 21px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(row.index), colX.idx + 24, rowTop);

      // Item name lines
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `600 23px ${FONT_SANS}`;
      let ny = rowTop;
      for (const nLine of nameLines) {
        ctx.fillText(nLine, colX.item, ny);
        ny += 30;
      }

      // Subline: Type tag + discount
      ctx.fillStyle = '#64748b';
      ctx.font = `500 17px ${FONT_SANS}`;
      const subParts: string[] = [row.typeLabel];
      if (row.discountText) subParts.push(row.discountText);
      ctx.fillText(subParts.join('  ·  '), colX.item, ny + 2);

      // Numeric columns
      ctx.textAlign = 'right';
      ctx.fillStyle = '#334155';
      ctx.font = `500 21px ${FONT_MONO}`;
      if (model.hasParts) {
        ctx.fillText(row.qtyText, colX.qty, rowTop);
      }
      ctx.fillText(row.rateText, colX.rate, rowTop);
      if (model.isGst) {
        ctx.fillText(row.gstText, colX.gst, rowTop);
      }

      ctx.fillStyle = '#0f172a';
      ctx.font = `700 22px ${FONT_MONO}`;
      ctx.fillText(row.amountText, colX.amt - 16, rowTop);

      y += rowH;
    });
  }

  // Table outer border
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(PAD, y - tableBodyH, CONTENT_W, tableBodyH);

  y += 24;

  // --- TOTALS SUMMARY BOX ---
  const totalsBoxW = CONTENT_W;
  drawRoundedRect(ctx, PAD, y, totalsBoxW, totalsBlockH, 14);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let ty = y + 18;
  const tLeftX = PAD + 26;
  const tRightX = PAD + totalsBoxW - 26;

  const drawTotalRow = (label: string, val: string, color = '#334155') => {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = `500 22px ${FONT_SANS}`;
    ctx.fillText(label, tLeftX, ty);

    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.font = `600 22px ${FONT_MONO}`;
    ctx.fillText(val, tRightX, ty);
    ty += 36;
  };

  drawTotalRow('Subtotal', model.subtotalText);
  if (model.discountText) {
    drawTotalRow('Total Discount', model.discountText, '#b45309');
  }
  if (model.isGst) {
    drawTotalRow('CGST', model.cgstText);
    drawTotalRow('SGST', model.sgstText);
  }

  // Grand Total Divider
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(tLeftX, ty + 4);
  ctx.lineTo(tRightX, ty + 4);
  ctx.stroke();

  ty += 18;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 30px ${FONT_SANS}`;
  ctx.fillText('Grand Total', tLeftX, ty);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 34px ${FONT_MONO}`;
  ctx.fillText(model.grandTotalText, tRightX, ty - 2);

  y += totalsBlockH;

  // --- PAYMENT BREAKUP & UPI QR CODE ---
  if (showBottomCard) {
    y += 26;
    const gap = 22;
    const qrBoxW = qrModules ? 336 : 0;
    const payBoxW = qrModules ? CONTENT_W - qrBoxW - gap : CONTENT_W;

    // Left: Payment Breakup Card
    drawRoundedRect(ctx, PAD, y, payBoxW, bottomCardH, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    let py = y + 22;
    const px = PAD + 24;
    const pRightX = PAD + payBoxW - 24;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 23px ${FONT_SANS}`;
    ctx.fillText(
      model.isEstimate ? 'Estimate Information' : `Payment Breakup (${model.paymentStatus})`,
      px,
      py
    );
    py += 40;

    if (model.isEstimate) {
      ctx.fillStyle = '#475569';
      ctx.font = `400 20px ${FONT_SANS}`;
      const estLines = wrapText(
        ctx,
        'This is an approximate repair estimate. Final bill may vary based on actual spare parts & work approved.',
        payBoxW - 48
      );
      for (const el of estLines) {
        ctx.fillText(el, px, py);
        py += 28;
      }
    } else {
      const drawPayRow = (label: string, val: string, bold = false, valColor = '#1e293b') => {
        ctx.textAlign = 'left';
        ctx.fillStyle = bold ? '#0f172a' : '#475569';
        ctx.font = `${bold ? '700' : '500'} 21px ${FONT_SANS}`;
        ctx.fillText(label, px, py);

        ctx.textAlign = 'right';
        ctx.fillStyle = valColor;
        ctx.font = `${bold ? '700' : '600'} 21px ${FONT_MONO}`;
        ctx.fillText(val, pRightX, py);
        py += 36;
      };

      drawPayRow('Cash', model.cashText);
      drawPayRow('UPI', model.upiText);
      drawPayRow('Card', model.cardText);

      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, py - 4);
      ctx.lineTo(pRightX, py - 4);
      ctx.stroke();
      py += 10;

      drawPayRow('Paid Amount', model.paidText, true, '#047857');
      if (model.pendingAmount > 0) {
        drawPayRow('Pending / Udhari', model.pendingText, true, '#b91c1c');
      }
    }

    // Right: UPI QR Code Card
    if (qrModules) {
      const qx = PAD + payBoxW + gap;
      drawRoundedRect(ctx, qx, y, qrBoxW, bottomCardH, 14);
      ctx.fillStyle = '#fffbeb';
      ctx.fill();
      ctx.strokeStyle = '#fcd34d';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#92400e';
      ctx.font = `700 20px ${FONT_SANS}`;
      ctx.fillText('UPI SCAN & PAY', qx + qrBoxW / 2, y + 18);

      // White QR inner frame
      const qrFrameSize = 212;
      const qrFrameX = qx + (qrBoxW - qrFrameSize) / 2;
      const qrFrameY = y + 48;
      drawRoundedRect(ctx, qrFrameX, qrFrameY, qrFrameSize, qrFrameSize, 10);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      drawQrMatrix(ctx, qrModules, qrFrameX + 6, qrFrameY + 6, qrFrameSize - 12);

      ctx.fillStyle = '#78350f';
      ctx.font = `700 18px ${FONT_SANS}`;
      const capLines = wrapText(ctx, model.qr.caption, qrBoxW - 24);
      let cy = qrFrameY + qrFrameSize + 12;
      for (const cl of capLines.slice(0, 2)) {
        ctx.fillText(cl, qx + qrBoxW / 2, cy);
        cy += 22;
      }
    }

    y += bottomCardH;
  }

  // --- FOOTER ---
  y += 26;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(PAD + CONTENT_W, y);
  ctx.stroke();

  if (footerLines.length > 0) {
    y += 18;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    ctx.font = `400 20px ${FONT_SANS}`;
    for (const fl of footerLines) {
      ctx.fillText(fl, W / 2, y);
      y += 28;
    }
  }

  const dataUrl = canvas.toDataURL('image/png');
  return dataUrlToBlob(dataUrl, 'image/png');
}

export async function renderBillToPngBlob(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings
): Promise<Blob> {
  return renderBillToPngBlobSync(bill, items, settings);
}

/**
 * Generates a high-resolution PNG of the bill synchronously (zero pre-share awaits) and shares it
 * via native Web Share API (`files: [pngFile]`) for direct WhatsApp sharing, or automatically
 * downloads the PNG as a fallback when native file sharing is unavailable.
 */
export async function shareBillImageViaWhatsApp(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings,
  preRenderedBlob?: Blob | null
): Promise<{ outcome: ShareImageOutcome; fileName: string }> {
  const fileName = buildBillImageFilename(bill);
  const pngBlob = preRenderedBlob ?? renderBillToPngBlobSync(bill, items, settings);
  const outcome = await shareOrDownloadPngFile(
    pngBlob,
    fileName,
    typeof navigator !== 'undefined' ? navigator : undefined,
    triggerBlobDownload
  );
  return { outcome, fileName };
}

export async function shareBillPngWithFeedback(
  bill: Bill,
  items: BillItem[],
  settings: GarageSettings,
  notify: (type: 'success' | 'error' | 'info', message: string) => void,
  preRenderedBlob?: Blob | null
): Promise<ShareImageOutcome | 'error'> {
  try {
    void copyCustomerMobileForShare(bill.customerMobile, (mobile) => {
      notify('info', `Number copied: ${mobile}`);
    });
    const { outcome, fileName } = await shareBillImageViaWhatsApp(
      bill,
      items,
      settings,
      preRenderedBlob
    );
    if (outcome === 'shared') {
      notify('success', `Bill ${bill.billNumber} image (PNG) shared.`);
    } else if (outcome === 'downloaded') {
      notify('info', `${fileName} downloaded. Attach and send it on WhatsApp.`);
    }
    return outcome;
  } catch (err) {
    notify('error', err instanceof Error ? err.message : 'Could not generate bill PNG image.');
    return 'error';
  }
}
