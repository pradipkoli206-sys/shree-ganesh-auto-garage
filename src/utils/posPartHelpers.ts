import type { Bill, BillItem, Product } from '../types';

export interface PartUsageStats {
  billedQty: number;
  billedCount: number;
}

/**
 * Computes how frequently each spare part has been billed across active, finalized bills.
 */
export function buildPartUsageMap(
  bills: Bill[],
  billItems: BillItem[]
): Map<string, PartUsageStats> {
  const activeBillIds = new Set(
    bills
      .filter((b) => !b.deletedAt && b.status === 'active' && !b.isEstimate)
      .map((b) => b.id)
  );

  const stats = new Map<string, PartUsageStats>();
  for (const item of billItems) {
    if (item.type !== 'part' || !item.productId) continue;
    if (!activeBillIds.has(item.billId)) continue;
    const prev = stats.get(item.productId) ?? { billedQty: 0, billedCount: 0 };
    stats.set(item.productId, {
      billedQty: prev.billedQty + Math.max(0, Number(item.qty) || 0),
      billedCount: prev.billedCount + 1,
    });
  }
  return stats;
}

/**
 * Returns the top N (default 8) fast-moving spare parts for 1-tap POS addition.
 * Ranks active in-stock spare parts by total billed frequency first, then stock quantity,
 * then name alphabetically so even a fresh garage gets useful stocked quick buttons.
 */
export function getFastMovingParts(
  products: Product[],
  bills: Bill[],
  billItems: BillItem[],
  limit = 8
): Product[] {
  const activeInStock = products.filter((p) => !p.deletedAt && p.stock > 0);
  if (activeInStock.length === 0) return [];

  const usageMap = buildPartUsageMap(bills, billItems);

  return [...activeInStock]
    .sort((a, b) => {
      const ua = usageMap.get(a.id);
      const ub = usageMap.get(b.id);
      const qtyDiff = (ub?.billedQty ?? 0) - (ua?.billedQty ?? 0);
      if (qtyDiff !== 0) return qtyDiff;
      const countDiff = (ub?.billedCount ?? 0) - (ua?.billedCount ?? 0);
      if (countDiff !== 0) return countDiff;
      const stockDiff = b.stock - a.stock;
      if (stockDiff !== 0) return stockDiff;
      return a.name.localeCompare(b.name);
    })
    .slice(0, Math.max(0, limit));
}

/**
 * Returns spare parts to display inside the POS search dropdown.
 * - When query is empty: returns ALL active available-stock parts (stock > 0), ordered by
 *   most frequently billed first, then alphabetically, so tapping the empty box lets the
 *   user pick any stocked part immediately without typing.
 * - When query is non-empty: searches across all active parts by name, internalCode,
 *   barcode, or compatibleModel (with in-stock items prioritized first).
 */
export function getPosDropdownParts(
  products: Product[],
  bills: Bill[],
  billItems: BillItem[],
  query: string
): Product[] {
  const active = products.filter((p) => !p.deletedAt);
  const usageMap = buildPartUsageMap(bills, billItems);
  const q = query.trim().toLowerCase();

  const list =
    q === ''
      ? active.filter((p) => p.stock > 0)
      : active.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.barcode.toLowerCase().includes(q) ||
            p.internalCode.toLowerCase().includes(q) ||
            p.compatibleModel.toLowerCase().includes(q)
        );

  return [...list].sort((a, b) => {
    const aInStock = a.stock > 0 ? 1 : 0;
    const bInStock = b.stock > 0 ? 1 : 0;
    if (bInStock !== aInStock) return bInStock - aInStock;

    const ua = usageMap.get(a.id);
    const ub = usageMap.get(b.id);
    const qtyDiff = (ub?.billedQty ?? 0) - (ua?.billedQty ?? 0);
    if (qtyDiff !== 0) return qtyDiff;

    return a.name.localeCompare(b.name);
  });
}
