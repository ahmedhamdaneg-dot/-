import {
  Client360Record,
  CLIENT_TIER_META,
  ClientTier,
} from '../types/client360';
import {
  ClientApprovalStatus,
  SaaSClientRecord,
  SubscriptionRequestRecord,
} from '../types/marketing';
import { LicensePlan } from '../types/platform';
import { NavTab, TenantSessionRecord } from '../types/store';
import { TenantCustomizationConfig } from '../types/tenantCustomization';
import {
  computeClientBillingSummary,
  computeTenureMonths,
} from './client360Helpers';
import {
  computeRemainingDaysFromServer,
  resolveClientApprovalStatus,
} from './phase33OwnerHelpers';

export type UnifiedStage =
  | 'new'
  | 'contacted'
  | 'trial_active'
  | 'subscribed'
  | 'expired'
  | 'suspended';

export type UnifiedStageTabId =
  | 'all'
  | 'new'
  | 'trial'
  | 'subscribed'
  | 'inactive';

export type UnifiedColumnKey =
  | 'store'
  | 'activity'
  | 'phone'
  | 'plan'
  | 'stage'
  | 'subscribedSince'
  | 'expiry'
  | 'approval'
  | 'users'
  | 'remainingBalance'
  | 'lastActivity'
  | 'tier';

export interface UnifiedColumnMeta {
  key: UnifiedColumnKey;
  label: string;
  defaultVisible: boolean;
  locked?: boolean;
}

export const UNIFIED_CLIENT_COLUMNS: UnifiedColumnMeta[] = [
  { key: 'store', label: 'اسم المحل والمسؤول', defaultVisible: true, locked: true },
  { key: 'activity', label: 'النشاط', defaultVisible: true },
  { key: 'phone', label: 'الهاتف / واتساب', defaultVisible: true },
  { key: 'plan', label: 'الباقة', defaultVisible: true },
  { key: 'stage', label: 'المرحلة', defaultVisible: true },
  { key: 'subscribedSince', label: 'مشترك منذ', defaultVisible: true },
  { key: 'expiry', label: 'الانتهاء والمتبقي', defaultVisible: true },
  { key: 'approval', label: 'الاعتماد', defaultVisible: true },
  { key: 'users', label: 'المستخدمون', defaultVisible: true },
  { key: 'remainingBalance', label: 'المتبقي عليه', defaultVisible: true },
  { key: 'lastActivity', label: 'آخر نشاط', defaultVisible: true },
  { key: 'tier', label: 'التصنيف', defaultVisible: true },
];

export interface UnifiedColumnPrefs {
  order: UnifiedColumnKey[];
  hidden: UnifiedColumnKey[];
}

export const DEFAULT_UNIFIED_COLUMN_PREFS: UnifiedColumnPrefs = {
  order: UNIFIED_CLIENT_COLUMNS.map((c) => c.key),
  hidden: [],
};

export const UNIFIED_STAGE_META: Record<
  UnifiedStage,
  { label: string; badgeCls: string; dotCls: string; order: number }
> = {
  new: {
    label: 'طلب جديد',
    badgeCls:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-800',
    dotCls: 'bg-rose-500',
    order: 1,
  },
  contacted: {
    label: 'تم التواصل',
    badgeCls:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800',
    dotCls: 'bg-amber-500',
    order: 2,
  },
  trial_active: {
    label: 'تجربة مفعلة',
    badgeCls:
      'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-800',
    dotCls: 'bg-sky-500',
    order: 3,
  },
  subscribed: {
    label: 'مشترك',
    badgeCls:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800',
    dotCls: 'bg-emerald-500',
    order: 4,
  },
  expired: {
    label: 'منتهي',
    badgeCls:
      'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-200 dark:border-orange-800',
    dotCls: 'bg-orange-500',
    order: 5,
  },
  suspended: {
    label: 'مرفوض / موقوف',
    badgeCls:
      'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dotCls: 'bg-slate-500',
    order: 6,
  },
};

export interface UnifiedClientRow {
  rowId: string;
  kind: 'request' | 'client';
  request?: SubscriptionRequestRecord;
  client?: SaaSClientRecord;
  client360?: Client360Record;
  // Identity
  storeName: string;
  contactName: string;
  email: string;
  phone: string;
  whatsapp: string;
  activity: string;
  governorate: string;
  // Original request lineage (retained after conversion!)
  requestNumber: string;
  requestDate: string;
  requestedPlanName: string;
  requestNotes: string;
  // Subscription & stage
  stage: UnifiedStage;
  planName: string;
  licensePlan?: LicensePlan;
  approvalStatus: ClientApprovalStatus | 'request_only';
  subscribedSinceIso: string;
  tenureLabel: string;
  endDate: string;
  daysRemaining: number | null;
  // Metrics & CRM
  usersCount: number;
  maxUsers: number;
  remainingBalance: number;
  currency: string;
  isOverdue: boolean;
  isExpiringSoon: boolean;
  isInactive14d: boolean;
  isRequestOverdue24h: boolean;
  isOnlineNow: boolean;
  lastActivityAt: string;
  tier: ClientTier;
  tierLabel: string;
  privateNotes: string;
  nextFollowUpDate: string;
  lastContactedAt: string;
  archived: boolean;
}

export interface UnifiedClientsFilters {
  tab: UnifiedStageTabId;
  search: string;
  stage: UnifiedStage | 'all';
  plan: string;
  activity: string;
  governorate: string;
  approval: ClientApprovalStatus | 'request_only' | 'all';
  onlyOverdue: boolean;
  onlyExpiringSoon: boolean;
  onlyInactive14d: boolean;
  onlyVip: boolean;
  showArchived: boolean;
}

export const DEFAULT_UNIFIED_FILTERS: UnifiedClientsFilters = {
  tab: 'all',
  search: '',
  stage: 'all',
  plan: 'all',
  activity: 'all',
  governorate: 'all',
  approval: 'all',
  onlyOverdue: false,
  onlyExpiringSoon: false,
  onlyInactive14d: false,
  onlyVip: false,
  showArchived: false,
};

export interface UnifiedStageCounts {
  all: number;
  new: number;
  trial: number;
  subscribed: number;
  inactive: number;
}

export interface UnifiedClientsSummary {
  totalClients: number;
  activeSubscribers: number;
  inTrial: number;
  newRequestsWaiting: number;
  overdue24hRequests: number;
  expiringSoon: number;
}

const PLAN_LABELS_AR: Record<LicensePlan, string> = {
  trial: 'تجريبي',
  monthly: 'شهري',
  yearly: 'سنوي',
  lifetime: 'دائم',
};

const ONLINE_WINDOW_MS = 10 * 60 * 1000; // 10 min
const REQUEST_OVERDUE_MS = 24 * 60 * 60 * 1000; // 24 hours

function formatTenureAr(months: number): string {
  const m = Math.max(0, Math.floor(months));
  if (m === 0) return 'أقل من شهر';
  if (m === 1) return 'شهر';
  if (m === 2) return 'شهران';
  if (m <= 10) return `${m} أشهر`;
  const years = Math.floor(m / 12);
  const rem = m % 12;
  const yearText = years === 1 ? 'سنة' : years === 2 ? 'سنتان' : `${years} سنوات`;
  if (rem === 0) return yearText;
  return `${yearText} و${rem === 1 ? 'شهر' : rem === 2 ? 'شهران' : `${rem} أشهر`}`;
}

function isExpiringWithinDays(
  client: SaaSClientRecord,
  withinDays: number,
  trustedNowMs: number
): boolean {
  if (client.licensePlan === 'lifetime' || client.archived || client.status === 'suspended') {
    return false;
  }
  const rem = computeRemainingDaysFromServer(client.endDate, client.licensePlan, trustedNowMs);
  return typeof rem === 'number' && rem >= 0 && rem <= withinDays;
}

function isClientInactive14Days(
  c360: Client360Record | undefined,
  lastSessionMs: number,
  trustedNowMs: number
): boolean {
  const usageIso = c360?.usage?.lastActivityAt || '';
  const usageMs = usageIso ? new Date(usageIso).getTime() : 0;
  const bestMs = Math.max(lastSessionMs, Number.isFinite(usageMs) ? usageMs : 0);
  if (bestMs <= 0) return false;
  return trustedNowMs - bestMs >= 14 * 24 * 60 * 60 * 1000;
}

function resolveStageForClient(
  client: SaaSClientRecord,
  daysRem: number | null
): UnifiedStage {
  const approval = resolveClientApprovalStatus(client);
  if (client.status === 'suspended' || approval === 'blocked' || client.archived) {
    return 'suspended';
  }
  if (
    client.licensePlan !== 'lifetime' &&
    typeof daysRem === 'number' &&
    daysRem < 0
  ) {
    return 'expired';
  }
  if (client.status === 'trial') return 'trial_active';
  return 'subscribed';
}

function resolveStageForRequest(req: SubscriptionRequestRecord): UnifiedStage {
  switch (req.status) {
    case 'contacted':
      return 'contacted';
    case 'trial_active':
      return 'trial_active';
    case 'subscribed':
      return 'subscribed';
    case 'rejected':
      return 'suspended';
    case 'new':
    default:
      return 'new';
  }
}

/**
 * Merges SubscriptionRequests and SaaSClients into ONE unified list.
 * Rule (Phase 38): When a request is converted to a client, it NEVER duplicates.
 * Its single row promotes to `kind: 'client'` while retaining the original request lineage.
 */
export function mergeUnifiedClientRows(params: {
  requests: readonly SubscriptionRequestRecord[];
  clients: readonly SaaSClientRecord[];
  client360Map?: Record<string, Client360Record>;
  tenantSessions?: readonly TenantSessionRecord[];
  trustedNowMs?: number;
  followUpMap?: Record<string, { lastContactedAt?: string; nextFollowUpDate?: string; privateNotes?: string }>;
}): UnifiedClientRow[] {
  const {
    requests,
    clients,
    client360Map = {},
    tenantSessions = [],
    trustedNowMs = Date.now(),
    followUpMap = {},
  } = params;

  const reqById = new Map<string, SubscriptionRequestRecord>();
  const reqByClientId = new Map<string, SubscriptionRequestRecord>();
  for (const r of requests) {
    reqById.set(r.id, r);
    if (r.convertedClientId) {
      reqByClientId.set(r.convertedClientId, r);
    }
  }

  // Track latest session timestamp per storeId/tenantId for live online dot
  const latestSessionMsByTenant = new Map<string, number>();
  for (const s of tenantSessions) {
    if (s.active === false) continue;
    const tid = s.storeId;
    if (!tid) continue;
    const ts = new Date(s.lastActiveAt || s.startedAt || '').getTime();
    if (Number.isFinite(ts)) {
      const prev = latestSessionMsByTenant.get(tid) || 0;
      if (ts > prev) latestSessionMsByTenant.set(tid, ts);
    }
  }

  const consumedRequestIds = new Set<string>();
  const rows: UnifiedClientRow[] = [];

  for (const cli of clients) {
    const linkedReq =
      (cli.requestId ? reqById.get(cli.requestId) : undefined) ||
      reqByClientId.get(cli.id);
    if (linkedReq) {
      consumedRequestIds.add(linkedReq.id);
    }

    const c360 = client360Map[cli.id];
    const approval = resolveClientApprovalStatus(cli);
    const daysRem = computeRemainingDaysFromServer(
      cli.endDate,
      cli.licensePlan,
      trustedNowMs
    );
    const stage = resolveStageForClient(cli, daysRem);

    const billingSummary = c360
      ? computeClientBillingSummary(c360, trustedNowMs)
      : null;

    const sessionMs = latestSessionMsByTenant.get(cli.id) || 0;
    const usageActivityIso = c360?.usage?.lastActivityAt || '';
    const usageMs = usageActivityIso ? new Date(usageActivityIso).getTime() : 0;
    const bestMs = Math.max(sessionMs, Number.isFinite(usageMs) ? usageMs : 0);
    const lastActivityAt = bestMs > 0 ? new Date(bestMs).toISOString() : '';
    const isOnlineNow = bestMs > 0 && trustedNowMs - bestMs <= ONLINE_WINDOW_MS;

    const subscribedSinceIso = getFirstSubscribedDate(cli);
    const tenureMonths = computeTenureMonths(subscribedSinceIso, trustedNowMs);
    const tenureLabel = formatTenureAr(tenureMonths);

    const tier: ClientTier = c360?.tier || (cli.status === 'trial' ? 'trial' : 'regular');
    const localFollow = followUpMap[cli.id];

    rows.push({
      rowId: `client:${cli.id}`,
      kind: 'client',
      client: cli,
      request: linkedReq,
      client360: c360,
      storeName: cli.storeName || linkedReq?.storeName || '—',
      contactName: cli.contactName || linkedReq?.contactName || '',
      email: cli.email || linkedReq?.email || '',
      phone: cli.phone || linkedReq?.phone || '',
      whatsapp: cli.whatsapp || linkedReq?.whatsapp || cli.phone || linkedReq?.phone || '',
      activity: cli.activity || linkedReq?.activity || '',
      governorate: cli.governorate || linkedReq?.governorate || '',
      requestNumber: cli.requestNumber || linkedReq?.requestNumber || '',
      requestDate: linkedReq?.createdAt || '',
      requestedPlanName: linkedReq?.planName || '',
      requestNotes: linkedReq?.notes || '',
      stage,
      planName: cli.planName || PLAN_LABELS_AR[cli.licensePlan] || cli.licensePlan,
      licensePlan: cli.licensePlan,
      approvalStatus: approval,
      subscribedSinceIso,
      tenureLabel,
      endDate: cli.endDate || '',
      daysRemaining: daysRem,
      usersCount: c360?.usage?.usersCount ?? 0,
      maxUsers: cli.maxUsers || 1,
      remainingBalance: billingSummary?.remainingDue ?? 0,
      currency: c360?.billing?.currency || 'ج.م',
      isOverdue: Boolean(billingSummary && billingSummary.isOverdue),
      isExpiringSoon: isExpiringWithinDays(cli, 30, trustedNowMs),
      isInactive14d: isClientInactive14Days(c360, sessionMs, trustedNowMs),
      isRequestOverdue24h: false,
      isOnlineNow,
      lastActivityAt,
      tier,
      tierLabel: CLIENT_TIER_META[tier]?.label || tier,
      privateNotes: localFollow?.privateNotes ?? c360?.privateNotes ?? linkedReq?.ownerNotes ?? '',
      nextFollowUpDate: localFollow?.nextFollowUpDate || '',
      lastContactedAt: localFollow?.lastContactedAt || '',
      archived: Boolean(cli.archived),
    });
  }

  for (const req of requests) {
    if (consumedRequestIds.has(req.id)) continue;
    // Also guard against orphan convertedClientId referencing an existing client row
    if (req.convertedClientId && clients.some((c) => c.id === req.convertedClientId)) {
      continue;
    }

    const stage = resolveStageForRequest(req);
    const createdMs = new Date(req.createdAt).getTime();
    const isRequestOverdue24h =
      req.status === 'new' &&
      Number.isFinite(createdMs) &&
      trustedNowMs - createdMs >= REQUEST_OVERDUE_MS;
    const localFollow = followUpMap[`req:${req.id}`];

    rows.push({
      rowId: `req:${req.id}`,
      kind: 'request',
      request: req,
      storeName: req.storeName || '—',
      contactName: req.contactName || '',
      email: req.email || '',
      phone: req.phone || '',
      whatsapp: req.whatsapp || req.phone || '',
      activity: req.activity || '',
      governorate: req.governorate || '',
      requestNumber: req.requestNumber || req.id,
      requestDate: req.createdAt,
      requestedPlanName: req.planName || '',
      requestNotes: req.notes || '',
      stage,
      planName: req.planName || '—',
      approvalStatus: 'request_only',
      subscribedSinceIso: '',
      tenureLabel: '',
      endDate: '',
      daysRemaining: null,
      usersCount: 0,
      maxUsers: req.expectedUsers || 1,
      remainingBalance: 0,
      currency: 'ج.م',
      isOverdue: false,
      isExpiringSoon: false,
      isInactive14d: false,
      isRequestOverdue24h,
      isOnlineNow: false,
      lastActivityAt: req.updatedAt || req.createdAt,
      tier: 'trial',
      tierLabel: 'طلب',
      privateNotes: localFollow?.privateNotes ?? req.ownerNotes ?? '',
      nextFollowUpDate: localFollow?.nextFollowUpDate || '',
      lastContactedAt: localFollow?.lastContactedAt || '',
      archived: false,
    });
  }

  // Sort: overdue 24h new requests first, then new requests, then active/trial newest first
  rows.sort((a, b) => {
    if (a.isRequestOverdue24h !== b.isRequestOverdue24h) {
      return a.isRequestOverdue24h ? -1 : 1;
    }
    const oa = UNIFIED_STAGE_META[a.stage].order;
    const ob = UNIFIED_STAGE_META[b.stage].order;
    if (oa !== ob) return oa - ob;
    const ta = new Date(a.client?.createdAt || a.requestDate || 0).getTime();
    const tb = new Date(b.client?.createdAt || b.requestDate || 0).getTime();
    return tb - ta;
  });

  return rows;
}

export function getFirstSubscribedDate(cli: SaaSClientRecord): string {
  return cli.approvedAt || cli.startDate || cli.createdAt || '';
}

export function computeUnifiedStageCounts(
  rows: readonly UnifiedClientRow[],
  includeArchived = false
): UnifiedStageCounts {
  const pool = includeArchived ? rows : rows.filter((r) => !r.archived);
  return {
    all: pool.length,
    new: pool.filter((r) => r.stage === 'new' || r.stage === 'contacted').length,
    trial: pool.filter((r) => r.stage === 'trial_active').length,
    subscribed: pool.filter((r) => r.stage === 'subscribed').length,
    inactive: pool.filter((r) => r.stage === 'expired' || r.stage === 'suspended').length,
  };
}

export function computeUnifiedClientsSummary(
  rows: readonly UnifiedClientRow[]
): UnifiedClientsSummary {
  const activePool = rows.filter((r) => !r.archived);
  return {
    totalClients: activePool.filter((r) => r.kind === 'client').length,
    activeSubscribers: activePool.filter((r) => r.stage === 'subscribed').length,
    inTrial: activePool.filter((r) => r.stage === 'trial_active').length,
    newRequestsWaiting: activePool.filter((r) => r.stage === 'new' || r.stage === 'contacted').length,
    overdue24hRequests: activePool.filter((r) => r.isRequestOverdue24h).length,
    expiringSoon: activePool.filter((r) => r.isExpiringSoon).length,
  };
}

export function filterUnifiedClientRows(
  rows: readonly UnifiedClientRow[],
  filters: UnifiedClientsFilters
): UnifiedClientRow[] {
  const q = filters.search.trim().toLowerCase();

  return rows.filter((row) => {
    if (!filters.showArchived && row.archived) return false;

    // Tab filter
    if (filters.tab === 'new' && row.stage !== 'new' && row.stage !== 'contacted') return false;
    if (filters.tab === 'trial' && row.stage !== 'trial_active') return false;
    if (filters.tab === 'subscribed' && row.stage !== 'subscribed') return false;
    if (filters.tab === 'inactive' && row.stage !== 'expired' && row.stage !== 'suspended') return false;

    // Explicit dropdown filters
    if (filters.stage !== 'all' && row.stage !== filters.stage) return false;
    if (filters.plan !== 'all' && row.planName !== filters.plan) return false;
    if (filters.activity !== 'all' && row.activity !== filters.activity) return false;
    if (filters.governorate !== 'all' && row.governorate !== filters.governorate) return false;
    if (filters.approval !== 'all' && row.approvalStatus !== filters.approval) return false;

    // Quick flags
    if (filters.onlyOverdue && !row.isOverdue) return false;
    if (filters.onlyExpiringSoon && !row.isExpiringSoon) return false;
    if (filters.onlyInactive14d && !row.isInactive14d) return false;
    if (filters.onlyVip && row.tier !== 'vip') return false;

    // Text search across store name, contact name, phone, email, request number
    if (q) {
      const haystack = [
        row.storeName,
        row.contactName,
        row.phone,
        row.whatsapp,
        row.email,
        row.requestNumber,
        row.activity,
        row.governorate,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

export function normalizeColumnPrefs(
  raw?: Partial<UnifiedColumnPrefs> | null
): UnifiedColumnPrefs {
  const allKeys = UNIFIED_CLIENT_COLUMNS.map((c) => c.key);
  const validSet = new Set<UnifiedColumnKey>(allKeys);
  const order: UnifiedColumnKey[] = [];

  if (Array.isArray(raw?.order)) {
    for (const k of raw.order) {
      if (validSet.has(k) && !order.includes(k)) order.push(k);
    }
  }
  for (const k of allKeys) {
    if (!order.includes(k)) order.push(k);
  }

  const hidden = Array.isArray(raw?.hidden)
    ? raw.hidden.filter((k) => {
        const meta = UNIFIED_CLIENT_COLUMNS.find((c) => c.key === k);
        return Boolean(meta && !meta.locked);
      })
    : [];

  return { order, hidden };
}

export function moveColumnKey(
  order: UnifiedColumnKey[],
  key: UnifiedColumnKey,
  direction: 'up' | 'down'
): UnifiedColumnKey[] {
  const idx = order.indexOf(key);
  if (idx === -1) return order;
  const target = direction === 'up' ? idx - 1 : idx + 1;
  if (target < 0 || target >= order.length) return order;
  const next = [...order];
  [next[idx], next[target]] = [next[target], next[idx]];
  return next;
}

export function getVisibleOrderedColumns(prefs: UnifiedColumnPrefs): UnifiedColumnMeta[] {
  const hiddenSet = new Set<UnifiedColumnKey>(prefs.hidden);
  return prefs.order
    .filter((k) => !hiddenSet.has(k))
    .map((k) => UNIFIED_CLIENT_COLUMNS.find((c) => c.key === k))
    .filter((m): m is UnifiedColumnMeta => Boolean(m));
}

export function countVisibleScreens(
  hiddenTabs: readonly NavTab[],
  catalog?: ReadonlyArray<{ tab: NavTab; isCoreProtected?: boolean }>
): {
  visible: number;
  total: number;
} {
  const hiddenSet = new Set(hiddenTabs);
  if (catalog && catalog.length > 0) {
    const total = catalog.length;
    const visible = catalog.filter(
      (s) => s.isCoreProtected || !hiddenSet.has(s.tab)
    ).length;
    return { visible, total };
  }
  const hiddenCount = hiddenSet.size;
  return { visible: Math.max(0, 20 - hiddenCount), total: 20 };
}

export function computeQuickPermissionDiff(
  prevCfg: TenantCustomizationConfig,
  nextCfg: TenantCustomizationConfig
): string {
  const prevHidden = new Set(prevCfg.hiddenTabs || []);
  const nextHidden = new Set(nextCfg.hiddenTabs || []);
  const hiddenAdded: string[] = [];
  const hiddenRemoved: string[] = [];

  for (const t of nextHidden) {
    if (!prevHidden.has(t)) hiddenAdded.push(t);
  }
  for (const t of prevHidden) {
    if (!nextHidden.has(t)) hiddenRemoved.push(t);
  }

  const parts: string[] = [];
  if (prevCfg.appliedPresetId !== nextCfg.appliedPresetId) {
    parts.push(`القالب: ${prevCfg.appliedPresetId || 'مخصص'} ← ${nextCfg.appliedPresetId || 'مخصص'}`);
  }
  if (hiddenAdded.length > 0) {
    parts.push(`إخفاء: ${hiddenAdded.slice(0, 6).join(', ')}${hiddenAdded.length > 6 ? '...' : ''}`);
  }
  if (hiddenRemoved.length > 0) {
    parts.push(`إظهار: ${hiddenRemoved.slice(0, 6).join(', ')}${hiddenRemoved.length > 6 ? '...' : ''}`);
  }
  return parts.length > 0 ? parts.join(' | ') : 'تحديث سريع للصلاحيات';
}

export function sanitizeWaPhone(raw: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 11) return `20${digits.slice(1)}`;
  return digits;
}

export function buildUnifiedWhatsAppUrl(
  row: Pick<UnifiedClientRow, 'whatsapp' | 'phone' | 'storeName' | 'contactName' | 'requestNumber' | 'endDate' | 'remainingBalance' | 'currency'>,
  kind: 'request_welcome' | 'overdue' | 'renewal' | 'general'
): string | null {
  const phone = sanitizeWaPhone(row.whatsapp || row.phone);
  if (!phone) return null;
  const name = row.contactName || row.storeName;
  let text = '';
  if (kind === 'request_welcome') {
    text = `أهلاً أ/ ${name}، بخصوص طلب الاشتراك رقم ${row.requestNumber || ''} لمتجر "${row.storeName}". يسعدنا مساعدتك وتفعيل تجربتك فوراً!`;
  } else if (kind === 'overdue') {
    text = `مرحباً أ/ ${name}، نود تذكيركم بوجود مبلغ مستحق قدره ${row.remainingBalance} ${row.currency} خاص باشتراك "${row.storeName}". شاكرين تعاونكم.`;
  } else if (kind === 'renewal') {
    text = `مرحباً أ/ ${name}، اشتراك "${row.storeName}" قريب من الانتهاء (${row.endDate || ''}). يسعدنا تجديد اشتراككم لضمان استمرارية العمل.`;
  } else {
    text = `مرحباً أ/ ${name}، فريق الدعم بخصوص حساب "${row.storeName}".`;
  }
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
