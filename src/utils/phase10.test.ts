import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BUDGET_PLAN,
  DEFAULT_EXECUTIVE_WIDGETS,
  INITIAL_STORE_STATE,
} from '../data/seedData';
import {
  buildMonthlyPartnerReport,
  computeBreakEvenAnalysis,
  computeCashFlowForecast,
  computeDeepProfitability,
  evaluateMonthlyBudget,
  normalizeExecutiveWidgets,
  runComprehensiveFormulaAudit,
} from './phase10';

test('evaluateMonthlyBudget computes department actuals, statuses, and expense over-budget alerts', () => {
  const month = '2026-12';
  const prodPlumbing = {
    ...INITIAL_STORE_STATE.products[0],
    id: 'p-test-plumb',
    category: 'plumbing' as const,
    purchasePrice: 60,
    sellPrice: 100,
  };
  const prodElectrical = {
    ...INITIAL_STORE_STATE.products[1],
    id: 'p-test-elec',
    category: 'electrical' as const,
    purchasePrice: 50,
    sellPrice: 80,
  };

  const evalRes = evaluateMonthlyBudget({
    month,
    products: [prodPlumbing, prodElectrical],
    invoices: [
      {
        ...INITIAL_STORE_STATE.invoices[0],
        id: 'inv-b1',
        createdAt: '2026-12-05T10:00:00.000Z',
        subtotal: 2000,
        discount: 200, // net = 1800 (factor 0.9)
        taxAmount: 0,
        total: 1800,
        items: [
          {
            productId: prodPlumbing.id,
            name: prodPlumbing.name,
            barcode: prodPlumbing.barcode,
            unit: prodPlumbing.unit,
            purchasePrice: 60,
            sellPrice: 100,
            quantity: 20, // gross 2000 -> net 1800, cogs 1200, profit 600
            artwork: prodPlumbing.artwork,
          },
        ],
      },
      {
        ...INITIAL_STORE_STATE.invoices[0],
        id: 'inv-b2',
        createdAt: '2026-12-06T10:00:00.000Z',
        subtotal: 800,
        discount: 0,
        taxAmount: 0,
        total: 800,
        items: [
          {
            productId: prodElectrical.id,
            name: prodElectrical.name,
            barcode: prodElectrical.barcode,
            unit: prodElectrical.unit,
            purchasePrice: 50,
            sellPrice: 80,
            quantity: 10, // net 800, cogs 500, profit 300
            artwork: prodElectrical.artwork,
          },
        ],
      },
    ],
    salesReturns: [
      {
        id: 'ret-b1',
        returnNumber: 1,
        invoiceId: 'inv-b1',
        invoiceNumber: 1,
        date: '2026-12-07T10:00:00.000Z',
        customerName: 'عميل',
        total: 200,
        taxAmount: 0,
        reason: 'مرتجع اختباري',
        settlementMethod: 'cash_refund',
        items: [
          {
            productId: prodPlumbing.id,
            name: prodPlumbing.name,
            unit: prodPlumbing.unit,
            quantity: 2,
            unitPrice: 100,
            purchasePrice: 60,
            lineTotal: 200,
          },
        ],
        createdBy: 'أحمد',
      },
    ],
    expenses: [
      {
        id: 'exp-1',
        title: 'إيجار المحل',
        category: 'rent',
        amount: 6500,
        date: '2026-12-01',
      },
      {
        id: 'exp-2',
        title: 'كهرباء',
        category: 'utilities',
        amount: 2000,
        date: '2026-12-02',
      },
    ],
    budgetPlan: {
      ...DEFAULT_BUDGET_PLAN,
      month,
      expenseTotalLimit: 8000,
      alertThresholdPct: 85,
      expenseCategoryLimits: [
        { category: 'rent', monthlyLimit: 6000 },
        { category: 'utilities', monthlyLimit: 2500 },
      ],
      departments: [
        { category: 'plumbing', salesTarget: 1500, profitTarget: 400 },
        { category: 'electrical', salesTarget: 1000, profitTarget: 400 },
        { category: 'painting', salesTarget: 1000, profitTarget: 200 },
      ],
    },
  });

  const plumbingRow = evalRes.departments.find((d) => d.category === 'plumbing')!;
  // 1800 - 200 return = 1600 sales; 1200 - 120 = 1080 cogs => 520 profit
  assert.equal(plumbingRow.actualSales, 1600);
  assert.equal(plumbingRow.actualProfit, 520);
  assert.equal(plumbingRow.status, 'achieved');

  const elecRow = evalRes.departments.find((d) => d.category === 'electrical')!;
  assert.equal(elecRow.actualSales, 800); // 80% of 1000 => on_track
  assert.equal(elecRow.status, 'on_track');

  const paintRow = evalRes.departments.find((d) => d.category === 'painting')!;
  assert.equal(paintRow.actualSales, 0);
  assert.equal(paintRow.status, 'behind');

  assert.equal(evalRes.totalActualSales, 2400);
  assert.equal(evalRes.totalActualProfit, 820);
  assert.equal(evalRes.totalActualExpenses, 8500);
  assert.equal(evalRes.isExpenseOverBudget, true);
  assert.ok(evalRes.overBudgetAlerts.length >= 2);
});

test('computeDeepProfitability and computeBreakEvenAnalysis evaluate credit rating, supplier/project profit, and price scenarios', () => {
  const month = '2026-12';
  const refDate = '2026-12-20T12:00:00.000Z';

  const sup1 = {
    ...INITIAL_STORE_STATE.customers[0],
    id: 'sup-1',
    name: 'مصنع النصر للمواسير',
    type: 'supplier' as const,
    balance: 3000,
  };
  const custClean = {
    ...INITIAL_STORE_STATE.customers[0],
    id: 'cust-clean',
    name: 'مقاول ممتاز',
    type: 'contractor' as const,
    balance: 0,
    creditLimit: 10000,
    lastActivity: '2026-12-19T10:00:00.000Z',
  };
  const custMid = {
    ...INITIAL_STORE_STATE.customers[0],
    id: 'cust-mid',
    name: 'عميل متأخر 25 يوم',
    type: 'retail' as const,
    balance: 1500,
    creditLimit: 5000,
    lastActivity: '2026-11-25T10:00:00.000Z',
  };
  const custRisk = {
    ...INITIAL_STORE_STATE.customers[0],
    id: 'cust-risk',
    name: 'مقاول عالي المخاطر',
    type: 'contractor' as const,
    balance: 9500,
    creditLimit: 5000, // exceeds credit limit & overdue > 60d
    lastActivity: '2026-09-01T10:00:00.000Z',
  };

  const prod = {
    ...INITIAL_STORE_STATE.products[0],
    id: 'p-deep-1',
    supplierId: sup1.id,
    purchasePrice: 100,
    sellPrice: 150,
    stock: 20,
  };

  const proj = {
    id: 'proj-1',
    customerId: custClean.id,
    customerName: custClean.name,
    name: 'برج النخيل',
    location: 'المعادي',
    startDate: '2026-12-01',
    status: 'active' as const,
    notes: '',
    createdAt: '2026-12-01T08:00:00.000Z',
  };

  const deep = computeDeepProfitability({
    month,
    referenceDate: refDate,
    products: [prod],
    customers: [sup1, custClean, custMid, custRisk],
    invoices: [
      {
        ...INITIAL_STORE_STATE.invoices[0],
        id: 'inv-d1',
        customerId: custClean.id,
        customerName: custClean.name,
        projectId: proj.id,
        projectName: proj.name,
        createdAt: '2026-12-10T10:00:00.000Z',
        subtotal: 6000,
        discount: 0,
        taxAmount: 0,
        total: 6000,
        paidAmount: 6000,
        remainingAmount: 0,
        items: [
          {
            productId: prod.id,
            name: prod.name,
            barcode: prod.barcode,
            unit: prod.unit,
            purchasePrice: 100,
            sellPrice: 150,
            quantity: 40, // netSales 6000, cogs 4000 => profit 2000
            artwork: prod.artwork,
          },
        ],
      },
      {
        ...INITIAL_STORE_STATE.invoices[0],
        id: 'inv-d2',
        customerId: custMid.id,
        customerName: custMid.name,
        createdAt: '2026-11-25T10:00:00.000Z',
        subtotal: 1500,
        discount: 0,
        taxAmount: 0,
        total: 1500,
        paidAmount: 0,
        remainingAmount: 1500,
        items: [
          {
            productId: prod.id,
            name: prod.name,
            barcode: prod.barcode,
            unit: prod.unit,
            purchasePrice: 100,
            sellPrice: 150,
            quantity: 10,
            artwork: prod.artwork,
          },
        ],
      },
      {
        ...INITIAL_STORE_STATE.invoices[0],
        id: 'inv-d3',
        customerId: custRisk.id,
        customerName: custRisk.name,
        createdAt: '2026-09-10T10:00:00.000Z',
        subtotal: 3000,
        discount: 0,
        taxAmount: 0,
        total: 3000,
        paidAmount: 0,
        remainingAmount: 3000,
        items: [
          {
            productId: prod.id,
            name: prod.name,
            barcode: prod.barcode,
            unit: prod.unit,
            purchasePrice: 100,
            sellPrice: 150,
            quantity: 20,
            artwork: prod.artwork,
          },
        ],
      },
    ],
    receiptVouchers: [],
    installmentPlans: [],
    purchaseInvoices: [
      {
        ...INITIAL_STORE_STATE.purchaseInvoices[0],
        id: 'pinv-1',
        supplierId: sup1.id,
        supplierName: sup1.name,
        total: 9000,
      },
    ],
    customerProjects: [proj],
    expenses: [
      {
        id: 'exp-be',
        title: 'إيجار ومرتبات',
        category: 'rent',
        amount: 1000,
        date: '2026-12-01',
      },
    ],
  });

  assert.equal(deep.topProfitableCustomers[0].customerId, custClean.id);
  assert.equal(deep.topProfitableCustomers[0].netProfit, 2000);
  assert.equal(deep.topProfitableCustomers[0].creditRating, 'excellent');

  const midRow = deep.customers.find((c) => c.customerId === custMid.id)!;
  assert.equal(midRow.creditRating, 'good');

  const riskRow = deep.customers.find((c) => c.customerId === custRisk.id)!;
  assert.equal(riskRow.creditRating, 'risk');
  assert.equal(deep.mostOverdueCustomers[0].customerId, custRisk.id);

  assert.equal(deep.suppliers[0].supplierId, sup1.id);
  assert.equal(deep.suppliers[0].stockValueAtCost, 2000);
  assert.equal(deep.suppliers[0].realizedGrossProfit, 3500);

  assert.equal(deep.projects[0].projectId, proj.id);
  assert.equal(deep.projects[0].grossProfit, 2000);

  // Break-even: month 2026-12 has 6000 rev, 4000 cogs (margin ratio 33.33%), fixedCosts = 1000
  // breakEvenRevenue ~ 3000.3
  assert.equal(deep.breakEven.fixedCosts, 1000);
  assert.equal(deep.breakEven.actualNetRevenue, 6000);
  assert.equal(deep.breakEven.aboveBreakEven, true);
  assert.ok(deep.breakEven.breakEvenRevenue > 2990 && deep.breakEven.breakEvenRevenue < 3010);

  const plus10 = deep.breakEven.scenarios.find((s) => s.priceDeltaPct === 10)!;
  const zero = deep.breakEven.scenarios.find((s) => s.priceDeltaPct === 0)!;
  assert.ok(plus10.newBreakEvenRevenue < zero.newBreakEvenRevenue);
  assert.ok(plus10.projectedNetProfit > zero.projectedNetProfit);

  // Also test direct computeBreakEvenAnalysis with zero revenue fallback
  const emptyBe = computeBreakEvenAnalysis({
    month: '2026-01',
    products: [prod],
    invoices: [],
    expenses: [],
    fixedCostsOverride: 5000,
  });
  assert.equal(emptyBe.fixedCosts, 5000);
  assert.ok(emptyBe.breakEvenRevenue > 0);
});

test('computeCashFlowForecast computes 8 continuous weeks and detects minimum balance alerts', () => {
  const result = computeCashFlowForecast({
    treasuryOpeningBalance: 10000,
    treasuryTransactions: [],
    cheques: [
      {
        id: 'chq-in',
        chequeNumber: 'CH-1',
        direction: 'incoming',
        partyId: 'c1',
        partyName: 'عميل',
        bankName: 'الأهلي',
        amount: 5000,
        issueDate: '2026-12-01',
        dueDate: '2026-12-10', // Week 2 from 2026-12-01
        alertDaysBefore: 3,
        status: 'pending',
        notes: '',
        createdBy: 'أحمد',
      },
      {
        id: 'chq-out',
        chequeNumber: 'CH-2',
        direction: 'outgoing',
        partyId: 's1',
        partyName: 'مورد',
        bankName: 'مصر',
        amount: 14000,
        issueDate: '2026-12-01',
        dueDate: '2026-12-16', // Week 3 from 2026-12-01
        alertDaysBefore: 3,
        status: 'pending',
        notes: '',
        createdBy: 'أحمد',
      },
    ],
    installmentPlans: [
      {
        id: 'inst-p1',
        planNumber: 1,
        customerId: 'c1',
        customerName: 'عميل',
        invoiceId: 'i1',
        invoiceNumber: 1,
        totalAmount: 2000,
        downPayment: 0,
        installmentsCount: 1,
        frequency: 'monthly',
        startDate: '2026-12-01',
        status: 'active',
        createdBy: 'أحمد',
        installments: [
          {
            id: 'inst-1',
            installmentNo: 1,
            dueDate: '2026-12-03', // Week 1
            amount: 2000,
            paidAmount: 0,
            status: 'pending',
          },
        ],
      },
    ],
    customers: [],
    invoices: [],
    expenses: [
      {
        id: 'e1',
        title: 'إيجار',
        category: 'rent',
        amount: 4000,
        date: '2026-12-01',
      },
    ],
    employees: [
      {
        id: 'emp-1',
        name: 'موظف',
        role: 'بائع',
        phone: '010',
        baseSalary: 4000,
        active: true,
      },
    ],
    minTreasuryAlertBalance: 8000,
    referenceDate: '2026-12-01',
    includeBaselineCashSales: false,
  });

  assert.equal(result.startingBalance, 10000);
  assert.equal(result.weeks.length, 8);
  assert.equal(result.weeks[0].installmentsDue, 2000);
  assert.equal(result.weeks[1].incomingCheques, 5000);
  assert.equal(result.weeks[2].outgoingCheques, 14000);
  assert.ok(result.weeksWithAlert >= 1);
  assert.ok(result.lowestBalance < 8000);

  // Verify continuity week i closing === week i+1 opening
  for (let i = 0; i < result.weeks.length - 1; i++) {
    assert.equal(result.weeks[i].closingBalance, result.weeks[i + 1].openingBalance);
  }
});

test('buildMonthlyPartnerReport and normalizeExecutiveWidgets behave cleanly', () => {
  const report = buildMonthlyPartnerReport({
    month: '2026-12',
    holderId: 'owner',
    storeName: INITIAL_STORE_STATE.settings.storeName,
    currency: INITIAL_STORE_STATE.settings.currency,
    products: INITIAL_STORE_STATE.products,
    customers: INITIAL_STORE_STATE.customers,
    invoices: INITIAL_STORE_STATE.invoices,
    salesReturns: INITIAL_STORE_STATE.salesReturns,
    purchaseInvoices: INITIAL_STORE_STATE.purchaseInvoices,
    purchaseReturns: INITIAL_STORE_STATE.purchaseReturns,
    treasuryOpeningBalance: INITIAL_STORE_STATE.treasuryOpeningBalance,
    treasuryTransactions: INITIAL_STORE_STATE.treasuryTransactions,
    ownerName: INITIAL_STORE_STATE.ownerName,
    ownerShares: INITIAL_STORE_STATE.ownerShares,
    ownerDistributedProfits: INITIAL_STORE_STATE.ownerDistributedProfits,
    partners: INITIAL_STORE_STATE.partners,
    profitDistributions: INITIAL_STORE_STATE.profitDistributions,
    sharePriceHistory: INITIAL_STORE_STATE.sharePriceHistory,
    otherLiabilities: INITIAL_STORE_STATE.otherLiabilities,
  });

  assert.equal(report.isOwner, true);
  assert.equal(report.shares, INITIAL_STORE_STATE.ownerShares);
  assert.ok(report.currentSharePrice > 0);
  assert.ok(report.currentStakeValue > 0);
  assert.ok(report.whatsappMessage.includes(INITIAL_STORE_STATE.ownerName));

  const customWidgets = normalizeExecutiveWidgets([
    { id: 'cash_liquidity', visible: false, order: 1 },
    { id: 'profit_summary', visible: true, order: 2 },
  ]);
  assert.equal(customWidgets.length, DEFAULT_EXECUTIVE_WIDGETS.length);
  assert.equal(customWidgets[0].id, 'cash_liquidity');
  assert.equal(customWidgets[0].visible, false);
});

test('runComprehensiveFormulaAudit passes all 10 live formula checks on INITIAL_STORE_STATE', () => {
  const checks = runComprehensiveFormulaAudit(INITIAL_STORE_STATE);
  assert.equal(checks.length, 10);
  checks.forEach((chk) => {
    assert.equal(
      chk.passed,
      true,
      `Expected live check ${chk.id} (${chk.title}) to pass, got actual=${chk.actualValueText}, expected=${chk.expectedValueText}`
    );
  });
});
