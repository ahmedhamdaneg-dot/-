import { Product, Warehouse } from '../types/store';

let _uniqueSeq = 0;

export function uniqueId(prefix: string): string {
  _uniqueSeq = (_uniqueSeq + 1) % 100000;
  return `${prefix}-${Date.now()}-${_uniqueSeq}-${Math.random().toString(36).slice(2, 6)}`;
}

export function buildDefaultWarehouseStocks(
  products: Product[]
): Record<string, Record<string, number>> {
  const mainMap: Record<string, number> = {};
  products.forEach((p) => {
    mainMap[p.id] = p.stock;
  });
  return { 'wh-main': mainMap };
}

export function adjustWarehouseStockDelta(
  warehouseStocks: Record<string, Record<string, number>>,
  warehouses: Warehouse[],
  productId: string,
  delta: number,
  preferredWhId = 'wh-main'
): Record<string, Record<string, number>> {
  const targetWhId =
    warehouses.find((w) => w.id === preferredWhId)?.id ||
    warehouses[0]?.id ||
    'wh-main';
  const next: Record<string, Record<string, number>> = { ...warehouseStocks };

  if (delta >= 0) {
    const currentWh = { ...(next[targetWhId] || {}) };
    currentWh[productId] = Number(((currentWh[productId] ?? 0) + delta).toFixed(4));
    next[targetWhId] = currentWh;
    return next;
  }

  let remainingToDeduct = Math.abs(delta);
  const orderedWhIds = [
    targetWhId,
    ...warehouses.map((w) => w.id).filter((id) => id !== targetWhId),
  ];

  for (const whId of orderedWhIds) {
    if (remainingToDeduct <= 0) break;
    const whMap = { ...(next[whId] || {}) };
    const avail = whMap[productId] ?? 0;
    if (avail > 0) {
      const take = Math.min(avail, remainingToDeduct);
      whMap[productId] = Number((avail - take).toFixed(4));
      next[whId] = whMap;
      remainingToDeduct -= take;
    }
  }
  return next;
}

export function syncProductsWithWarehouses(
  products: Product[],
  warehouseStocks: Record<string, Record<string, number>>
): Product[] {
  const whIds = Object.keys(warehouseStocks);
  if (whIds.length === 0) return products;
  return products.map((p) => {
    const total = whIds.reduce(
      (sum, whId) => sum + ((warehouseStocks[whId] || {})[p.id] ?? 0),
      0
    );
    return { ...p, stock: Number(total.toFixed(4)) };
  });
}
