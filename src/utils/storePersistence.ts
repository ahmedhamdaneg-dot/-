import {
  DEFAULT_BUDGET_PLAN,
  DEFAULT_EXECUTIVE_WIDGETS,
  INITIAL_STORE_STATE,
} from '../data/seedData';
import { AppUser, Customer, Product, StoreState } from '../types/store';
import { getActiveStorageKey, LIVE_STORAGE_KEY } from './appEnvironment';
import { DEFAULT_CHART_OF_ACCOUNTS } from './accounting';
import { computeCompanyValuation as calcCompanyValuation } from './valuation';
import { buildDefaultWarehouseStocks } from './warehouseStock';

export const STORAGE_KEY = LIVE_STORAGE_KEY;

export function sanitizeUsers(users: AppUser[] = []): AppUser[] {
  return users.map((u) => {
    const rest = { ...u };
    delete rest.password;
    return rest;
  });
}

export function normalizeStoreSnapshot(
  parsed: Partial<StoreState> | null | undefined
): StoreState | null {
  if (
    !parsed ||
    !Array.isArray(parsed.products) ||
    !Array.isArray(parsed.invoices) ||
    !parsed.settings
  ) {
    return null;
  }

  const migratedProducts: Product[] = parsed.products.map((p) => ({
    ...p,
    wholesalePrice: p.wholesalePrice ?? p.sellPrice,
    location: p.location ?? '',
  }));
  const migratedCustomers: Customer[] = (parsed.customers || []).map((c) => ({
    ...c,
    openingBalance: c.openingBalance ?? c.balance ?? 0,
  }));
  const migratedWarehouses =
    parsed.warehouses && parsed.warehouses.length > 0
      ? parsed.warehouses
      : INITIAL_STORE_STATE.warehouses;
  const migratedWarehouseStocks =
    parsed.warehouseStocks && Object.keys(parsed.warehouseStocks).length > 0
      ? parsed.warehouseStocks
      : buildDefaultWarehouseStocks(migratedProducts);

  return {
    ...INITIAL_STORE_STATE,
    ...parsed,
    settings: {
      ...INITIAL_STORE_STATE.settings,
      ...parsed.settings,
      budgetPlan: parsed.settings.budgetPlan || DEFAULT_BUDGET_PLAN,
      executiveWidgets:
        parsed.settings.executiveWidgets || DEFAULT_EXECUTIVE_WIDGETS,
    },
    products: migratedProducts,
    customers: migratedCustomers,
    purchaseInvoices:
      parsed.purchaseInvoices ?? INITIAL_STORE_STATE.purchaseInvoices,
    purchaseReturns:
      parsed.purchaseReturns ?? INITIAL_STORE_STATE.purchaseReturns,
    treasuryOpeningBalance:
      parsed.treasuryOpeningBalance ??
      INITIAL_STORE_STATE.treasuryOpeningBalance,
    treasuryTransactions:
      parsed.treasuryTransactions ??
      INITIAL_STORE_STATE.treasuryTransactions,
    dailyClosings: parsed.dailyClosings ?? INITIAL_STORE_STATE.dailyClosings,
    auditLogs: parsed.auditLogs ?? INITIAL_STORE_STATE.auditLogs,
    receiptVouchers:
      parsed.receiptVouchers ?? INITIAL_STORE_STATE.receiptVouchers,
    employees: parsed.employees ?? INITIAL_STORE_STATE.employees,
    disbursements: parsed.disbursements ?? INITIAL_STORE_STATE.disbursements,
    warehouses: migratedWarehouses,
    warehouseStocks: migratedWarehouseStocks,
    stockTransfers: parsed.stockTransfers ?? INITIAL_STORE_STATE.stockTransfers,
    stocktakes: parsed.stocktakes ?? INITIAL_STORE_STATE.stocktakes,
    stockAdjustments:
      parsed.stockAdjustments ?? INITIAL_STORE_STATE.stockAdjustments,
    ownerName: parsed.ownerName ?? INITIAL_STORE_STATE.ownerName,
    ownerShares: parsed.ownerShares ?? INITIAL_STORE_STATE.ownerShares,
    ownerDistributedProfits:
      parsed.ownerDistributedProfits ??
      INITIAL_STORE_STATE.ownerDistributedProfits,
    otherLiabilities:
      parsed.otherLiabilities ?? INITIAL_STORE_STATE.otherLiabilities,
    partners: parsed.partners ?? INITIAL_STORE_STATE.partners,
    profitDistributions:
      parsed.profitDistributions ?? INITIAL_STORE_STATE.profitDistributions,
    sharePriceHistory:
      parsed.sharePriceHistory ?? INITIAL_STORE_STATE.sharePriceHistory,
    invoiceTemplates:
      parsed.invoiceTemplates && parsed.invoiceTemplates.length > 0
        ? parsed.invoiceTemplates
        : INITIAL_STORE_STATE.invoiceTemplates,
    activeInvoiceTemplateId:
      parsed.activeInvoiceTemplateId ??
      INITIAL_STORE_STATE.activeInvoiceTemplateId,
    users: sanitizeUsers(
      parsed.users && parsed.users.length > 0
        ? parsed.users
        : INITIAL_STORE_STATE.users
    ),
    rolePermissions: (() => {
      const def = INITIAL_STORE_STATE.rolePermissions;
      const saved = parsed.rolePermissions;
      if (!saved) return def;
      return {
        admin: { ...def.admin, ...(saved.admin || {}) },
        accountant: { ...def.accountant, ...(saved.accountant || {}) },
        cashier: { ...def.cashier, ...(saved.cashier || {}) },
        warehouse: { ...def.warehouse, ...(saved.warehouse || {}) },
      };
    })(),
    salesReturns: parsed.salesReturns ?? INITIAL_STORE_STATE.salesReturns,
    quotations: parsed.quotations ?? INITIAL_STORE_STATE.quotations,
    cheques: parsed.cheques ?? INITIAL_STORE_STATE.cheques,
    installmentPlans:
      parsed.installmentPlans ?? INITIAL_STORE_STATE.installmentPlans,
    purchaseOrders:
      parsed.purchaseOrders ?? INITIAL_STORE_STATE.purchaseOrders,
    cashierShifts:
      parsed.cashierShifts ?? INITIAL_STORE_STATE.cashierShifts,
    partnerWithdrawals:
      parsed.partnerWithdrawals ?? INITIAL_STORE_STATE.partnerWithdrawals,
    customerProjects:
      parsed.customerProjects ?? INITIAL_STORE_STATE.customerProjects,
    deliveries: parsed.deliveries ?? INITIAL_STORE_STATE.deliveries,
    priceChangeLogs:
      parsed.priceChangeLogs ?? INITIAL_STORE_STATE.priceChangeLogs,
    customerSpecialPrices:
      parsed.customerSpecialPrices ?? INITIAL_STORE_STATE.customerSpecialPrices,
    employeeAttendance:
      parsed.employeeAttendance ?? INITIAL_STORE_STATE.employeeAttendance,
    warranties: parsed.warranties ?? INITIAL_STORE_STATE.warranties,
    warrantyClaims:
      parsed.warrantyClaims ?? INITIAL_STORE_STATE.warrantyClaims,
    onlineOrders:
      parsed.onlineOrders ?? INITIAL_STORE_STATE.onlineOrders ?? [],
    chartOfAccounts:
      parsed.chartOfAccounts && parsed.chartOfAccounts.length > 0
        ? parsed.chartOfAccounts
        : INITIAL_STORE_STATE.chartOfAccounts ?? DEFAULT_CHART_OF_ACCOUNTS,
    journalEntries: parsed.journalEntries ?? INITIAL_STORE_STATE.journalEntries,
    nextPurchaseNumber:
      parsed.nextPurchaseNumber ?? INITIAL_STORE_STATE.nextPurchaseNumber,
    nextReturnNumber:
      parsed.nextReturnNumber ?? INITIAL_STORE_STATE.nextReturnNumber,
    nextSalesReturnNumber:
      parsed.nextSalesReturnNumber ??
      INITIAL_STORE_STATE.nextSalesReturnNumber,
    nextQuotationNumber:
      parsed.nextQuotationNumber ?? INITIAL_STORE_STATE.nextQuotationNumber,
    nextPurchaseOrderNumber:
      parsed.nextPurchaseOrderNumber ??
      INITIAL_STORE_STATE.nextPurchaseOrderNumber,
    nextShiftNumber:
      parsed.nextShiftNumber ?? INITIAL_STORE_STATE.nextShiftNumber,
    nextInstallmentPlanNumber:
      parsed.nextInstallmentPlanNumber ??
      INITIAL_STORE_STATE.nextInstallmentPlanNumber,
    nextWithdrawalNumber:
      parsed.nextWithdrawalNumber ??
      INITIAL_STORE_STATE.nextWithdrawalNumber,
    nextReceiptNumber:
      parsed.nextReceiptNumber ?? INITIAL_STORE_STATE.nextReceiptNumber,
    nextDisbursementNumber:
      parsed.nextDisbursementNumber ??
      INITIAL_STORE_STATE.nextDisbursementNumber,
    nextTransferNumber:
      parsed.nextTransferNumber ?? INITIAL_STORE_STATE.nextTransferNumber,
    nextStocktakeNumber:
      parsed.nextStocktakeNumber ?? INITIAL_STORE_STATE.nextStocktakeNumber,
    nextAdjustmentNumber:
      parsed.nextAdjustmentNumber ??
      INITIAL_STORE_STATE.nextAdjustmentNumber,
    nextJournalNumber:
      parsed.nextJournalNumber ?? INITIAL_STORE_STATE.nextJournalNumber,
    nextDeliveryNumber:
      parsed.nextDeliveryNumber ?? INITIAL_STORE_STATE.nextDeliveryNumber ?? 1,
    nextWarrantyClaimNumber:
      parsed.nextWarrantyClaimNumber ??
      INITIAL_STORE_STATE.nextWarrantyClaimNumber ??
      1,
    nextOnlineOrderNumber:
      parsed.nextOnlineOrderNumber ??
      INITIAL_STORE_STATE.nextOnlineOrderNumber ??
      1,
  };
}

export function readLocalBackupState(): StoreState | null {
  try {
    const raw = localStorage.getItem(getActiveStorageKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    return normalizeStoreSnapshot(parsed);
  } catch {
    // ignore invalid local backup
  }
  return null;
}

export function buildEmptyStoreState(): StoreState {
  return {
    ...INITIAL_STORE_STATE,
    users: sanitizeUsers(INITIAL_STORE_STATE.users),
    products: [],
    invoices: [],
    heldInvoices: [],
    salesReturns: [],
    quotations: [],
    cheques: [],
    installmentPlans: [],
    purchaseOrders: [],
    cashierShifts: [],
    partnerWithdrawals: [],
    customers: [],
    payments: [],
    receiptVouchers: [],
    employees: [],
    disbursements: [],
    warehouseStocks: { 'wh-main': {} },
    stockTransfers: [],
    stocktakes: [],
    stockAdjustments: [],
    expenses: [],
    purchaseInvoices: [],
    purchaseReturns: [],
    customerProjects: [],
    deliveries: [],
    priceChangeLogs: [],
    customerSpecialPrices: [],
    employeeAttendance: [],
    warranties: [],
    warrantyClaims: [],
    onlineOrders: [],
    chartOfAccounts: DEFAULT_CHART_OF_ACCOUNTS,
    treasuryOpeningBalance: 0,
    treasuryTransactions: [],
    dailyClosings: [],
    auditLogs: [],
    partners: [],
    profitDistributions: [],
    sharePriceHistory: [],
    ownerDistributedProfits: 0,
    otherLiabilities: 0,
    nextInvoiceNumber: 1,
    nextPurchaseNumber: 1,
    nextReturnNumber: 1,
    nextSalesReturnNumber: 1,
    nextQuotationNumber: 1,
    nextPurchaseOrderNumber: 1,
    nextShiftNumber: 1,
    nextInstallmentPlanNumber: 1,
    nextWithdrawalNumber: 1,
    nextReceiptNumber: 1,
    nextDisbursementNumber: 1,
    nextTransferNumber: 1,
    nextStocktakeNumber: 1,
    nextAdjustmentNumber: 1,
    nextDeliveryNumber: 1,
    nextWarrantyClaimNumber: 1,
    nextOnlineOrderNumber: 1,
    lastSavedAt: new Date().toISOString(),
  };
}

export function buildCleanLiveStoreState(
  currentState: StoreState,
  actorName = 'النظام'
): StoreState {
  const nowIso = new Date().toISOString();
  const cleanWarehouseStocks: Record<string, Record<string, number>> = {};
  (currentState.warehouses || []).forEach((w) => {
    cleanWarehouseStocks[w.id] = {};
  });
  if (Object.keys(cleanWarehouseStocks).length === 0) {
    cleanWarehouseStocks['wh-main'] = {};
  }

  const cleanBranches = (currentState.branches || []).map((b) => ({
    ...b,
    treasuryOpeningBalance: 0,
  }));

  return {
    ...currentState,
    products: [],
    invoices: [],
    heldInvoices: [],
    salesReturns: [],
    quotations: [],
    cheques: [],
    installmentPlans: [],
    purchaseOrders: [],
    cashierShifts: [],
    partnerWithdrawals: [],
    customers: [],
    payments: [],
    receiptVouchers: [],
    employees: [],
    disbursements: [],
    warehouses: currentState.warehouses?.length
      ? currentState.warehouses
      : INITIAL_STORE_STATE.warehouses,
    warehouseStocks: cleanWarehouseStocks,
    stockTransfers: [],
    stocktakes: [],
    stockAdjustments: [],
    expenses: [],
    purchaseInvoices: [],
    purchaseReturns: [],
    branches: cleanBranches.length ? cleanBranches : INITIAL_STORE_STATE.branches.map((b) => ({ ...b, treasuryOpeningBalance: 0 })),
    customerProjects: [],
    deliveries: [],
    priceChangeLogs: [],
    customerSpecialPrices: [],
    employeeAttendance: [],
    warranties: [],
    warrantyClaims: [],
    onlineOrders: [],
    chartOfAccounts:
      currentState.chartOfAccounts && currentState.chartOfAccounts.length > 0
        ? currentState.chartOfAccounts
        : DEFAULT_CHART_OF_ACCOUNTS,
    treasuryOpeningBalance: 0,
    treasuryTransactions: [],
    dailyClosings: [],
    journalEntries: [],
    partners: [],
    profitDistributions: [],
    sharePriceHistory: [],
    ownerDistributedProfits: 0,
    otherLiabilities: 0,
    users: sanitizeUsers(currentState.users),
    settings: {
      ...currentState.settings,
      operationMode: 'live',
      openingBalancesLocked: false,
      openingBalancesLockedAt: undefined,
      openingBalancesLockedBy: undefined,
      cashOpeningBalance: 0,
      bankOpeningBalance: 0,
    },
    auditLogs: [
      {
        id: `log-wipe-${Date.now()}`,
        timestamp: nowIso,
        actor: actorName,
        action: 'delete',
        entity: 'تهيئة التشغيل الحقيقي',
        details:
          'تم مسح جميع البيانات التجريبية والانتقال إلى وضع التشغيل الحقيقي مع حفظ نسخة احتياطية وتفريغ الفواتير والحركات والأصناف والاحتفاظ بالإعدادات والمستخدمين وتصميم الفاتورة',
      },
    ],
    nextInvoiceNumber: 1,
    nextPurchaseNumber: 1,
    nextReturnNumber: 1,
    nextSalesReturnNumber: 1,
    nextQuotationNumber: 1,
    nextPurchaseOrderNumber: 1,
    nextShiftNumber: 1,
    nextInstallmentPlanNumber: 1,
    nextWithdrawalNumber: 1,
    nextReceiptNumber: 1,
    nextDisbursementNumber: 1,
    nextTransferNumber: 1,
    nextStocktakeNumber: 1,
    nextAdjustmentNumber: 1,
    nextJournalNumber: 1,
    nextDeliveryNumber: 1,
    nextWarrantyClaimNumber: 1,
    nextOnlineOrderNumber: 1,
    lastSavedAt: nowIso,
  };
}

export function computeCompanyValuation(state: StoreState): {
  companyEquity: number;
  totalShares: number;
  sharePrice: number;
  inventoryValuation: number;
  goodwillAmount: number;
  valuationMethod: 'cost' | 'sell' | 'midpoint';
  valuationMidpointPercent: number;
} {
  const val = calcCompanyValuation({
    products: state.products,
    customers: state.customers,
    invoices: state.invoices,
    salesReturns: state.salesReturns,
    purchaseInvoices: state.purchaseInvoices,
    purchaseReturns: state.purchaseReturns,
    treasuryOpeningBalance: state.treasuryOpeningBalance,
    treasuryTransactions: state.treasuryTransactions,
    ownerShares: state.ownerShares,
    partners: state.partners,
    otherLiabilities: state.otherLiabilities,
    valuationMethod: state.settings.inventoryValuationMethod,
    valuationMidpointPercent: state.settings.valuationMidpointPercent,
    goodwillAmount: state.settings.goodwillAmount,
  });
  return {
    companyEquity: val.companyEquity,
    totalShares: val.totalShares,
    sharePrice: val.sharePrice,
    inventoryValuation: val.inventoryValuation,
    goodwillAmount: val.goodwillAmount,
    valuationMethod: val.valuationMethod,
    valuationMidpointPercent: val.valuationMidpointPercent,
  };
}
