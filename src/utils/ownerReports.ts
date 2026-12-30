import * as XLSX from 'xlsx';
import {
  Client360Record,
  DEFAULT_FIREBASE_PRICING,
  FirebasePricingConfig,
  PaymentMethod,
} from '../types/client360';
import { SaaSClientRecord } from '../types/marketing';
import {
  ClientProfitabilityRow,
  ExpiredClientRow,
  ExpiringClientRow,
  OverdueClientRow,
  OwnerInstantAlert,
  OwnerReportData,
  OwnerReportScheduleSettings,
  REPORT_PAYMENT_METHOD_LABELS,
  ReportPeriodPreset,
  ReportSectionKey,
  RevenueBreakdownItem,
  TopClientRow,
  UsageAlertRow,
} from '../types/ownerReports';
import {
  computeClientBillingSummary,
  computeClientHealthScore,
  computeClientProfitMargin,
  createDefaultClient360,
  resolveEffectiveLimits,
} from './client360Helpers';
import { diffDaysIso } from './platformControl';
import { normalizeEgyptPhone } from './whatsapp';

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatMoney(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('en-US');
}

export function resolveReportPeriodDates(
  preset: ReportPeriodPreset,
  trustedNowMs = Date.now(),
  customStart?: string,
  customEnd?: string
): {
  periodStart: string;
  periodEnd: string;
  previousPeriodStart: string;
  previousPeriodEnd: string;
  title: string;
} {
  const now = new Date(trustedNowMs);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth(); // 0..11

  const toIso = (d: Date) => d.toISOString().slice(0, 10);

  if (preset === 'current_month') {
    const start = new Date(Date.UTC(year, month, 1));
    const end = new Date(Date.UTC(year, month + 1, 0));
    const prevStart = new Date(Date.UTC(year, month - 1, 1));
    const prevEnd = new Date(Date.UTC(year, month, 0));
    return {
      periodStart: toIso(start),
      periodEnd: toIso(end),
      previousPeriodStart: toIso(prevStart),
      previousPeriodEnd: toIso(prevEnd),
      title: `تقرير الشهر الحالي (${toIso(start).slice(0, 7)})`,
    };
  }

  if (preset === 'previous_month') {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 0));
    const prevStart = new Date(Date.UTC(year, month - 2, 1));
    const prevEnd = new Date(Date.UTC(year, month - 1, 0));
    return {
      periodStart: toIso(start),
      periodEnd: toIso(end),
      previousPeriodStart: toIso(prevStart),
      previousPeriodEnd: toIso(prevEnd),
      title: `تقرير الشهر السابق (${toIso(start).slice(0, 7)})`,
    };
  }

  const safeStart = customStart && /^\d{4}-\d{2}-\d{2}$/.test(customStart) ? customStart : toIso(new Date(Date.UTC(year, month, 1)));
  const safeEnd = customEnd && /^\d{4}-\d{2}-\d{2}$/.test(customEnd) ? customEnd : toIso(now);
  const [periodStart, periodEnd] = safeStart <= safeEnd ? [safeStart, safeEnd] : [safeEnd, safeStart];
  const spanDays = Math.max(1, diffDaysIso(periodStart, periodEnd) + 1);
  const prevEndDate = new Date(`${periodStart}T00:00:00Z`);
  prevEndDate.setUTCDate(prevEndDate.getUTCDate() - 1);
  const prevStartDate = new Date(prevEndDate);
  prevStartDate.setUTCDate(prevStartDate.getUTCDate() - (spanDays - 1));

  return {
    periodStart,
    periodEnd,
    previousPeriodStart: toIso(prevStartDate),
    previousPeriodEnd: toIso(prevEndDate),
    title: `تقرير الفترة من ${periodStart} إلى ${periodEnd}`,
  };
}

function isDateInRange(iso: string | undefined, start: string, end: string): boolean {
  if (!iso) return false;
  const d = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  return d >= start && d <= end;
}

function computeUtilizationPercents(
  client: SaaSClientRecord,
  record: Client360Record,
  trustedNowMs: number
): { maxPct: number; detailParts: string[] } {
  const usage = record.usage;
  if (!usage) return { maxPct: 0, detailParts: [] };
  const limits = resolveEffectiveLimits(client, record, trustedNowMs);

  const checks: { label: string; used: number; limit: number }[] = [
    { label: 'المستخدمون', used: usage.usersCount, limit: limits.maxUsers },
    { label: 'الفروع', used: usage.branchesCount, limit: limits.maxBranches },
    { label: 'الفواتير الشهرية', used: usage.invoicesThisMonth, limit: limits.maxMonthlyInvoices },
    { label: 'التخزين (MB)', used: usage.estimatedDbMb, limit: limits.maxStorageMb },
  ];

  let maxPct = 0;
  const detailParts: string[] = [];
  for (const c of checks) {
    if (c.limit <= 0) continue;
    const pct = Math.round((c.used / c.limit) * 100);
    if (pct > maxPct) maxPct = pct;
    if (pct >= 80) {
      detailParts.push(`${c.label}: ${c.used}/${c.limit} (${pct}%)`);
    }
  }
  return { maxPct, detailParts };
}

function toBreakdownList(
  map: Map<string, { label: string; amount: number; count: number }>,
  grandTotal: number
): RevenueBreakdownItem[] {
  return Array.from(map.entries())
    .map(([key, val]) => ({
      key,
      label: val.label,
      amount: round2(val.amount),
      count: val.count,
      percent: grandTotal > 0 ? Math.round((val.amount / grandTotal) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Pure report generator using ONLY owner SaaS data (Phase 33 & 34).
 * STRICTLY NEVER accesses or outputs client-store sales, profits, or customer balances.
 */
export function buildOwnerReport(params: {
  clients: SaaSClientRecord[];
  recordsMap: Record<string, Client360Record>;
  preset: ReportPeriodPreset;
  customStart?: string;
  customEnd?: string;
  trustedNowMs?: number;
  firebasePricing?: FirebasePricingConfig;
  currency?: string;
}): OwnerReportData {
  const {
    clients,
    recordsMap,
    preset,
    customStart,
    customEnd,
    trustedNowMs = Date.now(),
    firebasePricing = DEFAULT_FIREBASE_PRICING,
    currency = 'ج.م',
  } = params;

  const todayIso = new Date(trustedNowMs).toISOString().slice(0, 10);
  const period = resolveReportPeriodDates(preset, trustedNowMs, customStart, customEnd);
  const visibleClients = clients.filter((c) => !c.archived);

  let collectedTotal = 0;
  let previousCollectedTotal = 0;
  let paymentsCount = 0;
  let estimatedMrr = 0;

  const byPlanMap = new Map<string, { label: string; amount: number; count: number }>();
  const byMethodMap = new Map<string, { label: string; amount: number; count: number }>();

  const overdueClients: OverdueClientRow[] = [];
  const expiringSoon: ExpiringClientRow[] = [];
  const expiredOrLocked: ExpiredClientRow[] = [];
  const usageAlerts: UsageAlertRow[] = [];
  const profitabilityRows: ClientProfitabilityRow[] = [];
  const allTopRows: TopClientRow[] = [];

  let newInPeriod = 0;
  let renewedInPeriod = 0;
  let churnedOrSuspended = 0;
  let activeCount = 0;
  let approvedCount = 0;
  let pendingApprovalCount = 0;
  let blockedCount = 0;
  let vipCount = 0;

  let totalMonthlyRevenueEgp = 0;
  let totalMonthlyFirebaseCostEgp = 0;

  for (const client of visibleClients) {
    const rec = recordsMap[client.id] || createDefaultClient360(client, trustedNowMs);
    const billing = computeClientBillingSummary(rec, trustedNowMs);
    const health = computeClientHealthScore(client, rec, trustedNowMs);
    const margin = computeClientProfitMargin(rec, rec.usage, firebasePricing);

    // Lifecycle counts
    const approval = client.approvalStatus || 'approved';
    if (approval === 'pending') pendingApprovalCount += 1;
    else if (approval === 'blocked') blockedCount += 1;
    else approvedCount += 1;

    if (rec.tier === 'vip') vipCount += 1;

    if (isDateInRange(client.createdAt, period.periodStart, period.periodEnd)) {
      newInPeriod += 1;
    }

    const hasRenewalInPeriod = (rec.billing.renewals || []).some((r) =>
      isDateInRange(r.date, period.periodStart, period.periodEnd)
    );
    if (hasRenewalInPeriod) {
      renewedInPeriod += 1;
    }

    const isSuspended = client.status === 'suspended';
    const isExpiredByDate =
      client.licensePlan !== 'lifetime' &&
      Boolean(client.endDate) &&
      client.endDate.slice(0, 10) < todayIso;

    if (isSuspended || approval === 'blocked') {
      churnedOrSuspended += 1;
      expiredOrLocked.push({
        clientId: client.id,
        storeName: client.storeName,
        endDate: client.endDate || '—',
        status: approval === 'blocked' ? 'blocked' : 'suspended',
        reason: client.blockedReason || (isSuspended ? 'موقوف بواسطة المالك' : 'محظور'),
        tier: rec.tier,
      });
    } else if (isExpiredByDate) {
      expiredOrLocked.push({
        clientId: client.id,
        storeName: client.storeName,
        endDate: client.endDate,
        status: 'expired',
        reason: `انتهى الاشتراك في ${client.endDate}`,
        tier: rec.tier,
      });
    } else {
      activeCount += 1;
      // MRR estimate for active paying clients
      if (client.licensePlan !== 'trial') {
        estimatedMrr += margin.monthlyRevenueEgp;
      }
      // Expiring within next 30 days (including today)
      if (client.licensePlan !== 'lifetime' && client.endDate) {
        const daysRemaining = diffDaysIso(todayIso, client.endDate.slice(0, 10));
        if (daysRemaining >= 0 && daysRemaining <= 30) {
          const expectedRenewalAmount = Math.max(
            0,
            round2(rec.billing.agreedPackagePrice - billing.discountAmount)
          );
          expiringSoon.push({
            clientId: client.id,
            storeName: client.storeName,
            contactName: client.contactName,
            phone: client.phone,
            endDate: client.endDate.slice(0, 10),
            daysRemaining,
            planName: client.planName,
            licensePlan: client.licensePlan,
            expectedRenewalAmount,
            tier: rec.tier,
          });
        }
      }
    }

    // Payments in current & previous periods
    let periodPaidForClient = 0;
    for (const p of rec.billing.payments || []) {
      const amount = Math.max(0, Number(p.amount) || 0);
      if (isDateInRange(p.date, period.periodStart, period.periodEnd)) {
        collectedTotal += amount;
        periodPaidForClient += amount;
        paymentsCount += 1;

        const planKey = client.licensePlan || 'monthly';
        const curPlan = byPlanMap.get(planKey) || {
          label: client.planName || planKey,
          amount: 0,
          count: 0,
        };
        curPlan.amount += amount;
        curPlan.count += 1;
        byPlanMap.set(planKey, curPlan);

        const methodKey: PaymentMethod = p.method || 'cash';
        const curMethod = byMethodMap.get(methodKey) || {
          label: REPORT_PAYMENT_METHOD_LABELS[methodKey] || methodKey,
          amount: 0,
          count: 0,
        };
        curMethod.amount += amount;
        curMethod.count += 1;
        byMethodMap.set(methodKey, curMethod);
      } else if (isDateInRange(p.date, period.previousPeriodStart, period.previousPeriodEnd)) {
        previousCollectedTotal += amount;
      }
    }

    // Overdue clients
    if (billing.isOverdue && billing.remainingDue > 0) {
      overdueClients.push({
        clientId: client.id,
        storeName: client.storeName,
        contactName: client.contactName,
        phone: client.phone,
        whatsapp: client.whatsapp || client.phone,
        remainingDue: billing.remainingDue,
        overdueDays: billing.overdueDays,
        lastPaymentDate: billing.lastPaymentDate,
        lastPaymentAmount: billing.lastPaymentAmount,
        planName: client.planName,
        tier: rec.tier,
      });
    }

    // Usage alerts & inactivity >= 14 days
    const util = computeUtilizationPercents(client, rec, trustedNowMs);
    if (util.maxPct >= 100) {
      usageAlerts.push({
        clientId: client.id,
        storeName: client.storeName,
        alertKind: 'limit_100',
        detail: util.detailParts.join(' · ') || `تجاوز الحد (${util.maxPct}%)`,
        maxUtilizationPct: util.maxPct,
        daysInactive: health.daysSinceLastActivity,
      });
    } else if (util.maxPct >= 80) {
      usageAlerts.push({
        clientId: client.id,
        storeName: client.storeName,
        alertKind: 'limit_80',
        detail: util.detailParts.join(' · ') || `اقتراب من الحد (${util.maxPct}%)`,
        maxUtilizationPct: util.maxPct,
        daysInactive: health.daysSinceLastActivity,
      });
    }

    if (health.isAtRiskInactive14d) {
      usageAlerts.push({
        clientId: client.id,
        storeName: client.storeName,
        alertKind: 'inactive_14d',
        detail: `لم يسجل نشاطاً منذ ${health.daysSinceLastActivity ?? 14} يوماً`,
        maxUtilizationPct: util.maxPct,
        daysInactive: health.daysSinceLastActivity,
      });
    }

    // Profitability vs Firebase cost
    totalMonthlyRevenueEgp += margin.monthlyRevenueEgp;
    totalMonthlyFirebaseCostEgp += margin.monthlyCostEgp;
    profitabilityRows.push({
      clientId: client.id,
      storeName: client.storeName,
      planName: client.planName,
      monthlyRevenueEgp: margin.monthlyRevenueEgp,
      monthlyFirebaseCostEgp: margin.monthlyCostEgp,
      monthlyProfitEgp: margin.monthlyProfitEgp,
      marginPercent: margin.marginPercent,
      tier: rec.tier,
    });

    allTopRows.push({
      clientId: client.id,
      storeName: client.storeName,
      tier: rec.tier,
      periodPaid: round2(periodPaidForClient),
      lifetimePaid: round2(billing.totalPaid),
      monthlyInvoices: rec.usage?.invoicesThisMonth || 0,
      estimatedDbMb: rec.usage?.estimatedDbMb || 0,
      healthScore: health.score,
    });
  }

  collectedTotal = round2(collectedTotal);
  previousCollectedTotal = round2(previousCollectedTotal);
  estimatedMrr = round2(estimatedMrr);
  const revenueChangePercent =
    previousCollectedTotal > 0
      ? Math.round(((collectedTotal - previousCollectedTotal) / previousCollectedTotal) * 100)
      : collectedTotal > 0
        ? null
        : 0;

  overdueClients.sort((a, b) => b.overdueDays - a.overdueDays || b.remainingDue - a.remainingDue);
  expiringSoon.sort((a, b) => a.daysRemaining - b.daysRemaining);
  usageAlerts.sort((a, b) => {
    const rank = (k: UsageAlertRow['alertKind']) => (k === 'limit_100' ? 3 : k === 'limit_80' ? 2 : 1);
    return rank(b.alertKind) - rank(a.alertKind) || b.maxUtilizationPct - a.maxUtilizationPct;
  });
  profitabilityRows.sort((a, b) => b.monthlyProfitEgp - a.monthlyProfitEgp);

  const totalOverdueAmount = round2(
    overdueClients.reduce((sum, c) => sum + c.remainingDue, 0)
  );
  const expectedRenewalTotal = round2(
    expiringSoon.reduce((sum, c) => sum + c.expectedRenewalAmount, 0)
  );
  const totalMonthlyProfitEgp = round2(totalMonthlyRevenueEgp - totalMonthlyFirebaseCostEgp);
  const overallMarginPercent =
    totalMonthlyRevenueEgp > 0
      ? Math.round((totalMonthlyProfitEgp / totalMonthlyRevenueEgp) * 100)
      : 0;

  const limitExceededCount = usageAlerts.filter((a) => a.alertKind === 'limit_100').length;
  const limitNearCount = usageAlerts.filter((a) => a.alertKind === 'limit_80').length;
  const inactive14dCount = usageAlerts.filter((a) => a.alertKind === 'inactive_14d').length;

  const periodWord =
    preset === 'current_month'
      ? 'هذا الشهر'
      : preset === 'previous_month'
        ? 'الشهر السابق'
        : `الفترة (${period.periodStart} إلى ${period.periodEnd})`;

  const summaryParts = [
    `حصّلت ${formatMoney(collectedTotal)} ${currency} في ${periodWord}`,
    overdueClients.length > 0
      ? `${overdueClients.length} عملاء متأخرون بإجمالي ${formatMoney(totalOverdueAmount)} ${currency}`
      : 'لا يوجد عملاء متأخرون حالياً',
    expiringSoon.length > 0
      ? `${expiringSoon.length} اشتراكات تنتهي خلال 30 يوماً (تجديد متوقع ${formatMoney(expectedRenewalTotal)} ${currency})`
      : 'لا توجد اشتراكات تنتهي خلال 30 يوماً',
  ];
  if (limitExceededCount + limitNearCount > 0) {
    summaryParts.push(`${limitExceededCount + limitNearCount} تنبيهات استهلاك قريبة/متجاوزة للحد`);
  }

  return {
    id: `rpt_${period.periodStart}_${period.periodEnd}_${trustedNowMs}`,
    title: period.title,
    preset,
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    previousPeriodStart: period.previousPeriodStart,
    previousPeriodEnd: period.previousPeriodEnd,
    generatedAt: new Date(trustedNowMs).toISOString(),
    currency,
    summaryText: `${summaryParts.join('، ')}.`,
    collectedTotal,
    previousCollectedTotal,
    revenueChangePercent,
    paymentsCount,
    estimatedMrr,
    revenueByPlan: toBreakdownList(byPlanMap, collectedTotal),
    revenueByMethod: toBreakdownList(byMethodMap, collectedTotal),
    overdueClients,
    totalOverdueAmount,
    expiringSoon,
    expectedRenewalTotal,
    expiredOrLocked,
    clientStats: {
      total: visibleClients.length,
      active: activeCount,
      newInPeriod,
      renewedInPeriod,
      churnedOrSuspended,
      approved: approvedCount,
      pendingApproval: pendingApprovalCount,
      blocked: blockedCount,
      vipCount,
    },
    usageAlerts,
    limitExceededCount,
    limitNearCount,
    inactive14dCount,
    profitabilityRows,
    totalMonthlyRevenueEgp: round2(totalMonthlyRevenueEgp),
    totalMonthlyFirebaseCostEgp: round2(totalMonthlyFirebaseCostEgp),
    totalMonthlyProfitEgp,
    overallMarginPercent,
    topByRevenue: [...allTopRows]
      .sort((a, b) => b.periodPaid - a.periodPaid || b.lifetimePaid - a.lifetimePaid)
      .slice(0, 5),
    topByUsage: [...allTopRows]
      .sort((a, b) => b.monthlyInvoices - a.monthlyInvoices || b.estimatedDbMb - a.estimatedDbMb)
      .slice(0, 5),
    vipClients: allTopRows.filter((r) => r.tier === 'vip'),
  };
}

export function evaluateInstantOwnerAlerts(
  report: OwnerReportData,
  settings: OwnerReportScheduleSettings,
  trustedNowMs = Date.now()
): OwnerInstantAlert[] {
  if (!settings.instantAlerts.enabled) return [];
  const nowIso = new Date(trustedNowMs).toISOString();
  const alerts: OwnerInstantAlert[] = [];
  const overdueMin = Math.max(1, settings.instantAlerts.overdueDaysThreshold || 7);

  for (const row of report.overdueClients) {
    if (row.overdueDays >= overdueMin) {
      alerts.push({
        id: `alert_overdue_${row.clientId}`,
        type: 'overdue',
        severity: row.overdueDays >= overdueMin * 2 ? 'critical' : 'warning',
        clientId: row.clientId,
        clientName: row.storeName,
        title: `تأخر سداد: ${row.storeName}`,
        message: `متأخر منذ ${row.overdueDays} يوم بمبلغ ${formatMoney(row.remainingDue)} ${report.currency}.`,
        acknowledged: false,
        createdAt: nowIso,
      });
    }
  }

  if (settings.instantAlerts.notifyOnExpiry) {
    for (const ex of report.expiredOrLocked) {
      alerts.push({
        id: `alert_expired_${ex.clientId}`,
        type: 'expired',
        severity: 'critical',
        clientId: ex.clientId,
        clientName: ex.storeName,
        title: `اشتراك منتهٍ/مقفول: ${ex.storeName}`,
        message: ex.reason,
        acknowledged: false,
        createdAt: nowIso,
      });
    }
  }

  const pctThreshold = settings.instantAlerts.notifyOnLimitPct || 80;
  for (const u of report.usageAlerts) {
    if (u.alertKind === 'limit_100' || (u.alertKind === 'limit_80' && pctThreshold <= 80)) {
      alerts.push({
        id: `alert_${u.alertKind}_${u.clientId}`,
        type: u.alertKind,
        severity: u.alertKind === 'limit_100' ? 'critical' : 'warning',
        clientId: u.clientId,
        clientName: u.storeName,
        title: `${u.alertKind === 'limit_100' ? 'تجاوز حدود الباقة' : 'اقتراب من حدود الباقة'}: ${u.storeName}`,
        message: u.detail,
        acknowledged: false,
        createdAt: nowIso,
      });
    } else if (u.alertKind === 'inactive_14d') {
      alerts.push({
        id: `alert_inactive_${u.clientId}`,
        type: 'inactive_14d',
        severity: 'warning',
        clientId: u.clientId,
        clientName: u.storeName,
        title: `عميل غير نشط (14+ يوم): ${u.storeName}`,
        message: u.detail,
        acknowledged: false,
        createdAt: nowIso,
      });
    }
  }

  return alerts;
}

export function buildOwnerWhatsAppSummaryText(report: OwnerReportData): string {
  const changeStr =
    report.revenueChangePercent === null
      ? 'جديد'
      : `${report.revenueChangePercent >= 0 ? '+' : ''}${report.revenueChangePercent}%`;

  const lines = [
    `📊 *ملخص منصة المخزن الشامل*`,
    `🗓️ ${report.title}`,
    `━━━━━━━━━━━━━━`,
    `💰 المحصّل: *${formatMoney(report.collectedTotal)} ${report.currency}* (${changeStr} عن الفترة السابقة)`,
    `🔁 الإيراد الشهري المتكرر (MRR): *${formatMoney(report.estimatedMrr)} ${report.currency}*`,
    `📈 صافي الربح التقديري بعد Firebase: *${formatMoney(report.totalMonthlyProfitEgp)} ${report.currency}* (${report.overallMarginPercent}%)`,
    `━━━━━━━━━━━━━━`,
    `⚠️ متأخرون في السداد: *${report.overdueClients.length}* بإجمالي *${formatMoney(report.totalOverdueAmount)} ${report.currency}*`,
    `⏳ ينتهي خلال 30 يوماً: *${report.expiringSoon.length}* (تجديد متوقع: ${formatMoney(report.expectedRenewalTotal)} ${report.currency})`,
    `🔒 منتهٍ/مقفول: *${report.expiredOrLocked.length}*`,
    `👥 العملاء: ${report.clientStats.total} (نشط: ${report.clientStats.active} · جديد: ${report.clientStats.newInPeriod} · VIP: ${report.clientStats.vipCount})`,
    `🚨 تنبيهات استهلاك: ${report.limitExceededCount} متجاوز · ${report.limitNearCount} قريب · ${report.inactive14dCount} غير نشط 14+ يوم`,
  ];
  return lines.join('\n');
}

export function buildOwnerWhatsAppUrl(phone: string | undefined, text: string): string {
  const clean = normalizeEgyptPhone(phone || '');
  const prefix = clean ? `https://wa.me/${clean}?text=` : 'https://wa.me/?text=';
  return `${prefix}${encodeURIComponent(text)}`;
}

export function buildOverdueReminderText(
  row: OverdueClientRow,
  currency = 'ج.م'
): string {
  return [
    `مرحباً أ/ ${row.contactName || row.storeName}،`,
    `تذكير ودي بخصوص اشتراك *${row.storeName}* في منصة المخزن الشامل (${row.planName}):`,
    `• المبلغ المتبقي: ${formatMoney(row.remainingDue)} ${currency}`,
    `• متأخر منذ: ${row.overdueDays} يوم`,
    `يرجى سداد المستحق وإرسال صورة الإيصال لاستمرار الخدمة دون انقطاع. شكراً لك!`,
  ].join('\n');
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates clean RTL Arabic HTML for email / printable PDF.
 * NEVER includes passwords, credentials, or client-store sales/profits.
 */
export function buildOwnerReportHtml(
  report: OwnerReportData,
  sections?: Partial<Record<ReportSectionKey, boolean>>
): string {
  const show = (k: ReportSectionKey) => sections?.[k] !== false;
  const currency = escapeHtml(report.currency);

  const overdueRowsHtml = report.overdueClients
    .map(
      (c) => `
      <tr>
        <td style="padding:8px;border:1px solid #e2e8f0;font-weight:700">${escapeHtml(c.storeName)}</td>
        <td style="padding:8px;border:1px solid #e2e8f0;color:#be123c;font-weight:700">${formatMoney(c.remainingDue)} ${currency}</td>
        <td style="padding:8px;border:1px solid #e2e8f0">${c.overdueDays} يوم</td>
        <td style="padding:8px;border:1px solid #e2e8f0">${escapeHtml(c.lastPaymentDate || '—')}</td>
      </tr>`
    )
    .join('');

  const expiringRowsHtml = report.expiringSoon
    .map(
      (c) => `
      <tr>
        <td style="padding:8px;border:1px solid #e2e8f0;font-weight:700">${escapeHtml(c.storeName)}</td>
        <td style="padding:8px;border:1px solid #e2e8f0">${escapeHtml(c.endDate)}</td>
        <td style="padding:8px;border:1px solid #e2e8f0">${c.daysRemaining} يوم</td>
        <td style="padding:8px;border:1px solid #e2e8f0">${formatMoney(c.expectedRenewalAmount)} ${currency}</td>
      </tr>`
    )
    .join('');

  const profitRowsHtml = report.profitabilityRows
    .map(
      (r) => `
      <tr>
        <td style="padding:8px;border:1px solid #e2e8f0;font-weight:700">${escapeHtml(r.storeName)}</td>
        <td style="padding:8px;border:1px solid #e2e8f0">${formatMoney(r.monthlyRevenueEgp)} ${currency}</td>
        <td style="padding:8px;border:1px solid #e2e8f0">${r.monthlyFirebaseCostEgp.toFixed(2)} ${currency}</td>
        <td style="padding:8px;border:1px solid #e2e8f0;color:${r.monthlyProfitEgp >= 0 ? '#047857' : '#be123c'};font-weight:700">${r.monthlyProfitEgp.toFixed(2)} ${currency} (${r.marginPercent}%)</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(report.title)}</title>
</head>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:Tahoma,Arial,sans-serif;color:#0f172a;direction:rtl">
  <div style="max-width:760px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden">
    <div style="background:linear-gradient(135deg,#047857,#0f766e);color:#ffffff;padding:20px 24px">
      <h1 style="margin:0;font-size:20px">المخزن الشامل — ${escapeHtml(report.title)}</h1>
      <p style="margin:6px 0 0;font-size:12px;opacity:.9">الفترة: ${escapeHtml(report.periodStart)} إلى ${escapeHtml(report.periodEnd)} · تقرير سري خاص بالمالك</p>
    </div>
    <div style="padding:20px 24px">
      ${
        show('summary')
          ? `<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:12px 16px;font-size:13px;font-weight:700;color:#064e3b;margin-bottom:18px">${escapeHtml(report.summaryText)}</div>`
          : ''
      }
      ${
        show('revenue')
          ? `<h2 style="font-size:15px;margin:16px 0 8px">الإيرادات</h2>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:14px">
        <tr>
          <td style="padding:10px;border:1px solid #e2e8f0;background:#f8fafc"><strong>المحصّل:</strong> ${formatMoney(report.collectedTotal)} ${currency}</td>
          <td style="padding:10px;border:1px solid #e2e8f0;background:#f8fafc"><strong>الفترة السابقة:</strong> ${formatMoney(report.previousCollectedTotal)} ${currency}</td>
          <td style="padding:10px;border:1px solid #e2e8f0;background:#f8fafc"><strong>MRR تقديري:</strong> ${formatMoney(report.estimatedMrr)} ${currency}</td>
        </tr>
      </table>`
          : ''
      }
      ${
        show('overdue')
          ? `<h2 style="font-size:15px;margin:16px 0 8px">المتأخرون في السداد (${report.overdueClients.length}) — الإجمالي ${formatMoney(report.totalOverdueAmount)} ${currency}</h2>
      ${
        report.overdueClients.length > 0
          ? `<table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px">
        <thead><tr style="background:#fef2f2"><th style="padding:8px;border:1px solid #e2e8f0">العميل</th><th style="padding:8px;border:1px solid #e2e8f0">المتبقي</th><th style="padding:8px;border:1px solid #e2e8f0">التأخير</th><th style="padding:8px;border:1px solid #e2e8f0">آخر دفعة</th></tr></thead>
        <tbody>${overdueRowsHtml}</tbody>
      </table>`
          : '<p style="font-size:12px;color:#475569">لا يوجد عملاء متأخرون في السداد.</p>'
      }`
          : ''
      }
      ${
        show('expiring')
          ? `<h2 style="font-size:15px;margin:16px 0 8px">قريبو انتهاء الاشتراك خلال 30 يوماً (${report.expiringSoon.length})</h2>
      ${
        report.expiringSoon.length > 0
          ? `<table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px">
        <thead><tr style="background:#fffbeb"><th style="padding:8px;border:1px solid #e2e8f0">العميل</th><th style="padding:8px;border:1px solid #e2e8f0">الانتهاء</th><th style="padding:8px;border:1px solid #e2e8f0">المتبقي</th><th style="padding:8px;border:1px solid #e2e8f0">تجديد متوقع</th></tr></thead>
        <tbody>${expiringRowsHtml}</tbody>
      </table>`
          : '<p style="font-size:12px;color:#475569">لا توجد اشتراكات تنتهي خلال 30 يوماً.</p>'
      }`
          : ''
      }
      ${
        show('clients')
          ? `<h2 style="font-size:15px;margin:16px 0 8px">إحصاءات العملاء</h2>
      <p style="font-size:12px;line-height:1.8">الإجمالي: <strong>${report.clientStats.total}</strong> · النشطون: <strong>${report.clientStats.active}</strong> · الجدد: <strong>${report.clientStats.newInPeriod}</strong> · المجددون: <strong>${report.clientStats.renewedInPeriod}</strong> · الموقوفون/المحظورون: <strong>${report.clientStats.churnedOrSuspended}</strong> · بانتظار الاعتماد: <strong>${report.clientStats.pendingApproval}</strong> · VIP: <strong>${report.clientStats.vipCount}</strong></p>`
          : ''
      }
      ${
        show('profitability')
          ? `<h2 style="font-size:15px;margin:16px 0 8px">هامش الربح مقابل تكلفة Firebase التقديرية (${report.overallMarginPercent}%)</h2>
      <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px">
        <thead><tr style="background:#f8fafc"><th style="padding:8px;border:1px solid #e2e8f0">العميل</th><th style="padding:8px;border:1px solid #e2e8f0">إيراد شهري</th><th style="padding:8px;border:1px solid #e2e8f0">تكلفة Firebase</th><th style="padding:8px;border:1px solid #e2e8f0">صافي الربح</th></tr></thead>
        <tbody>${profitRowsHtml}</tbody>
      </table>`
          : ''
      }
      <p style="margin-top:20px;font-size:11px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:10px">تم إنشاء هذا التقرير تلقائياً من بيانات اشتراكات المنصة فقط — لا يحتوي على أي كلمات مرور أو أرقام مبيعات من داخل متاجر العملاء.</p>
    </div>
  </div>
</body>
</html>`;
}

export function exportOwnerReportToExcel(report: OwnerReportData): void {
  const wb = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.json_to_sheet([
    { البند: 'عنوان التقرير', القيمة: report.title },
    { البند: 'من تاريخ', القيمة: report.periodStart },
    { البند: 'إلى تاريخ', القيمة: report.periodEnd },
    { البند: 'الملخص التنفيذي', القيمة: report.summaryText },
    { البند: `إجمالي المحصّل (${report.currency})`, القيمة: report.collectedTotal },
    { البند: `الفترة السابقة (${report.currency})`, القيمة: report.previousCollectedTotal },
    { البند: 'نسبة التغير (%)', القيمة: report.revenueChangePercent ?? 'جديد' },
    { البند: `MRR التقديري (${report.currency})`, القيمة: report.estimatedMrr },
    { البند: `إجمالي المستحق المتأخر (${report.currency})`, القيمة: report.totalOverdueAmount },
    { البند: `التجديد المتوقع خلال 30 يوماً (${report.currency})`, القيمة: report.expectedRenewalTotal },
    { البند: 'صافي الربح الشهري بعد Firebase', القيمة: report.totalMonthlyProfitEgp },
    { البند: 'هامش الربح الإجمالي (%)', القيمة: report.overallMarginPercent },
    { البند: 'إجمالي العملاء', القيمة: report.clientStats.total },
    { البند: 'عملاء جدد في الفترة', القيمة: report.clientStats.newInPeriod },
    { البند: 'عملاء بانتظار الاعتماد', القيمة: report.clientStats.pendingApproval },
  ]);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'الملخص');

  if (report.overdueClients.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.overdueClients.map((c) => ({
          المتجر: c.storeName,
          المسؤول: c.contactName,
          الهاتف: c.phone,
          الباقة: c.planName,
          [`المتبقي (${report.currency})`]: c.remainingDue,
          'أيام التأخير': c.overdueDays,
          'آخر دفعة': c.lastPaymentDate || '—',
        }))
      ),
      'المتأخرون'
    );
  }

  if (report.expiringSoon.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.expiringSoon.map((c) => ({
          المتجر: c.storeName,
          الباقة: c.planName,
          'تاريخ الانتهاء': c.endDate,
          'الأيام المتبقية': c.daysRemaining,
          [`التجديد المتوقع (${report.currency})`]: c.expectedRenewalAmount,
        }))
      ),
      'قريبو الانتهاء'
    );
  }

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      report.profitabilityRows.map((r) => ({
        المتجر: r.storeName,
        الباقة: r.planName,
        'إيراد شهري': r.monthlyRevenueEgp,
        'تكلفة Firebase': r.monthlyFirebaseCostEgp,
        'صافي الربح': r.monthlyProfitEgp,
        'الهامش (%)': r.marginPercent,
      }))
    ),
    'هامش الربح'
  );

  if (report.usageAlerts.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.usageAlerts.map((u) => ({
          المتجر: u.storeName,
          'نوع التنبيه':
            u.alertKind === 'limit_100'
              ? 'تجاوز 100%'
              : u.alertKind === 'limit_80'
                ? 'اقتراب 80%+'
                : 'غير نشط 14+ يوم',
          التفاصيل: u.detail,
        }))
      ),
      'تنبيهات الاستهلاك'
    );
  }

  XLSX.writeFile(wb, `almakhzan-owner-report-${report.periodStart}_${report.periodEnd}.xlsx`);
}

export function shouldScheduleFireNow(
  settings: OwnerReportScheduleSettings,
  cairoNow: { year: number; month: number; day: number; weekday: number; hour: number }
): boolean {
  if (!settings.enabled) return false;
  if (cairoNow.hour !== settings.hourCairo) return false;
  if (settings.frequency === 'daily') return true;
  if (settings.frequency === 'weekly') return cairoNow.weekday === settings.dayOfWeek;
  return cairoNow.day === settings.dayOfMonth;
}
