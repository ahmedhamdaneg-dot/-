import { getShareBaseUrl } from '../config/appConfig';
import {
  ApprovalStartMode,
  ClientApprovalStatus,
  SaaSClientRecord,
  SubscriptionHistoryEntry,
  TenantStatusProjection,
} from '../types/marketing';
import {
  BoundRenewalCodeRecord,
  ProvisionedClientAccount,
} from '../types/phase25';
import { LicensePlan } from '../types/platform';
import { CloudUser } from '../types/store';
import { addDaysIsoDate, diffDaysIso } from './platformControl';
import { normalizeEgyptPhone } from './whatsapp';

export const PLATFORM_DEFAULT_BRAND_NAME = 'المخزن الشامل';

export const APPROVAL_STATUS_META: Record<
  ClientApprovalStatus,
  { label: string; badgeCls: string; dotCls: string }
> = {
  pending: {
    label: 'بانتظار الاعتماد',
    badgeCls:
      'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700',
    dotCls: 'bg-amber-500',
  },
  approved: {
    label: 'معتمد',
    badgeCls:
      'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700',
    dotCls: 'bg-emerald-600',
  },
  blocked: {
    label: 'محظور',
    badgeCls:
      'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-700',
    dotCls: 'bg-rose-600',
  },
};

/**
 * Legacy clients created before Phase 33 (e.g. النور, المتحدة) do not have
 * approvalStatus set — they MUST remain approved automatically.
 */
export function resolveClientApprovalStatus(
  client: Pick<SaaSClientRecord, 'approvalStatus'> | null | undefined
): ClientApprovalStatus {
  if (!client) return 'approved';
  return client.approvalStatus ?? 'approved';
}

/**
 * Guards global platform branding against accidentally being overwritten by a
 * tenant/client name (e.g., from legacy reset flow).
 */
export function isPlatformBrandPollutedByClient(
  platformBrandName: string,
  clients: Pick<SaaSClientRecord, 'storeName'>[]
): boolean {
  const cleanBrand = (platformBrandName || '').trim();
  if (!cleanBrand) return true;
  if (cleanBrand === PLATFORM_DEFAULT_BRAND_NAME) return false;
  return clients.some(
    (c) => (c.storeName || '').trim() !== '' && c.storeName.trim() === cleanBrand
  );
}

export function buildTenantStatusProjection(
  client: SaaSClientRecord,
  nowIso = new Date().toISOString()
): TenantStatusProjection {
  return {
    tenantId: client.id,
    approvalStatus: resolveClientApprovalStatus(client),
    blockedReason: client.blockedReason || '',
    licensePlan: client.licensePlan,
    startDate: client.startDate,
    endDate: client.endDate,
    graceDays: typeof client.graceDays === 'number' ? client.graceDays : 7,
    suspended: client.status === 'suspended',
    archived: Boolean(client.archived),
    credentialsUpdatedBySupportAt: client.credentialsUpdatedBySupportAt || '',
    updatedAt: nowIso,
  };
}

export function computeRemainingDaysFromServer(
  endDateIso: string,
  plan: LicensePlan,
  trustedNowMs = Date.now()
): number | null {
  if (plan === 'lifetime') return null;
  if (!endDateIso || !/^\d{4}-\d{2}-\d{2}/.test(endDateIso)) return 0;
  const todayIso = new Date(trustedNowMs).toISOString().slice(0, 10);
  return diffDaysIso(todayIso, endDateIso.slice(0, 10));
}

export interface DurationUpdateInput {
  mode: 'extend_days' | 'reduce_days' | 'set_end_date' | 'change_plan' | 'set_grace_days';
  daysDelta?: number;
  targetEndDate?: string;
  targetPlan?: LicensePlan;
  graceDays?: number;
  reason?: string;
  actor: string;
  trustedNowMs: number;
}

export interface DurationUpdateResult {
  ok: boolean;
  error?: string;
  updatedClient?: SaaSClientRecord;
  historyEntry?: SubscriptionHistoryEntry;
  locksSubscriptionNow?: boolean;
  auditSummary?: string;
}

export function applySubscriptionDurationChange(
  client: SaaSClientRecord,
  input: DurationUpdateInput
): DurationUpdateResult {
  const nowIso = new Date(input.trustedNowMs).toISOString();
  const todayIso = nowIso.slice(0, 10);

  const prevStart = client.startDate || todayIso;
  const prevEnd = client.endDate || todayIso;
  const prevPlan = client.licensePlan || 'trial';
  const prevGrace = typeof client.graceDays === 'number' ? client.graceDays : 7;

  let nextStart = prevStart;
  let nextEnd = prevEnd;
  let nextPlan: LicensePlan = prevPlan;
  let nextGrace = prevGrace;
  let action: SubscriptionHistoryEntry['action'] = 'manual_date';
  let summary = '';

  if (input.mode === 'extend_days') {
    const delta = Math.max(1, Math.min(3650, Math.round(Number(input.daysDelta) || 0)));
    if (!delta) {
      return { ok: false, error: 'يرجى إدخال عدد أيام صالح للتمديد.' };
    }
    const baseIso = prevEnd >= todayIso ? prevEnd : todayIso;
    nextEnd = addDaysIsoDate(baseIso, delta);
    action = 'extend';
    summary = `تمديد الاشتراك (+${delta} يوم): من ${prevEnd} إلى ${nextEnd}`;
  } else if (input.mode === 'reduce_days') {
    const delta = Math.max(1, Math.min(3650, Math.round(Number(input.daysDelta) || 0)));
    if (!delta) {
      return { ok: false, error: 'يرجى إدخال عدد أيام صالح للتقليل.' };
    }
    nextEnd = addDaysIsoDate(prevEnd, -delta);
    action = 'reduce';
    summary = `تقليل مدة الاشتراك (-${delta} يوم): من ${prevEnd} إلى ${nextEnd}`;
  } else if (input.mode === 'set_end_date') {
    const target = (input.targetEndDate || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(target)) {
      return { ok: false, error: 'صيغة تاريخ الانتهاء غير صحيحة (YYYY-MM-DD).' };
    }
    nextEnd = target;
    action = 'manual_date';
    summary = `تعديل تاريخ الانتهاء يدوياً: من ${prevEnd} إلى ${nextEnd}`;
  } else if (input.mode === 'change_plan') {
    const targetPlan = input.targetPlan;
    if (!targetPlan || !['trial', 'monthly', 'yearly', 'lifetime'].includes(targetPlan)) {
      return { ok: false, error: 'يرجى اختيار باقة صالحة.' };
    }
    nextPlan = targetPlan;
    if (targetPlan === 'lifetime') {
      nextEnd = '2099-12-31';
    } else if (prevPlan === 'lifetime') {
      nextEnd = addDaysIsoDate(
        todayIso,
        targetPlan === 'yearly' ? 365 : targetPlan === 'monthly' ? 30 : 14
      );
    }
    action = 'plan_change';
    summary = `تغيير الباقة: من (${prevPlan}) إلى (${nextPlan}) — الانتهاء: ${nextEnd}`;
  } else if (input.mode === 'set_grace_days') {
    const g = Math.max(0, Math.min(90, Math.round(Number(input.graceDays) || 0)));
    nextGrace = g;
    action = 'grace_change';
    summary = `تعديل فترة السماح: من ${prevGrace} يوم إلى ${nextGrace} يوم`;
  }

  const nextTrialDays =
    nextPlan === 'lifetime'
      ? Math.max(client.trialDays || 365, 365)
      : Math.max(1, diffDaysIso(nextStart, nextEnd));

  const cleanReason = (input.reason || '').trim().slice(0, 300);
  const historyEntry: SubscriptionHistoryEntry = {
    id: `subh-${input.trustedNowMs}-${Math.random().toString(36).slice(2, 6)}`,
    date: nowIso,
    actor: input.actor || 'المالك',
    action,
    previousStartDate: prevStart,
    previousEndDate: prevEnd,
    newStartDate: nextStart,
    newEndDate: nextEnd,
    previousPlan: prevPlan,
    newPlan: nextPlan,
    previousGraceDays: prevGrace,
    newGraceDays: nextGrace,
    ...(cleanReason ? { reason: cleanReason } : {}),
  };

  const locksSubscriptionNow =
    nextPlan !== 'lifetime' && diffDaysIso(todayIso, nextEnd) < 0;

  const updatedClient: SaaSClientRecord = {
    ...client,
    startDate: nextStart,
    endDate: nextEnd,
    licensePlan: nextPlan,
    graceDays: nextGrace,
    trialDays: nextTrialDays,
    subscriptionHistory: [historyEntry, ...(client.subscriptionHistory || [])].slice(0, 50),
    updatedAt: nowIso,
  };

  return {
    ok: true,
    updatedClient,
    historyEntry,
    locksSubscriptionNow,
    auditSummary: cleanReason ? `${summary} — السبب: ${cleanReason}` : summary,
  };
}

export function undoLastSubscriptionChange(
  client: SaaSClientRecord,
  entryId: string,
  actor: string,
  trustedNowMs: number
): DurationUpdateResult {
  const history = client.subscriptionHistory || [];
  const target = history.find((h) => h.id === entryId && !h.undone && h.action !== 'undo');
  if (!target) {
    return { ok: false, error: 'لم يتم العثور على تعديل قابل للتراجع.' };
  }
  const nowIso = new Date(trustedNowMs).toISOString();
  const undoEntry: SubscriptionHistoryEntry = {
    id: `subh-undo-${trustedNowMs}-${Math.random().toString(36).slice(2, 5)}`,
    date: nowIso,
    actor: actor || 'المالك',
    action: 'undo',
    previousStartDate: client.startDate,
    previousEndDate: client.endDate,
    newStartDate: target.previousStartDate,
    newEndDate: target.previousEndDate,
    previousPlan: client.licensePlan,
    newPlan: target.previousPlan,
    previousGraceDays: client.graceDays ?? 7,
    newGraceDays: target.previousGraceDays,
    reason: `تراجع عن تعديل بتاريخ ${target.date.slice(0, 10)}`,
  };

  const updatedHistory = [
    undoEntry,
    ...history.map((h) => (h.id === entryId ? { ...h, undone: true, undoneAt: nowIso } : h)),
  ].slice(0, 50);

  const nextTrialDays =
    target.previousPlan === 'lifetime'
      ? Math.max(client.trialDays || 365, 365)
      : Math.max(1, diffDaysIso(target.previousStartDate, target.previousEndDate));

  const updatedClient: SaaSClientRecord = {
    ...client,
    startDate: target.previousStartDate,
    endDate: target.previousEndDate,
    licensePlan: target.previousPlan,
    graceDays: target.previousGraceDays,
    trialDays: nextTrialDays,
    subscriptionHistory: updatedHistory,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    updatedClient,
    historyEntry: undoEntry,
    auditSummary: `تراجع عن تعديل الاشتراك: إعادة الانتهاء إلى ${target.previousEndDate} والباقة إلى (${target.previousPlan})`,
  };
}

export function applyClientApprovalTransition(
  client: SaaSClientRecord,
  nextStatus: ClientApprovalStatus,
  options: {
    startMode?: ApprovalStartMode;
    reason?: string;
    actor: string;
    trustedNowMs: number;
  }
): {
  updatedClient: SaaSClientRecord;
  historyEntry?: SubscriptionHistoryEntry;
  auditAction: string;
  auditDetails: string;
} {
  const nowIso = new Date(options.trustedNowMs).toISOString();
  const todayIso = nowIso.slice(0, 10);
  const prevStatus = resolveClientApprovalStatus(client);
  let nextStart = client.startDate;
  let nextEnd = client.endDate;
  let historyEntry: SubscriptionHistoryEntry | undefined;

  if (
    nextStatus === 'approved' &&
    options.startMode === 'from_approval' &&
    client.licensePlan !== 'lifetime'
  ) {
    const durationDays = Math.max(1, client.trialDays || diffDaysIso(client.startDate, client.endDate) || 14);
    nextStart = todayIso;
    nextEnd = addDaysIsoDate(todayIso, durationDays);
    historyEntry = {
      id: `subh-appr-${options.trustedNowMs}-${Math.random().toString(36).slice(2, 5)}`,
      date: nowIso,
      actor: options.actor,
      action: 'approval_start',
      previousStartDate: client.startDate,
      previousEndDate: client.endDate,
      newStartDate: nextStart,
      newEndDate: nextEnd,
      previousPlan: client.licensePlan,
      newPlan: client.licensePlan,
      previousGraceDays: client.graceDays ?? 7,
      newGraceDays: client.graceDays ?? 7,
      reason: 'بدء عداد الاشتراك من لحظة اعتماد المالك',
    };
  }

  const cleanReason = (options.reason || '').trim().slice(0, 300);
  const updatedClient: SaaSClientRecord = {
    ...client,
    approvalStatus: nextStatus,
    ...(nextStatus === 'approved'
      ? {
          approvalStartMode: options.startMode || client.approvalStartMode || 'from_approval',
          approvedAt: nowIso,
          approvedBy: options.actor,
        }
      : {}),
    ...(nextStatus === 'blocked' ? { blockedAt: nowIso } : {}),
    blockedReason: nextStatus === 'blocked' ? cleanReason || 'تم حظر الحساب من لوحة المالك' : '',
    status:
      nextStatus === 'blocked'
        ? 'suspended'
        : client.status === 'suspended'
          ? 'active'
          : client.status,
    startDate: nextStart,
    endDate: nextEnd,
    ...(historyEntry
      ? { subscriptionHistory: [historyEntry, ...(client.subscriptionHistory || [])].slice(0, 50) }
      : {}),
    updatedAt: nowIso,
  };
  if (nextStatus !== 'blocked') {
    delete updatedClient.blockedAt;
  }

  const labelPrev = APPROVAL_STATUS_META[prevStatus].label;
  const labelNext = APPROVAL_STATUS_META[nextStatus].label;
  const auditAction =
    nextStatus === 'approved'
      ? 'client_approved'
      : nextStatus === 'blocked'
        ? 'client_blocked'
        : 'client_approval_revoked';
  const extra =
    nextStatus === 'approved' && options.startMode === 'from_approval'
      ? ` — بدء العداد من الاعتماد (${nextStart} ← ${nextEnd})`
      : cleanReason
        ? ` — السبب: ${cleanReason}`
        : '';

  return {
    updatedClient,
    historyEntry,
    auditAction,
    auditDetails: `تغيير اعتماد "${client.storeName}" من (${labelPrev}) إلى (${labelNext})${extra}`,
  };
}

export function buildClientShopUrl(clientId: string): string {
  const origin = getShareBaseUrl();
  return origin
    ? `${origin}?shop=${encodeURIComponent(clientId)}`
    : `?shop=${encodeURIComponent(clientId)}`;
}

export function buildApprovalWhatsAppUrl(
  client: Pick<SaaSClientRecord, 'id' | 'storeName' | 'whatsapp' | 'phone'>,
  brandName = PLATFORM_DEFAULT_BRAND_NAME
): string {
  const shopUrl = buildClientShopUrl(client.id);
  const message = [
    `مرحباً ${client.storeName}،`,
    `تم اعتماد حسابك في منصة ${brandName} بنجاح ✅، يمكنك الدخول الآن عبر الرابط التالي:`,
    shopUrl,
    'نسعد بخدمتكم في أي وقت.',
  ].join('\n');
  const cleanPhone = normalizeEgyptPhone(client.whatsapp || client.phone);
  return cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function buildTwoStepCredentialWhatsAppMessages(params: {
  storeName: string;
  shopUrl: string;
  username: string;
  email: string;
  tempPassword: string;
  phone?: string;
}): {
  messageOne: string;
  messageTwo: string;
  hrefOne: string;
  hrefTwo: string;
} {
  const messageOne = [
    `مرحباً ${params.storeName}،`,
    'تم تحديث بيانات الدخول الخاصة بكم بواسطة الدعم الفني:',
    `رابط الدخول: ${params.shopUrl}`,
    `اسم المستخدم: ${params.username}`,
    `البريد الإلكتروني: ${params.email}`,
    '(ستصلكم كلمة المرور المؤقتة في رسالة منفصلة)',
  ].join('\n');

  const messageTwo = [
    `كلمة المرور المؤقتة لحساب ${params.username}:`,
    params.tempPassword,
    '⚠️ ستظهر مرة واحدة فقط، وسيُطلب منكم تغييرها فوراً عند أول تسجيل دخول.',
  ].join('\n');

  const cleanPhone = normalizeEgyptPhone(params.phone);
  const base = cleanPhone ? `https://wa.me/${cleanPhone}?text=` : 'https://wa.me/?text=';
  return {
    messageOne,
    messageTwo,
    hrefOne: `${base}${encodeURIComponent(messageOne)}`,
    hrefTwo: `${base}${encodeURIComponent(messageTwo)}`,
  };
}

export function validateUniqueUsernameInTenant(params: {
  username: string;
  tenantId: string;
  currentId: string;
  provisionedAccounts: ProvisionedClientAccount[];
  cloudUsers: CloudUser[];
}): { ok: boolean; normalized: string; error?: string } {
  const normalized = params.username
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  if (!normalized || normalized.length < 3 || normalized.length > 32) {
    return {
      ok: false,
      normalized,
      error: 'اسم المستخدم يجب أن يكون بين 3 و 32 حرفاً إنجليزياً أو رقماً.',
    };
  }
  const takenInAccounts = params.provisionedAccounts.some(
    (a) =>
      a.tenantId === params.tenantId &&
      a.id !== params.currentId &&
      a.username.trim().toLowerCase() === normalized
  );
  const takenInUsers = params.cloudUsers.some(
    (u) =>
      !u.deleted &&
      (u.tenantId || 'main_store') === params.tenantId &&
      u.uid !== params.currentId &&
      (u.username || '').trim().toLowerCase() === normalized
  );
  if (takenInAccounts || takenInUsers) {
    return {
      ok: false,
      normalized,
      error: 'اسم المستخدم مستخدم بالفعل داخل هذا العميل.',
    };
  }
  return { ok: true, normalized };
}

export function validateUniqueEmailAcrossClients(params: {
  email: string;
  currentClientId: string;
  currentAccountId: string;
  allClients: SaaSClientRecord[];
  provisionedAccounts: ProvisionedClientAccount[];
  cloudUsers: CloudUser[];
}): { ok: boolean; normalized: string; error?: string } {
  const normalized = params.email.trim().toLowerCase();
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return { ok: false, normalized, error: 'صيغة البريد الإلكتروني غير صحيحة.' };
  }
  const otherClient = params.allClients.find(
    (c) =>
      c.id !== params.currentClientId &&
      (c.email || '').trim().toLowerCase() === normalized
  );
  if (otherClient) {
    return {
      ok: false,
      normalized,
      error: `هذا البريد مستخدم بالفعل لدى عميل آخر (${otherClient.storeName}).`,
    };
  }
  const otherAcc = params.provisionedAccounts.find(
    (a) =>
      a.id !== params.currentAccountId &&
      a.tenantId !== params.currentClientId &&
      a.email.trim().toLowerCase() === normalized
  );
  if (otherAcc) {
    return {
      ok: false,
      normalized,
      error: 'هذا البريد الإلكتروني مسجل لدى عميل آخر في المنصة.',
    };
  }
  const otherUser = params.cloudUsers.find(
    (u) =>
      !u.deleted &&
      u.uid !== params.currentAccountId &&
      (u.tenantId || 'main_store') !== params.currentClientId &&
      (u.email || '').trim().toLowerCase() === normalized
  );
  if (otherUser) {
    return {
      ok: false,
      normalized,
      error: 'هذا البريد الإلكتروني مستخدم في حساب عميل آخر.',
    };
  }
  return { ok: true, normalized };
}

export function cascadeEmailChangeToBoundCodes(
  boundCodes: BoundRenewalCodeRecord[],
  tenantId: string,
  oldEmail: string,
  newEmail: string
): { updatedCodes: BoundRenewalCodeRecord[]; changedCount: number } {
  const cleanOld = oldEmail.trim().toLowerCase();
  const cleanNew = newEmail.trim().toLowerCase();
  let changedCount = 0;
  const updatedCodes = boundCodes.map((code) => {
    if (
      code.tenantId === tenantId &&
      code.status === 'generated' &&
      code.boundEmail.trim().toLowerCase() === cleanOld
    ) {
      changedCount += 1;
      return { ...code, boundEmail: cleanNew };
    }
    return code;
  });
  return { updatedCodes, changedCount };
}
