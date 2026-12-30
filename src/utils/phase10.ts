import {
  BudgetPlanConfig,
  CategoryId,
  ChequeRecord,
  Customer,
  CustomerProject,
  DisbursementRecord,
  Employee,
  ExecutiveWidgetConfig,
  ExecutiveWidgetId,
  Expense,
  InstallmentPlan,
  Invoice,
  NavTab,
  Partner,
  Product,
  ProfitDistribution,
  PurchaseInvoice,
  PurchaseReturn,
  ReceiptVoucher,
  SalesReturn,
  SharePricePoint,
  StoreState,
  TreasuryTransaction,
} from '../types/store';
import { CATEGORY_MAP, DEFAULT_BUDGET_PLAN, DEFAULT_EXECUTIVE_WIDGETS } from '../data/seedData';
import { runDataIntegrityAudit } from './integrity';
import { computeProjectSummary } from './phase8';
import { roundMoney } from './rounding';
import { computeCompanyValuation, computeVatSummary } from './valuation';

const EXPENSE_CAT_LABELS: Record<Expense['category'], string> = {
  rent: 'إيجار المحل والمخازن',
  salaries: 'رواتب وأجور الموظفين',
  utilities: 'كهرباء ومياه وإنترنت',
  transport: 'نقل ومشال وتوصيل',
  other: 'مصروفات نثرية وأخرى',
};

// ============================================================================
// 1. Monthly Budget & Planning (Sales, Profit Targets & Expense Limits)
// ============================================================================

export type BudgetStatus = 'achieved' | 'on_track' | 'behind';

export interface DepartmentBudgetEvaluation {
  category: CategoryId;
  label: string;
  salesTarget: number;
  actualSales: number;
  salesVariance: number;
  salesPct: number;
  profitTarget: number;
  actualProfit: number;
  profitVariance: number;
  profitPct: number;
  status: BudgetStatus;
}

export interface ExpenseBudgetEvaluation {
  category: Expense['category'];
  label: string;
  limit: number;
  actual: number;
  remaining: number;
  utilizationPct: number;
  overBudget: boolean;
  nearLimit: boolean;
}

export interface MonthlyBudgetEvaluation {
  month: string;
  departments: DepartmentBudgetEvaluation[];
  totalSalesTarget: number;
  totalActualSales: number;
  totalSalesPct: number;
  totalProfitTarget: number;
  totalActualProfit: number;
  totalProfitPct: number;
  expenseTotalLimit: number;
  totalActualExpenses: number;
  expenseUtilizationPct: number;
  isExpenseOverBudget: boolean;
  isExpenseNearLimit: boolean;
  expenseCategories: ExpenseBudgetEvaluation[];
  overBudgetAlerts: string[];
}

export function evaluateMonthlyBudget(params: {
  month: string;
  products: Product[];
  invoices: Invoice[];
  salesReturns?: SalesReturn[];
  expenses: Expense[];
  budgetPlan?: BudgetPlanConfig;
}): MonthlyBudgetEvaluation {
  const plan = params.budgetPlan || DEFAULT_BUDGET_PLAN;
  const month = params.month || plan.month || new Date().toISOString().slice(0, 7);
  const productCatMap = new Map<string, CategoryId>(
    params.products.map((p) => [p.id, p.category])
  );

  const salesByCat = new Map<CategoryId, number>();
  const cogsByCat = new Map<CategoryId, number>();
  const allCats: CategoryId[] = [
    'plumbing',
    'electrical',
    'painting',
    'hardware',
    'carpentry',
    'tools',
  ];
  allCats.forEach((cat) => {
    salesByCat.set(cat, 0);
    cogsByCat.set(cat, 0);
  });

  params.invoices
    .filter((inv) => inv.createdAt.slice(0, 7) === month)
    .forEach((inv) => {
      const netFactor =
        inv.subtotal > 0 ? Math.max(0, inv.subtotal - inv.discount) / inv.subtotal : 1;
      inv.items.forEach((it) => {
        const cat = productCatMap.get(it.productId) || 'plumbing';
        const lineRev = it.sellPrice * it.quantity * netFactor;
        const lineCost = it.purchasePrice * it.quantity;
        salesByCat.set(cat, roundMoney((salesByCat.get(cat) || 0) + lineRev));
        cogsByCat.set(cat, roundMoney((cogsByCat.get(cat) || 0) + lineCost));
      });
    });

  (params.salesReturns || [])
    .filter((ret) => ret.date.slice(0, 7) === month)
    .forEach((ret) => {
      const grossLines = ret.items.reduce((s, it) => s + it.unitPrice * it.quantity, 0);
      const netExVat = Math.max(0, ret.total - (ret.taxAmount || 0));
      const factor = grossLines > 0 ? netExVat / grossLines : 1;
      ret.items.forEach((it) => {
        const cat = productCatMap.get(it.productId) || 'plumbing';
        const retRev = it.unitPrice * it.quantity * factor;
        const retCost = it.purchasePrice * it.quantity;
        salesByCat.set(cat, roundMoney(Math.max(0, (salesByCat.get(cat) || 0) - retRev)));
        cogsByCat.set(cat, roundMoney(Math.max(0, (cogsByCat.get(cat) || 0) - retCost)));
      });
    });

  const deptMap = new Map(plan.departments.map((d) => [d.category, d]));
  const departments: DepartmentBudgetEvaluation[] = allCats.map((cat) => {
    const targetRow = deptMap.get(cat) || { category: cat, salesTarget: 0, profitTarget: 0 };
    const actualSales = roundMoney(salesByCat.get(cat) || 0);
    const actualCogs = roundMoney(cogsByCat.get(cat) || 0);
    const actualProfit = roundMoney(actualSales - actualCogs);
    const salesTarget = roundMoney(Math.max(0, targetRow.salesTarget));
    const profitTarget = roundMoney(Math.max(0, targetRow.profitTarget));
    const salesPct = salesTarget > 0 ? roundMoney((actualSales / salesTarget) * 100) : 0;
    const profitPct = profitTarget > 0 ? roundMoney((actualProfit / profitTarget) * 100) : 0;

    let status: BudgetStatus = 'behind';
    if (
      (salesTarget > 0 ? salesPct >= 100 : true) &&
      (profitTarget > 0 ? profitPct >= 100 : true) &&
      (salesTarget > 0 || profitTarget > 0)
    ) {
      status = 'achieved';
    } else if (salesPct >= 70 || profitPct >= 70) {
      status = 'on_track';
    }

    return {
      category: cat,
      label: CATEGORY_MAP[cat]?.label || cat,
      salesTarget,
      actualSales,
      salesVariance: roundMoney(actualSales - salesTarget),
      salesPct,
      profitTarget,
      actualProfit,
      profitVariance: roundMoney(actualProfit - profitTarget),
      profitPct,
      status,
    };
  });

  const totalSalesTarget = roundMoney(departments.reduce((s, d) => s + d.salesTarget, 0));
  const totalActualSales = roundMoney(departments.reduce((s, d) => s + d.actualSales, 0));
  const totalSalesPct =
    totalSalesTarget > 0 ? roundMoney((totalActualSales / totalSalesTarget) * 100) : 0;

  const totalProfitTarget = roundMoney(departments.reduce((s, d) => s + d.profitTarget, 0));
  const totalActualProfit = roundMoney(departments.reduce((s, d) => s + d.actualProfit, 0));
  const totalProfitPct =
    totalProfitTarget > 0 ? roundMoney((totalActualProfit / totalProfitTarget) * 100) : 0;

  // Expenses evaluation
  const monthExpenses = params.expenses.filter((e) => e.date.slice(0, 7) === month);
  const expByCat = new Map<Expense['category'], number>();
  (['rent', 'salaries', 'utilities', 'transport', 'other'] as Expense['category'][]).forEach(
    (c) => expByCat.set(c, 0)
  );
  monthExpenses.forEach((e) => {
    expByCat.set(e.category, roundMoney((expByCat.get(e.category) || 0) + e.amount));
  });

  const limitMap = new Map(
    (plan.expenseCategoryLimits || []).map((l) => [l.category, l.monthlyLimit])
  );
  const thresholdPct = Math.max(50, Math.min(100, plan.alertThresholdPct || 85));

  const expenseCategories: ExpenseBudgetEvaluation[] = (
    ['rent', 'salaries', 'utilities', 'transport', 'other'] as Expense['category'][]
  ).map((cat) => {
    const limit = roundMoney(Math.max(0, limitMap.get(cat) || 0));
    const actual = roundMoney(expByCat.get(cat) || 0);
    const utilizationPct = limit > 0 ? roundMoney((actual / limit) * 100) : 0;
    const overBudget = limit > 0 && actual > limit;
    const nearLimit = limit > 0 && !overBudget && utilizationPct >= thresholdPct;
    return {
      category: cat,
      label: EXPENSE_CAT_LABELS[cat],
      limit,
      actual,
      remaining: roundMoney(limit - actual),
      utilizationPct,
      overBudget,
      nearLimit,
    };
  });

  const totalActualExpenses = roundMoney(monthExpenses.reduce((s, e) => s + e.amount, 0));
  const expenseTotalLimit = roundMoney(Math.max(0, plan.expenseTotalLimit || 0));
  const expenseUtilizationPct =
    expenseTotalLimit > 0 ? roundMoney((totalActualExpenses / expenseTotalLimit) * 100) : 0;
  const isExpenseOverBudget = expenseTotalLimit > 0 && totalActualExpenses > expenseTotalLimit;
  const isExpenseNearLimit =
    expenseTotalLimit > 0 && !isExpenseOverBudget && expenseUtilizationPct >= thresholdPct;

  const overBudgetAlerts: string[] = [];
  if (isExpenseOverBudget) {
    overBudgetAlerts.push(
      `تجاوز إجمالي المصروفات الشهرية الحد المخطط بمقدار ${roundMoney(
        totalActualExpenses - expenseTotalLimit
      )}`
    );
  } else if (isExpenseNearLimit) {
    overBudgetAlerts.push(
      `إجمالي المصروفات الشهرية وصل إلى ${expenseUtilizationPct}% من الميزانية المعتمدة`
    );
  }
  expenseCategories.forEach((ec) => {
    if (ec.overBudget) {
      overBudgetAlerts.push(
        `بند "${ec.label}" تجاوز الميزانية بمقدار ${roundMoney(ec.actual - ec.limit)}`
      );
    }
  });

  return {
    month,
    departments,
    totalSalesTarget,
    totalActualSales,
    totalSalesPct,
    totalProfitTarget,
    totalActualProfit,
    totalProfitPct,
    expenseTotalLimit,
    totalActualExpenses,
    expenseUtilizationPct,
    isExpenseOverBudget,
    isExpenseNearLimit,
    expenseCategories,
    overBudgetAlerts,
  };
}

// ============================================================================
// 2. Deep Profitability (Customers, Suppliers, Projects, Credit Rating, Break-Even)
// ============================================================================

export type CustomerCreditRating = 'excellent' | 'good' | 'risk';

export interface CustomerProfitabilityRow {
  customerId: string;
  customerName: string;
  customerType: 'contractor' | 'retail';
  phone: string;
  invoiceCount: number;
  netSales: number;
  cogs: number;
  netProfit: number;
  marginPct: number;
  currentBalance: number;
  creditLimit: number;
  maxOverdueDays: number;
  overdueInstallmentsCount: number;
  creditRating: CustomerCreditRating;
  creditRatingReason: string;
}

export interface SupplierProfitabilityRow {
  supplierId: string;
  supplierName: string;
  phone: string;
  purchaseInvoicesCount: number;
  netPurchased: number;
  currentPayable: number;
  linkedProductsCount: number;
  stockValueAtCost: number;
  realizedSalesRevenue: number;
  realizedCogs: number;
  realizedGrossProfit: number;
  marginPct: number;
}

export interface ProjectProfitabilityRow {
  projectId: string;
  projectName: string;
  customerId: string;
  customerName: string;
  status: CustomerProject['status'];
  invoiceCount: number;
  withdrawn: number;
  paid: number;
  remaining: number;
  cogs: number;
  grossProfit: number;
  marginPct: number;
}

export interface BreakEvenScenario {
  priceDeltaPct: number;
  label: string;
  projectedRevenue: number;
  newMarginRatioPct: number;
  newBreakEvenRevenue: number;
  projectedNetProfit: number;
  profitDeltaVsCurrent: number;
}

export interface BreakEvenAnalysis {
  month: string;
  fixedCosts: number;
  actualNetRevenue: number;
  actualCogs: number;
  contributionMarginAmount: number;
  contributionMarginRatioPct: number;
  breakEvenRevenue: number;
  breakEvenCoveragePct: number;
  safetyMarginAmount: number;
  aboveBreakEven: boolean;
  scenarios: BreakEvenScenario[];
}

export interface DeepProfitabilityReport {
  customers: CustomerProfitabilityRow[];
  topProfitableCustomers: CustomerProfitabilityRow[];
  mostOverdueCustomers: CustomerProfitabilityRow[];
  suppliers: SupplierProfitabilityRow[];
  projects: ProjectProfitabilityRow[];
  breakEven: BreakEvenAnalysis;
}

export function computeBreakEvenAnalysis(params: {
  month: string;
  products: Product[];
  invoices: Invoice[];
  salesReturns?: SalesReturn[];
  expenses: Expense[];
  employees?: Employee[];
  fixedCostsOverride?: number;
}): BreakEvenAnalysis {
  const month = params.month || new Date().toISOString().slice(0, 7);
  const monthInvoices = params.invoices.filter((i) => i.createdAt.slice(0, 7) === month);
  const monthReturns = (params.salesReturns || []).filter(
    (r) => r.date.slice(0, 7) === month
  );

  const grossNetRevenue = monthInvoices.reduce(
    (s, i) => s + Math.max(0, i.subtotal - i.discount),
    0
  );
  const returnsNetRevenue = monthReturns.reduce(
    (s, r) => s + Math.max(0, r.total - (r.taxAmount || 0)),
    0
  );
  const actualNetRevenue = roundMoney(Math.max(0, grossNetRevenue - returnsNetRevenue));

  const grossCogs = monthInvoices.reduce(
    (s, i) => s + i.items.reduce((is, it) => is + it.purchasePrice * it.quantity, 0),
    0
  );
  const returnsCogs = monthReturns.reduce(
    (s, r) => s + r.items.reduce((is, it) => is + it.purchasePrice * it.quantity, 0),
    0
  );
  const actualCogs = roundMoney(Math.max(0, grossCogs - returnsCogs));

  const recordedMonthExpenses = roundMoney(
    params.expenses
      .filter((e) => e.date.slice(0, 7) === month)
      .reduce((s, e) => s + e.amount, 0)
  );
  const fixedCosts =
    typeof params.fixedCostsOverride === 'number' && params.fixedCostsOverride >= 0
      ? roundMoney(params.fixedCostsOverride)
      : recordedMonthExpenses;

  const contributionMarginAmount = roundMoney(actualNetRevenue - actualCogs);
  let contributionMarginRatio =
    actualNetRevenue > 0 ? contributionMarginAmount / actualNetRevenue : 0;

  if (actualNetRevenue <= 0 && params.products.length > 0) {
    const totalCatSell = params.products.reduce((s, p) => s + p.sellPrice, 0);
    const totalCatCost = params.products.reduce((s, p) => s + p.purchasePrice, 0);
    contributionMarginRatio =
      totalCatSell > 0 ? Math.max(0.05, (totalCatSell - totalCatCost) / totalCatSell) : 0.25;
  }
  contributionMarginRatio = Math.max(0, Math.min(0.95, contributionMarginRatio));

  const breakEvenRevenue =
    contributionMarginRatio > 0 ? roundMoney(fixedCosts / contributionMarginRatio) : 0;
  const breakEvenCoveragePct =
    breakEvenRevenue > 0 ? roundMoney((actualNetRevenue / breakEvenRevenue) * 100) : 100;
  const safetyMarginAmount = roundMoney(actualNetRevenue - breakEvenRevenue);
  const aboveBreakEven = actualNetRevenue >= breakEvenRevenue;

  const baselineRev = actualNetRevenue > 0 ? actualNetRevenue : breakEvenRevenue || 10000;
  const baselineCogs =
    actualNetRevenue > 0 ? actualCogs : roundMoney(baselineRev * (1 - contributionMarginRatio));
  const baselineNetProfit = roundMoney(baselineRev - baselineCogs - fixedCosts);

  const deltas = [-10, -5, 0, 5, 10, 15];
  const scenarios: BreakEvenScenario[] = deltas.map((delta) => {
    const mult = 1 + delta / 100;
    const projectedRevenue = roundMoney(baselineRev * mult);
    const ratio =
      projectedRevenue > 0 ? Math.max(0.01, (projectedRevenue - baselineCogs) / projectedRevenue) : 0.01;
    const newBreakEvenRevenue = roundMoney(fixedCosts / ratio);
    const projectedNetProfit = roundMoney(projectedRevenue - baselineCogs - fixedCosts);
    return {
      priceDeltaPct: delta,
      label: delta === 0 ? 'الأسعار الحالية' : delta > 0 ? `رفع +${delta}%` : `خصم ${delta}%`,
      projectedRevenue,
      newMarginRatioPct: roundMoney(ratio * 100),
      newBreakEvenRevenue,
      projectedNetProfit,
      profitDeltaVsCurrent: roundMoney(projectedNetProfit - baselineNetProfit),
    };
  });

  return {
    month,
    fixedCosts,
    actualNetRevenue,
    actualCogs,
    contributionMarginAmount,
    contributionMarginRatioPct: roundMoney(contributionMarginRatio * 100),
    breakEvenRevenue,
    breakEvenCoveragePct,
    safetyMarginAmount,
    aboveBreakEven,
    scenarios,
  };
}

export function computeDeepProfitability(params: {
  month: string;
  referenceDate?: string;
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  salesReturns?: SalesReturn[];
  receiptVouchers: ReceiptVoucher[];
  installmentPlans?: InstallmentPlan[];
  purchaseInvoices: PurchaseInvoice[];
  purchaseReturns?: PurchaseReturn[];
  customerProjects?: CustomerProject[];
  payments?: StoreState['payments'];
  expenses: Expense[];
  fixedCostsOverride?: number;
}): DeepProfitabilityReport {
  const refMs = params.referenceDate
    ? new Date(params.referenceDate).getTime()
    : Date.now();
  const refIso = new Date(refMs).toISOString().slice(0, 10);

  // Build voucher allocations to know exact remaining per invoice
  const allocatedByInvoice = new Map<string, number>();
  params.receiptVouchers.forEach((rv) => {
    rv.allocations.forEach((a) => {
      allocatedByInvoice.set(
        a.invoiceId,
        roundMoney((allocatedByInvoice.get(a.invoiceId) || 0) + a.allocatedAmount)
      );
    });
  });

  // 1. Customers Profitability & Credit Rating
  const regularCustomers = params.customers.filter((c) => c.type !== 'supplier');
  const customerRows: CustomerProfitabilityRow[] = regularCustomers.map((c) => {
    const custInvoices = params.invoices.filter((inv) => inv.customerId === c.id);
    const custReturns = (params.salesReturns || []).filter(
      (r) => r.customerId === c.id
    );

    const grossNet = custInvoices.reduce(
      (s, i) => s + Math.max(0, i.subtotal - i.discount),
      0
    );
    const retNet = custReturns.reduce(
      (s, r) => s + Math.max(0, r.total - (r.taxAmount || 0)),
      0
    );
    const netSales = roundMoney(Math.max(0, grossNet - retNet));

    const grossCogs = custInvoices.reduce(
      (s, i) => s + i.items.reduce((is, it) => is + it.purchasePrice * it.quantity, 0),
      0
    );
    const retCogs = custReturns.reduce(
      (s, r) => s + r.items.reduce((is, it) => is + it.purchasePrice * it.quantity, 0),
      0
    );
    const cogs = roundMoney(Math.max(0, grossCogs - retCogs));
    const netProfit = roundMoney(netSales - cogs);
    const marginPct = netSales > 0 ? roundMoney((netProfit / netSales) * 100) : 0;

    let maxOverdueDays = 0;
    if (c.balance > 0.01) {
      custInvoices.forEach((inv) => {
        const allocated = allocatedByInvoice.get(inv.id) || 0;
        const estRemaining = Math.max(0, roundMoney(inv.total - inv.paidAmount - allocated));
        if (estRemaining > 0.01 || inv.remainingAmount > 0.01) {
          const days = Math.max(
            0,
            Math.floor((refMs - new Date(inv.createdAt).getTime()) / 86400000)
          );
          if (days > maxOverdueDays) maxOverdueDays = days;
        }
      });
      if (maxOverdueDays === 0 && c.lastActivity) {
        maxOverdueDays = Math.max(
          0,
          Math.floor((refMs - new Date(c.lastActivity).getTime()) / 86400000)
        );
      }
    }

    let overdueInstallmentsCount = 0;
    (params.installmentPlans || [])
      .filter((pl) => pl.customerId === c.id && pl.status !== 'completed')
      .forEach((pl) => {
        pl.installments.forEach((inst) => {
          if (inst.status !== 'paid' && inst.dueDate < refIso) {
            overdueInstallmentsCount += 1;
            const d = Math.max(
              0,
              Math.floor((refMs - new Date(inst.dueDate).getTime()) / 86400000)
            );
            if (d > maxOverdueDays) maxOverdueDays = d;
          }
        });
      });

    let creditRating: CustomerCreditRating = 'excellent';
    let creditRatingReason = 'انتظام ممتاز في السداد وضمن الحد الائتماني';

    const overCreditLimit = c.creditLimit > 0 && c.balance > c.creditLimit;
    if (
      c.balance > 0.01 &&
      (maxOverdueDays > 60 || overCreditLimit || overdueInstallmentsCount >= 2)
    ) {
      creditRating = 'risk';
      if (overCreditLimit) {
        creditRatingReason = `تجاوز حد الائتمان المسموح (${roundMoney(c.creditLimit)})`;
      } else if (overdueInstallmentsCount >= 2) {
        creditRatingReason = `تأخر ${overdueInstallmentsCount} أقساط مستحقة`;
      } else {
        creditRatingReason = `رصيد متأخر منذ ${maxOverdueDays} يوماً`;
      }
    } else if (
      c.balance > 0.01 &&
      (maxOverdueDays > 15 || overdueInstallmentsCount === 1)
    ) {
      creditRating = 'good';
      creditRatingReason =
        overdueInstallmentsCount === 1
          ? 'يوجد قسط واحد متأخر قيد المتابعة'
          : `مديونية قائمة منذ ${maxOverdueDays} يوماً ضمن الحد`;
    } else if (c.balance <= 0.01) {
      creditRating = 'excellent';
      creditRatingReason = 'لا توجد مديونية متأخرة (رصيد مسدد)';
    }

    return {
      customerId: c.id,
      customerName: c.name,
      customerType: c.type === 'contractor' ? 'contractor' : 'retail',
      phone: c.phone,
      invoiceCount: custInvoices.length,
      netSales,
      cogs,
      netProfit,
      marginPct,
      currentBalance: roundMoney(c.balance),
      creditLimit: roundMoney(c.creditLimit),
      maxOverdueDays,
      overdueInstallmentsCount,
      creditRating,
      creditRatingReason,
    };
  });

  const topProfitableCustomers = [...customerRows].sort(
    (a, b) => b.netProfit - a.netProfit
  );
  const mostOverdueCustomers = customerRows
    .filter((r) => r.currentBalance > 0.01)
    .sort(
      (a, b) =>
        b.maxOverdueDays - a.maxOverdueDays || b.currentBalance - a.currentBalance
    );

  // 2. Suppliers Profitability
  const prodSupplierMap = new Map<string, string>();
  params.products.forEach((p) => {
    if (p.supplierId) prodSupplierMap.set(p.id, p.supplierId);
  });

  const salesBySupplier = new Map<string, { rev: number; cogs: number }>();
  params.invoices.forEach((inv) => {
    const netFactor =
      inv.subtotal > 0 ? Math.max(0, inv.subtotal - inv.discount) / inv.subtotal : 1;
    inv.items.forEach((it) => {
      const supId = prodSupplierMap.get(it.productId);
      if (!supId) return;
      const cur = salesBySupplier.get(supId) || { rev: 0, cogs: 0 };
      cur.rev = roundMoney(cur.rev + it.sellPrice * it.quantity * netFactor);
      cur.cogs = roundMoney(cur.cogs + it.purchasePrice * it.quantity);
      salesBySupplier.set(supId, cur);
    });
  });
  (params.salesReturns || []).forEach((ret) => {
    const grossLines = ret.items.reduce((s, it) => s + it.unitPrice * it.quantity, 0);
    const netExVat = Math.max(0, ret.total - (ret.taxAmount || 0));
    const factor = grossLines > 0 ? netExVat / grossLines : 1;
    ret.items.forEach((it) => {
      const supId = prodSupplierMap.get(it.productId);
      if (!supId) return;
      const cur = salesBySupplier.get(supId) || { rev: 0, cogs: 0 };
      cur.rev = roundMoney(Math.max(0, cur.rev - it.unitPrice * it.quantity * factor));
      cur.cogs = roundMoney(Math.max(0, cur.cogs - it.purchasePrice * it.quantity));
      salesBySupplier.set(supId, cur);
    });
  });

  const suppliers: SupplierProfitabilityRow[] = params.customers
    .filter((c) => c.type === 'supplier')
    .map((sup) => {
      const pInvoices = params.purchaseInvoices.filter((p) => p.supplierId === sup.id);
      const pReturns = (params.purchaseReturns || []).filter(
        (r) => r.supplierId === sup.id
      );
      const netPurchased = roundMoney(
        Math.max(
          0,
          pInvoices.reduce((s, p) => s + p.total, 0) -
            pReturns.reduce((s, r) => s + r.total, 0)
        )
      );
      const linkedProds = params.products.filter((p) => p.supplierId === sup.id);
      const stockValueAtCost = roundMoney(
        linkedProds.reduce((s, p) => s + p.stock * p.purchasePrice, 0)
      );
      const realized = salesBySupplier.get(sup.id) || { rev: 0, cogs: 0 };
      const realizedGrossProfit = roundMoney(realized.rev - realized.cogs);
      const marginPct =
        realized.rev > 0 ? roundMoney((realizedGrossProfit / realized.rev) * 100) : 0;

      return {
        supplierId: sup.id,
        supplierName: sup.name,
        phone: sup.phone,
        purchaseInvoicesCount: pInvoices.length,
        netPurchased,
        currentPayable: roundMoney(sup.balance),
        linkedProductsCount: linkedProds.length,
        stockValueAtCost,
        realizedSalesRevenue: realized.rev,
        realizedCogs: realized.cogs,
        realizedGrossProfit,
        marginPct,
      };
    })
    .sort((a, b) => b.realizedGrossProfit - a.realizedGrossProfit);

  // 3. Projects Profitability
  const projects: ProjectProfitabilityRow[] = (params.customerProjects || [])
    .map((proj) => {
      const summary = computeProjectSummary(
        proj,
        params.invoices,
        params.receiptVouchers,
        params.payments || [],
        params.salesReturns || []
      );
      const projInvoices = params.invoices.filter((i) => i.projectId === proj.id);
      const projInvIds = new Set(projInvoices.map((i) => i.id));
      const netRev = roundMoney(
        Math.max(
          0,
          projInvoices.reduce((s, i) => s + Math.max(0, i.subtotal - i.discount), 0) -
            (params.salesReturns || [])
              .filter((r) => r.invoiceId && projInvIds.has(r.invoiceId))
              .reduce((s, r) => s + Math.max(0, r.total - (r.taxAmount || 0)), 0)
        )
      );
      const cogs = roundMoney(
        Math.max(
          0,
          projInvoices.reduce(
            (s, i) => s + i.items.reduce((is, it) => is + it.purchasePrice * it.quantity, 0),
            0
          ) -
            (params.salesReturns || [])
              .filter((r) => r.invoiceId && projInvIds.has(r.invoiceId))
              .reduce(
                (s, r) =>
                  s + r.items.reduce((is, it) => is + it.purchasePrice * it.quantity, 0),
                0
              )
        )
      );
      const grossProfit = roundMoney(netRev - cogs);
      const marginPct = netRev > 0 ? roundMoney((grossProfit / netRev) * 100) : 0;

      return {
        projectId: proj.id,
        projectName: proj.name,
        customerId: proj.customerId,
        customerName: proj.customerName,
        status: proj.status,
        invoiceCount: summary.invoiceCount,
        withdrawn: summary.totalWithdrawn,
        paid: summary.totalPaid,
        remaining: summary.remainingBalance,
        cogs,
        grossProfit,
        marginPct,
      };
    })
    .sort((a, b) => b.grossProfit - a.grossProfit);

  const breakEven = computeBreakEvenAnalysis({
    month: params.month,
    products: params.products,
    invoices: params.invoices,
    salesReturns: params.salesReturns,
    expenses: params.expenses,
    fixedCostsOverride: params.fixedCostsOverride,
  });

  return {
    customers: customerRows,
    topProfitableCustomers,
    mostOverdueCustomers,
    suppliers,
    projects,
    breakEven,
  };
}

// ============================================================================
// 3. Cash Flow Forecast (Next 8 Weeks)
// ============================================================================

export interface CashFlowWeekRow {
  weekNumber: number;
  label: string;
  startDate: string;
  endDate: string;
  openingBalance: number;
  incomingCheques: number;
  installmentsDue: number;
  customerCollections: number;
  projectedCashSales: number;
  totalInflow: number;
  outgoingCheques: number;
  supplierPayables: number;
  fixedExpenses: number;
  totalOutflow: number;
  netFlow: number;
  closingBalance: number;
  belowThreshold: boolean;
}

export interface CashFlowForecastResult {
  startingBalance: number;
  minAlertBalance: number;
  lowestBalance: number;
  lowestWeekLabel: string;
  weeksWithAlert: number;
  totalProjectedInflow: number;
  totalProjectedOutflow: number;
  endingBalance: number;
  weeks: CashFlowWeekRow[];
}

export function computeCashFlowForecast(params: {
  treasuryOpeningBalance: number;
  treasuryTransactions: TreasuryTransaction[];
  cheques: ChequeRecord[];
  installmentPlans: InstallmentPlan[];
  customers: Customer[];
  invoices: Invoice[];
  expenses: Expense[];
  employees: Employee[];
  minTreasuryAlertBalance: number;
  referenceDate?: string;
  includeBaselineCashSales?: boolean;
  receivablesCollectionRatePct?: number;
  payablesSettlementRatePct?: number;
}): CashFlowForecastResult {
  const totalIn = params.treasuryTransactions
    .filter((t) => t.type === 'in')
    .reduce((s, t) => s + t.amount, 0);
  const totalOut = params.treasuryTransactions
    .filter((t) => t.type === 'out')
    .reduce((s, t) => s + t.amount, 0);
  const startingBalance = roundMoney(params.treasuryOpeningBalance + totalIn - totalOut);

  const startMs = params.referenceDate
    ? new Date(`${params.referenceDate.slice(0, 10)}T00:00:00`).getTime()
    : new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00`).getTime();

  const weekMeta = Array.from({ length: 8 }, (_, idx) => {
    const sDate = new Date(startMs + idx * 7 * 86400000);
    const eDate = new Date(startMs + (idx * 7 + 6) * 86400000);
    return {
      weekNumber: idx + 1,
      label: `الأسبوع ${idx + 1}`,
      startDate: sDate.toISOString().slice(0, 10),
      endDate: eDate.toISOString().slice(0, 10),
      startMs: sDate.getTime(),
      endMs: eDate.getTime() + 86399999,
      incomingCheques: 0,
      installmentsDue: 0,
      customerCollections: 0,
      projectedCashSales: 0,
      outgoingCheques: 0,
      supplierPayables: 0,
      fixedExpenses: 0,
    };
  });

  const findWeekIdx = (isoDate: string): number | null => {
    const t = new Date(`${isoDate.slice(0, 10)}T12:00:00`).getTime();
    if (Number.isNaN(t)) return null;
    if (t < weekMeta[0].startMs) return 0; // overdue scheduled into Week 1
    for (let i = 0; i < 8; i++) {
      if (t >= weekMeta[i].startMs && t <= weekMeta[i].endMs) return i;
    }
    return null;
  };

  // Pending Cheques
  let pendingIncomingChequesTotal = 0;
  let pendingOutgoingChequesTotal = 0;
  params.cheques
    .filter((c) => c.status === 'pending')
    .forEach((c) => {
      if (c.direction === 'incoming') pendingIncomingChequesTotal += c.amount;
      else pendingOutgoingChequesTotal += c.amount;
      const idx = findWeekIdx(c.dueDate);
      if (idx === null) return;
      if (c.direction === 'incoming') {
        weekMeta[idx].incomingCheques = roundMoney(
          weekMeta[idx].incomingCheques + c.amount
        );
      } else {
        weekMeta[idx].outgoingCheques = roundMoney(
          weekMeta[idx].outgoingCheques + c.amount
        );
      }
    });

  // Pending Installments
  let pendingInstallmentsTotal = 0;
  params.installmentPlans
    .filter((p) => p.status !== 'completed')
    .forEach((p) => {
      p.installments.forEach((inst) => {
        if (inst.status === 'paid') return;
        const rem = Math.max(0, roundMoney(inst.amount - inst.paidAmount));
        if (rem <= 0) return;
        pendingInstallmentsTotal += rem;
        const idx = findWeekIdx(inst.dueDate);
        if (idx !== null) {
          weekMeta[idx].installmentsDue = roundMoney(
            weekMeta[idx].installmentsDue + rem
          );
        }
      });
    });

  // Unscheduled Customer Receivables (total receivables minus pending incoming cheques/installments)
  const totalReceivables = params.customers
    .filter((c) => c.type !== 'supplier' && c.balance > 0)
    .reduce((s, c) => s + c.balance, 0);
  const unscheduledReceivables = Math.max(
    0,
    totalReceivables - pendingIncomingChequesTotal - pendingInstallmentsTotal
  );
  const collRate =
    typeof params.receivablesCollectionRatePct === 'number'
      ? Math.max(0, Math.min(100, params.receivablesCollectionRatePct)) / 100
      : 0.6;
  const expectedCollectionPool = roundMoney(unscheduledReceivables * collRate);
  if (expectedCollectionPool > 0) {
    // Spread across weeks 1..4 (25% each)
    const perWeek = roundMoney(expectedCollectionPool / 4);
    for (let i = 0; i < 4; i++) {
      weekMeta[i].customerCollections = perWeek;
    }
  }

  // Unscheduled Supplier Payables
  const totalSupplierPayables = params.customers
    .filter((c) => c.type === 'supplier' && c.balance > 0)
    .reduce((s, c) => s + c.balance, 0);
  const unscheduledPayables = Math.max(
    0,
    totalSupplierPayables - pendingOutgoingChequesTotal
  );
  const payRate =
    typeof params.payablesSettlementRatePct === 'number'
      ? Math.max(0, Math.min(100, params.payablesSettlementRatePct)) / 100
      : 0.5;
  const expectedPayablePool = roundMoney(unscheduledPayables * payRate);
  if (expectedPayablePool > 0) {
    // Allocate supplier payments into Weeks 2, 4, 6
    const part = roundMoney(expectedPayablePool / 3);
    weekMeta[1].supplierPayables = part;
    weekMeta[3].supplierPayables = part;
    weekMeta[5].supplierPayables = roundMoney(expectedPayablePool - part * 2);
  }

  // Baseline weekly cash sales (last 30 days)
  const includeCashSales = params.includeBaselineCashSales !== false;
  if (includeCashSales) {
    const thirtyDaysAgo = startMs - 30 * 86400000;
    const recentCashPaid = params.invoices
      .filter((i) => new Date(i.createdAt).getTime() >= thirtyDaysAgo)
      .reduce((s, i) => s + i.paidAmount, 0);
    const weeklyCashAvg = roundMoney(recentCashPaid / 4.28);
    if (weeklyCashAvg > 0) {
      weekMeta.forEach((w) => {
        w.projectedCashSales = weeklyCashAvg;
      });
    }
  }

  // Fixed Recurring Operating Expenses + Monthly Salaries
  const activePayroll = params.employees
    .filter((e) => e.active)
    .reduce((s, e) => s + e.baseSalary, 0);
  const currentMonthIso = new Date(startMs).toISOString().slice(0, 7);
  const nonSalaryOpEx = params.expenses
    .filter((e) => e.date.slice(0, 7) === currentMonthIso && e.category !== 'salaries')
    .reduce((s, e) => s + e.amount, 0);
  const weeklyOpEx = roundMoney((nonSalaryOpEx || 2000) / 4);

  weekMeta.forEach((w, idx) => {
    // Payroll runs at weeks 4 and 8 (month-end cycles)
    const payrollThisWeek = idx === 3 || idx === 7 ? roundMoney(activePayroll) : 0;
    w.fixedExpenses = roundMoney(weeklyOpEx + payrollThisWeek);
  });

  // Compute running balance
  let running = startingBalance;
  const minAlert = roundMoney(Math.max(0, params.minTreasuryAlertBalance || 0));
  let lowestBalance = startingBalance;
  let lowestWeekLabel = 'الرصيد الافتتاحي';
  let weeksWithAlert = 0;
  let totalProjectedInflow = 0;
  let totalProjectedOutflow = 0;

  const weeks: CashFlowWeekRow[] = weekMeta.map((w) => {
    const openingBalance = roundMoney(running);
    const totalInflow = roundMoney(
      w.incomingCheques +
        w.installmentsDue +
        w.customerCollections +
        w.projectedCashSales
    );
    const totalOutflow = roundMoney(
      w.outgoingCheques + w.supplierPayables + w.fixedExpenses
    );
    const netFlow = roundMoney(totalInflow - totalOutflow);
    const closingBalance = roundMoney(openingBalance + netFlow);
    running = closingBalance;

    totalProjectedInflow = roundMoney(totalProjectedInflow + totalInflow);
    totalProjectedOutflow = roundMoney(totalProjectedOutflow + totalOutflow);

    const belowThreshold = closingBalance < minAlert;
    if (belowThreshold) weeksWithAlert += 1;
    if (closingBalance < lowestBalance) {
      lowestBalance = closingBalance;
      lowestWeekLabel = w.label;
    }

    return {
      weekNumber: w.weekNumber,
      label: w.label,
      startDate: w.startDate,
      endDate: w.endDate,
      openingBalance,
      incomingCheques: w.incomingCheques,
      installmentsDue: w.installmentsDue,
      customerCollections: w.customerCollections,
      projectedCashSales: w.projectedCashSales,
      totalInflow,
      outgoingCheques: w.outgoingCheques,
      supplierPayables: w.supplierPayables,
      fixedExpenses: w.fixedExpenses,
      totalOutflow,
      netFlow,
      closingBalance,
      belowThreshold,
    };
  });

  return {
    startingBalance,
    minAlertBalance: minAlert,
    lowestBalance: roundMoney(lowestBalance),
    lowestWeekLabel,
    weeksWithAlert,
    totalProjectedInflow,
    totalProjectedOutflow,
    endingBalance: roundMoney(running),
    weeks,
  };
}

// ============================================================================
// 4. Periodic Partner Report (Monthly Share Price, Equity Value & Dividends)
// ============================================================================

export interface PartnerMonthlyReport {
  month: string;
  holderId: 'owner' | string;
  holderName: string;
  phone: string;
  isOwner: boolean;
  shares: number;
  totalShares: number;
  ownershipPercent: number;
  entrySharePrice: number;
  monthStartSharePrice: number;
  currentSharePrice: number;
  sharePriceChangeAmount: number;
  sharePriceChangePct: number;
  companyEquity: number;
  paidCapital: number;
  currentStakeValue: number;
  unrealizedCapitalGain: number;
  monthDistributedProfits: number;
  cumulativeDistributedProfits: number;
  totalEconomicReturn: number;
  roiPct: number;
  whatsappMessage: string;
}

export function buildMonthlyPartnerReport(params: {
  month: string;
  holderId: 'owner' | string;
  storeName: string;
  currency: string;
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  salesReturns?: SalesReturn[];
  purchaseInvoices: PurchaseInvoice[];
  purchaseReturns?: PurchaseReturn[];
  treasuryOpeningBalance: number;
  treasuryTransactions: TreasuryTransaction[];
  ownerName: string;
  ownerShares: number;
  ownerDistributedProfits: number;
  partners: Partner[];
  profitDistributions: ProfitDistribution[];
  sharePriceHistory: SharePricePoint[];
  otherLiabilities?: number;
  valuationMethod?: 'cost' | 'sell' | 'midpoint';
  valuationMidpointPercent?: number;
  goodwillAmount?: number;
}): PartnerMonthlyReport {
  const month = params.month || new Date().toISOString().slice(0, 7);
  const val = computeCompanyValuation({
    products: params.products,
    customers: params.customers,
    invoices: params.invoices,
    salesReturns: params.salesReturns,
    purchaseInvoices: params.purchaseInvoices,
    purchaseReturns: params.purchaseReturns,
    treasuryOpeningBalance: params.treasuryOpeningBalance,
    treasuryTransactions: params.treasuryTransactions,
    ownerShares: params.ownerShares,
    partners: params.partners,
    otherLiabilities: params.otherLiabilities,
    valuationMethod: params.valuationMethod,
    valuationMidpointPercent: params.valuationMidpointPercent,
    goodwillAmount: params.goodwillAmount,
  });

  const sortedHistory = [...params.sharePriceHistory].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  const beforeMonth = sortedHistory.filter((h) => h.date.slice(0, 7) < month);
  const inMonth = sortedHistory.filter((h) => h.date.slice(0, 7) === month);

  const monthStartSharePrice = roundMoney(
    beforeMonth.length > 0
      ? beforeMonth[beforeMonth.length - 1].sharePrice
      : inMonth.length > 0
        ? inMonth[0].sharePrice
        : val.sharePrice
  );

  const currentMonthIso = new Date().toISOString().slice(0, 7);
  const currentSharePrice = roundMoney(
    month === currentMonthIso || inMonth.length === 0
      ? val.sharePrice
      : inMonth[inMonth.length - 1].sharePrice
  );

  const sharePriceChangeAmount = roundMoney(currentSharePrice - monthStartSharePrice);
  const sharePriceChangePct =
    monthStartSharePrice > 0
      ? roundMoney((sharePriceChangeAmount / monthStartSharePrice) * 100)
      : 0;

  const isOwner = params.holderId === 'owner';
  const targetPartner = isOwner
    ? null
    : params.partners.find((p) => p.id === params.holderId) || null;

  const shares = isOwner ? params.ownerShares : targetPartner?.shares || 0;
  const ownershipPercent =
    val.totalShares > 0 ? roundMoney((shares / val.totalShares) * 100) : 0;

  const entrySharePrice = isOwner
    ? sortedHistory[0]?.sharePrice || val.sharePrice
    : targetPartner?.entrySharePrice || val.sharePrice;
  const paidCapital = isOwner
    ? roundMoney(shares * entrySharePrice)
    : roundMoney(targetPartner?.paidAmount || 0);

  const currentStakeValue = roundMoney(shares * currentSharePrice);
  const unrealizedCapitalGain = roundMoney(currentStakeValue - paidCapital);

  const monthDistributedProfits = roundMoney(
    params.profitDistributions
      .filter((d) => d.date.slice(0, 7) === month)
      .reduce((sum, d) => {
        if (isOwner) return sum + d.ownerAmount;
        const alloc = d.allocations.find((a) => a.partnerId === params.holderId);
        return sum + (alloc?.amount || 0);
      }, 0)
  );

  const cumulativeDistributedProfits = roundMoney(
    isOwner
      ? params.ownerDistributedProfits
      : targetPartner?.distributedProfits || 0
  );

  const totalEconomicReturn = roundMoney(
    unrealizedCapitalGain + cumulativeDistributedProfits
  );
  const roiPct =
    paidCapital > 0 ? roundMoney((totalEconomicReturn / paidCapital) * 100) : 0;

  const holderName = isOwner ? params.ownerName : targetPartner?.name || 'الشريك';
  const cur = params.currency || 'ج.م';
  const changePrefix = sharePriceChangeAmount >= 0 ? '+' : '';

  const whatsappMessage = [
    `التقرير الدوري للشركاء — ${params.storeName} (${month})`,
    `الأستاذ/ ${holderName}`,
    `• عدد الأسهم: ${shares} سهم (${ownershipPercent}%)`,
    `• سعر السهم الحالي: ${currentSharePrice} ${cur} (${changePrefix}${sharePriceChangePct}% عن بداية الشهر)`,
    `• القيمة الحالية للحصة: ${currentStakeValue} ${cur}`,
    `• أرباح موزعة خلال الشهر: ${monthDistributedProfits} ${cur}`,
    `• إجمالي الأرباح الموزعة التراكمية: ${cumulativeDistributedProfits} ${cur}`,
  ].join('\n');

  return {
    month,
    holderId: params.holderId,
    holderName,
    phone: targetPartner?.phone || '',
    isOwner,
    shares,
    totalShares: val.totalShares,
    ownershipPercent,
    entrySharePrice: roundMoney(entrySharePrice),
    monthStartSharePrice,
    currentSharePrice,
    sharePriceChangeAmount,
    sharePriceChangePct,
    companyEquity: val.companyEquity,
    paidCapital,
    currentStakeValue,
    unrealizedCapitalGain,
    monthDistributedProfits,
    cumulativeDistributedProfits,
    totalEconomicReturn,
    roiPct,
    whatsappMessage,
  };
}

// ============================================================================
// 5. Executive Widget Order Helpers
// ============================================================================

export function normalizeExecutiveWidgets(
  saved?: ExecutiveWidgetConfig[]
): ExecutiveWidgetConfig[] {
  const baseMap = new Map<ExecutiveWidgetId, ExecutiveWidgetConfig>(
    DEFAULT_EXECUTIVE_WIDGETS.map((w) => [w.id, { ...w }])
  );
  if (Array.isArray(saved) && saved.length > 0) {
    saved.forEach((item) => {
      if (baseMap.has(item.id)) {
        baseMap.set(item.id, {
          id: item.id,
          visible: Boolean(item.visible),
          order: Number(item.order) || 99,
        });
      }
    });
  }
  return Array.from(baseMap.values()).sort((a, b) => a.order - b.order);
}

// ============================================================================
// 6. Comprehensive Live Formula Audit (Actual Store Numbers)
// ============================================================================

export interface LiveFormulaAuditCheck {
  id: string;
  category: string;
  title: string;
  formulaText: string;
  actualValueText: string;
  expectedValueText: string;
  passed: boolean;
  navTab: NavTab;
}

export function runComprehensiveFormulaAudit(store: StoreState): LiveFormulaAuditCheck[] {
  const integrity = runDataIntegrityAudit(store);
  const cur = store.settings.currency || 'ج.م';

  // 1. Double-entry Trial Balance
  const totalDebit = roundMoney(
    (store.journalEntries || []).reduce((s, e) => s + e.totalDebit, 0)
  );
  const totalCredit = roundMoney(
    (store.journalEntries || []).reduce((s, e) => s + e.totalCredit, 0)
  );
  const trialDiff = Math.abs(totalDebit - totalCredit);

  // 2. Treasury equation
  const totalIn = roundMoney(
    store.treasuryTransactions
      .filter((t) => t.type === 'in')
      .reduce((s, t) => s + t.amount, 0)
  );
  const totalOut = roundMoney(
    store.treasuryTransactions
      .filter((t) => t.type === 'out')
      .reduce((s, t) => s + t.amount, 0)
  );
  const expectedTreasury = roundMoney(store.treasuryOpeningBalance + totalIn - totalOut);

  // 3. Valuation & Equity / Shares identity
  const val = computeCompanyValuation({
    products: store.products,
    customers: store.customers,
    invoices: store.invoices,
    salesReturns: store.salesReturns,
    purchaseInvoices: store.purchaseInvoices,
    purchaseReturns: store.purchaseReturns,
    treasuryOpeningBalance: store.treasuryOpeningBalance,
    treasuryTransactions: store.treasuryTransactions,
    ownerShares: store.ownerShares,
    partners: store.partners,
    otherLiabilities: store.otherLiabilities,
    valuationMethod: store.settings.inventoryValuationMethod,
    valuationMidpointPercent: store.settings.valuationMidpointPercent,
    goodwillAmount: store.settings.goodwillAmount,
  });
  const reconstructedEquity = roundMoney(
    val.inventoryValuation + val.treasuryBalance + val.receivables + val.goodwillAmount - val.payables
  );
  const equityMatch = Math.abs(reconstructedEquity - val.companyEquity) <= 0.05;
  const activePartnersShares = store.partners
    .filter((p) => p.status === 'active')
    .reduce((s, p) => s + p.shares, 0);
  const sharesMatch = store.ownerShares + activePartnersShares === val.totalShares;

  // 4. VAT consistency
  const vat = computeVatSummary({
    invoices: store.invoices,
    salesReturns: store.salesReturns,
    purchaseInvoices: store.purchaseInvoices,
    purchaseReturns: store.purchaseReturns,
    treasuryTransactions: store.treasuryTransactions,
  });
  const expectedVatLiab = roundMoney(
    Math.max(0, vat.netOutputVat - vat.netInputVat - vat.vatRemitted)
  );
  const vatMatch = Math.abs(expectedVatLiab - vat.vatLiability) <= 0.01;

  // 5. Budget consistency
  const curMonth = new Date().toISOString().slice(0, 7);
  const budgetEval = evaluateMonthlyBudget({
    month: curMonth,
    products: store.products,
    invoices: store.invoices,
    salesReturns: store.salesReturns,
    expenses: store.expenses,
    budgetPlan: store.settings.budgetPlan,
  });
  const sumDeptSales = roundMoney(
    budgetEval.departments.reduce((s, d) => s + d.actualSales, 0)
  );
  const budgetMatch = Math.abs(sumDeptSales - budgetEval.totalActualSales) <= 0.05;

  // 6. Break-even mathematical check (BE * CM_ratio === FixedCosts within 1.5 rounding)
  const be = computeBreakEvenAnalysis({
    month: curMonth,
    products: store.products,
    invoices: store.invoices,
    salesReturns: store.salesReturns,
    expenses: store.expenses,
  });
  const beCheckVal = roundMoney(be.breakEvenRevenue * (be.contributionMarginRatioPct / 100));
  const beMatch =
    be.fixedCosts === 0 ||
    Math.abs(beCheckVal - be.fixedCosts) <= Math.max(5, be.fixedCosts * 0.01);

  // 7. 8-Week Cash Flow continuity check
  const cf = computeCashFlowForecast({
    treasuryOpeningBalance: store.treasuryOpeningBalance,
    treasuryTransactions: store.treasuryTransactions,
    cheques: store.cheques,
    installmentPlans: store.installmentPlans,
    customers: store.customers,
    invoices: store.invoices,
    expenses: store.expenses,
    employees: store.employees,
    minTreasuryAlertBalance: store.settings.budgetPlan?.minTreasuryAlertBalance || 15000,
  });
  const cfContinuous = cf.weeks.every((w, i) => {
    const rowValid =
      Math.abs(roundMoney(w.openingBalance + w.totalInflow - w.totalOutflow) - w.closingBalance) <=
      0.02;
    const nextValid =
      i === cf.weeks.length - 1 ||
      Math.abs(w.closingBalance - cf.weeks[i + 1].openingBalance) <= 0.02;
    return rowValid && nextValid;
  });

  // 8. Stock / Party integrity from Phase 7 engine
  const stockIssues =
    integrity.checks.find((c) => c.key === 'inventory')?.issueCount ?? 0;
  const partyIssues =
    integrity.checks.find((c) => c.key === 'parties')?.issueCount ?? 0;
  const negIssues =
    integrity.checks.find((c) => c.key === 'sanity')?.issueCount ?? 0;
  const journalCheckPassed =
    integrity.checks.find((c) => c.key === 'journal')?.passed ?? true;

  return [
    {
      id: 'audit-trial-balance',
      category: 'المحاسبة المزدوجة',
      title: 'تطابق ميزان المراجعة (مدين = دائن)',
      formulaText: 'مجموع المدين في كل القيود = مجموع الدائن',
      actualValueText: `${totalDebit.toFixed(2)} ${cur}`,
      expectedValueText: `${totalCredit.toFixed(2)} ${cur}`,
      passed: trialDiff <= 0.05 && journalCheckPassed,
      navTab: 'journalLedger',
    },
    {
      id: 'audit-treasury',
      category: 'الخزينة والسيولة',
      title: 'تطابق رصيد الخزينة الفعلي',
      formulaText: 'الافتتاحي + إجمالي القبض - إجمالي الصرف',
      actualValueText: `${val.treasuryBalance.toFixed(2)} ${cur}`,
      expectedValueText: `${expectedTreasury.toFixed(2)} ${cur}`,
      passed: Math.abs(val.treasuryBalance - expectedTreasury) <= 0.01,
      navTab: 'treasury',
    },
    {
      id: 'audit-equity',
      category: 'الشركاء والأسهم',
      title: 'معادلة صافي قيمة الشركة وتوزيع الأسهم',
      formulaText: 'المخزون بالتكلفة + الخزينة + لنا - علينا',
      actualValueText: `${val.companyEquity.toFixed(2)} ${cur} (${val.totalShares} سهم)`,
      expectedValueText: `${reconstructedEquity.toFixed(2)} ${cur} (${store.ownerShares + activePartnersShares} سهم)`,
      passed: equityMatch && sharesMatch,
      navTab: 'partners',
    },
    {
      id: 'audit-vat',
      category: 'الضرائب',
      title: 'صافي التزام ضريبة القيمة المضافة',
      formulaText: 'صافي مخرجات البيع - صافي مدخلات الشراء - المسدد',
      actualValueText: `${vat.vatLiability.toFixed(2)} ${cur}`,
      expectedValueText: `${expectedVatLiab.toFixed(2)} ${cur}`,
      passed: vatMatch,
      navTab: 'taxes',
    },
    {
      id: 'audit-inventory',
      category: 'المخزون',
      title: 'مطابقة أرصدة الأصناف وحركات المستودعات',
      formulaText: 'رصيد الصنف الإجمالي = مجموع أرصدة المخازن',
      actualValueText: `${stockIssues} اختلاف`,
      expectedValueText: '0 اختلاف',
      passed: stockIssues === 0,
      navTab: 'dataIntegrity',
    },
    {
      id: 'audit-parties',
      category: 'العملاء والموردين',
      title: 'تطابق أرصدة العملاء والموردين مع كشوف الحساب',
      formulaText: 'الرصيد الحالي = الافتتاحي + الفواتير - السداد - المرتجعات',
      actualValueText: `${partyIssues} فرق`,
      expectedValueText: '0 فرق',
      passed: partyIssues === 0,
      navTab: 'customers',
    },
    {
      id: 'audit-negative',
      category: 'سلامة المدخلات',
      title: 'خلو النظام من القيم السالبة غير المنطقية',
      formulaText: 'المخزون والأسعار والكميات >= 0',
      actualValueText: `${negIssues} مخالفة`,
      expectedValueText: '0 مخالفة',
      passed: negIssues === 0,
      navTab: 'dataIntegrity',
    },
    {
      id: 'audit-budget',
      category: 'الميزانية والتخطيط',
      title: 'تجميع مبيعات الأقسام الشهري',
      formulaText: 'مجموع مبيعات الـ6 أقسام = إجمالي المبيعات الصافية للشهر',
      actualValueText: `${sumDeptSales.toFixed(2)} ${cur}`,
      expectedValueText: `${budgetEval.totalActualSales.toFixed(2)} ${cur}`,
      passed: budgetMatch,
      navTab: 'budgetPlanning',
    },
    {
      id: 'audit-breakeven',
      category: 'تحليل الربحية',
      title: 'معادلة نقطة التعادل الشهرية (Break-Even)',
      formulaText: 'نقطة التعادل × نسبة هامش المساهمة ≈ التكاليف الثابتة',
      actualValueText: `${beCheckVal.toFixed(2)} ${cur}`,
      expectedValueText: `${be.fixedCosts.toFixed(2)} ${cur}`,
      passed: beMatch,
      navTab: 'profitabilityDeep',
    },
    {
      id: 'audit-cashflow',
      category: 'التدفق النقدي',
      title: 'استمرارية الرصيد المرحّل للـ8 أسابيع',
      formulaText: 'الرصيد الختامي للأسبوع (ن) = الافتتاحي للأسبوع (ن+1)',
      actualValueText: `${cf.endingBalance.toFixed(2)} ${cur}`,
      expectedValueText: `الأدنى: ${cf.lowestBalance.toFixed(2)} ${cur}`,
      passed: cfContinuous,
      navTab: 'cashFlowForecast',
    },
  ];
}
