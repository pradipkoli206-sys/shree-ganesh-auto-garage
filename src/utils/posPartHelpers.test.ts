import assert from 'node:assert/strict';
import test from 'node:test';
import type { Bill, BillItem, Product } from '../types';
import { getFastMovingParts, getPosDropdownParts } from './posPartHelpers';

function makeProduct(
  id: string,
  name: string,
  stock: number,
  sellingPrice = 100,
  code = id.toUpperCase(),
  model = 'Bajaj RE'
): Product {
  return {
    id,
    name,
    internalCode: code,
    barcode: `BC-${code}`,
    purchasePrice: sellingPrice * 0.7,
    sellingPrice,
    stock,
    compatibleModel: model,
    unit: 'Piece',
    minStock: 2,
    gstSlab: 0,
    deletedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

function makeBill(id: string, overrides: Partial<Bill> = {}): Bill {
  return {
    id,
    transactionId: `tx-${id}`,
    billNumber: `SG-${id}`,
    date: '2026-12-04',
    dateTime: '2026-12-04T10:00:00.000Z',
    mode: 'parts',
    isEstimate: false,
    isGst: false,
    customerName: 'Walk-in Customer',
    customerMobile: '',
    subtotal: 100,
    itemDiscountTotal: 0,
    billDiscount: 0,
    taxableAmount: 100,
    cgstTotal: 0,
    sgstTotal: 0,
    gstTotal: 0,
    grandTotal: 100,
    partsIncome: 100,
    labourIncome: 0,
    outsideWorkIncome: 0,
    partsCostTotal: 70,
    outsideWorkCostPaid: 0,
    paidAmount: 100,
    pendingAmount: 0,
    paymentStatus: 'Paid',
    paymentBreakup: { cash: 100, upi: 0, upiVerified: false, card: 0, credit: 0 },
    status: 'active',
    createdBy: 'Owner',
    deletedAt: null,
    createdAt: '2026-12-04T10:00:00.000Z',
    updatedAt: '2026-12-04T10:00:00.000Z',
    ...overrides,
  };
}

function makeBillItem(id: string, billId: string, productId: string, qty: number): BillItem {
  return {
    id,
    billId,
    type: 'part',
    productId,
    name: productId,
    unit: 'Piece',
    qty,
    rate: 100,
    purchaseRate: 70,
    discount: 0,
    gstRate: 0,
    cgst: 0,
    sgst: 0,
    lineTotal: qty * 100,
  };
}

test('getFastMovingParts ranks most frequently billed parts first, falls back to stock, excludes 0-stock & deleted, and caps at 8', () => {
  const products: Product[] = [
    makeProduct('p1', 'Air Filter', 10, 140),
    makeProduct('p2', 'Brake Shoe', 6, 180),
    makeProduct('p3', 'Clutch Cable', 25, 130),
    makeProduct('p4', 'Engine Oil', 4, 340),
    makeProduct('p5', 'Spark Plug', 50, 95),
    makeProduct('p6', 'Headlight Bulb', 12, 85),
    makeProduct('p7', 'Accelerator Cable', 8, 110),
    makeProduct('p8', 'Horn', 15, 220),
    makeProduct('p9', 'Wiper Blade', 3, 75),
    makeProduct('p10', 'Zero Stock Part', 0, 500),
    { ...makeProduct('p11', 'Deleted Part', 99, 100), deletedAt: '2026-12-04T00:00:00.000Z' },
  ];

  const bills: Bill[] = [
    makeBill('b1'),
    makeBill('b2'),
    makeBill('b3', { isEstimate: true }), // should be ignored
    makeBill('b4', { status: 'cancelled' }), // should be ignored
  ];

  const billItems: BillItem[] = [
    makeBillItem('bi1', 'b1', 'p4', 5), // Engine Oil billed 5 qty
    makeBillItem('bi2', 'b2', 'p2', 3), // Brake Shoe billed 3 qty
    makeBillItem('bi3', 'b3', 'p9', 50), // estimate -> ignored
    makeBillItem('bi4', 'b4', 'p1', 40), // cancelled -> ignored
  ];

  const fast = getFastMovingParts(products, bills, billItems, 8);
  assert.equal(fast.length, 8);
  // Top 2 are billed parts (Engine Oil qty 5, Brake Shoe qty 3)
  assert.equal(fast[0].id, 'p4');
  assert.equal(fast[1].id, 'p2');
  // Next unbilled parts ranked by stock desc: Spark Plug (50), Clutch Cable (25), Horn (15), Headlight Bulb (12), Air Filter (10), Accelerator Cable (8)
  assert.deepEqual(
    fast.slice(2).map((p) => p.id),
    ['p5', 'p3', 'p8', 'p6', 'p1', 'p7']
  );
  // Zero-stock, deleted, and lowest-stock 9th part are excluded
  assert.ok(!fast.some((p) => p.id === 'p10' || p.id === 'p11' || p.id === 'p9'));
});

test('getPosDropdownParts returns all available stock parts on empty query and matches name/code/model when typing', () => {
  const products: Product[] = [
    makeProduct('p1', 'Brake Shoe', 5, 180, 'SG-BS01', 'Bajaj RE'),
    makeProduct('p2', 'Clutch Cable', 12, 130, 'SG-CC02', 'Piaggio Ape'),
    makeProduct('p3', 'Out Of Stock Seal', 0, 60, 'SG-OS03', 'Bajaj RE'),
    { ...makeProduct('p4', 'Deleted Oil', 10, 300), deletedAt: '2026-12-04T00:00:00.000Z' },
  ];

  // Empty query returns ALL available stock parts (excludes 0-stock and deleted)
  const emptyList = getPosDropdownParts(products, [], [], '');
  assert.deepEqual(
    emptyList.map((p) => p.id),
    ['p1', 'p2']
  );

  // Typing part code finds exact match
  const byCode = getPosDropdownParts(products, [], [], 'sg-cc02');
  assert.deepEqual(
    byCode.map((p) => p.id),
    ['p2']
  );

  // Typing model finds matching items including 0-stock (placed after in-stock)
  const byModel = getPosDropdownParts(products, [], [], 'Bajaj');
  assert.deepEqual(
    byModel.map((p) => p.id),
    ['p1', 'p3']
  );
});
