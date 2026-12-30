import { CATEGORY_MAP } from '../data/seedData';
import {
  CategoryId,
  Customer,
  CustomerProject,
  CustomerSpecialPrice,
  DisbursementRecord,
  Employee,
  EmployeeAttendanceRecord,
  Expense,
  Invoice,
  PaymentRecord,
  Product,
  PurchaseInvoice,
  PurchaseItem,
  PurchaseReturn,
  ReceiptVoucher,
  SalesReturn,
  StockAdjustment,
  StockTransfer,
  StoreState,
  WarrantyRecord,
} from '../types/store';
import { computeCartLineCost, roundMoney, roundQuantity } from './rounding';
import { computeCompanyValuation, computeVatSummary } from './valuation';

// ============================================================================
// 1. Customer Projects / Job Sites Ledger & Summary
// ============================================================================

export interface ProjectSummary {
  projectId: string;
  invoiceCount: number;
  totalWithdrawn: number; // إجمالي المسحوب (صافي بعد المرتجع إن وجد)
  grossWithdrawn: number;
  returnsTotal: number;
  totalPaid: number;
  remainingBalance: number;
}

export interface ProjectStatementLine {
  id: string;
  date: string;
  type: 'invoice' | 'return' | 'payment';
  reference: string;
  description: string;
  debit: number; // مسحوبات / فواتير
  credit: number; // مدفوعات / مرتجعات
  runningBalance: number;
}

export function computeProjectSummary(
  project: CustomerProject,
  invoices: Invoice[],
  receiptVouchers: ReceiptVoucher[],
  payments: PaymentRecord[],
  salesReturns: SalesReturn[] = []
): ProjectSummary {
  const projectInvoices = invoices.filter((inv) => inv.projectId === project.id);
  const projectInvoiceIds = new Set(projectInvoices.map((i) => i.id));

  // Total allocated to each invoice via receipt vouchers so we don't double-count inv.paidAmount
  const allocatedByInvoice = new Map<string, number>();
  receiptVouchers.forEach((rv) => {
    rv.allocations.forEach((alloc) => {
      allocatedByInvoice.set(
        alloc.invoiceId,
        roundMoney((allocatedByInvoice.get(alloc.invoiceId) || 0) + alloc.allocatedAmount)
      );
    });
  });

  const grossWithdrawn = roundMoney(
    projectInvoices.reduce((s, inv) => s + inv.total, 0)
  );

  // Returns linked to project invoices (settled by reducing balance)
  const linkedReturns = salesReturns.filter(
    (ret) =>
      ret.settlementMethod === 'reduce_balance' &&
      ret.invoiceId &&
      projectInvoiceIds.has(ret.invoiceId)
  );
  const returnsTotal = roundMoney(linkedReturns.reduce((s, r) => s + r.total, 0));
  const totalWithdrawn = roundMoney(Math.max(0, grossWithdrawn - returnsTotal));

  // Initial checkout cash payments on project invoices
  const initialPaidAtCheckout = roundMoney(
    projectInvoices.reduce((s, inv) => {
      const viaVouchers = allocatedByInvoice.get(inv.id) || 0;
      return s + Math.max(0, roundMoney(inv.paidAmount - viaVouchers));
    }, 0)
  );

  // Receipt vouchers linked directly to the project OR paying off a project invoice
  let vouchersPaid = 0;
  const countedVoucherRefs = new Set<string>();
  receiptVouchers.forEach((rv) => {
    const directlyLinked = rv.projectId === project.id;
    const allocatedToProj = rv.allocations.reduce(
      (sum, a) => (projectInvoiceIds.has(a.invoiceId) ? sum + a.allocatedAmount : sum),
      0
    );
    if (directlyLinked) {
      vouchersPaid = roundMoney(vouchersPaid + rv.amount);
      countedVoucherRefs.add(`سند قبض #${rv.receiptNumber}`);
    } else if (allocatedToProj > 0) {
      vouchersPaid = roundMoney(vouchersPaid + allocatedToProj);
      countedVoucherRefs.add(`سند قبض #${rv.receiptNumber}`);
    }
  });

  // Standalone manual PaymentRecords linked to project (excluding mirrors of already-counted ReceiptVouchers)
  const directPaymentsPaid = roundMoney(
    payments
      .filter((p) => {
        if (p.projectId !== project.id) return false;
        const prefix = p.note.split('·')[0]?.trim();
        if (prefix && countedVoucherRefs.has(prefix)) return false;
        return true;
      })
      .reduce((s, p) => s + p.amount, 0)
  );

  const totalPaid = roundMoney(
    initialPaidAtCheckout + vouchersPaid + directPaymentsPaid
  );
  const remainingBalance = roundMoney(Math.max(0, totalWithdrawn - totalPaid));

  return {
    projectId: project.id,
    invoiceCount: projectInvoices.length,
    totalWithdrawn,
    grossWithdrawn,
    returnsTotal,
    totalPaid,
    remainingBalance,
  };
}

export function buildProjectStatement(
  project: CustomerProject,
  invoices: Invoice[],
  receiptVouchers: ReceiptVoucher[],
  payments: PaymentRecord[],
  salesReturns: SalesReturn[] = []
): ProjectStatementLine[] {
  const projectInvoices = invoices.filter((inv) => inv.projectId === project.id);
  const projectInvoiceIds = new Set(projectInvoices.map((i) => i.id));

  const allocatedByInvoice = new Map<string, number>();
  receiptVouchers.forEach((rv) => {
    rv.allocations.forEach((alloc) => {
      allocatedByInvoice.set(
        alloc.invoiceId,
        roundMoney((allocatedByInvoice.get(alloc.invoiceId) || 0) + alloc.allocatedAmount)
      );
    });
  });

  const raw: Omit<ProjectStatementLine, 'runningBalance'>[] = [];

  projectInvoices.forEach((inv) => {
    raw.push({
      id: `inv-${inv.id}`,
      date: inv.createdAt,
      type: 'invoice',
      reference: `#${inv.invoiceNumber}`,
      description: `فاتورة مبيعات (${inv.items.length} صنف — ${inv.paymentMethod === 'cash' ? 'نقدي' : 'آجل'})`,
      debit: roundMoney(inv.total),
      credit: 0,
    });
    const viaVouchers = allocatedByInvoice.get(inv.id) || 0;
    const paidNow = Math.max(0, roundMoney(inv.paidAmount - viaVouchers));
    if (paidNow > 0) {
      raw.push({
        id: `inv-paid-${inv.id}`,
        date: inv.createdAt,
        type: 'payment',
        reference: `#${inv.invoiceNumber}`,
        description: `تحصيل عند إصدار الفاتورة #${inv.invoiceNumber}`,
        debit: 0,
        credit: paidNow,
      });
    }
  });

  salesReturns
    .filter(
      (r) =>
        r.settlementMethod === 'reduce_balance' &&
        r.invoiceId &&
        projectInvoiceIds.has(r.invoiceId)
    )
    .forEach((ret) => {
      raw.push({
        id: `sr-${ret.id}`,
        date: ret.date,
        type: 'return',
        reference: `SR-#${ret.returnNumber}`,
        description: `مرتجع مبيعات — ${ret.reason || 'خصم من الرصيد'}`,
        debit: 0,
        credit: roundMoney(ret.total),
      });
    });

  const countedVoucherRefs = new Set<string>();
  receiptVouchers.forEach((rv) => {
    const directlyLinked = rv.projectId === project.id;
    const allocatedToProj = rv.allocations.reduce(
      (sum, a) => (projectInvoiceIds.has(a.invoiceId) ? sum + a.allocatedAmount : sum),
      0
    );
    const amt = directlyLinked ? rv.amount : allocatedToProj;
    if (amt > 0) {
      countedVoucherRefs.add(`سند قبض #${rv.receiptNumber}`);
      raw.push({
        id: `rv-${rv.id}`,
        date: rv.date,
        type: 'payment',
        reference: `RV-${rv.receiptNumber}`,
        description: `سند قبض #${rv.receiptNumber}${rv.note ? ` · ${rv.note}` : ''}`,
        debit: 0,
        credit: roundMoney(amt),
      });
    }
  });

  payments.forEach((p) => {
    if (p.projectId !== project.id) return;
    const prefix = p.note.split('·')[0]?.trim();
    if (prefix && countedVoucherRefs.has(prefix)) return;
    raw.push({
      id: `pay-${p.id}`,
      date: p.date,
      type: 'payment',
      reference: p.id.slice(0, 8),
      description: p.note || 'دفعة حساب مشروع',
      debit: 0,
      credit: roundMoney(p.amount),
    });
  });

  raw.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  let running = 0;
  return raw.map((line) => {
    running = roundMoney(running + line.debit - line.credit);
    return { ...line, runningBalance: running };
  });
}

// ============================================================================
// 2. Price Lists, Bulk Price Updates & Supplier Margin Alerts
// ============================================================================

export type PriceMode = 'retail' | 'wholesale' | 'contractor';

export interface EffectivePriceResult {
  price: number;
  isSpecialPrice: boolean;
}

export function resolveEffectiveSellPrice(params: {
  product: Product;
  priceMode: PriceMode;
  customerId: string | null;
  specialPrices: CustomerSpecialPrice[];
  unitName?: string;
  conversionFactor?: number;
}): EffectivePriceResult {
  const { product, priceMode, customerId, specialPrices, unitName, conversionFactor = 1 } =
    params;

  if (customerId) {
    const sp = specialPrices.find(
      (item) => item.customerId === customerId && item.productId === product.id
    );
    if (sp && sp.specialPrice > 0) {
      const scaled = roundMoney(sp.specialPrice * Math.max(1, conversionFactor));
      return { price: scaled, isSpecialPrice: true };
    }
  }

  if (unitName && unitName !== product.unit && product.units?.length) {
    const unitOpt = product.units.find((u) => u.name === unitName);
    if (unitOpt) {
      if (priceMode === 'wholesale') {
        return {
          price: unitOpt.wholesalePrice ?? unitOpt.sellPrice ?? roundMoney(product.wholesalePrice * unitOpt.conversionFactor),
          isSpecialPrice: false,
        };
      }
      if (priceMode === 'contractor') {
        return {
          price:
            unitOpt.contractorPrice ??
            unitOpt.wholesalePrice ??
            unitOpt.sellPrice ??
            roundMoney((product.contractorPrice || product.wholesalePrice || product.sellPrice) * unitOpt.conversionFactor),
          isSpecialPrice: false,
        };
      }
      return {
        price: unitOpt.sellPrice ?? roundMoney(product.sellPrice * unitOpt.conversionFactor),
        isSpecialPrice: false,
      };
    }
  }

  if (priceMode === 'wholesale') {
    return { price: product.wholesalePrice || product.sellPrice, isSpecialPrice: false };
  }
  if (priceMode === 'contractor') {
    return {
      price: product.contractorPrice || product.wholesalePrice || product.sellPrice,
      isSpecialPrice: false,
    };
  }
  return { price: product.sellPrice, isSpecialPrice: false };
}

export interface BulkPricePreviewRow {
  productId: string;
  name: string;
  categoryLabel: string;
  purchasePrice: number;
  oldSellPrice: number;
  newSellPrice: number;
  oldWholesalePrice: number;
  newWholesalePrice: number;
  oldContractorPrice: number;
  newContractorPrice: number;
  newMarginPercent: number;
  belowCostWarning: boolean;
}

export interface BulkPriceCriteria {
  scope: 'all' | 'category' | 'supplier';
  category?: CategoryId;
  supplierId?: string;
  mode: 'percent' | 'fixed';
  value: number;
  target: 'all_sell_tiers' | 'sell_only' | 'wholesale_only' | 'contractor_only';
  roundStep?: 0 | 0.5 | 1 | 5;
}

function applyPriceDelta(
  current: number,
  mode: 'percent' | 'fixed',
  value: number,
  roundStep: number = 0
): number {
  const raw =
    mode === 'percent' ? current * (1 + value / 100) : current + value;
  const clamped = Math.max(0, raw);
  if (roundStep > 0) {
    return roundMoney(Math.round(clamped / roundStep) * roundStep);
  }
  return roundMoney(clamped);
}

export function previewBulkPriceUpdate(
  products: Product[],
  criteria: BulkPriceCriteria
): BulkPricePreviewRow[] {
  const step = criteria.roundStep || 0;
  const matching = products.filter((p) => {
    if (criteria.scope === 'category' && criteria.category) {
      return p.category === criteria.category;
    }
    if (criteria.scope === 'supplier' && criteria.supplierId) {
      return p.supplierId === criteria.supplierId;
    }
    return true;
  });

  return matching.map((p) => {
    const updateSell =
      criteria.target === 'all_sell_tiers' || criteria.target === 'sell_only';
    const updateWholesale =
      criteria.target === 'all_sell_tiers' || criteria.target === 'wholesale_only';
    const updateContractor =
      criteria.target === 'all_sell_tiers' || criteria.target === 'contractor_only';

    const newSellPrice = updateSell
      ? applyPriceDelta(p.sellPrice, criteria.mode, criteria.value, step)
      : p.sellPrice;
    const newWholesalePrice = updateWholesale
      ? applyPriceDelta(p.wholesalePrice, criteria.mode, criteria.value, step)
      : p.wholesalePrice;
    const oldContractor = p.contractorPrice || p.wholesalePrice || p.sellPrice;
    const newContractorPrice = updateContractor
      ? applyPriceDelta(oldContractor, criteria.mode, criteria.value, step)
      : oldContractor;

    const newMarginPercent =
      newSellPrice > 0
        ? roundMoney(((newSellPrice - p.purchasePrice) / newSellPrice) * 100)
        : 0;

    return {
      productId: p.id,
      name: p.name,
      categoryLabel: CATEGORY_MAP[p.category]?.shortLabel || p.category,
      purchasePrice: p.purchasePrice,
      oldSellPrice: p.sellPrice,
      newSellPrice,
      oldWholesalePrice: p.wholesalePrice,
      newWholesalePrice,
      oldContractorPrice: oldContractor,
      newContractorPrice,
      newMarginPercent,
      belowCostWarning:
        newSellPrice < p.purchasePrice ||
        newWholesalePrice < p.purchasePrice ||
        newContractorPrice < p.purchasePrice,
    };
  });
}

export interface PurchaseCostAlert {
  productId: string;
  productName: string;
  oldPurchaseCost: number;
  newPurchaseCost: number;
  costChangePercent: number;
  sellPrice: number;
  oldMarginPercent: number;
  newMarginPercent: number;
  marginDropPoints: number;
  isLossRisk: boolean;
}

export function detectPurchaseCostAlerts(
  products: Product[],
  purchaseItems: Pick<PurchaseItem, 'productId' | 'unitCost' | 'conversionFactor'>[]
): PurchaseCostAlert[] {
  const alerts: PurchaseCostAlert[] = [];
  purchaseItems.forEach((item) => {
    const product = products.find((p) => p.id === item.productId);
    if (!product) return;
    const factor = Math.max(1, item.conversionFactor || 1);
    const unitBaseCost = roundMoney(item.unitCost / factor);
    const oldCost = product.purchasePrice;
    if (oldCost <= 0 || Math.abs(unitBaseCost - oldCost) < 0.01) return;

    const costChangePercent = roundMoney(((unitBaseCost - oldCost) / oldCost) * 100);
    const oldMarginPercent =
      product.sellPrice > 0
        ? roundMoney(((product.sellPrice - oldCost) / product.sellPrice) * 100)
        : 0;
    const newMarginPercent =
      product.sellPrice > 0
        ? roundMoney(((product.sellPrice - unitBaseCost) / product.sellPrice) * 100)
        : 0;

    alerts.push({
      productId: product.id,
      productName: product.name,
      oldPurchaseCost: oldCost,
      newPurchaseCost: unitBaseCost,
      costChangePercent,
      sellPrice: product.sellPrice,
      oldMarginPercent,
      newMarginPercent,
      marginDropPoints: roundMoney(oldMarginPercent - newMarginPercent),
      isLossRisk: unitBaseCost >= product.sellPrice,
    });
  });
  return alerts;
}

// ============================================================================
// 3. Employees Attendance & Sales Commissions Payroll Summary
// ============================================================================

export interface EmployeeMonthlyPayrollSummary {
  employeeId: string;
  monthKey: string; // YYYY-MM
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  totalLateMinutes: number;
  dailyRate: number;
  attendanceDeduction: number;
  attributedSalesTotal: number;
  commissionRate: number;
  commissionAmount: number;
  suggestedNetSalary: number;
}

export function computeMonthlyPayrollSummary(params: {
  employee: Employee;
  monthKey: string;
  attendanceRecords: EmployeeAttendanceRecord[];
  invoices: Invoice[];
  salesReturns?: SalesReturn[];
}): EmployeeMonthlyPayrollSummary {
  const { employee, monthKey, attendanceRecords, invoices, salesReturns = [] } =
    params;

  const monthAttendance = attendanceRecords.filter(
    (r) => r.employeeId === employee.id && r.date.startsWith(monthKey)
  );

  const presentDays = monthAttendance.filter((r) => r.status === 'present').length;
  const absentDays = monthAttendance.filter((r) => r.status === 'absent').length;
  const leaveDays = monthAttendance.filter((r) => r.status === 'leave').length;
  const totalLateMinutes = monthAttendance.reduce(
    (s, r) => s + (r.lateMinutes || 0),
    0
  );

  const dailyRate = roundMoney(employee.baseSalary / 30);
  const workHours = Math.max(1, employee.dailyWorkingHours || 8);
  const minuteRate = dailyRate / (workHours * 60);

  const absenceDeduction = roundMoney(absentDays * dailyRate);
  const lateDeduction = roundMoney(totalLateMinutes * minuteRate);
  const attendanceDeduction = roundMoney(absenceDeduction + lateDeduction);

  // Match invoices attributed to this employee either by salespersonId or exact name match
  const matchedInvoices = invoices.filter((inv) => {
    if (!inv.createdAt.startsWith(monthKey)) return false;
    if (inv.salespersonId) return inv.salespersonId === employee.id;
    return (
      inv.salespersonName?.trim() === employee.name.trim() ||
      inv.cashierName.trim() === employee.name.trim()
    );
  });

  const matchedInvIds = new Set(matchedInvoices.map((i) => i.id));
  const grossSales = roundMoney(
    matchedInvoices.reduce((s, inv) => s + Math.max(0, inv.total - (inv.taxAmount || 0)), 0)
  );
  const matchedReturns = roundMoney(
    salesReturns
      .filter((r) => r.invoiceId && matchedInvIds.has(r.invoiceId) && r.date.startsWith(monthKey))
      .reduce((s, r) => s + Math.max(0, r.total - (r.taxAmount || 0)), 0)
  );

  const attributedSalesTotal = roundMoney(Math.max(0, grossSales - matchedReturns));
  const commissionRate = Math.max(0, employee.commissionRate || 0);
  const commissionAmount = roundMoney((attributedSalesTotal * commissionRate) / 100);

  const suggestedNetSalary = roundMoney(
    Math.max(0, employee.baseSalary + commissionAmount - attendanceDeduction)
  );

  return {
    employeeId: employee.id,
    monthKey,
    presentDays,
    absentDays,
    leaveDays,
    totalLateMinutes,
    dailyRate,
    attendanceDeduction,
    attributedSalesTotal,
    commissionRate,
    commissionAmount,
    suggestedNetSalary,
  };
}

// ============================================================================
// 4. Warranties Calculations
// ============================================================================

export function computeWarrantyExpiry(startDateIso: string, warrantyMonths: number): string {
  const base = new Date(startDateIso.slice(0, 10) + 'T12:00:00Z');
  if (Number.isNaN(base.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  base.setUTCMonth(base.getUTCMonth() + Math.max(0, Math.round(warrantyMonths)));
  return base.toISOString().slice(0, 10);
}

export function getWarrantyStatus(
  warranty: Pick<WarrantyRecord, 'expiryDate'>,
  todayYmd: string = new Date().toISOString().slice(0, 10)
): {
  active: boolean;
  daysRemaining: number;
  label: string;
} {
  const exp = new Date(warranty.expiryDate + 'T00:00:00Z').getTime();
  const now = new Date(todayYmd + 'T00:00:00Z').getTime();
  const daysRemaining = Math.ceil((exp - now) / 86400000);
  if (daysRemaining < 0) {
    return { active: false, daysRemaining, label: 'منتهي الضمان' };
  }
  if (daysRemaining <= 30) {
    return { active: true, daysRemaining, label: `ينتهي خلال ${daysRemaining} يوم` };
  }
  return { active: true, daysRemaining, label: 'ساري' };
}

// ============================================================================
// 5. Accountant-Ready Financial Statements (Balance Sheet, Income, Item Card, Unified Ledger)
// ============================================================================

export interface BalanceSheetReport {
  asOfDate: string;
  assets: {
    treasuryCash: number;
    customerReceivables: number;
    inventoryCost: number;
    totalAssets: number;
  };
  liabilities: {
    supplierPayables: number;
    vatLiability: number;
    otherLiabilities: number;
    totalLiabilities: number;
  };
  equity: {
    ownerAndPartnersCapital: number;
    retainedAndCurrentEarnings: number;
    totalEquity: number;
  };
  totalLiabilitiesAndEquity: number;
  balanceDiff: number;
  isBalanced: boolean;
}

export function buildBalanceSheet(state: StoreState): BalanceSheetReport {
  const val = computeCompanyValuation({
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
  });

  const activePartnersCapital = roundMoney(
    state.partners
      .filter((p) => p.status === 'active')
      .reduce((s, p) => s + p.paidAmount, 0)
  );
  // Estimate initial owner capital from share ratio or net assets minus accumulated operational profit
  const openingCapitalBase = roundMoney(
    (state.ownerShares || 1000) *
      (state.sharePriceHistory[0]?.sharePrice || val.sharePrice || 0)
  );
  const ownerAndPartnersCapital = roundMoney(
    openingCapitalBase + activePartnersCapital
  );
  const retainedAndCurrentEarnings = roundMoney(
    val.companyEquity - ownerAndPartnersCapital
  );

  const totalAssets = roundMoney(
    val.treasuryBalance + val.receivables + val.inventoryCost
  );
  const totalLiabilities = roundMoney(
    val.supplierPayables + val.vatLiability + val.otherLiabilities
  );
  const totalEquity = roundMoney(
    ownerAndPartnersCapital + retainedAndCurrentEarnings
  );
  const totalLiabilitiesAndEquity = roundMoney(totalLiabilities + totalEquity);
  const balanceDiff = roundMoney(Math.abs(totalAssets - totalLiabilitiesAndEquity));

  return {
    asOfDate: new Date().toISOString().slice(0, 10),
    assets: {
      treasuryCash: val.treasuryBalance,
      customerReceivables: val.receivables,
      inventoryCost: val.inventoryCost,
      totalAssets,
    },
    liabilities: {
      supplierPayables: val.supplierPayables,
      vatLiability: val.vatLiability,
      otherLiabilities: val.otherLiabilities,
      totalLiabilities,
    },
    equity: {
      ownerAndPartnersCapital,
      retainedAndCurrentEarnings,
      totalEquity,
    },
    totalLiabilitiesAndEquity,
    balanceDiff,
    isBalanced: balanceDiff < 0.02,
  };
}

export interface IncomeStatementReport {
  fromDate: string;
  toDate: string;
  grossSalesExTax: number;
  salesReturnsExTax: number;
  netSales: number;
  cogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  salariesExpenses: number;
  rentAndUtilitiesExpenses: number;
  transportExpenses: number;
  otherExpenses: number;
  totalOperatingExpenses: number;
  stockVarianceImpact: number;
  netOperatingProfit: number;
  vatCollected: number;
  vatInput: number;
}

export function buildIncomeStatement(
  state: StoreState,
  fromDate: string = '',
  toDate: string = ''
): IncomeStatementReport {
  const inRange = (iso: string) => {
    const d = iso.slice(0, 10);
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  const invs = state.invoices.filter((i) => inRange(i.createdAt));
  const rets = state.salesReturns.filter((r) => inRange(r.date));
  const purs = state.purchaseInvoices.filter((p) => inRange(p.date));
  const exps = state.expenses.filter((e) => inRange(e.date));
  const adjs = state.stockAdjustments.filter((a) => inRange(a.date));

  const grossSalesExTax = roundMoney(
    invs.reduce((s, i) => s + Math.max(0, i.total - (i.taxAmount || 0)), 0)
  );
  const salesReturnsExTax = roundMoney(
    rets.reduce((s, r) => s + Math.max(0, r.total - (r.taxAmount || 0)), 0)
  );
  const netSales = roundMoney(Math.max(0, grossSalesExTax - salesReturnsExTax));

  const salesCogs = invs.reduce(
    (s, inv) =>
      s + inv.items.reduce((isum, it) => isum + computeCartLineCost(it), 0),
    0
  );
  const returnsCogs = rets.reduce(
    (s, ret) =>
      s + ret.items.reduce((isum, it) => isum + computeCartLineCost(it), 0),
    0
  );
  const cogs = roundMoney(Math.max(0, salesCogs - returnsCogs));
  const grossProfit = roundMoney(netSales - cogs);
  const grossMarginPercent =
    netSales > 0 ? roundMoney((grossProfit / netSales) * 100) : 0;

  const salariesExpenses = roundMoney(
    exps.filter((e) => e.category === 'salaries').reduce((s, e) => s + e.amount, 0)
  );
  const rentAndUtilitiesExpenses = roundMoney(
    exps
      .filter((e) => e.category === 'rent' || e.category === 'utilities')
      .reduce((s, e) => s + e.amount, 0)
  );
  const transportExpenses = roundMoney(
    exps.filter((e) => e.category === 'transport').reduce((s, e) => s + e.amount, 0)
  );
  const otherExpenses = roundMoney(
    exps.filter((e) => e.category === 'other').reduce((s, e) => s + e.amount, 0)
  );
  const totalOperatingExpenses = roundMoney(
    salariesExpenses + rentAndUtilitiesExpenses + transportExpenses + otherExpenses
  );

  // Negative variance reduces profit; surplus increases it
  const stockVarianceImpact = roundMoney(
    adjs.reduce((s, a) => s + a.totalVarianceValue, 0)
  );
  const netOperatingProfit = roundMoney(
    grossProfit - totalOperatingExpenses + stockVarianceImpact
  );

  const vat = computeVatSummary({
    invoices: invs,
    salesReturns: rets,
    purchaseInvoices: purs,
    purchaseReturns: state.purchaseReturns.filter((pr) => inRange(pr.date)),
    treasuryTransactions: state.treasuryTransactions.filter((t) => inRange(t.date)),
  });

  return {
    fromDate,
    toDate,
    grossSalesExTax,
    salesReturnsExTax,
    netSales,
    cogs,
    grossProfit,
    grossMarginPercent,
    salariesExpenses,
    rentAndUtilitiesExpenses,
    transportExpenses,
    otherExpenses,
    totalOperatingExpenses,
    stockVarianceImpact,
    netOperatingProfit,
    vatCollected: vat.netOutputVat,
    vatInput: vat.netInputVat,
  };
}

export interface ItemMovementEntry {
  id: string;
  date: string;
  kind: 'purchase' | 'sale' | 'sales_return' | 'purchase_return' | 'adjustment' | 'transfer';
  kindLabel: string;
  reference: string;
  partyOrPlace: string;
  qtyIn: number;
  qtyOut: number;
  unitPrice: number;
  runningQty: number;
}

export function buildItemMovementLedger(
  state: StoreState,
  productId: string
): ItemMovementEntry[] {
  const raw: Omit<ItemMovementEntry, 'runningQty'>[] = [];

  state.purchaseInvoices.forEach((pur) => {
    pur.items.forEach((it) => {
      if (it.productId !== productId) return;
      const baseQty = roundQuantity(
        it.baseQuantity ?? it.quantity * (it.conversionFactor || 1)
      );
      raw.push({
        id: `pur-${pur.id}-${it.productId}`,
        date: pur.date,
        kind: 'purchase',
        kindLabel: 'شراء من مورد',
        reference: `PUR-#${pur.purchaseNumber}`,
        partyOrPlace: pur.supplierName,
        qtyIn: baseQty,
        qtyOut: 0,
        unitPrice: roundMoney(it.unitCost / Math.max(1, it.conversionFactor || 1)),
      });
    });
  });

  state.invoices.forEach((inv) => {
    inv.items.forEach((it) => {
      if (it.productId !== productId) return;
      const baseQty = roundQuantity(
        it.baseQuantity ?? it.quantity * (it.conversionFactor || 1)
      );
      raw.push({
        id: `sale-${inv.id}-${it.productId}`,
        date: inv.createdAt,
        kind: 'sale',
        kindLabel: 'فاتورة بيع',
        reference: `#${inv.invoiceNumber}`,
        partyOrPlace: inv.customerName,
        qtyIn: 0,
        qtyOut: baseQty,
        unitPrice: roundMoney(it.sellPrice / Math.max(1, it.conversionFactor || 1)),
      });
    });
  });

  state.salesReturns.forEach((sr) => {
    sr.items.forEach((it) => {
      if (it.productId !== productId) return;
      const baseQty = roundQuantity(
        it.baseQuantity ?? it.quantity * (it.conversionFactor || 1)
      );
      raw.push({
        id: `sr-${sr.id}-${it.productId}`,
        date: sr.date,
        kind: 'sales_return',
        kindLabel: 'مرتجع بيع',
        reference: `SR-#${sr.returnNumber}`,
        partyOrPlace: sr.customerName,
        qtyIn: baseQty,
        qtyOut: 0,
        unitPrice: roundMoney(it.unitPrice / Math.max(1, it.conversionFactor || 1)),
      });
    });
  });

  state.purchaseReturns.forEach((pr) => {
    pr.items.forEach((it) => {
      if (it.productId !== productId) return;
      raw.push({
        id: `pr-${pr.id}-${it.productId}`,
        date: pr.date,
        kind: 'purchase_return',
        kindLabel: 'مرتجع شراء',
        reference: `PR-#${pr.returnNumber}`,
        partyOrPlace: pr.supplierName,
        qtyIn: 0,
        qtyOut: roundQuantity(it.quantity),
        unitPrice: it.unitCost,
      });
    });
  });

  state.stockAdjustments.forEach((adj) => {
    adj.items.forEach((it) => {
      if (it.productId !== productId) return;
      raw.push({
        id: `adj-${adj.id}-${it.productId}`,
        date: adj.date,
        kind: 'adjustment',
        kindLabel: it.diffQty >= 0 ? 'تسوية جرد (زيادة)' : 'تسوية جرد (عجز)',
        reference: `ADJ-#${adj.adjustmentNumber}`,
        partyOrPlace: adj.warehouseName,
        qtyIn: it.diffQty > 0 ? roundQuantity(it.diffQty) : 0,
        qtyOut: it.diffQty < 0 ? roundQuantity(Math.abs(it.diffQty)) : 0,
        unitPrice: it.unitCost,
      });
    });
  });

  state.stockTransfers.forEach((tr) => {
    tr.items.forEach((it) => {
      if (it.productId !== productId) return;
      raw.push({
        id: `tr-${tr.id}-${it.productId}`,
        date: tr.date,
        kind: 'transfer',
        kindLabel: 'تحويل مخزني',
        reference: `TR-#${tr.transferNumber}`,
        partyOrPlace: `${tr.fromWarehouseName} ← ${tr.toWarehouseName}`,
        qtyIn: 0,
        qtyOut: 0, // Net across company warehouses is zero; informational trace
        unitPrice: 0,
      });
    });
  });

  raw.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  // Anchor final balance to current product.stock if opening baseline isn't explicit
  const product = state.products.find((p) => p.id === productId);
  const netRecordedDelta = roundQuantity(
    raw.reduce((s, r) => s + r.qtyIn - r.qtyOut, 0)
  );
  const inferredOpening = product
    ? roundQuantity(Math.max(0, product.stock - netRecordedDelta))
    : 0;

  let running = inferredOpening;
  const result: ItemMovementEntry[] = [];
  if (inferredOpening > 0) {
    result.push({
      id: `open-${productId}`,
      date: raw[0]?.date || new Date().toISOString(),
      kind: 'adjustment',
      kindLabel: 'رصيد افتتاحي',
      reference: 'OPEN',
      partyOrPlace: 'الرصيد قبل الحركات المسجلة',
      qtyIn: inferredOpening,
      qtyOut: 0,
      unitPrice: product?.purchasePrice || 0,
      runningQty: inferredOpening,
    });
  }

  raw.forEach((r) => {
    running = roundQuantity(running + r.qtyIn - r.qtyOut);
    result.push({ ...r, runningQty: running });
  });

  return result;
}

export interface UnifiedAccountLine {
  id: string;
  date: string;
  partyName: string;
  partyType: 'customer' | 'supplier';
  reference: string;
  description: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

export function buildUnifiedAccountStatement(
  state: StoreState,
  partyId?: string
): UnifiedAccountLine[] {
  const partyMap = new Map<string, Customer>();
  state.customers.forEach((c) => partyMap.set(c.id, c));

  const targetParty = partyId ? partyMap.get(partyId) : undefined;
  const raw: Omit<UnifiedAccountLine, 'runningBalance'>[] = [];

  if (targetParty && targetParty.openingBalance > 0) {
    raw.push({
      id: `open-${targetParty.id}`,
      date: new Date(Date.now() - 86400000 * 60).toISOString(),
      partyName: targetParty.name,
      partyType: targetParty.type === 'supplier' ? 'supplier' : 'customer',
      reference: 'OPEN',
      description: 'رصيد افتتاحي مرحل',
      debit: targetParty.type === 'supplier' ? 0 : roundMoney(targetParty.openingBalance),
      credit: targetParty.type === 'supplier' ? roundMoney(targetParty.openingBalance) : 0,
    });
  }

  state.invoices.forEach((inv) => {
    if (!inv.customerId) return;
    if (partyId && inv.customerId !== partyId) return;
    raw.push({
      id: `inv-${inv.id}`,
      date: inv.createdAt,
      partyName: inv.customerName,
      partyType: 'customer',
      reference: `#${inv.invoiceNumber}`,
      description: `فاتورة بيع (${inv.paymentMethod === 'cash' ? 'نقدي' : 'آجل'})`,
      debit: roundMoney(inv.total),
      credit: roundMoney(inv.paidAmount > 0 && inv.paymentMethod === 'cash' ? inv.paidAmount : 0),
    });
  });

  state.receiptVouchers.forEach((rv) => {
    if (partyId && rv.customerId !== partyId) return;
    raw.push({
      id: `rv-${rv.id}`,
      date: rv.date,
      partyName: rv.customerName,
      partyType: 'customer',
      reference: `RV-${rv.receiptNumber}`,
      description: `إيصال قبض #${rv.receiptNumber}`,
      debit: 0,
      credit: roundMoney(rv.amount),
    });
  });

  state.salesReturns.forEach((sr) => {
    if (!sr.customerId) return;
    if (partyId && sr.customerId !== partyId) return;
    if (sr.settlementMethod !== 'reduce_balance') return;
    raw.push({
      id: `sr-${sr.id}`,
      date: sr.date,
      partyName: sr.customerName,
      partyType: 'customer',
      reference: `SR-${sr.returnNumber}`,
      description: `مرتجع مبيعات — خصم رصيد`,
      debit: 0,
      credit: roundMoney(sr.total),
    });
  });

  state.purchaseInvoices.forEach((pur) => {
    if (partyId && pur.supplierId !== partyId) return;
    raw.push({
      id: `pur-${pur.id}`,
      date: pur.date,
      partyName: pur.supplierName,
      partyType: 'supplier',
      reference: `PUR-${pur.purchaseNumber}`,
      description: `فاتورة مشتريات #${pur.supplierInvoiceNumber || pur.purchaseNumber}`,
      debit: roundMoney(pur.paidAmount),
      credit: roundMoney(pur.total),
    });
  });

  state.disbursements.forEach((d) => {
    if (d.kind !== 'supplier' || !d.supplierId) return;
    if (partyId && d.supplierId !== partyId) return;
    raw.push({
      id: `disb-${d.id}`,
      date: d.date,
      partyName: d.supplierName || '',
      partyType: 'supplier',
      reference: `DISB-${d.voucherNumber}`,
      description: `سداد للمورد — ${d.title}`,
      debit: roundMoney(d.amount),
      credit: 0,
    });
  });

  raw.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  let running = 0;
  return raw.map((line) => {
    running = roundMoney(running + line.debit - line.credit);
    return { ...line, runningBalance: running };
  });
}
