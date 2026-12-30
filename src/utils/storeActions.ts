import {
  AuditLogEntry,
  CartItem,
  ChequeRecord,
  Customer,
  DisbursementRecord,
  Expense,
  InstallmentPlan,
  Invoice,
  JournalEntry,
  Partner,
  PartnerWithdrawal,
  PaymentMethod,
  ProfitDistribution,
  ProfitDistributionAllocation,
  PurchaseInvoice,
  PurchaseReturn,
  ReceiptAllocation,
  ReceiptVoucher,
  SalesReturn,
  SharePricePoint,
  StockAdjustment,
  StoreState,
  TreasuryTransaction,
} from '../types/store';
import {
  createChequeJournalEntry,
  createDisbursementJournalEntry,
  createExpenseJournalEntry,
  createInstallmentJournalEntry,
  createPartnerEntryJournalEntry,
  createPartnerExitJournalEntry,
  createPartnerWithdrawalJournalEntry,
  createProfitDistributionJournalEntry,
  createPurchaseJournalEntry,
  createPurchaseReturnJournalEntry,
  createReceiptJournalEntry,
  createSaleJournalEntry,
  createSalesReturnJournalEntry,
  createShiftAdjustmentJournalEntry,
  createStockAdjustmentJournalEntry,
  createTaxPaymentJournalEntry,
} from './accounting';
import { resolveEffectiveBranch } from './branches';
import { formatCurrency, formatNumber } from './formatters';
import { attachInvoiceEInvoiceMetadata } from './phase9';
import { clampNonNegative, roundMoney, roundQuantity } from './rounding';
import { computeCompanyValuation } from './storePersistence';
import { adjustWarehouseStockDelta, syncProductsWithWarehouses, uniqueId } from './warehouseStock';

export function buildAuditEntry(
  actor: string,
  action: AuditLogEntry['action'],
  entity: string,
  details: string
): AuditLogEntry {
  return {
    id: uniqueId('log'),
    timestamp: new Date().toISOString(),
    actor,
    action,
    entity,
    details,
  };
}

export function applyPurchaseInvoice(
  prev: StoreState,
  payload: Omit<PurchaseInvoice, 'id' | 'purchaseNumber' | 'createdBy'>,
  actor: string
): StoreState {
  const purchaseNumber = prev.nextPurchaseNumber;
  const activeBranch = resolveEffectiveBranch(prev);
  const branchId = payload.branchId || activeBranch?.id;
  const preferredWhId = activeBranch?.warehouseId;

  const subtotal = clampNonNegative(payload.subtotal);
  const discount = Math.min(subtotal, clampNonNegative(payload.discount));
  const taxAmount = clampNonNegative(payload.taxAmount || 0);
  const total = roundMoney(Math.max(0, subtotal - discount) + taxAmount);
  const paidAmount = Math.min(total, clampNonNegative(payload.paidAmount));
  const remainingAmount = roundMoney(Math.max(0, total - paidAmount));

  const created: PurchaseInvoice = {
    ...payload,
    subtotal,
    discount,
    taxAmount,
    total,
    paidAmount,
    remainingAmount,
    id: uniqueId('pur'),
    purchaseNumber,
    createdBy: actor,
    ...(branchId ? { branchId } : {}),
  };

  let nextWhStocks = prev.warehouseStocks;
  const purchaseQtyMap = new Map<string, { baseQty: number; effectiveCost: number }>();
  const discountFactor = subtotal > 0 ? Math.max(0, subtotal - discount) / subtotal : 1;

  payload.items.forEach((line) => {
    const baseQty = roundQuantity(
      line.baseQuantity ?? line.quantity * (line.conversionFactor || 1)
    );
    nextWhStocks = adjustWarehouseStockDelta(
      nextWhStocks,
      prev.warehouses,
      line.productId,
      baseQty,
      preferredWhId
    );
    const curr = purchaseQtyMap.get(line.productId) || { baseQty: 0, effectiveCost: 0 };
    purchaseQtyMap.set(line.productId, {
      baseQty: roundQuantity(curr.baseQty + baseQty),
      effectiveCost: roundMoney(curr.effectiveCost + line.lineTotal * discountFactor),
    });
  });

  const updatedProducts = prev.products.map((prod) => {
    const entry = purchaseQtyMap.get(prod.id);
    if (!entry) return prod;
    const safeStockBefore = Math.max(0, prod.stock);
    const nextStock = roundQuantity(prod.stock + entry.baseQty);
    let nextPurchasePrice = prod.purchasePrice;
    if (payload.additionType === 'new_purchase' && entry.baseQty > 0) {
      if (safeStockBefore <= 0) {
        nextPurchasePrice = roundMoney(entry.effectiveCost / entry.baseQty);
      } else {
        const totalValueBefore = safeStockBefore * prod.purchasePrice;
        nextPurchasePrice = roundMoney(
          (totalValueBefore + entry.effectiveCost) / (safeStockBefore + entry.baseQty)
        );
      }
    }
    return {
      ...prod,
      stock: nextStock,
      purchasePrice: nextPurchasePrice,
    };
  });

  const updatedCustomers = prev.customers.map((c) => {
    if (c.id !== payload.supplierId || remainingAmount <= 0) return c;
    return {
      ...c,
      balance: roundMoney(c.balance + remainingAmount),
      lastActivity: new Date().toISOString(),
    };
  });

  const treasuryTransactions =
    paidAmount > 0
      ? [
          {
            id: uniqueId('tr'),
            date: payload.date,
            type: 'out' as const,
            source: 'purchase' as const,
            title: `سداد فاتورة شراء #${purchaseNumber} - ${payload.supplierName}`,
            amount: paidAmount,
            reference: `#${purchaseNumber}`,
            actor,
            ...(branchId ? { branchId } : {}),
          },
          ...prev.treasuryTransactions,
        ]
      : prev.treasuryTransactions;

  const je = createPurchaseJournalEntry(created, prev.nextJournalNumber || 1, actor);

  return {
    ...prev,
    products: updatedProducts,
    warehouseStocks: nextWhStocks,
    customers: updatedCustomers,
    purchaseInvoices: [created, ...prev.purchaseInvoices],
    treasuryTransactions,
    journalEntries: [je, ...(prev.journalEntries || [])],
    auditLogs: [
      buildAuditEntry(
        actor,
        'purchase',
        'المشتريات',
        `حفظ فاتورة شراء #${purchaseNumber} من "${payload.supplierName}" بقيمة ${formatCurrency(
          total,
          prev.settings.currency
        )}`
      ),
      ...prev.auditLogs,
    ],
    nextPurchaseNumber: purchaseNumber + 1,
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    lastSavedAt: new Date().toISOString(),
  };
}

export function revertPurchaseInvoice(
  prev: StoreState,
  id: string,
  actor: string
): StoreState {
  const target = prev.purchaseInvoices.find((p) => p.id === id);
  if (!target) return prev;
  let nextWhStocks = prev.warehouseStocks;
  const qtyMap = new Map<string, number>();
  target.items.forEach((line) => {
    const baseQty = roundQuantity(
      line.baseQuantity ?? line.quantity * (line.conversionFactor || 1)
    );
    qtyMap.set(line.productId, roundQuantity((qtyMap.get(line.productId) || 0) + baseQty));
    nextWhStocks = adjustWarehouseStockDelta(
      nextWhStocks,
      prev.warehouses,
      line.productId,
      -baseQty
    );
  });
  const updatedProducts = prev.products.map((prod) => {
    const baseQty = qtyMap.get(prod.id);
    if (!baseQty) return prod;
    return { ...prod, stock: roundQuantity(Math.max(0, prod.stock - baseQty)) };
  });
  const updatedCustomers = prev.customers.map((c) =>
    c.id === target.supplierId
      ? {
          ...c,
          balance: clampNonNegative(c.balance - target.remainingAmount),
        }
      : c
  );
  return {
    ...prev,
    products: updatedProducts,
    warehouseStocks: nextWhStocks,
    customers: updatedCustomers,
    purchaseInvoices: prev.purchaseInvoices.filter((p) => p.id !== id),
    journalEntries: (prev.journalEntries || []).filter(
      (j) => !(j.sourceType === 'purchase' && j.sourceId === id)
    ),
    treasuryTransactions: prev.treasuryTransactions.filter(
      (t) => t.reference !== `#${target.purchaseNumber}`
    ),
    auditLogs: [
      buildAuditEntry(
        actor,
        'delete',
        'المشتريات',
        `حذف فاتورة شراء #${target.purchaseNumber} وعكس أثرها`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}

export function applySaleInvoice(
  prev: StoreState,
  payload: {
    items: CartItem[];
    customerId: string | null;
    customerName: string;
    discount: number;
    taxRate: number;
    taxAmount: number;
    paymentMethod: PaymentMethod;
    paidAmount: number;
    projectId?: string;
    projectName?: string;
    salespersonId?: string;
    salespersonName?: string;
    createdAt?: string;
  },
  actor: string
): StoreState {
  const activeBranch = resolveEffectiveBranch(prev);
  const branchId = activeBranch?.id;
  const preferredWhId = activeBranch?.warehouseId;

  const subtotal = roundMoney(
    payload.items.reduce(
      (sum, item) => sum + clampNonNegative(item.sellPrice) * item.quantity,
      0
    )
  );
  const discount = Math.min(subtotal, clampNonNegative(payload.discount));
  const taxAmount = clampNonNegative(payload.taxAmount);
  const total = roundMoney(Math.max(0, subtotal - discount) + taxAmount);
  const paidAmount = Math.min(total, clampNonNegative(payload.paidAmount));
  const remainingAmount = roundMoney(Math.max(0, total - paidAmount));
  const nowIso = payload.createdAt || new Date().toISOString();
  const customerRecord = payload.customerId
    ? prev.customers.find((c) => c.id === payload.customerId)
    : undefined;

  const rawInvoice: Invoice = {
    id: uniqueId('inv'),
    invoiceNumber: prev.nextInvoiceNumber,
    createdAt: nowIso,
    customerId: payload.customerId,
    customerName: payload.customerName,
    items: payload.items,
    subtotal,
    discount,
    taxRate: payload.taxRate,
    taxAmount,
    total,
    paymentMethod: payload.paymentMethod,
    paidAmount,
    remainingAmount,
    cashierName: actor,
    ...(branchId ? { branchId } : {}),
    ...(payload.projectId ? { projectId: payload.projectId } : {}),
    ...(payload.projectName ? { projectName: payload.projectName } : {}),
    ...(payload.salespersonId ? { salespersonId: payload.salespersonId } : {}),
    ...(payload.salespersonName ? { salespersonName: payload.salespersonName } : {}),
  };
  const newInvoice = attachInvoiceEInvoiceMetadata(rawInvoice, prev.settings, customerRecord);

  const qtySoldMap = new Map<string, number>();
  payload.items.forEach((it) => {
    const baseQty = roundQuantity(
      it.baseQuantity ?? it.quantity * (it.conversionFactor || 1)
    );
    qtySoldMap.set(it.productId, roundQuantity((qtySoldMap.get(it.productId) || 0) + baseQty));
  });

  let nextWhStocks = prev.warehouseStocks;
  qtySoldMap.forEach((soldQty, prodId) => {
    nextWhStocks = adjustWarehouseStockDelta(
      nextWhStocks,
      prev.warehouses,
      prodId,
      -soldQty,
      preferredWhId
    );
  });

  const updatedProducts = prev.products.map((p) => {
    const sold = qtySoldMap.get(p.id);
    if (!sold) return p;
    return { ...p, stock: roundQuantity(Math.max(0, p.stock - sold)) };
  });

  const updatedCustomers = prev.customers.map((c) => {
    if (c.id !== payload.customerId || remainingAmount <= 0) return c;
    return {
      ...c,
      balance: roundMoney(c.balance + remainingAmount),
      lastActivity: nowIso,
    };
  });

  const treasuryTxForSale: TreasuryTransaction | null =
    paidAmount > 0
      ? {
          id: uniqueId('tr'),
          date: nowIso,
          type: 'in',
          source: 'sale',
          title: `تحصيل فاتورة مبيعات #${newInvoice.invoiceNumber} (${newInvoice.customerName})`,
          amount: paidAmount,
          reference: `#${newInvoice.invoiceNumber}`,
          actor,
          ...(branchId ? { branchId } : {}),
        }
      : null;

  const je = createSaleJournalEntry(newInvoice, prev.nextJournalNumber || 1, actor);

  return {
    ...prev,
    products: updatedProducts,
    warehouseStocks: nextWhStocks,
    customers: updatedCustomers,
    invoices: [newInvoice, ...prev.invoices],
    journalEntries: [je, ...(prev.journalEntries || [])],
    treasuryTransactions: treasuryTxForSale
      ? [treasuryTxForSale, ...prev.treasuryTransactions]
      : prev.treasuryTransactions,
    auditLogs: [
      buildAuditEntry(
        actor,
        'sale',
        'نقطة البيع',
        `إصدار فاتورة #${newInvoice.invoiceNumber} للعميل "${newInvoice.customerName}" بقيمة ${formatCurrency(
          total,
          prev.settings.currency
        )}`
      ),
      ...prev.auditLogs,
    ].slice(0, 300),
    nextInvoiceNumber: prev.nextInvoiceNumber + 1,
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    lastSavedAt: nowIso,
  };
}

export function applyPurchaseReturn(
  prev: StoreState,
  payload: Omit<PurchaseReturn, 'id' | 'returnNumber' | 'createdBy'>,
  actor: string
): StoreState {
  const returnNumber = prev.nextReturnNumber;
  const activeBranch = resolveEffectiveBranch(prev);
  const branchId = payload.branchId || activeBranch?.id;
  const cleanTotal = clampNonNegative(roundMoney(payload.total));
  const cleanTax = clampNonNegative(roundMoney(payload.taxAmount || 0));

  const productMap = new Map(prev.products.map((p) => [p.id, p]));
  const qtyDeductMap = new Map<string, number>();
  let computedCostDelta = 0;

  const normalizedItems = payload.items.map((line) => {
    const factor = line.conversionFactor || 1;
    const baseQty = roundQuantity(line.baseQuantity ?? line.quantity * factor);
    qtyDeductMap.set(
      line.productId,
      roundQuantity((qtyDeductMap.get(line.productId) || 0) + baseQty)
    );
    const prod = productMap.get(line.productId);
    const wacUnitCost = prod?.purchasePrice ?? roundMoney(line.unitCost / Math.max(0.0001, factor));
    computedCostDelta = roundMoney(computedCostDelta + wacUnitCost * baseQty);
    return {
      ...line,
      conversionFactor: factor,
      baseQuantity: baseQty,
      quantity: roundQuantity(line.quantity),
      unitCost: roundMoney(line.unitCost),
      lineTotal: roundMoney(line.lineTotal),
    };
  });

  const inventoryCostDelta =
    payload.inventoryCostDelta !== undefined
      ? clampNonNegative(roundMoney(payload.inventoryCostDelta))
      : computedCostDelta;

  const created: PurchaseReturn = {
    ...payload,
    items: normalizedItems,
    ...(cleanTax > 0 ? { taxAmount: cleanTax } : {}),
    inventoryCostDelta,
    total: cleanTotal,
    id: uniqueId('ret'),
    returnNumber,
    createdBy: actor,
    ...(branchId ? { branchId } : {}),
  };

  let nextWhStocks = prev.warehouseStocks;
  qtyDeductMap.forEach((baseQty, productId) => {
    nextWhStocks = adjustWarehouseStockDelta(
      nextWhStocks,
      prev.warehouses,
      productId,
      -baseQty,
      activeBranch?.warehouseId
    );
  });

  const updatedProducts = prev.products.map((prod) => {
    const baseQty = qtyDeductMap.get(prod.id);
    if (!baseQty) return prod;
    return { ...prod, stock: roundQuantity(Math.max(0, prod.stock - baseQty)) };
  });

  const updatedCustomers =
    payload.settlementMethod === 'reduce_balance'
      ? prev.customers.map((c) =>
          c.id === payload.supplierId
            ? {
                ...c,
                balance: clampNonNegative(c.balance - cleanTotal),
                lastActivity: new Date().toISOString(),
              }
            : c
        )
      : prev.customers;

  const treasuryTransactions =
    payload.settlementMethod === 'cash_refund'
      ? [
          {
            id: uniqueId('tr'),
            date: payload.date,
            type: 'in' as const,
            source: 'purchase_return' as const,
            title: `استرداد نقدي مرتجع شراء #${returnNumber} - ${payload.supplierName}`,
            amount: cleanTotal,
            reference: `#R-${returnNumber}`,
            actor,
            ...(branchId ? { branchId } : {}),
          },
          ...prev.treasuryTransactions,
        ]
      : prev.treasuryTransactions;

  const je = createPurchaseReturnJournalEntry(created, prev.nextJournalNumber || 1, actor);

  return {
    ...prev,
    products: updatedProducts,
    warehouseStocks: nextWhStocks,
    customers: updatedCustomers,
    purchaseReturns: [created, ...prev.purchaseReturns],
    treasuryTransactions,
    journalEntries: [je, ...(prev.journalEntries || [])],
    auditLogs: [
      buildAuditEntry(
        actor,
        'return',
        'مرتجع الشراء',
        `تسجيل مرتجع شراء #${returnNumber} للمورد "${payload.supplierName}" بقيمة ${formatCurrency(
          cleanTotal,
          prev.settings.currency
        )}`
      ),
      ...prev.auditLogs,
    ],
    nextReturnNumber: returnNumber + 1,
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    lastSavedAt: new Date().toISOString(),
  };
}

export function revertPurchaseReturn(
  prev: StoreState,
  id: string,
  actor: string
): StoreState {
  const target = prev.purchaseReturns.find((r) => r.id === id);
  if (!target) return prev;
  const qtyRestoreMap = new Map<string, number>();
  target.items.forEach((line) => {
    const baseQty = roundQuantity(
      line.baseQuantity ?? line.quantity * (line.conversionFactor || 1)
    );
    qtyRestoreMap.set(
      line.productId,
      roundQuantity((qtyRestoreMap.get(line.productId) || 0) + baseQty)
    );
  });

  let nextWhStocks = prev.warehouseStocks;
  qtyRestoreMap.forEach((baseQty, productId) => {
    nextWhStocks = adjustWarehouseStockDelta(
      nextWhStocks,
      prev.warehouses,
      productId,
      baseQty
    );
  });
  const updatedProducts = prev.products.map((prod) => {
    const baseQty = qtyRestoreMap.get(prod.id);
    if (!baseQty) return prod;
    return { ...prod, stock: roundQuantity(prod.stock + baseQty) };
  });
  const updatedCustomers =
    target.settlementMethod === 'reduce_balance'
      ? prev.customers.map((c) =>
          c.id === target.supplierId
            ? { ...c, balance: roundMoney(c.balance + target.total) }
            : c
        )
      : prev.customers;
  return {
    ...prev,
    products: updatedProducts,
    warehouseStocks: nextWhStocks,
    customers: updatedCustomers,
    purchaseReturns: prev.purchaseReturns.filter((r) => r.id !== id),
    journalEntries: (prev.journalEntries || []).filter(
      (j) => !(j.sourceType === 'purchase_return' && j.sourceId === id)
    ),
    treasuryTransactions: prev.treasuryTransactions.filter(
      (t) => t.reference !== `#R-${target.returnNumber}`
    ),
    auditLogs: [
      buildAuditEntry(
        actor,
        'delete',
        'مرتجع الشراء',
        `حذف مرتجع شراء #${target.returnNumber} وإعادة المخزون`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}

export function applySalesReturn(
  prev: StoreState,
  payload: Omit<SalesReturn, 'id' | 'returnNumber' | 'createdBy'>,
  actor: string
): StoreState {
  const activeBranch = resolveEffectiveBranch(prev);
  const branchId = payload.branchId || activeBranch?.id;
  const preferredWhId = activeBranch?.warehouseId || 'wh-main';
  const returnNumber = prev.nextSalesReturnNumber;
  const cleanTotal = clampNonNegative(roundMoney(payload.total));

  const created: SalesReturn = {
    ...payload,
    total: cleanTotal,
    branchId,
    id: uniqueId('sret'),
    returnNumber,
    createdBy: actor,
  };

  const qtyRestoredMap = new Map<string, number>();
  payload.items.forEach((item) => {
    const baseQty = roundQuantity(
      item.baseQuantity ?? item.quantity * (item.conversionFactor || 1)
    );
    qtyRestoredMap.set(
      item.productId,
      roundQuantity((qtyRestoredMap.get(item.productId) || 0) + baseQty)
    );
  });

  let nextWhStocks = prev.warehouseStocks;
  qtyRestoredMap.forEach((baseQty, prodId) => {
    nextWhStocks = adjustWarehouseStockDelta(
      nextWhStocks,
      prev.warehouses,
      prodId,
      baseQty,
      preferredWhId
    );
  });

  const updatedProducts = prev.products.map((prod) => {
    const restored = qtyRestoredMap.get(prod.id);
    if (!restored) return prod;
    return { ...prod, stock: roundQuantity(prod.stock + restored) };
  });

  const updatedCustomers =
    payload.settlementMethod === 'reduce_balance' && payload.customerId
      ? prev.customers.map((c) =>
          c.id === payload.customerId
            ? {
                ...c,
                balance: Math.max(0, roundMoney(c.balance - cleanTotal)),
                lastActivity: payload.date,
              }
            : c
        )
      : prev.customers;

  const updatedInvoices =
    payload.settlementMethod === 'reduce_balance' && payload.invoiceId
      ? prev.invoices.map((inv) =>
          inv.id === payload.invoiceId
            ? {
                ...inv,
                remainingAmount: Math.max(0, roundMoney(inv.remainingAmount - cleanTotal)),
              }
            : inv
        )
      : prev.invoices;

  const treasuryTransactions: TreasuryTransaction[] =
    payload.settlementMethod === 'cash_refund'
      ? [
          {
            id: uniqueId('tr'),
            date: payload.date,
            type: 'out',
            source: 'sales_return',
            branchId,
            title: `رد نقدي لمرتجع بيع #${returnNumber} (${payload.customerName})`,
            amount: cleanTotal,
            reference: `#SR-${returnNumber}`,
            actor,
            notes: payload.reason,
          },
          ...prev.treasuryTransactions,
        ]
      : prev.treasuryTransactions;

  const updatedShifts =
    payload.settlementMethod === 'cash_refund'
      ? prev.cashierShifts.map((sh) => {
          if (sh.status !== 'open') return sh;
          const nextReturns = roundMoney(sh.cashReturnsTotal + cleanTotal);
          return {
            ...sh,
            cashReturnsTotal: nextReturns,
            expectedCash: roundMoney(
              sh.openingCash + sh.cashSalesTotal + sh.receiptsCashTotal - nextReturns
            ),
          };
        })
      : prev.cashierShifts;

  const je = createSalesReturnJournalEntry(created, prev.nextJournalNumber || 1, actor);

  return {
    ...prev,
    products: updatedProducts,
    warehouseStocks: nextWhStocks,
    customers: updatedCustomers,
    invoices: updatedInvoices,
    salesReturns: [created, ...prev.salesReturns],
    cashierShifts: updatedShifts,
    treasuryTransactions,
    journalEntries: [je, ...(prev.journalEntries || [])],
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    auditLogs: [
      buildAuditEntry(
        actor,
        'return',
        'مرتجع البيع',
        `تسجيل مرتجع بيع #${returnNumber} (${payload.customerName}) بقيمة ${formatCurrency(
          cleanTotal,
          prev.settings.currency
        )}`
      ),
      ...prev.auditLogs,
    ],
    nextSalesReturnNumber: returnNumber + 1,
    lastSavedAt: new Date().toISOString(),
  };
}

export function revertSalesReturn(prev: StoreState, id: string, actor: string): StoreState {
  const target = prev.salesReturns.find((r) => r.id === id);
  if (!target) return prev;
  const qtyMap = new Map<string, number>();
  target.items.forEach((item) => {
    const baseQty = roundQuantity(
      item.baseQuantity ?? item.quantity * (item.conversionFactor || 1)
    );
    qtyMap.set(item.productId, roundQuantity((qtyMap.get(item.productId) || 0) + baseQty));
  });

  let nextWhStocks = prev.warehouseStocks;
  qtyMap.forEach((baseQty, prodId) => {
    nextWhStocks = adjustWarehouseStockDelta(
      nextWhStocks,
      prev.warehouses,
      prodId,
      -baseQty
    );
  });

  const updatedProducts = prev.products.map((prod) => {
    const qty = qtyMap.get(prod.id);
    if (!qty) return prod;
    return { ...prod, stock: Math.max(0, roundQuantity(prod.stock - qty)) };
  });

  const updatedCustomers =
    target.settlementMethod === 'reduce_balance' && target.customerId
      ? prev.customers.map((c) =>
          c.id === target.customerId
            ? { ...c, balance: roundMoney(c.balance + target.total) }
            : c
        )
      : prev.customers;

  const updatedInvoices =
    target.settlementMethod === 'reduce_balance' && target.invoiceId
      ? prev.invoices.map((inv) =>
          inv.id === target.invoiceId
            ? {
                ...inv,
                remainingAmount: roundMoney(inv.remainingAmount + target.total),
              }
            : inv
        )
      : prev.invoices;

  const updatedShifts =
    target.settlementMethod === 'cash_refund'
      ? prev.cashierShifts.map((sh) => {
          if (
            sh.status !== 'open' ||
            new Date(target.date).getTime() < new Date(sh.openedAt).getTime()
          ) {
            return sh;
          }
          const nextReturns = Math.max(0, roundMoney(sh.cashReturnsTotal - target.total));
          return {
            ...sh,
            cashReturnsTotal: nextReturns,
            expectedCash: roundMoney(
              sh.openingCash + sh.cashSalesTotal + sh.receiptsCashTotal - nextReturns
            ),
          };
        })
      : prev.cashierShifts;

  return {
    ...prev,
    products: updatedProducts,
    warehouseStocks: nextWhStocks,
    customers: updatedCustomers,
    invoices: updatedInvoices,
    salesReturns: prev.salesReturns.filter((r) => r.id !== id),
    journalEntries: (prev.journalEntries || []).filter(
      (j) => !(j.sourceType === 'sales_return' && j.sourceId === id)
    ),
    cashierShifts: updatedShifts,
    treasuryTransactions: prev.treasuryTransactions.filter(
      (t) => t.reference !== `#SR-${target.returnNumber}`
    ),
    auditLogs: [
      buildAuditEntry(
        actor,
        'delete',
        'مرتجع البيع',
        `حذف مرتجع بيع #${target.returnNumber} وعكس أثره`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}

export function applyCollectPayment(
  prev: StoreState,
  customerId: string,
  rawAmount: number,
  note: string,
  actor: string
): StoreState {
  const amount = clampNonNegative(rawAmount);
  if (amount <= 0) return prev;
  const cust = prev.customers.find((c) => c.id === customerId);
  if (!cust) return prev;
  const isSupplier = cust.type === 'supplier';
  const nowIso = new Date().toISOString();
  const branchId = resolveEffectiveBranch(prev)?.id;

  const updatedCustomers = prev.customers.map((c) =>
    c.id === customerId
      ? {
          ...c,
          balance: clampNonNegative(c.balance - amount),
          lastActivity: nowIso,
        }
      : c
  );

  let nextReceiptNumber = prev.nextReceiptNumber;
  let nextDisbursementNumber = prev.nextDisbursementNumber;
  let receiptVouchers = prev.receiptVouchers;
  let disbursements = prev.disbursements;
  let updatedInvoices = prev.invoices;
  let refTag = '';
  let createdJe: JournalEntry;

  if (isSupplier) {
    const voucherNum = nextDisbursementNumber;
    nextDisbursementNumber += 1;
    refTag = `DISB-${voucherNum}`;
    const newDisb: DisbursementRecord = {
      id: uniqueId('disb'),
      voucherNumber: voucherNum,
      kind: 'supplier',
      date: nowIso,
      title: `سداد دفعة للمورد ${cust.name}`,
      amount,
      supplierId: cust.id,
      supplierName: cust.name,
      note,
      createdBy: actor,
      ...(branchId ? { branchId } : {}),
    };
    disbursements = [newDisb, ...prev.disbursements];
    createdJe = createDisbursementJournalEntry(newDisb, prev.nextJournalNumber || 1, actor);
  } else {
    let rem = amount;
    const allocations: ReceiptAllocation[] = [];
    const openIds = prev.invoices
      .filter((inv) => inv.customerId === cust.id && inv.remainingAmount > 0)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    const allocMap = new Map<string, number>();
    openIds.forEach((inv) => {
      if (rem <= 0) return;
      const alloc = roundMoney(Math.min(inv.remainingAmount, rem));
      rem = roundMoney(rem - alloc);
      allocMap.set(inv.id, alloc);
      allocations.push({
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        allocatedAmount: alloc,
        invoiceTotal: inv.total,
        remainingAfter: clampNonNegative(inv.remainingAmount - alloc),
      });
    });

    updatedInvoices = prev.invoices.map((inv) => {
      const alloc = allocMap.get(inv.id);
      if (!alloc) return inv;
      return {
        ...inv,
        paidAmount: roundMoney(inv.paidAmount + alloc),
        remainingAmount: clampNonNegative(inv.remainingAmount - alloc),
      };
    });

    const rvNum = nextReceiptNumber;
    nextReceiptNumber += 1;
    refTag = `RV-${rvNum}`;
    const newRv: ReceiptVoucher = {
      id: uniqueId('rv'),
      receiptNumber: rvNum,
      customerId: cust.id,
      customerName: cust.name,
      amount,
      date: nowIso,
      method: 'cash',
      allocations,
      unallocatedToOpening: rem,
      note,
      createdBy: actor,
      ...(branchId ? { branchId } : {}),
    };
    receiptVouchers = [newRv, ...prev.receiptVouchers];
    createdJe = createReceiptJournalEntry(newRv, prev.nextJournalNumber || 1, actor);
  }

  const treasuryTx: TreasuryTransaction = {
    id: uniqueId('tr'),
    date: nowIso,
    type: isSupplier ? 'out' : 'in',
    source: isSupplier ? 'supplier_payment' : 'customer_payment',
    title: isSupplier ? `سداد دفعة للمورد ${cust.name}` : `تحصيل دفعة من ${cust.name}`,
    amount,
    reference: refTag,
    actor,
    notes: note,
    ...(branchId ? { branchId } : {}),
  };

  const updatedShifts = !isSupplier
    ? prev.cashierShifts.map((sh) => {
        if (sh.status !== 'open') return sh;
        const nextReceipts = roundMoney(sh.receiptsCashTotal + amount);
        return {
          ...sh,
          receiptsCashTotal: nextReceipts,
          expectedCash: roundMoney(
            sh.openingCash + sh.cashSalesTotal + nextReceipts - sh.cashReturnsTotal
          ),
        };
      })
    : prev.cashierShifts;

  return {
    ...prev,
    customers: updatedCustomers,
    invoices: updatedInvoices,
    receiptVouchers,
    disbursements,
    journalEntries: [createdJe, ...(prev.journalEntries || [])],
    cashierShifts: updatedShifts,
    nextReceiptNumber,
    nextDisbursementNumber,
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    payments: [
      {
        id: uniqueId('pay'),
        customerId,
        customerName: cust.name,
        amount,
        date: nowIso,
        note,
      },
      ...prev.payments,
    ],
    treasuryTransactions: [treasuryTx, ...prev.treasuryTransactions],
    auditLogs: [
      buildAuditEntry(
        actor,
        'payment',
        isSupplier ? 'الموردين' : 'العملاء',
        `${isSupplier ? 'سداد' : 'تحصيل'} مبلغ ${formatCurrency(
          amount,
          prev.settings.currency
        )} — ${cust.name}`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: nowIso,
  };
}

export function applyAddExpense(
  prev: StoreState,
  expense: Omit<Expense, 'id'>,
  actor: string
): StoreState {
  const cleanAmount = clampNonNegative(expense.amount);
  if (cleanAmount <= 0) return prev;
  const expId = uniqueId('exp');
  const voucherNumber = prev.nextDisbursementNumber;
  const branchId = expense.branchId || resolveEffectiveBranch(prev)?.id;
  const createdExpense: Expense = {
    ...expense,
    amount: cleanAmount,
    id: expId,
    ...(branchId ? { branchId } : {}),
  };
  const je = createExpenseJournalEntry(
    createdExpense,
    prev.nextJournalNumber || 1,
    actor,
    prev.chartOfAccounts
  );
  return {
    ...prev,
    expenses: [createdExpense, ...prev.expenses],
    disbursements: [
      {
        id: uniqueId('disb'),
        voucherNumber,
        kind: 'expense',
        date: expense.date,
        title: expense.title,
        amount: cleanAmount,
        expenseCategory: expense.category,
        expenseId: expId,
        note: expense.note,
        createdBy: actor,
        ...(branchId ? { branchId } : {}),
      },
      ...prev.disbursements,
    ],
    nextDisbursementNumber: voucherNumber + 1,
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    journalEntries: [je, ...(prev.journalEntries || [])],
    treasuryTransactions: [
      {
        id: uniqueId('tr'),
        date: expense.date,
        type: 'out',
        source: 'expense',
        title: `مصروف: ${expense.title}`,
        amount: cleanAmount,
        reference: `DISB-${voucherNumber}`,
        actor,
        notes: expense.note,
        ...(branchId ? { branchId } : {}),
      },
      ...prev.treasuryTransactions,
    ],
    auditLogs: [
      buildAuditEntry(
        actor,
        'create',
        'المصروفات',
        `تسجيل مصروف "${expense.title}" بمبلغ ${formatCurrency(
          cleanAmount,
          prev.settings.currency
        )}`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}

export function applySalaryDisbursement(
  prev: StoreState,
  payload: {
    employeeId: string;
    salaryMonth: string;
    baseSalary: number;
    advances: number;
    deductions: number;
    bonuses: number;
    commissionAmount?: number;
    attendanceDeduction?: number;
    absenceDays?: number;
    lateMinutes?: number;
    date: string;
    note: string;
  },
  actor: string
): StoreState {
  const netAmount = clampNonNegative(
    payload.baseSalary + payload.bonuses - payload.advances - payload.deductions
  );
  const emp = prev.employees.find((e) => e.id === payload.employeeId);
  if (!emp) return prev;
  const branchId = resolveEffectiveBranch(prev)?.id;

  const voucherNumber = prev.nextDisbursementNumber;
  const expenseId = uniqueId('exp-sal');
  const title = `راتب ${emp.name} (${payload.salaryMonth})`;

  const newDisb: DisbursementRecord = {
    id: uniqueId('disb'),
    voucherNumber,
    kind: 'salary',
    date: payload.date,
    title,
    amount: netAmount,
    employeeId: emp.id,
    employeeName: emp.name,
    salaryMonth: payload.salaryMonth,
    baseSalary: clampNonNegative(payload.baseSalary),
    advances: clampNonNegative(payload.advances),
    deductions: clampNonNegative(payload.deductions),
    bonuses: clampNonNegative(payload.bonuses),
    ...(payload.commissionAmount !== undefined
      ? { commissionAmount: clampNonNegative(payload.commissionAmount) }
      : {}),
    ...(payload.attendanceDeduction !== undefined
      ? { attendanceDeduction: clampNonNegative(payload.attendanceDeduction) }
      : {}),
    ...(payload.absenceDays !== undefined
      ? { absenceDays: Math.max(0, payload.absenceDays) }
      : {}),
    ...(payload.lateMinutes !== undefined
      ? { lateMinutes: Math.max(0, payload.lateMinutes) }
      : {}),
    expenseId,
    note: payload.note,
    createdBy: actor,
    ...(branchId ? { branchId } : {}),
  };

  const newExpense: Expense = {
    id: expenseId,
    title,
    category: 'salaries',
    amount: netAmount,
    date: payload.date,
    note: `إذن صرف #${voucherNumber}`,
    ...(branchId ? { branchId } : {}),
  };

  const treasuryTx: TreasuryTransaction = {
    id: uniqueId('tr'),
    date: payload.date,
    type: 'out',
    source: 'salary',
    title: `صرف ${title}`,
    amount: netAmount,
    reference: `DISB-${voucherNumber}`,
    actor,
    notes: payload.note,
    ...(branchId ? { branchId } : {}),
  };

  const je = createDisbursementJournalEntry(newDisb, prev.nextJournalNumber || 1, actor);

  return {
    ...prev,
    disbursements: [newDisb, ...prev.disbursements],
    expenses: [newExpense, ...prev.expenses],
    treasuryTransactions: [treasuryTx, ...prev.treasuryTransactions],
    journalEntries: [je, ...(prev.journalEntries || [])],
    auditLogs: [
      buildAuditEntry(
        actor,
        'salary',
        'الصرف والرواتب',
        `صرف ${title} بصافي ${formatCurrency(netAmount, prev.settings.currency)}`
      ),
      ...prev.auditLogs,
    ],
    nextDisbursementNumber: voucherNumber + 1,
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    lastSavedAt: new Date().toISOString(),
  };
}

export function applyCreateAdjustment(
  prev: StoreState,
  payload: Omit<StockAdjustment, 'id' | 'adjustmentNumber' | 'createdBy'>,
  actor: string
): StoreState {
  const adjustmentNumber = prev.nextAdjustmentNumber;
  const adjId = uniqueId('adj');
  const created: StockAdjustment = {
    ...payload,
    totalVarianceValue: roundMoney(payload.totalVarianceValue),
    id: adjId,
    adjustmentNumber,
    createdBy: actor,
  };

  const whMap = { ...(prev.warehouseStocks[payload.warehouseId] || {}) };
  payload.items.forEach((item) => {
    whMap[item.productId] = roundQuantity(Math.max(0, item.adjustedQty));
  });
  const nextWhStocks = {
    ...prev.warehouseStocks,
    [payload.warehouseId]: whMap,
  };
  const updatedProducts = syncProductsWithWarehouses(prev.products, nextWhStocks);

  const updatedStocktakes = payload.stocktakeId
    ? prev.stocktakes.map((st) =>
        st.id === payload.stocktakeId
          ? {
              ...st,
              status: 'settled' as const,
              settledAt: payload.date,
              adjustmentId: adjId,
            }
          : st
      )
    : prev.stocktakes;

  const je = createStockAdjustmentJournalEntry(created, prev.nextJournalNumber || 1, actor);

  return {
    ...prev,
    products: updatedProducts,
    warehouseStocks: nextWhStocks,
    stocktakes: updatedStocktakes,
    stockAdjustments: [created, ...prev.stockAdjustments],
    journalEntries: [je, ...(prev.journalEntries || [])],
    auditLogs: [
      buildAuditEntry(
        actor,
        'adjustment',
        'التسويات الجردية',
        `اعتماد قيد تسوية #${adjustmentNumber} في "${payload.warehouseName}": ${payload.reason}`
      ),
      ...prev.auditLogs,
    ],
    nextAdjustmentNumber: adjustmentNumber + 1,
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    lastSavedAt: new Date().toISOString(),
  };
}

export function applyCollectCheque(
  prev: StoreState,
  chequeId: string,
  actor: string
): StoreState {
  const chq = prev.cheques.find((c) => c.id === chequeId);
  if (!chq || chq.status !== 'pending') return prev;
  const nowIso = new Date().toISOString();
  const cleanAmt = clampNonNegative(roundMoney(chq.amount));

  const updatedCustomers = chq.partyId
    ? prev.customers.map((c) =>
        c.id === chq.partyId
          ? {
              ...c,
              balance: clampNonNegative(c.balance - cleanAmt),
              lastActivity: nowIso,
            }
          : c
      )
    : prev.customers;

  let updatedInvoices = prev.invoices;
  if (chq.direction === 'incoming' && chq.partyId) {
    let rem = cleanAmt;
    const allocMap = new Map<string, number>();
    prev.invoices
      .filter((inv) => inv.customerId === chq.partyId && inv.remainingAmount > 0)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .forEach((inv) => {
        if (rem <= 0) return;
        const alloc = roundMoney(Math.min(inv.remainingAmount, rem));
        rem = roundMoney(rem - alloc);
        allocMap.set(inv.id, alloc);
      });

    updatedInvoices = prev.invoices.map((inv) => {
      const alloc = allocMap.get(inv.id);
      if (!alloc) return inv;
      return {
        ...inv,
        paidAmount: roundMoney(inv.paidAmount + alloc),
        remainingAmount: clampNonNegative(inv.remainingAmount - alloc),
      };
    });
  }

  const treasuryTx: TreasuryTransaction = {
    id: uniqueId('tr'),
    date: nowIso,
    type: chq.direction === 'incoming' ? 'in' : 'out',
    source: 'cheque',
    title:
      chq.direction === 'incoming'
        ? `تحصيل شيك وارد #${chq.chequeNumber} (${chq.partyName})`
        : `صرف شيك صادر #${chq.chequeNumber} (${chq.partyName})`,
    amount: cleanAmt,
    reference: `CHQ-${chq.id}`,
    actor,
    notes: `${chq.bankName}`,
  };

  const je = createChequeJournalEntry(
    treasuryTx,
    prev.nextJournalNumber || 1,
    actor,
    chq.direction
  );

  return {
    ...prev,
    cheques: prev.cheques.map((c) =>
      c.id === chequeId ? { ...c, status: 'collected', collectedAt: nowIso } : c
    ),
    customers: updatedCustomers,
    invoices: updatedInvoices,
    treasuryTransactions: [treasuryTx, ...prev.treasuryTransactions],
    journalEntries: [je, ...(prev.journalEntries || [])],
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    auditLogs: [
      buildAuditEntry(
        actor,
        'payment',
        'الشيكات والأقساط',
        `اعتماد ${chq.direction === 'incoming' ? 'تحصيل' : 'صرف'} الشيك #${chq.chequeNumber} وتحديث الخزينة`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: nowIso,
  };
}

export function applyBounceCheque(
  prev: StoreState,
  chequeId: string,
  actor: string
): StoreState {
  const chq = prev.cheques.find((c) => c.id === chequeId);
  if (!chq || chq.status === 'bounced') return prev;
  const wasCollected = chq.status === 'collected';
  const cleanAmt = clampNonNegative(roundMoney(chq.amount));

  const updatedCustomers =
    wasCollected && chq.partyId
      ? prev.customers.map((c) =>
          c.id === chq.partyId ? { ...c, balance: roundMoney(c.balance + cleanAmt) } : c
        )
      : prev.customers;

  const refKey = `CHQ-${chq.id}`;
  const removedTxIds = new Set(
    wasCollected
      ? prev.treasuryTransactions.filter((t) => t.reference === refKey).map((t) => t.id)
      : []
  );

  const treasuryTransactions = wasCollected
    ? prev.treasuryTransactions.filter((t) => t.reference !== refKey)
    : prev.treasuryTransactions;

  const journalEntries =
    removedTxIds.size > 0
      ? (prev.journalEntries || []).filter((j) => !removedTxIds.has(j.sourceId))
      : prev.journalEntries;

  return {
    ...prev,
    cheques: prev.cheques.map((c) =>
      c.id === chequeId ? { ...c, status: 'bounced' } : c
    ),
    customers: updatedCustomers,
    treasuryTransactions,
    journalEntries,
    auditLogs: [
      buildAuditEntry(
        actor,
        'payment',
        'الشيكات والأقساط',
        `تسجيل ارتداد الشيك #${chq.chequeNumber} (${chq.partyName})`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}

export function applyDeleteCheque(
  prev: StoreState,
  chequeId: string,
  actor: string
): StoreState {
  const target = prev.cheques.find((c) => c.id === chequeId);
  if (!target) return prev;
  const wasCollected = target.status === 'collected';
  const cleanAmt = clampNonNegative(roundMoney(target.amount));

  const updatedCustomers =
    wasCollected && target.partyId
      ? prev.customers.map((c) =>
          c.id === target.partyId ? { ...c, balance: roundMoney(c.balance + cleanAmt) } : c
        )
      : prev.customers;

  const refKey = `CHQ-${target.id}`;
  const removedTxIds = new Set(
    wasCollected
      ? prev.treasuryTransactions.filter((t) => t.reference === refKey).map((t) => t.id)
      : []
  );

  return {
    ...prev,
    cheques: prev.cheques.filter((c) => c.id !== chequeId),
    customers: updatedCustomers,
    treasuryTransactions: wasCollected
      ? prev.treasuryTransactions.filter((t) => t.reference !== refKey)
      : prev.treasuryTransactions,
    journalEntries:
      removedTxIds.size > 0
        ? (prev.journalEntries || []).filter((j) => !removedTxIds.has(j.sourceId))
        : prev.journalEntries,
    auditLogs: [
      buildAuditEntry(actor, 'delete', 'الشيكات والأقساط', `حذف سجل الشيك #${target.chequeNumber}`),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}

export function applyCreateInstallmentPlan(
  prev: StoreState,
  payload: Omit<InstallmentPlan, 'id' | 'planNumber' | 'createdBy'>,
  actor: string
): StoreState {
  const planNumber = prev.nextInstallmentPlanNumber;
  const dp = clampNonNegative(roundMoney(payload.downPayment || 0));
  const created: InstallmentPlan = {
    ...payload,
    downPayment: dp,
    totalAmount: clampNonNegative(roundMoney(payload.totalAmount)),
    id: uniqueId('instp'),
    planNumber,
    createdBy: actor,
  };

  const nowIso = new Date().toISOString();

  const updatedCustomers =
    dp > 0
      ? prev.customers.map((c) =>
          c.id === payload.customerId
            ? {
                ...c,
                balance: clampNonNegative(c.balance - dp),
                lastActivity: nowIso,
              }
            : c
        )
      : prev.customers;

  const updatedInvoices =
    dp > 0 && payload.invoiceId
      ? prev.invoices.map((inv) =>
          inv.id === payload.invoiceId
            ? {
                ...inv,
                paidAmount: roundMoney(inv.paidAmount + dp),
                remainingAmount: clampNonNegative(inv.remainingAmount - dp),
              }
            : inv
        )
      : prev.invoices;

  let treasuryTransactions = prev.treasuryTransactions;
  let journalEntries = prev.journalEntries || [];
  let nextJournalNumber = prev.nextJournalNumber || 1;

  if (dp > 0) {
    const dpTx: TreasuryTransaction = {
      id: uniqueId('tr'),
      date: nowIso,
      type: 'in',
      source: 'installment',
      title: `مقدم خطة أقساط #${planNumber} (${payload.customerName})`,
      amount: dp,
      reference: `INST-DP-${planNumber}`,
      actor,
    };
    treasuryTransactions = [dpTx, ...treasuryTransactions];
    const je = createInstallmentJournalEntry(dpTx, nextJournalNumber, actor);
    journalEntries = [je, ...journalEntries];
    nextJournalNumber += 1;
  }

  return {
    ...prev,
    installmentPlans: [created, ...prev.installmentPlans],
    customers: updatedCustomers,
    invoices: updatedInvoices,
    treasuryTransactions,
    journalEntries,
    nextJournalNumber,
    auditLogs: [
      buildAuditEntry(
        actor,
        'payment',
        'الشيكات والأقساط',
        `إنشاء جدول أقساط #${planNumber} للعميل "${payload.customerName}" بعدد ${payload.installmentsCount} قسط`
      ),
      ...prev.auditLogs,
    ],
    nextInstallmentPlanNumber: planNumber + 1,
    lastSavedAt: nowIso,
  };
}

export function applyPayInstallment(
  prev: StoreState,
  planId: string,
  installmentId: string,
  rawAmount: number,
  actor: string
): StoreState {
  const amount = clampNonNegative(roundMoney(rawAmount));
  if (amount <= 0) return prev;
  const plan = prev.installmentPlans.find((p) => p.id === planId);
  if (!plan) return prev;
  const nowIso = new Date().toISOString();

  const nextInstallments = plan.installments.map((inst) => {
    if (inst.id !== installmentId) return inst;
    const nextPaid = roundMoney(Math.min(inst.amount, inst.paidAmount + amount));
    return {
      ...inst,
      paidAmount: nextPaid,
      paidAt: nowIso,
      status: nextPaid >= inst.amount - 0.01 ? ('paid' as const) : inst.status,
    };
  });
  const allPaid = nextInstallments.every((i) => i.status === 'paid');

  const updatedPlans = prev.installmentPlans.map((p) =>
    p.id === planId
      ? {
          ...p,
          installments: nextInstallments,
          status: allPaid ? ('completed' as const) : ('active' as const),
        }
      : p
  );

  const updatedCustomers = prev.customers.map((c) =>
    c.id === plan.customerId
      ? {
          ...c,
          balance: clampNonNegative(c.balance - amount),
          lastActivity: nowIso,
        }
      : c
  );

  const updatedInvoices = plan.invoiceId
    ? prev.invoices.map((inv) =>
        inv.id === plan.invoiceId
          ? {
              ...inv,
              paidAmount: roundMoney(inv.paidAmount + amount),
              remainingAmount: clampNonNegative(inv.remainingAmount - amount),
            }
          : inv
      )
    : prev.invoices;

  const instObj = plan.installments.find((i) => i.id === installmentId);
  const treasuryTx: TreasuryTransaction = {
    id: uniqueId('tr'),
    date: nowIso,
    type: 'in',
    source: 'installment',
    title: `تحصيل قسط #${instObj?.installmentNo || ''} — خطة #${plan.planNumber} (${plan.customerName})`,
    amount,
    reference: `INST-${plan.planNumber}-${installmentId}`,
    actor,
  };

  const je = createInstallmentJournalEntry(treasuryTx, prev.nextJournalNumber || 1, actor);

  const updatedShifts = prev.cashierShifts.map((sh) => {
    if (sh.status !== 'open') return sh;
    const nextReceipts = roundMoney(sh.receiptsCashTotal + amount);
    return {
      ...sh,
      receiptsCashTotal: nextReceipts,
      expectedCash: roundMoney(
        sh.openingCash + sh.cashSalesTotal + nextReceipts - sh.cashReturnsTotal
      ),
    };
  });

  return {
    ...prev,
    installmentPlans: updatedPlans,
    customers: updatedCustomers,
    invoices: updatedInvoices,
    cashierShifts: updatedShifts,
    treasuryTransactions: [treasuryTx, ...prev.treasuryTransactions],
    journalEntries: [je, ...(prev.journalEntries || [])],
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    auditLogs: [
      buildAuditEntry(
        actor,
        'payment',
        'الشيكات والأقساط',
        `تحصيل قسط بقيمة ${formatCurrency(amount, prev.settings.currency)} من "${plan.customerName}"`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: nowIso,
  };
}

export function applyCloseShift(
  prev: StoreState,
  shiftId: string,
  actualCountedCash: number,
  adjustTreasury: boolean,
  note: string,
  actor: string
): StoreState {
  const target = prev.cashierShifts.find((s) => s.id === shiftId);
  if (!target || target.status !== 'open') return prev;
  const nowIso = new Date().toISOString();
  const fromTime = new Date(target.openedAt).getTime();

  const shiftInvoices = prev.invoices.filter(
    (i) => new Date(i.createdAt).getTime() >= fromTime
  );
  const cashSalesTotal = roundMoney(
    shiftInvoices
      .filter((i) => i.paymentMethod === 'cash')
      .reduce((s, i) => s + i.total, 0) +
      shiftInvoices
        .filter((i) => i.paymentMethod === 'credit')
        .reduce((s, i) => s + i.paidAmount, 0)
  );
  const creditSalesTotal = roundMoney(
    shiftInvoices.reduce((s, i) => s + i.remainingAmount, 0)
  );
  const cashReturnsTotal = roundMoney(
    prev.salesReturns
      .filter(
        (r) => r.settlementMethod === 'cash_refund' && new Date(r.date).getTime() >= fromTime
      )
      .reduce((s, r) => s + r.total, 0)
  );
  const receiptsCashTotal = roundMoney(
    prev.receiptVouchers
      .filter((rv) => rv.method === 'cash' && new Date(rv.date).getTime() >= fromTime)
      .reduce((s, rv) => s + rv.amount, 0)
  );

  const expectedCash = roundMoney(
    target.openingCash + cashSalesTotal + receiptsCashTotal - cashReturnsTotal
  );
  const cleanCounted = clampNonNegative(roundMoney(actualCountedCash));
  const difference = roundMoney(cleanCounted - expectedCash);

  let treasuryTransactions = prev.treasuryTransactions;
  let journalEntries = prev.journalEntries || [];
  let nextJournalNumber = prev.nextJournalNumber || 1;

  if (adjustTreasury && Math.abs(difference) >= 0.01) {
    const adjTx: TreasuryTransaction = {
      id: uniqueId('tr'),
      date: nowIso,
      type: difference > 0 ? 'in' : 'out',
      source: 'shift_adjustment',
      title: `تسوية فرق جرد وردية #${target.shiftNumber} (${difference > 0 ? 'زيادة' : 'عجز'})`,
      amount: roundMoney(Math.abs(difference)),
      reference: `SHIFT-${target.shiftNumber}`,
      actor,
      notes: note,
    };
    treasuryTransactions = [adjTx, ...treasuryTransactions];
    const je = createShiftAdjustmentJournalEntry(adjTx, nextJournalNumber, actor);
    journalEntries = [je, ...journalEntries];
    nextJournalNumber += 1;
  }

  return {
    ...prev,
    cashierShifts: prev.cashierShifts.map((s) =>
      s.id === shiftId
        ? {
            ...s,
            closedAt: nowIso,
            cashSalesTotal,
            creditSalesTotal,
            cashReturnsTotal,
            receiptsCashTotal,
            expectedCash,
            actualCountedCash: cleanCounted,
            difference,
            status: 'closed',
            note: note || s.note,
          }
        : s
    ),
    treasuryTransactions,
    journalEntries,
    nextJournalNumber,
    auditLogs: [
      buildAuditEntry(
        actor,
        'shift',
        'وردية الكاشير',
        `إغلاق وردية #${target.shiftNumber} — الفعلي: ${formatCurrency(
          cleanCounted,
          prev.settings.currency
        )} (الفرق: ${formatCurrency(difference, prev.settings.currency)})`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: nowIso,
  };
}

export function applyAddPartner(
  prev: StoreState,
  payload: {
    name: string;
    phone: string;
    entryDate: string;
    paidAmount: number;
    depositToTreasury: boolean;
    notes: string;
  },
  actor: string
): StoreState {
  const valBefore = computeCompanyValuation(prev);
  if (valBefore.sharePrice <= 0) return prev;

  const cleanPaid = clampNonNegative(roundMoney(payload.paidAmount));
  if (cleanPaid <= 0) return prev;

  const branchId = resolveEffectiveBranch(prev)?.id;
  const issuedShares = Number((cleanPaid / valBefore.sharePrice).toFixed(4));
  const partnerId = uniqueId('part');
  const newPartner: Partner = {
    id: partnerId,
    name: payload.name,
    phone: payload.phone,
    entryDate: payload.entryDate,
    paidAmount: cleanPaid,
    entrySharePrice: roundMoney(valBefore.sharePrice),
    entryValuationMethod: valBefore.valuationMethod,
    entryValuationMidpointPercent: valBefore.valuationMidpointPercent,
    entryGoodwillAmount: valBefore.goodwillAmount,
    entryCompanyValue: roundMoney(valBefore.companyEquity),
    entryInventoryValue: roundMoney(valBefore.inventoryValuation),
    shares: issuedShares,
    distributedProfits: 0,
    status: 'active',
    notes: payload.notes,
  };

  const nextTreasury = payload.depositToTreasury
    ? [
        {
          id: uniqueId('tr'),
          date: payload.entryDate,
          type: 'in' as const,
          source: 'partner_capital' as const,
          branchId,
          title: `إيداع مساهمة الشريك ${payload.name} (${formatNumber(
            Number(issuedShares.toFixed(2))
          )} سهم)`,
          amount: cleanPaid,
          reference: partnerId,
          actor,
          notes: payload.notes,
        },
        ...prev.treasuryTransactions,
      ]
    : prev.treasuryTransactions;

  const nextStateBase: StoreState = {
    ...prev,
    partners: [newPartner, ...prev.partners],
    treasuryTransactions: nextTreasury,
  };
  const valAfter = computeCompanyValuation(nextStateBase);

  const snapshot: SharePricePoint = {
    id: uniqueId('sph'),
    date: payload.entryDate,
    sharePrice: roundMoney(valAfter.sharePrice),
    companyValue: roundMoney(valAfter.companyEquity),
    totalShares: roundMoney(valAfter.totalShares),
    event: `دخول الشريك ${payload.name} بمبلغ ${formatCurrency(
      cleanPaid,
      prev.settings.currency
    )} (${formatNumber(Number(issuedShares.toFixed(2)))} سهم)`,
  };

  const je = createPartnerEntryJournalEntry(newPartner, prev.nextJournalNumber || 1, actor);

  return {
    ...nextStateBase,
    sharePriceHistory: [...prev.sharePriceHistory, snapshot],
    journalEntries: [je, ...(prev.journalEntries || [])],
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    auditLogs: [
      buildAuditEntry(
        actor,
        'partner',
        'الشركاء وسعر السهم',
        `دخول الشريك "${payload.name}" بمبلغ ${formatCurrency(
          cleanPaid,
          prev.settings.currency
        )} بسعر سهم ${formatCurrency(valBefore.sharePrice, prev.settings.currency)} (${formatNumber(
          Number(issuedShares.toFixed(2))
        )} سهم)`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}

export function applyExitPartner(
  prev: StoreState,
  payload: {
    partnerId: string;
    exitDate: string;
    settlementMethod: 'treasury' | 'liability';
    note: string;
  },
  actor: string
): StoreState {
  const target = prev.partners.find(
    (p) => p.id === payload.partnerId && p.status === 'active'
  );
  if (!target) return prev;
  const branchId = resolveEffectiveBranch(prev)?.id;
  const valBefore = computeCompanyValuation(prev);
  const exitSharePrice = roundMoney(valBefore.sharePrice);
  const exitPayout = roundMoney(target.shares * valBefore.sharePrice);

  const updatedPartners = prev.partners.map((p) =>
    p.id === target.id
      ? {
          ...p,
          status: 'exited' as const,
          exitDate: payload.exitDate,
          exitSharePrice,
          exitPayout,
          settlementMethod: payload.settlementMethod,
          notes: payload.note || p.notes,
        }
      : p
  );

  const nextTreasury =
    payload.settlementMethod === 'treasury'
      ? [
          {
            id: uniqueId('tr'),
            date: payload.exitDate,
            type: 'out' as const,
            source: 'partner_payout' as const,
            branchId,
            title: `تسوية خروج الشريك ${target.name} (${formatNumber(
              Number(target.shares.toFixed(2))
            )} سهم)`,
            amount: exitPayout,
            reference: target.id,
            actor,
            notes: payload.note,
          },
          ...prev.treasuryTransactions,
        ]
      : prev.treasuryTransactions;

  const nextOtherLiabilities =
    payload.settlementMethod === 'liability'
      ? roundMoney(prev.otherLiabilities + exitPayout)
      : prev.otherLiabilities;

  const nextStateBase: StoreState = {
    ...prev,
    partners: updatedPartners,
    treasuryTransactions: nextTreasury,
    otherLiabilities: nextOtherLiabilities,
  };
  const valAfter = computeCompanyValuation(nextStateBase);

  const snapshot: SharePricePoint = {
    id: uniqueId('sph'),
    date: payload.exitDate,
    sharePrice: roundMoney(valAfter.sharePrice),
    companyValue: roundMoney(valAfter.companyEquity),
    totalShares: roundMoney(valAfter.totalShares),
    event: `تخارج الشريك ${target.name} وتسوية ${formatCurrency(
      exitPayout,
      prev.settings.currency
    )}`,
  };

  const exitedPartner = updatedPartners.find((p) => p.id === target.id) || target;
  const je = createPartnerExitJournalEntry(
    exitedPartner,
    exitPayout,
    payload.settlementMethod,
    prev.nextJournalNumber || 1,
    actor
  );

  return {
    ...nextStateBase,
    sharePriceHistory: [...prev.sharePriceHistory, snapshot],
    journalEntries: [je, ...(prev.journalEntries || [])],
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    auditLogs: [
      buildAuditEntry(
        actor,
        'partner',
        'الشركاء وسعر السهم',
        `خروج الشريك "${target.name}" وتسوية حصته بمبلغ ${formatCurrency(
          exitPayout,
          prev.settings.currency
        )} بسعر سهم ${formatCurrency(exitSharePrice, prev.settings.currency)}`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}

export function applyDistributeProfits(
  prev: StoreState,
  payload: {
    totalAmount: number;
    date: string;
    deductFromTreasury: boolean;
    note: string;
  },
  actor: string
): StoreState {
  const cleanTotal = clampNonNegative(roundMoney(payload.totalAmount));
  if (cleanTotal <= 0) return prev;
  const branchId = resolveEffectiveBranch(prev)?.id;
  const activePartners = prev.partners.filter((p) => p.status === 'active');
  const totalPartnerShares = activePartners.reduce(
    (s, p) => s + Math.max(0, Number(p.shares) || 0),
    0
  );
  const safeOwnerShares = Math.max(0, Number(prev.ownerShares) || 0);
  const totalShares = safeOwnerShares + totalPartnerShares;
  if (totalShares <= 0) return prev;

  const ownerPercent = roundMoney((safeOwnerShares / totalShares) * 100);
  let ownerAmount = roundMoney((cleanTotal * safeOwnerShares) / totalShares);

  const allocations: ProfitDistributionAllocation[] = activePartners.map((p) => {
    const pShares = Math.max(0, Number(p.shares) || 0);
    const pct = roundMoney((pShares / totalShares) * 100);
    const amt = roundMoney((cleanTotal * pShares) / totalShares);
    return {
      partnerId: p.id,
      partnerName: p.name,
      shares: pShares,
      ownershipPercent: pct,
      amount: amt,
    };
  });

  // Absorb sub-piastre rounding residual so distributed amounts sum strictly to cleanTotal
  const allocatedSum = roundMoney(
    ownerAmount + allocations.reduce((s, a) => s + a.amount, 0)
  );
  const residual = roundMoney(cleanTotal - allocatedSum);
  if (Math.abs(residual) >= 0.01) {
    if (safeOwnerShares > 0) {
      ownerAmount = roundMoney(Math.max(0, ownerAmount + residual));
    } else if (allocations.length > 0) {
      allocations[0] = {
        ...allocations[0],
        amount: roundMoney(Math.max(0, allocations[0].amount + residual)),
      };
    }
  }

  const allocMap = new Map(allocations.map((a) => [a.partnerId, a.amount]));
  const updatedPartners = prev.partners.map((p) => {
    const addAmt = allocMap.get(p.id);
    if (!addAmt) return p;
    return {
      ...p,
      distributedProfits: roundMoney(p.distributedProfits + addAmt),
    };
  });

  const distId = uniqueId('dist');
  const newDist: ProfitDistribution = {
    id: distId,
    date: payload.date,
    totalAmount: cleanTotal,
    ownerAmount,
    ownerShares: safeOwnerShares,
    ownerPercent,
    allocations,
    deductFromTreasury: payload.deductFromTreasury,
    note: payload.note,
    createdBy: actor,
  };

  const nextTreasury = payload.deductFromTreasury
    ? [
        {
          id: uniqueId('tr'),
          date: payload.date,
          type: 'out' as const,
          source: 'profit_distribution' as const,
          branchId,
          title: `توزيع أرباح على المالك والشركاء (${formatCurrency(
            cleanTotal,
            prev.settings.currency
          )})`,
          amount: cleanTotal,
          reference: distId,
          actor,
          notes: payload.note,
        },
        ...prev.treasuryTransactions,
      ]
    : prev.treasuryTransactions;

  const nextStateBase: StoreState = {
    ...prev,
    ownerDistributedProfits: roundMoney(prev.ownerDistributedProfits + ownerAmount),
    partners: updatedPartners,
    profitDistributions: [newDist, ...prev.profitDistributions],
    treasuryTransactions: nextTreasury,
  };

  const valAfter = computeCompanyValuation(nextStateBase);
  const snapshot: SharePricePoint = {
    id: uniqueId('sph'),
    date: payload.date,
    sharePrice: roundMoney(valAfter.sharePrice),
    companyValue: roundMoney(valAfter.companyEquity),
    totalShares: roundMoney(valAfter.totalShares),
    event: `توزيع أرباح بقيمة ${formatCurrency(cleanTotal, prev.settings.currency)}`,
  };

  const je = createProfitDistributionJournalEntry(newDist, prev.nextJournalNumber || 1, actor);

  return {
    ...nextStateBase,
    sharePriceHistory: [...prev.sharePriceHistory, snapshot],
    journalEntries: [je, ...(prev.journalEntries || [])],
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    auditLogs: [
      buildAuditEntry(
        actor,
        'partner',
        'الشركاء وسعر السهم',
        `توزيع أرباح بقيمة ${formatCurrency(
          cleanTotal,
          prev.settings.currency
        )} (نصيب المالك: ${formatCurrency(ownerAmount, prev.settings.currency)})`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}

export function applyCreatePartnerWithdrawal(
  prev: StoreState,
  payload: Omit<PartnerWithdrawal, 'id' | 'withdrawalNumber' | 'createdBy'>,
  actor: string
): StoreState {
  const cleanAmount = clampNonNegative(roundMoney(payload.amount));
  if (cleanAmount <= 0) return prev;
  const branchId = resolveEffectiveBranch(prev)?.id;
  const withdrawalNumber = prev.nextWithdrawalNumber;

  const valBefore = computeCompanyValuation(prev);
  const effectiveSharePrice = valBefore.sharePrice > 0 ? valBefore.sharePrice : 1;
  const sharesReduced =
    payload.drawFrom === 'capital'
      ? Number((cleanAmount / effectiveSharePrice).toFixed(4))
      : 0;

  let actualSharesReduced = sharesReduced;
  let nextOwnerShares = prev.ownerShares;
  let nextOwnerDistributedProfits = prev.ownerDistributedProfits;
  let nextPartners = prev.partners;

  if (payload.personType === 'owner') {
    if (payload.drawFrom === 'profits') {
      nextOwnerDistributedProfits = roundMoney(prev.ownerDistributedProfits + cleanAmount);
    } else {
      const clampedOwner = Math.max(1, Number((prev.ownerShares - sharesReduced).toFixed(4)));
      actualSharesReduced = Number(Math.max(0, prev.ownerShares - clampedOwner).toFixed(4));
      nextOwnerShares = clampedOwner;
    }
  } else if (payload.partnerId) {
    nextPartners = prev.partners.map((p) => {
      if (p.id !== payload.partnerId) return p;
      if (payload.drawFrom === 'profits') {
        return {
          ...p,
          distributedProfits: roundMoney(p.distributedProfits + cleanAmount),
        };
      }
      const clampedShares = Math.max(0, Number((p.shares - sharesReduced).toFixed(4)));
      actualSharesReduced = Number(Math.max(0, p.shares - clampedShares).toFixed(4));
      return {
        ...p,
        shares: clampedShares,
        paidAmount: Math.max(0, roundMoney(p.paidAmount - cleanAmount)),
      };
    });
  }

  const created: PartnerWithdrawal = {
    ...payload,
    amount: cleanAmount,
    ...(payload.drawFrom === 'capital' ? { sharesReduced: actualSharesReduced } : {}),
    id: uniqueId('pw'),
    withdrawalNumber,
    createdBy: actor,
  };

  const treasuryTx: TreasuryTransaction = {
    id: uniqueId('tr'),
    date: payload.date,
    type: 'out',
    source: 'partner_withdrawal',
    branchId,
    title: `مسحوبات ${payload.personName} (${
      payload.drawFrom === 'profits' ? 'من الأرباح' : 'من رأس المال'
    })`,
    amount: cleanAmount,
    reference: `PW-${withdrawalNumber}`,
    actor,
    notes: payload.note,
  };

  const nextBase: StoreState = {
    ...prev,
    ownerShares: nextOwnerShares,
    ownerDistributedProfits: nextOwnerDistributedProfits,
    partners: nextPartners,
    treasuryTransactions: [treasuryTx, ...prev.treasuryTransactions],
  };
  const valAfter = computeCompanyValuation(nextBase);

  const nextShareHistory =
    payload.drawFrom === 'capital'
      ? [
          ...prev.sharePriceHistory,
          {
            id: uniqueId('sph'),
            date: payload.date,
            sharePrice: roundMoney(valAfter.sharePrice),
            companyValue: roundMoney(valAfter.companyEquity),
            totalShares: roundMoney(valAfter.totalShares),
            event: `مسحوبات رأسمالية (${payload.personName}) — ${formatCurrency(
              cleanAmount,
              prev.settings.currency
            )}`,
          },
        ]
      : prev.sharePriceHistory;

  const je = createPartnerWithdrawalJournalEntry(
    created,
    prev.nextJournalNumber || 1,
    actor
  );

  return {
    ...nextBase,
    partnerWithdrawals: [created, ...prev.partnerWithdrawals],
    sharePriceHistory: nextShareHistory,
    journalEntries: [je, ...(prev.journalEntries || [])],
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    auditLogs: [
      buildAuditEntry(
        actor,
        'partner',
        'مسحوبات الشركاء',
        `تسجيل سحب #${withdrawalNumber} لـ "${payload.personName}" بمبلغ ${formatCurrency(
          cleanAmount,
          prev.settings.currency
        )} (${payload.drawFrom === 'profits' ? 'أرباح' : 'رأس مال'})`
      ),
      ...prev.auditLogs,
    ],
    nextWithdrawalNumber: withdrawalNumber + 1,
    lastSavedAt: new Date().toISOString(),
  };
}

export function revertPartnerWithdrawal(
  prev: StoreState,
  id: string,
  actor: string
): StoreState {
  const target = prev.partnerWithdrawals.find((w) => w.id === id);
  if (!target) return prev;
  let nextOwnerShares = prev.ownerShares;
  let nextOwnerDistributedProfits = prev.ownerDistributedProfits;
  let nextPartners = prev.partners;

  if (target.drawFrom === 'profits') {
    if (target.personType === 'owner') {
      nextOwnerDistributedProfits = Math.max(
        0,
        roundMoney(prev.ownerDistributedProfits - target.amount)
      );
    } else if (target.partnerId) {
      nextPartners = prev.partners.map((p) =>
        p.id === target.partnerId
          ? {
              ...p,
              distributedProfits: Math.max(
                0,
                roundMoney(p.distributedProfits - target.amount)
              ),
            }
          : p
      );
    }
  } else if (target.drawFrom === 'capital') {
    const sharesToRestore = Math.max(0, Number(target.sharesReduced || 0));
    if (target.personType === 'owner') {
      nextOwnerShares = Number((prev.ownerShares + sharesToRestore).toFixed(4));
    } else if (target.partnerId) {
      nextPartners = prev.partners.map((p) =>
        p.id === target.partnerId
          ? {
              ...p,
              shares: Number((p.shares + sharesToRestore).toFixed(4)),
              paidAmount: roundMoney(p.paidAmount + target.amount),
            }
          : p
      );
    }
  }

  return {
    ...prev,
    ownerShares: nextOwnerShares,
    ownerDistributedProfits: nextOwnerDistributedProfits,
    partners: nextPartners,
    partnerWithdrawals: prev.partnerWithdrawals.filter((w) => w.id !== id),
    journalEntries: (prev.journalEntries || []).filter(
      (j) => !(j.sourceType === 'partner' && j.sourceId === id)
    ),
    treasuryTransactions: prev.treasuryTransactions.filter(
      (t) => t.reference !== `PW-${target.withdrawalNumber}`
    ),
    auditLogs: [
      buildAuditEntry(
        actor,
        'delete',
        'مسحوبات الشركاء',
        `حذف سحب #${target.withdrawalNumber} وعكس أثره`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}

export function applyRecordTaxPayment(
  prev: StoreState,
  amount: number,
  date: string,
  note: string,
  actor: string
): StoreState {
  const cleanAmt = clampNonNegative(roundMoney(amount));
  if (cleanAmt <= 0) return prev;
  const branchId = resolveEffectiveBranch(prev)?.id;
  const tx: TreasuryTransaction = {
    id: uniqueId('tr'),
    date,
    type: 'out',
    source: 'tax_payment',
    branchId,
    title: `توريد ضريبة القيمة المضافة — ${note}`,
    amount: cleanAmt,
    reference: `VAT-${Date.now()}`,
    actor,
    notes: note,
  };
  const je = createTaxPaymentJournalEntry(tx, prev.nextJournalNumber || 1, actor);
  return {
    ...prev,
    treasuryTransactions: [tx, ...prev.treasuryTransactions],
    journalEntries: [je, ...(prev.journalEntries || [])],
    nextJournalNumber: (prev.nextJournalNumber || 1) + 1,
    auditLogs: [
      buildAuditEntry(
        actor,
        'tax',
        'الضرائب',
        `توريد ضريبة ق.م من الخزينة بمبلغ ${formatCurrency(cleanAmt, prev.settings.currency)}`
      ),
      ...prev.auditLogs,
    ],
    lastSavedAt: new Date().toISOString(),
  };
}
