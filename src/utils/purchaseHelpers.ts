import type { PurchaseItem } from '../types';

/**
 * Returns the PurchaseItem rows belonging to a specific purchase.
 */
export function getItemsForPurchase(
  purchaseId: string,
  allPurchaseItems: PurchaseItem[]
): PurchaseItem[] {
  return allPurchaseItems.filter((item) => item.purchaseId === purchaseId);
}

/**
 * Formats purchased parts & quantities as a concise readable string,
 * e.g. "Brake shoe × 5" or "Brake shoe × 5, Clutch cable × 2".
 */
export function formatPurchaseItemsSummary(
  purchaseId: string,
  allPurchaseItems: PurchaseItem[]
): string {
  const items = getItemsForPurchase(purchaseId, allPurchaseItems);
  if (items.length === 0) return '—';
  return items.map((it) => `${it.productName} × ${it.qty}`).join(', ');
}
