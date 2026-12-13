import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bill, BillItem, GarageSettings } from '../types';
import {
  buildBillImageFilename,
  buildBillImageModel,
  buildBillUpiQrSpec,
  shareOrDownloadPngFile,
} from './billImageHelpers';

const baseSettings: GarageSettings = {
  id: 'default',
  garageName: 'Demo Auto Garage',
  address: 'Station Road, Pune',
  mobile: '9800000001',
  invoiceFooter: 'Thank you for visiting Demo Auto Garage.',
  upiId: 'demoauto@upi',
  gstEnabled: false,
  gstin: '27ABCDE1234F1Z5',
  defaultGstSlab: 18,
  taxSlabs: [5, 18, 28],
  defaultBillType: 'non_gst',
  currency: 'INR',
  dateFormat: 'DD MMM YYYY',
  timezone: 'Asia/Kolkata',
  billPrefix: 'SG',
  jobCardPrefix: 'JC',
  printLayout: 'thermal_80',
  barcodePrefix: 'SGAP',
  allowNegativeStockOverride: false,
  language: 'en',
  vehicleModels: ['Bajaj RE'],
  productUnits: ['Piece'],
  repairQuickButtons: [],
  cloudSyncWebhookUrl: '',
  cloudSyncApiKey: '',
  autoSyncEnabled: false,
};

const baseBill: Bill = {
  id: 'b-1',
  transactionId: 'tx-1',
  billNumber: 'SG-2026-0001',
  date: '2026-12-05',
  dateTime: '2026-12-05T10:30:00+05:30',
  mode: 'repair',
  isEstimate: false,
  isGst: false,
  customerId: 'c-1',
  customerName: 'Ramesh Jadhav',
  customerMobile: '9822111111',
  vehicleNumber: 'MH12AB1234',
  vehicleModel: 'Bajaj RE',
  subtotal: 510,
  itemDiscountTotal: 10,
  billDiscount: 0,
  taxableAmount: 500,
  cgstTotal: 0,
  sgstTotal: 0,
  gstTotal: 0,
  grandTotal: 500,
  partsIncome: 350,
  labourIncome: 150,
  outsideWorkIncome: 0,
  partsCostTotal: 240,
  outsideWorkCostPaid: 0,
  paidAmount: 300,
  pendingAmount: 200,
  paymentStatus: 'Partial',
  paymentBreakup: { cash: 300, upi: 0, upiVerified: false, card: 0, credit: 200 },
  status: 'active',
  createdBy: 'owner',
  deletedAt: null,
  createdAt: '2026-12-05T10:30:00+05:30',
  updatedAt: '2026-12-05T10:30:00+05:30',
};

const sampleItems: BillItem[] = [
  {
    id: 'it-1',
    billId: 'b-1',
    type: 'part',
    productId: 'p-1',
    name: 'Brake Shoe Set',
    unit: 'Piece',
    qty: 2,
    rate: 180,
    purchaseRate: 120,
    discount: 10,
    gstRate: 0,
    cgst: 0,
    sgst: 0,
    lineTotal: 350,
  },
  {
    id: 'it-2',
    billId: 'b-1',
    type: 'labour',
    name: 'Brake Shoe Service',
    unit: 'Job',
    qty: 1,
    rate: 150,
    purchaseRate: 0,
    discount: 0,
    gstRate: 0,
    cgst: 0,
    sgst: 0,
    lineTotal: 150,
  },
];

test('buildBillImageModel prepares complete receipt details, hides qty on labour, and builds UPI QR for pending due', () => {
  const model = buildBillImageModel(baseBill, sampleItems, baseSettings);

  assert.equal(model.garageName, 'Demo Auto Garage');
  assert.equal(model.address, 'Station Road, Pune');
  assert.equal(model.mobile, '9800000001');
  assert.equal(model.contactLine, 'Mob: 9800000001');
  assert.equal(model.billNumber, 'SG-2026-0001');
  assert.equal(model.customerName, 'Ramesh Jadhav');
  assert.equal(model.hasParts, true);
  assert.equal(model.rows.length, 2);
  assert.equal(model.rows[0].qtyText, '2 Piece');
  assert.equal(model.rows[1].qtyText, '—');
  assert.equal(model.grandTotalText, '₹500');
  assert.equal(model.paidText, '₹300');
  assert.equal(model.pendingText, '₹200');

  assert.equal(model.qr.shouldShowQr, true);
  assert.equal(model.qr.amount, 200);
  assert.ok(model.qr.upiUri.includes('pa=demoauto%40upi'));
  assert.ok(model.qr.upiUri.includes('am=200.00'));
  assert.ok(model.qr.caption.includes('₹200'));

  const modelWithOwner = buildBillImageModel(baseBill, sampleItems, {
    ...baseSettings,
    ownerName: 'Rajesh Patil',
  });
  assert.equal(modelWithOwner.ownerName, 'Rajesh Patil');
  assert.equal(modelWithOwner.contactLine, 'Prop. Rajesh Patil | Mob: 9800000001');
});

test('buildBillUpiQrSpec uses grandTotal when fully paid and hides QR on cancelled bills or missing UPI ID', () => {
  const paidQr = buildBillUpiQrSpec({ ...baseBill, pendingAmount: 0 }, baseSettings);
  assert.equal(paidQr.shouldShowQr, true);
  assert.equal(paidQr.amount, 500);
  assert.ok(paidQr.upiUri.includes('am=500.00'));

  const cancelledQr = buildBillUpiQrSpec({ ...baseBill, status: 'cancelled' }, baseSettings);
  assert.equal(cancelledQr.shouldShowQr, false);

  const noUpiQr = buildBillUpiQrSpec(baseBill, { ...baseSettings, upiId: '' });
  assert.equal(noUpiQr.shouldShowQr, false);
});

test('buildBillImageFilename sanitizes bill numbers into clean .png filenames', () => {
  assert.equal(buildBillImageFilename({ billNumber: 'SG-2026-0001' }), 'SG-2026-0001.png');
  assert.equal(buildBillImageFilename({ billNumber: 'INV / 2026 05' }), 'INV_2026_05.png');
});

test('shareOrDownloadPngFile uses navigator.share with PNG File when supported, handles AbortError, and falls back to download', async () => {
  const blob = new Blob(['fake-png'], { type: 'image/png' });

  // 1. Native share succeeds -> no download
  let downloaded = false;
  let sharedFilesCount = 0;
  let sharedMime = '';
  const outcome1 = await shareOrDownloadPngFile(
    blob,
    'SG-2026-0001.png',
    {
      canShare: ({ files }) => Boolean(files && files.length === 1),
      share: async ({ files }) => {
        sharedFilesCount = files?.length ?? 0;
        sharedMime = files?.[0]?.type ?? '';
      },
    },
    () => {
      downloaded = true;
    }
  );
  assert.equal(outcome1, 'shared');
  assert.equal(sharedFilesCount, 1);
  assert.equal(sharedMime, 'image/png');
  assert.equal(downloaded, false);

  // 2. User cancels native share sheet (AbortError) -> returns cancelled without download
  let downloadedOnCancel = false;
  const outcome2 = await shareOrDownloadPngFile(
    blob,
    'SG-2026-0001.png',
    {
      canShare: () => true,
      share: async () => {
        const err = new Error('User cancelled');
        err.name = 'AbortError';
        throw err;
      },
    },
    () => {
      downloadedOnCancel = true;
    }
  );
  assert.equal(outcome2, 'cancelled');
  assert.equal(downloadedOnCancel, false);

  // 3. Unsupported navigator.share -> downloads PNG automatically
  let downloadedName = '';
  const outcome3 = await shareOrDownloadPngFile(
    blob,
    'SG-2026-0001.png',
    undefined,
    (_b, name) => {
      downloadedName = name;
    }
  );
  assert.equal(outcome3, 'downloaded');
  assert.equal(downloadedName, 'SG-2026-0001.png');
});

test('shareOrDownloadPdfFile shares application/pdf File with title via navigator.share and only downloads when canShare({ files }) is false', async () => {
  const { shareOrDownloadPdfFile } = await import('./billImageHelpers');
  const pdfBlob = new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' });

  // 1. Native share supported -> passes { files: [pdfFile], title: billNo } and does NOT download
  let downloaded = false;
  let capturedTitle = '';
  let capturedFile: File | undefined;
  const outcomeShared = await shareOrDownloadPdfFile(
    pdfBlob,
    'SG-2026-0001.pdf',
    'SG-2026-0001',
    {
      canShare: ({ files }) => Boolean(files && files[0]?.type === 'application/pdf'),
      share: async ({ files, title }) => {
        capturedFile = files?.[0];
        capturedTitle = title ?? '';
      },
    },
    () => {
      downloaded = true;
    }
  );
  assert.equal(outcomeShared, 'shared');
  assert.equal(downloaded, false);
  assert.equal(capturedTitle, 'SG-2026-0001');
  assert.equal(capturedFile?.type, 'application/pdf');
  assert.equal(capturedFile?.name, 'SG-2026-0001.pdf');

  // 2. canShare({ files }) returns false -> falls back to download
  let fallbackName = '';
  const outcomeFallback = await shareOrDownloadPdfFile(
    pdfBlob,
    'SG-2026-0001.pdf',
    'SG-2026-0001',
    {
      canShare: () => false,
      share: async () => {
        throw new Error('Should not call share when canShare returns false');
      },
    },
    (_b, name) => {
      fallbackName = name;
    }
  );
  assert.equal(outcomeFallback, 'downloaded');
  assert.equal(fallbackName, 'SG-2026-0001.pdf');

  // 3. AbortError -> returns cancelled without downloading
  let downloadedOnCancel = false;
  const outcomeCancelled = await shareOrDownloadPdfFile(
    pdfBlob,
    'SG-2026-0001.pdf',
    'SG-2026-0001',
    {
      canShare: () => true,
      share: async () => {
        const err = new Error('Share cancelled');
        err.name = 'AbortError';
        throw err;
      },
    },
    () => {
      downloadedOnCancel = true;
    }
  );
  assert.equal(outcomeCancelled, 'cancelled');
  assert.equal(downloadedOnCancel, false);

  // 4. Non-Abort error when canShare({ files }) is true -> does NOT trigger fallback download
  let downloadedOnError = false;
  await assert.rejects(
    () =>
      shareOrDownloadPdfFile(
        pdfBlob,
        'SG-2026-0001.pdf',
        'SG-2026-0001',
        {
          canShare: () => true,
          share: async () => {
            const err = new Error('Share sheet busy');
            err.name = 'InvalidStateError';
            throw err;
          },
        },
        () => {
          downloadedOnError = true;
        }
      ),
    /Share sheet busy/
  );
  assert.equal(downloadedOnError, false);
});

test('copyCustomerMobileForShare copies via Clipboard API, falls back to execCommand on rejection/missing API, and skips blank mobile', async () => {
  const { copyCustomerMobileForShare } = await import('./billImageHelpers');

  // 1. Blank mobile -> does nothing, no callback
  let calledBlank = false;
  const blankOk = await copyCustomerMobileForShare(
    '   ',
    () => {
      calledBlank = true;
    },
    {
      clipboard: {
        writeText: async () => {
          throw new Error('Should not be called');
        },
      },
      execCommandCopy: () => {
        throw new Error('Should not be called');
      },
    }
  );
  assert.equal(blankOk, false);
  assert.equal(calledBlank, false);

  // 2. navigator.clipboard.writeText succeeds -> triggers toast callback with trimmed number
  let copiedViaApi = '';
  let notifiedMobile = '';
  const apiOk = await copyCustomerMobileForShare(
    ' 9876543210 ',
    (m) => {
      notifiedMobile = m;
    },
    {
      clipboard: {
        writeText: async (text) => {
          copiedViaApi = text;
        },
      },
      execCommandCopy: () => false,
    }
  );
  assert.equal(apiOk, true);
  assert.equal(copiedViaApi, '9876543210');
  assert.equal(notifiedMobile, '9876543210');

  // 3. navigator.clipboard.writeText rejects -> falls back cleanly to execCommandCopy
  let fallbackText = '';
  let notifiedFallback = '';
  const fallbackOk = await copyCustomerMobileForShare(
    '9822111111',
    (m) => {
      notifiedFallback = m;
    },
    {
      clipboard: {
        writeText: async () => {
          throw new Error('NotAllowedError');
        },
      },
      execCommandCopy: (text) => {
        fallbackText = text;
        return true;
      },
    }
  );
  assert.equal(fallbackOk, true);
  assert.equal(fallbackText, '9822111111');
  assert.equal(notifiedFallback, '9822111111');

  // 4. navigator.clipboard undefined -> uses execCommandCopy directly
  let directFallbackText = '';
  const noClipboardOk = await copyCustomerMobileForShare(
    '9000012345',
    () => {},
    {
      clipboard: undefined,
      execCommandCopy: (text) => {
        directFallbackText = text;
        return true;
      },
    }
  );
  assert.equal(noClipboardOk, true);
  assert.equal(directFallbackText, '9000012345');
});

