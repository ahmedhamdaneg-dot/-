import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOverdueReminderText,
  buildOwnerReport,
  buildOwnerReportHtml,
  buildOwnerWhatsAppSummaryText,
  buildOwnerWhatsAppUrl,
  evaluateInstantOwnerAlerts,
  resolveReportPeriodDates,
  shouldScheduleFireNow,
} from './ownerReports';
import { createDefaultClient360 } from './client360Helpers';
import { SaaSClientRecord } from '../types/marketing';
import { DEFAULT_REPORT_SCHEDULE_SETTINGS } from '../types/ownerReports';
import { Client360Record } from '../types/client360';

const NOW_MS = new Date('2026-06-15T12:00:00Z').getTime();

function makeClient(overrides: Partial<SaaSClientRecord>): SaaSClientRecord {
  return {
    id: 'cli_default',
    requestId: 'req_1',
    requestNumber: 'REQ-1',
    storeName: 'متجر افتراضي',
    contactName: 'مسؤول',
    phone: '01001234567',
    whatsapp: '01001234567',
    email: 'client@example.com',
    governorate: 'القاهرة',
    activity: 'تجزئة',
    planId: 'monthly',
    planName: 'الباقة الشهرية',
    licensePlan: 'monthly',
    maxUsers: 5,
    maxBranches: 2,
    trialDays: 14,
    startDate: '2026-01-01',
    endDate: '2026-07-10',
    status: 'active',
    approvalStatus: 'approved',
    notes: '',
    createdAt: '2026-01-01T10:00:00Z',
    updatedAt: '2026-06-14T10:00:00Z',
    ...overrides,
  };
}

function makeScenario() {
  // Client 1: Active VIP, paid 1000 in June, 500 in May, expiring in 25 days (2026-07-10)
  const c1 = makeClient({
    id: 'c1',
    storeName: 'المتحدة',
    endDate: '2026-07-10',
    createdAt: '2026-01-05T10:00:00Z',
  });
  const r1 = createDefaultClient360(c1, NOW_MS);
  r1.tier = 'vip';
  r1.billing.agreedPackagePrice = 1000;
  r1.billing.nextDueDate = '2026-07-10';
  r1.billing.payments = [
    {
      id: 'p1',
      date: '2026-06-05',
      amount: 1000,
      method: 'instapay',
      referenceNumber: 'IP-1',
      note: '',
      createdAt: '2026-06-05T10:00:00Z',
      createdBy: 'owner',
    },
    {
      id: 'p2',
      date: '2026-05-05',
      amount: 500,
      method: 'cash',
      referenceNumber: '',
      note: '',
      createdAt: '2026-05-05T10:00:00Z',
      createdBy: 'owner',
    },
  ];
  r1.billing.renewals = [
    { id: 'ren1', date: '2026-06-05', durationDays: 30, amount: 0 },
  ];
  r1.usage = {
    productsCount: 50,
    invoicesTotal: 400,
    invoicesThisMonth: 120,
    customersCount: 30,
    suppliersCount: 5,
    movementsCount: 20,
    usersCount: 4, // 80% of 5
    branchesCount: 1,
    warehousesCount: 1,
    attachmentsCount: 2,
    attachmentsMb: 0.24,
    estimatedDbMb: 1,
    monthlyReads: 100000,
    monthlyWrites: 100000,
    lastActivityAt: '2026-06-14T10:00:00Z',
    loginsLast14Days: 10,
    dailyActivity30d: [],
    topScreens: [],
    peakHourLabel: '12:00 م',
    updatedAt: '2026-06-14T10:00:00Z',
  };

  // Client 2: New in June, overdue 14 days (owed 600, paid 200 in June via Vodafone Cash), inactive 20 days
  const c2 = makeClient({
    id: 'c2',
    storeName: 'النور',
    endDate: '2026-06-25', // 10 days remaining -> expiring soon
    createdAt: '2026-06-01T08:00:00Z',
  });
  const r2 = createDefaultClient360(c2, NOW_MS);
  r2.tier = 'delinquent';
  r2.billing.agreedPackagePrice = 800;
  r2.billing.nextDueDate = '2026-06-01';
  r2.billing.payments = [
    {
      id: 'p3',
      date: '2026-06-03',
      amount: 200,
      method: 'vodafone_cash',
      referenceNumber: 'VC-2',
      note: '',
      createdAt: '2026-06-03T10:00:00Z',
      createdBy: 'owner',
    },
  ];
  r2.usage = {
    productsCount: 20,
    invoicesTotal: 50,
    invoicesThisMonth: 5,
    customersCount: 10,
    suppliersCount: 2,
    movementsCount: 4,
    usersCount: 6, // 120% of 5 -> limit_100!
    branchesCount: 1,
    warehousesCount: 1,
    attachmentsCount: 0,
    attachmentsMb: 0,
    estimatedDbMb: 0.5,
    monthlyReads: 50000,
    monthlyWrites: 10000,
    lastActivityAt: '2026-05-20T10:00:00Z', // 26 days inactive -> inactive_14d!
    loginsLast14Days: 0,
    dailyActivity30d: [],
    topScreens: [],
    peakHourLabel: '—',
    updatedAt: '2026-05-20T10:00:00Z',
  };

  // Client 3: Expired & pending approval
  const c3 = makeClient({
    id: 'c3',
    storeName: 'البركة',
    endDate: '2026-06-01', // expired
    approvalStatus: 'pending',
    createdAt: '2026-04-01T10:00:00Z',
  });
  const r3 = createDefaultClient360(c3, NOW_MS);
  r3.billing.agreedPackagePrice = 500;
  r3.billing.nextDueDate = '2026-06-20'; // not yet overdue by dueDate, but expired by endDate

  const recordsMap: Record<string, Client360Record> = { c1: r1, c2: r2, c3: r3 };
  return { clients: [c1, c2, c3], recordsMap };
}

test('resolveReportPeriodDates computes current, previous, and custom spans accurately', () => {
  const cur = resolveReportPeriodDates('current_month', NOW_MS);
  assert.equal(cur.periodStart, '2026-06-01');
  assert.equal(cur.periodEnd, '2026-06-30');
  assert.equal(cur.previousPeriodStart, '2026-05-01');
  assert.equal(cur.previousPeriodEnd, '2026-05-31');

  const prev = resolveReportPeriodDates('previous_month', NOW_MS);
  assert.equal(prev.periodStart, '2026-05-01');
  assert.equal(prev.periodEnd, '2026-05-31');

  const custom = resolveReportPeriodDates('custom', NOW_MS, '2026-06-01', '2026-06-10');
  assert.equal(custom.periodStart, '2026-06-01');
  assert.equal(custom.periodEnd, '2026-06-10');
  assert.equal(custom.previousPeriodStart, '2026-05-22');
  assert.equal(custom.previousPeriodEnd, '2026-05-31');
});

test('buildOwnerReport matches exact manual calculations across 3-client scenario', () => {
  const { clients, recordsMap } = makeScenario();
  const report = buildOwnerReport({
    clients,
    recordsMap,
    preset: 'current_month',
    trustedNowMs: NOW_MS,
  });

  // Revenue: June = 1000 (c1) + 200 (c2) = 1200; May = 500 (c1) -> +140%
  assert.equal(report.collectedTotal, 1200);
  assert.equal(report.previousCollectedTotal, 500);
  assert.equal(report.revenueChangePercent, 140);
  assert.equal(report.paymentsCount, 2);
  // MRR for active paying clients (c1: 1000 + c2: 800 = 1800; c3 is expired)
  assert.equal(report.estimatedMrr, 1800);

  // Overdue: only c2 (800 - 200 = 600, 14 days overdue)
  assert.equal(report.overdueClients.length, 1);
  assert.equal(report.overdueClients[0].clientId, 'c2');
  assert.equal(report.overdueClients[0].remainingDue, 600);
  assert.equal(report.overdueClients[0].overdueDays, 14);
  assert.equal(report.totalOverdueAmount, 600);

  // Expiring within 30 days: c2 (10 days, 800) then c1 (25 days, 1000)
  assert.equal(report.expiringSoon.length, 2);
  assert.equal(report.expiringSoon[0].clientId, 'c2');
  assert.equal(report.expiringSoon[0].daysRemaining, 10);
  assert.equal(report.expiringSoon[1].clientId, 'c1');
  assert.equal(report.expiringSoon[1].daysRemaining, 25);
  assert.equal(report.expectedRenewalTotal, 1800);

  // Expired/locked: c3
  assert.equal(report.expiredOrLocked.length, 1);
  assert.equal(report.expiredOrLocked[0].clientId, 'c3');
  assert.equal(report.expiredOrLocked[0].status, 'expired');

  // Client stats
  assert.equal(report.clientStats.total, 3);
  assert.equal(report.clientStats.active, 2);
  assert.equal(report.clientStats.newInPeriod, 1);
  assert.equal(report.clientStats.renewedInPeriod, 1);
  assert.equal(report.clientStats.pendingApproval, 1);
  assert.equal(report.clientStats.vipCount, 1);

  // Usage alerts: c2 limit_100 + c1 limit_80 + c2 inactive_14d
  assert.equal(report.limitExceededCount, 1);
  assert.equal(report.limitNearCount, 1);
  assert.equal(report.inactive14dCount, 1);

  // Payment method distribution
  assert.equal(report.revenueByMethod.length, 2);
  assert.equal(report.revenueByMethod[0].key, 'instapay');
  assert.equal(report.revenueByMethod[0].amount, 1000);
  assert.equal(report.revenueByMethod[1].key, 'vodafone_cash');
  assert.equal(report.revenueByMethod[1].amount, 200);
});

test('WhatsApp summary, HTML email safety, instant alerts, and schedule gating work cleanly', () => {
  const { clients, recordsMap } = makeScenario();
  const report = buildOwnerReport({
    clients,
    recordsMap,
    preset: 'current_month',
    trustedNowMs: NOW_MS,
  });

  const waText = buildOwnerWhatsAppSummaryText(report);
  assert.ok(waText.includes('1,200'));
  assert.ok(waText.includes('600'));
  const waUrl = buildOwnerWhatsAppUrl('01001234567', waText);
  assert.ok(waUrl.startsWith('https://wa.me/201001234567?text='));

  const reminder = buildOverdueReminderText(report.overdueClients[0], 'ج.م');
  assert.ok(reminder.includes('النور'));
  assert.ok(reminder.includes('600'));

  const html = buildOwnerReportHtml(report);
  assert.ok(html.includes('dir="rtl"'));
  assert.ok(html.includes('المخزن الشامل'));
  assert.equal(/password|كلمة المرور:/i.test(html), false);

  const alerts = evaluateInstantOwnerAlerts(report, DEFAULT_REPORT_SCHEDULE_SETTINGS, NOW_MS);
  assert.ok(alerts.some((a) => a.type === 'overdue' && a.clientId === 'c2'));
  assert.ok(alerts.some((a) => a.type === 'expired' && a.clientId === 'c3'));
  assert.ok(alerts.some((a) => a.type === 'limit_100' && a.clientId === 'c2'));
  assert.ok(alerts.some((a) => a.type === 'inactive_14d' && a.clientId === 'c2'));

  assert.equal(
    shouldScheduleFireNow(DEFAULT_REPORT_SCHEDULE_SETTINGS, {
      year: 2026,
      month: 6,
      day: 1,
      weekday: 1,
      hour: 9,
    }),
    true
  );
  assert.equal(
    shouldScheduleFireNow(
      { ...DEFAULT_REPORT_SCHEDULE_SETTINGS, enabled: false },
      { year: 2026, month: 6, day: 1, weekday: 1, hour: 9 }
    ),
    false
  );
  assert.equal(
    shouldScheduleFireNow(DEFAULT_REPORT_SCHEDULE_SETTINGS, {
      year: 2026,
      month: 6,
      day: 2,
      weekday: 2,
      hour: 9,
    }),
    false
  );
});
