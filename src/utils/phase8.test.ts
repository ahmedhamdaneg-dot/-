import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INITIAL_STORE_STATE } from '../data/seedData';
import { translateErrorToArabic } from './errorMessages';
import {
  buildBalanceSheet,
  buildIncomeStatement,
  buildItemMovementLedger,
  buildProjectStatement,
  buildUnifiedAccountStatement,
  computeMonthlyPayrollSummary,
  computeProjectSummary,
  computeWarrantyExpiry,
  detectPurchaseCostAlerts,
  getWarrantyStatus,
  previewBulkPriceUpdate,
  resolveEffectiveSellPrice,
} from './phase8';

describe('Phase 8 core business logic', () => {
  it('computes customer project withdrawn, paid, remaining without double-counting receipts', () => {
    const project = INITIAL_STORE_STATE.customerProjects[0]; // proj-1
    const summary = computeProjectSummary(
      project,
      INITIAL_STORE_STATE.invoices,
      INITIAL_STORE_STATE.receiptVouchers,
      INITIAL_STORE_STATE.payments,
      INITIAL_STORE_STATE.salesReturns
    );

    // inv-2479 is 2143.20 credit with 0 paid
    assert.equal(summary.invoiceCount, 1);
    assert.equal(summary.totalWithdrawn, 2143.2);
    assert.equal(summary.totalPaid, 0);
    assert.equal(summary.remainingBalance, 2143.2);

    // Add a receipt voucher allocating 1000 to inv-2479 AND a mirrored payment record
    const updatedInvoices = INITIAL_STORE_STATE.invoices.map((inv) =>
      inv.id === 'inv-2479'
        ? { ...inv, paidAmount: 1000, remainingAmount: 1143.2 }
        : inv
    );
    const rv = {
      id: 'rv-test',
      receiptNumber: 999,
      customerId: 'c1',
      customerName: 'مؤسسة النهضة للمقاولات',
      amount: 1000,
      date: new Date().toISOString(),
      method: 'cash' as const,
      allocations: [
        {
          invoiceId: 'inv-2479',
          invoiceNumber: 2479,
          allocatedAmount: 1000,
          invoiceTotal: 2143.2,
          remainingAfter: 1143.2,
        },
      ],
      unallocatedToOpening: 0,
      projectId: 'proj-1',
      projectName: project.name,
      note: 'دفعة من حساب المشروع',
      createdBy: 'أحمد علي',
    };
    const mirroredPayment = {
      id: 'pay-mirror',
      customerId: 'c1',
      customerName: 'مؤسسة النهضة للمقاولات',
      amount: 1000,
      date: rv.date,
      projectId: 'proj-1',
      projectName: project.name,
      note: 'سند قبض #999 · دفعة من حساب المشروع',
    };

    const afterPay = computeProjectSummary(
      project,
      updatedInvoices,
      [rv, ...INITIAL_STORE_STATE.receiptVouchers],
      [mirroredPayment, ...INITIAL_STORE_STATE.payments],
      INITIAL_STORE_STATE.salesReturns
    );
    assert.equal(afterPay.totalWithdrawn, 2143.2);
    assert.equal(afterPay.totalPaid, 1000);
    assert.equal(afterPay.remainingBalance, 1143.2);

    const statement = buildProjectStatement(
      project,
      updatedInvoices,
      [rv, ...INITIAL_STORE_STATE.receiptVouchers],
      [mirroredPayment, ...INITIAL_STORE_STATE.payments],
      INITIAL_STORE_STATE.salesReturns
    );
    assert.equal(statement.at(-1)?.runningBalance, 1143.2);
  });

  it('resolves customer special prices ahead of standard tier prices and scales multi-unit options', () => {
    const pvc = INITIAL_STORE_STATE.products.find((p) => p.id === 'p1')!;
    const special = resolveEffectiveSellPrice({
      product: pvc,
      priceMode: 'retail',
      customerId: 'c1',
      specialPrices: INITIAL_STORE_STATE.customerSpecialPrices,
      unitName: 'عود (6 متر)',
      conversionFactor: 6,
    });
    assert.equal(special.isSpecialPrice, true);
    assert.equal(special.price, 237); // 39.5 * 6

    const normal = resolveEffectiveSellPrice({
      product: pvc,
      priceMode: 'retail',
      customerId: 'c3',
      specialPrices: INITIAL_STORE_STATE.customerSpecialPrices,
    });
    assert.equal(normal.isSpecialPrice, false);
    assert.equal(normal.price, 45);
  });

  it('previews bulk price updates and detects supplier purchase-cost margin alerts', () => {
    const preview = previewBulkPriceUpdate(INITIAL_STORE_STATE.products, {
      scope: 'category',
      category: 'electrical',
      mode: 'percent',
      value: 10,
      target: 'all_sell_tiers',
      roundStep: 0.5,
    });
    assert.ok(preview.length >= 2);
    const wire = preview.find((r) => r.productId === 'p2')!;
    assert.equal(wire.oldSellPrice, 850);
    assert.equal(wire.newSellPrice, 935);

    const alerts = detectPurchaseCostAlerts(INITIAL_STORE_STATE.products, [
      { productId: 'p2', unitCost: 870, conversionFactor: 1 },
    ]);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].isLossRisk, true);
    assert.ok(alerts[0].marginDropPoints > 0);
  });

  it('calculates employee attendance deductions and salesperson commission accurately', () => {
    const emp3 = INITIAL_STORE_STATE.employees.find((e) => e.id === 'emp-3')!;
    const sampleInv = INITIAL_STORE_STATE.invoices.find((i) => i.id === 'inv-2472')!;
    const monthKey = sampleInv.createdAt.slice(0, 7);

    const summary = computeMonthlyPayrollSummary({
      employee: emp3,
      monthKey,
      attendanceRecords: [
        {
          id: 'att-a1',
          employeeId: 'emp-3',
          employeeName: emp3.name,
          date: `${monthKey}-05`,
          status: 'absent',
        },
        {
          id: 'att-a2',
          employeeId: 'emp-3',
          employeeName: emp3.name,
          date: `${monthKey}-06`,
          status: 'present',
          lateMinutes: 60,
        },
      ],
      invoices: INITIAL_STORE_STATE.invoices,
      salesReturns: INITIAL_STORE_STATE.salesReturns,
    });

    assert.equal(summary.absentDays, 1);
    assert.equal(summary.attributedSalesTotal, 5600); // inv-2472
    assert.equal(summary.commissionAmount, 140); // 2.5% of 5600
    // Daily rate = 4200 / 30 = 140; 60m late = 140/8 = 17.5 -> total deduction = 157.5
    assert.equal(summary.attendanceDeduction, 157.5);
    assert.equal(summary.suggestedNetSalary, 4182.5);
  });

  it('computes warranty expiry and status reliably', () => {
    const exp = computeWarrantyExpiry('2026-01-15', 24);
    assert.equal(exp, '2028-01-15');
    const active = getWarrantyStatus({ expiryDate: exp }, '2027-01-01');
    assert.equal(active.active, true);
    const expired = getWarrantyStatus({ expiryDate: exp }, '2028-02-01');
    assert.equal(expired.active, false);
  });

  it('builds balanced Balance Sheet, Income Statement, Item Card, and Unified Ledger', () => {
    const bs = buildBalanceSheet(INITIAL_STORE_STATE);
    assert.equal(bs.isBalanced, true);
    assert.equal(bs.balanceDiff, 0);
    assert.equal(bs.assets.totalAssets, bs.totalLiabilitiesAndEquity);

    const income = buildIncomeStatement(INITIAL_STORE_STATE);
    assert.ok(income.netSales > 0);
    assert.equal(
      Number((income.netSales - income.cogs).toFixed(2)),
      income.grossProfit
    );

    const card = buildItemMovementLedger(INITIAL_STORE_STATE, 'p1');
    const p1 = INITIAL_STORE_STATE.products.find((p) => p.id === 'p1')!;
    assert.equal(card.at(-1)?.runningQty, p1.stock);

    const ledger = buildUnifiedAccountStatement(INITIAL_STORE_STATE, 'c1');
    assert.ok(ledger.length >= 2);
  });

  it('translates technical errors into clear Arabic messages', () => {
    assert.match(
      translateErrorToArabic(new Error('Missing or insufficient permissions.')),
      /صلاحية/
    );
    assert.match(
      translateErrorToArabic(new Error('CONFLICT_STOCK: سلك كهرباء')),
      /غير متوفرة/
    );
    assert.match(
      translateErrorToArabic(new Error('Failed to fetch')),
      /الإنترنت/
    );
    assert.match(
      translateErrorToArabic(
        new Error(
          "@firebase/firestore: Firestore (13.5.0): Could not reach Cloud Firestore backend. Backend didn't respond within 10 seconds."
        )
      ),
      /خادم قاعدة البيانات/
    );
    const arabicAuthMsg =
      'هذا البريد مسجل بالفعل في Firebase Authentication. احذفه من Firebase Console ← Authentication ← Users.';
    assert.equal(translateErrorToArabic(arabicAuthMsg), arabicAuthMsg);
  });
});
