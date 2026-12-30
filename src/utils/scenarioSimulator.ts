import { INITIAL_STORE_STATE } from '../data/seedData';
import {
  Customer,
  Invoice,
  Product,
  PurchaseInvoice,
  ReceiptVoucher,
  SalesReturn,
  StockAdjustment,
  StocktakeSession,
  StoreState,
} from '../types/store';
import {
  computeTrialBalance,
  createPartnerEntryJournalEntry,
  createProfitDistributionJournalEntry,
  createPurchaseJournalEntry,
  createReceiptJournalEntry,
  createSaleJournalEntry,
  createSalesReturnJournalEntry,
  createStockAdjustmentJournalEntry,
  generateBaselineJournalEntries,
} from './accounting';
import { IntegrityAuditReport, runDataIntegrityAudit } from './integrity';
import { roundMoney } from './rounding';
import { computeCompanyValuation } from './valuation';

export interface ScenarioStepSnapshot {
  stepNumber: number;
  title: string;
  actionSummary: string;
  inventoryCost: number;
  treasuryBalance: number;
  receivables: number;
  payables: number;
  companyEquity: number;
  totalShares: number;
  sharePrice: number;
  trialBalanceDebit: number;
  trialBalanceCredit: number;
  trialBalanced: boolean;
}

export interface FullLifecycleScenarioResult {
  steps: ScenarioStepSnapshot[];
  finalState: StoreState;
  integrityReport: IntegrityAuditReport;
  netOperatingProfit: number;
  passed: boolean;
}

export function runFullLifecycleScenario(): FullLifecycleScenarioResult {
  const now = (minsOffset: number) =>
    new Date(Date.UTC(2026, 11, 14, 9, minsOffset, 0)).toISOString();

  const p1: Product = {
    id: 'sim-p1',
    barcode: '622000100001',
    name: 'ماسورة PVC 1 بوصة',
    category: 'plumbing',
    unit: 'متر',
    purchasePrice: 500,
    sellPrice: 700,
    wholesalePrice: 650,
    stock: 100,
    minStock: 10,
    artwork: 'pvc_pipe',
  };
  const p2: Product = {
    id: 'sim-p2',
    barcode: '622000100002',
    name: 'كابل كهرباء 4 مم',
    category: 'electrical',
    unit: 'لفة',
    purchasePrice: 1000,
    sellPrice: 1300,
    wholesalePrice: 1200,
    stock: 0,
    minStock: 5,
    artwork: 'wire_coil',
  };

  const supplier: Customer = {
    id: 'sim-sup-1',
    name: 'مصنع النيل للكابلات',
    type: 'supplier',
    phone: '01000000001',
    openingBalance: 0,
    balance: 0,
    creditLimit: 100000,
    lastActivity: now(0),
  };
  const customer: Customer = {
    id: 'sim-cust-1',
    name: 'شركة النهضة للمقاولات',
    type: 'contractor',
    phone: '01000000002',
    openingBalance: 0,
    balance: 0,
    creditLimit: 50000,
    lastActivity: now(0),
  };

  let state: StoreState = {
    ...INITIAL_STORE_STATE,
    products: [p1, p2],
    customers: [supplier, customer],
    invoices: [],
    heldInvoices: [],
    salesReturns: [],
    quotations: [],
    cheques: [],
    installmentPlans: [],
    purchaseOrders: [],
    cashierShifts: [],
    partnerWithdrawals: [],
    payments: [],
    receiptVouchers: [],
    employees: [],
    disbursements: [],
    warehouses: [
      {
        id: 'wh-main',
        name: 'المخزن الرئيسي',
        type: 'main',
        location: 'القاهرة',
        manager: 'المدير',
      },
    ],
    warehouseStocks: {
      'wh-main': {
        'sim-p1': 100,
        'sim-p2': 0,
      },
    },
    stockTransfers: [],
    stocktakes: [],
    stockAdjustments: [],
    expenses: [],
    purchaseInvoices: [],
    purchaseReturns: [],
    treasuryOpeningBalance: 50000,
    treasuryTransactions: [],
    dailyClosings: [],
    auditLogs: [],
    ownerName: 'أحمد علي',
    ownerShares: 1000,
    ownerDistributedProfits: 0,
    partners: [],
    profitDistributions: [],
    sharePriceHistory: [],
    otherLiabilities: 0,
    settings: {
      ...INITIAL_STORE_STATE.settings,
      vatEnabled: false,
      vatRate: 0,
    },
    journalEntries: [],
    nextJournalNumber: 1,
    branches: [
      {
        id: 'br-main',
        name: 'الفرع الرئيسي',
        code: 'BR-01',
        warehouseId: 'wh-main',
        location: 'القاهرة',
        phone: '01000000000',
        managerName: 'أحمد علي',
        treasuryOpeningBalance: 50000,
        userIds: [],
        isMain: true,
        active: true,
      },
    ],
    activeBranchId: 'all',
  };

  const baseline = generateBaselineJournalEntries(state);
  state.journalEntries = baseline.entries;
  state.nextJournalNumber = baseline.nextJournalNumber;

  const steps: ScenarioStepSnapshot[] = [];
  const capture = (stepNumber: number, title: string, actionSummary: string) => {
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
    const tb = computeTrialBalance(state.journalEntries);
    steps.push({
      stepNumber,
      title,
      actionSummary,
      inventoryCost: val.inventoryCost,
      treasuryBalance: val.treasuryBalance,
      receivables: val.receivables,
      payables: val.payables,
      companyEquity: val.companyEquity,
      totalShares: val.totalShares,
      sharePrice: val.sharePrice,
      trialBalanceDebit: tb.totalDebit,
      trialBalanceCredit: tb.totalCredit,
      trialBalanced: tb.isBalanced,
    });
  };

  // Step 1: شراء (Purchase 40 cables @ 1,000 = 40,000; paid 15,000, remaining 25,000)
  const pur: PurchaseInvoice = {
    id: 'sim-pur-1',
    purchaseNumber: 1,
    supplierInvoiceNumber: 'SUP-01',
    supplierId: supplier.id,
    supplierName: supplier.name,
    date: now(10),
    additionType: 'new_purchase',
    items: [
      {
        productId: p2.id,
        barcode: p2.barcode,
        name: p2.name,
        unit: p2.unit,
        quantity: 40,
        unitCost: 1000,
        discount: 0,
        lineTotal: 40000,
      },
    ],
    subtotal: 40000,
    discount: 0,
    taxRate: 0,
    taxAmount: 0,
    total: 40000,
    paymentMethod: 'partial',
    paidAmount: 15000,
    remainingAmount: 25000,
    branchId: 'br-main',
    createdBy: 'أحمد علي',
  };
  state = {
    ...state,
    products: state.products.map((p) =>
      p.id === p2.id ? { ...p, stock: p.stock + 40 } : p
    ),
    warehouseStocks: {
      ...state.warehouseStocks,
      'wh-main': {
        ...state.warehouseStocks['wh-main'],
        'sim-p2': 40,
      },
    },
    customers: state.customers.map((c) =>
      c.id === supplier.id ? { ...c, balance: c.balance + 25000 } : c
    ),
    purchaseInvoices: [pur, ...state.purchaseInvoices],
    treasuryTransactions: [
      {
        id: 'sim-tr-pur-1',
        date: now(10),
        type: 'out',
        source: 'purchase',
        title: 'دفعة فاتورة شراء #1',
        amount: 15000,
        reference: '#1',
        actor: 'أحمد علي',
        branchId: 'br-main',
      },
      ...state.treasuryTransactions,
    ],
    journalEntries: [
      createPurchaseJournalEntry(pur, state.nextJournalNumber, 'أحمد علي'),
      ...state.journalEntries,
    ],
    nextJournalNumber: state.nextJournalNumber + 1,
  };
  capture(
    1,
    'شراء بضاعة للمخزون',
    'شراء 40 لفة كابل × 1,000 = 40,000 ج.م (مدفوع 15,000 نقداً وآجل 25,000)'
  );

  // Step 2: بيع (Sell 20 pipes @ 700 + 10 cables @ 1,300 = 27,000; cash 7,000 + credit 20,000)
  const inv: Invoice = {
    id: 'sim-inv-1',
    invoiceNumber: 1,
    createdAt: now(20),
    customerId: customer.id,
    customerName: customer.name,
    items: [
      {
        productId: p1.id,
        barcode: p1.barcode,
        name: p1.name,
        unit: p1.unit,
        sellPrice: 700,
        purchasePrice: 500,
        quantity: 20,
        artwork: p1.artwork,
      },
      {
        productId: p2.id,
        barcode: p2.barcode,
        name: p2.name,
        unit: p2.unit,
        sellPrice: 1300,
        purchasePrice: 1000,
        quantity: 10,
        artwork: p2.artwork,
      },
    ],
    subtotal: 27000,
    discount: 0,
    taxRate: 0,
    taxAmount: 0,
    total: 27000,
    paymentMethod: 'credit',
    paidAmount: 7000,
    remainingAmount: 20000,
    cashierName: 'أحمد علي',
    branchId: 'br-main',
  };
  state = {
    ...state,
    products: state.products.map((p) => {
      if (p.id === p1.id) return { ...p, stock: p.stock - 20 };
      if (p.id === p2.id) return { ...p, stock: p.stock - 10 };
      return p;
    }),
    warehouseStocks: {
      ...state.warehouseStocks,
      'wh-main': {
        'sim-p1': 80,
        'sim-p2': 30,
      },
    },
    customers: state.customers.map((c) =>
      c.id === customer.id ? { ...c, balance: c.balance + 20000 } : c
    ),
    invoices: [inv, ...state.invoices],
    treasuryTransactions: [
      {
        id: 'sim-tr-sale-1',
        date: now(20),
        type: 'in',
        source: 'sale',
        title: 'تحصيل جزئي فاتورة #1',
        amount: 7000,
        reference: '#1',
        actor: 'أحمد علي',
        branchId: 'br-main',
      },
      ...state.treasuryTransactions,
    ],
    journalEntries: [
      createSaleJournalEntry(inv, state.nextJournalNumber, 'أحمد علي'),
      ...state.journalEntries,
    ],
    nextJournalNumber: state.nextJournalNumber + 1,
  };
  capture(
    2,
    'بيع بضاعة للعميل',
    'بيع 20 ماسورة و10 لفات بقيمة 27,000 ج.م (تحصيل 7,000 نقداً وآجل 20,000 · هامش ربح +7,000)'
  );

  // Step 3: مرتجع (Sales return 2 cables @ 1,300 = 2,600 via reduce_balance)
  const sr: SalesReturn = {
    id: 'sim-sr-1',
    returnNumber: 1,
    invoiceId: inv.id,
    invoiceNumber: inv.invoiceNumber,
    customerId: customer.id,
    customerName: customer.name,
    date: now(30),
    items: [
      {
        productId: p2.id,
        name: p2.name,
        unit: p2.unit,
        quantity: 2,
        unitPrice: 1300,
        purchasePrice: 1000,
        lineTotal: 2600,
      },
    ],
    taxAmount: 0,
    total: 2600,
    reason: 'كمية زائدة عن المشروع',
    settlementMethod: 'reduce_balance',
    branchId: 'br-main',
    createdBy: 'أحمد علي',
  };
  state = {
    ...state,
    products: state.products.map((p) =>
      p.id === p2.id ? { ...p, stock: p.stock + 2 } : p
    ),
    warehouseStocks: {
      ...state.warehouseStocks,
      'wh-main': {
        ...state.warehouseStocks['wh-main'],
        'sim-p2': 32,
      },
    },
    customers: state.customers.map((c) =>
      c.id === customer.id ? { ...c, balance: roundMoney(c.balance - 2600) } : c
    ),
    invoices: state.invoices.map((i) =>
      i.id === inv.id
        ? { ...i, remainingAmount: roundMoney(i.remainingAmount - 2600) }
        : i
    ),
    salesReturns: [sr, ...state.salesReturns],
    journalEntries: [
      createSalesReturnJournalEntry(sr, state.nextJournalNumber, 'أحمد علي'),
      ...state.journalEntries,
    ],
    nextJournalNumber: state.nextJournalNumber + 1,
  };
  capture(
    3,
    'مرتجع مبيعات',
    'رد 2 لفة كابل بقيمة 2,600 ج.م خصماً من حساب العميل (استعادة تكلفة 2,000 وتراجع ربح 600)'
  );

  // Step 4: قبض (Receipt 12,400 from customer allocated to inv-1)
  const rv: ReceiptVoucher = {
    id: 'sim-rv-1',
    receiptNumber: 1,
    customerId: customer.id,
    customerName: customer.name,
    amount: 12400,
    date: now(40),
    method: 'cash',
    allocations: [
      {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        allocatedAmount: 12400,
        invoiceTotal: inv.total,
        remainingAfter: 5000,
      },
    ],
    unallocatedToOpening: 0,
    note: 'تحصيل دفعة نقدية من المستحق',
    branchId: 'br-main',
    createdBy: 'أحمد علي',
  };
  state = {
    ...state,
    customers: state.customers.map((c) =>
      c.id === customer.id ? { ...c, balance: roundMoney(c.balance - 12400) } : c
    ),
    invoices: state.invoices.map((i) =>
      i.id === inv.id
        ? {
            ...i,
            paidAmount: roundMoney(i.paidAmount + 12400),
            remainingAmount: 5000,
          }
        : i
    ),
    receiptVouchers: [rv, ...state.receiptVouchers],
    treasuryTransactions: [
      {
        id: 'sim-tr-rv-1',
        date: now(40),
        type: 'in',
        source: 'customer_payment',
        title: 'تحصيل إيصال قبض #1',
        amount: 12400,
        reference: 'RV-1',
        actor: 'أحمد علي',
        branchId: 'br-main',
      },
      ...state.treasuryTransactions,
    ],
    journalEntries: [
      createReceiptJournalEntry(rv, state.nextJournalNumber, 'أحمد علي'),
      ...state.journalEntries,
    ],
    nextJournalNumber: state.nextJournalNumber + 1,
  };
  capture(
    4,
    'سند قبض من العميل',
    'تحصيل 12,400 ج.م نقداً من العميل وإيداعها بالخزينة (رصيد العميل يتقلص إلى 5,000)'
  );

  // Step 5: جرد (Stocktake finds 79 instead of 80 for p1 -> shortage 1 * 500 = -500)
  const stocktake: StocktakeSession = {
    id: 'sim-st-1',
    stocktakeNumber: 1,
    date: now(50),
    warehouseId: 'wh-main',
    warehouseName: 'المخزن الرئيسي',
    categoryFilter: 'plumbing',
    items: [
      {
        productId: p1.id,
        barcode: p1.barcode,
        name: p1.name,
        category: p1.category,
        unit: p1.unit,
        bookQty: 80,
        countedQty: 79,
        diffQty: -1,
        unitCost: 500,
        diffValue: -500,
      },
    ],
    totalVarianceValue: -500,
    status: 'settled',
    settledAt: now(50),
    adjustmentId: 'sim-adj-1',
    branchId: 'br-main',
    createdBy: 'أحمد علي',
  };
  const adj: StockAdjustment = {
    id: 'sim-adj-1',
    adjustmentNumber: 1,
    date: now(50),
    warehouseId: 'wh-main',
    warehouseName: 'المخزن الرئيسي',
    stocktakeId: stocktake.id,
    stocktakeNumber: 1,
    reason: 'عجز قطعة تالفة أثناء الجرد',
    items: [
      {
        productId: p1.id,
        name: p1.name,
        unit: p1.unit,
        bookQty: 80,
        adjustedQty: 79,
        diffQty: -1,
        unitCost: 500,
        diffValue: -500,
      },
    ],
    totalVarianceValue: -500,
    createdBy: 'أحمد علي',
  };
  state = {
    ...state,
    products: state.products.map((p) =>
      p.id === p1.id ? { ...p, stock: 79 } : p
    ),
    warehouseStocks: {
      ...state.warehouseStocks,
      'wh-main': {
        ...state.warehouseStocks['wh-main'],
        'sim-p1': 79,
      },
    },
    stocktakes: [stocktake, ...state.stocktakes],
    stockAdjustments: [adj, ...state.stockAdjustments],
    journalEntries: [
      createStockAdjustmentJournalEntry(adj, state.nextJournalNumber, 'أحمد علي'),
      ...state.journalEntries,
    ],
    nextJournalNumber: state.nextJournalNumber + 1,
  };
  capture(
    5,
    'جرد وتسوية مخزنية',
    'رصد عجز ماسورة واحدة بالتكلفة (-500 ج.م) وتسوية رصيد المخزون من 80 إلى 79'
  );

  // Step 6: دخول شريك (Partner enters with 26,475 cash at share price 105.90 => 250 shares)
  const valBeforePartner = computeCompanyValuation({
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
  const newPartnerPaid = roundMoney(250 * valBeforePartner.sharePrice); // 26,475.00
  const partnerObj = {
    id: 'sim-part-1',
    name: 'م. خالد الشريك',
    entryDate: now(60),
    paidAmount: newPartnerPaid,
    entrySharePrice: valBeforePartner.sharePrice,
    shares: 250,
    distributedProfits: 0,
    status: 'active' as const,
  };
  state = {
    ...state,
    partners: [partnerObj, ...state.partners],
    treasuryTransactions: [
      {
        id: 'sim-tr-part-1',
        date: now(60),
        type: 'in',
        source: 'partner_capital',
        title: `دخول شريك ${partnerObj.name}`,
        amount: newPartnerPaid,
        reference: partnerObj.id,
        actor: 'أحمد علي',
        branchId: 'br-main',
      },
      ...state.treasuryTransactions,
    ],
    journalEntries: [
      createPartnerEntryJournalEntry(
        partnerObj,
        state.nextJournalNumber,
        'أحمد علي'
      ),
      ...state.journalEntries,
    ],
    nextJournalNumber: state.nextJournalNumber + 1,
  };
  capture(
    6,
    'دخول شريك برأس مال جديد',
    `إيداع ${newPartnerPaid.toLocaleString()} ج.م مقابل 250 سهم بسعر السهم ${valBeforePartner.sharePrice} ج.م دون إضرار بحصص الشركاء`
  );

  // Step 7: توزيع أرباح (Distribute 5,000 cash: 80% Owner = 4,000, 20% Partner = 1,000)
  const distTotal = 5000;
  const distObj = {
    id: 'sim-dist-1',
    date: now(70),
    totalAmount: distTotal,
    ownerAmount: 4000,
    ownerShares: 1000,
    ownerPercent: 80,
    allocations: [
      {
        partnerId: partnerObj.id,
        partnerName: partnerObj.name,
        shares: 250,
        ownershipPercent: 20,
        amount: 1000,
      },
    ],
    deductFromTreasury: true,
    note: 'توزيع أرباح مرحلي',
    createdBy: 'أحمد علي',
  };
  state = {
    ...state,
    ownerDistributedProfits: state.ownerDistributedProfits + 4000,
    partners: state.partners.map((pt) =>
      pt.id === partnerObj.id
        ? { ...pt, distributedProfits: pt.distributedProfits + 1000 }
        : pt
    ),
    profitDistributions: [distObj, ...state.profitDistributions],
    treasuryTransactions: [
      {
        id: 'sim-tr-dist-1',
        date: now(70),
        type: 'out',
        source: 'profit_distribution',
        title: 'توزيع أرباح #1',
        amount: distTotal,
        reference: distObj.id,
        actor: 'أحمد علي',
        branchId: 'br-main',
      },
      ...state.treasuryTransactions,
    ],
    journalEntries: [
      createProfitDistributionJournalEntry(
        distObj,
        state.nextJournalNumber,
        'أحمد علي'
      ),
      ...state.journalEntries,
    ],
    nextJournalNumber: state.nextJournalNumber + 1,
  };
  capture(
    7,
    'توزيع الأرباح على الشركاء',
    'توزيع 5,000 ج.م (4,000 للمالك بنسبة 80% و1,000 للشريك بنسبة 20%)'
  );

  const integrityReport = runDataIntegrityAudit(state);
  const netOperatingProfit = roundMoney(7000 - 600 - 500); // 5,900
  const lastStep = steps[steps.length - 1];
  const passed =
    integrityReport.overallHealthy &&
    steps.every((s) => s.trialBalanced) &&
    lastStep.inventoryCost === 71500 &&
    lastStep.treasuryBalance === 75875 &&
    lastStep.receivables === 5000 &&
    lastStep.payables === 25000 &&
    lastStep.companyEquity === 127375 &&
    lastStep.sharePrice === 101.9;

  return {
    steps,
    finalState: state,
    integrityReport,
    netOperatingProfit,
    passed,
  };
}
