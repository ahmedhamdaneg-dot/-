import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedWhatsAppUrl,
  computeQuickPermissionDiff,
  computeUnifiedClientsSummary,
  computeUnifiedStageCounts,
  countVisibleScreens,
  DEFAULT_UNIFIED_FILTERS,
  filterUnifiedClientRows,
  getVisibleOrderedColumns,
  mergeUnifiedClientRows,
  moveColumnKey,
  normalizeColumnPrefs,
} from './unifiedClients';
import { SaaSClientRecord, SubscriptionRequestRecord } from '../types/marketing';
import { createDefaultClient360 } from './client360Helpers';
import { createDefaultTenantCustomization } from './tenantCustomization';

const NOW = new Date('2026-12-21T12:00:00.000Z').getTime();

function makeRequest(overrides: Partial<SubscriptionRequestRecord> = {}): SubscriptionRequestRecord {
  return {
    id: 'req-1',
    requestNumber: 'REQ-1001',
    storeName: 'متجر النور',
    contactName: 'أحمد محمد',
    phone: '01012345678',
    whatsapp: '01012345678',
    email: 'noor@example.com',
    governorate: 'القاهرة',
    activity: 'سباكة وأدوات صحية',
    expectedUsers: 4,
    planId: 'monthly',
    planName: 'الباقة الشهرية',
    notes: 'يريد التفعيل سريعاً',
    consentAccepted: true,
    status: 'new',
    ownerNotes: '',
    convertedClientId: '',
    createdAt: '2026-12-19T10:00:00.000Z', // >24h old
    updatedAt: '2026-12-19T10:00:00.000Z',
    ...overrides,
  };
}

function makeClient(overrides: Partial<SaaSClientRecord> = {}): SaaSClientRecord {
  return {
    id: 'cli-1',
    requestId: 'req-1',
    requestNumber: 'REQ-1001',
    storeName: 'متجر النور',
    contactName: 'أحمد محمد',
    phone: '01012345678',
    whatsapp: '01012345678',
    email: 'noor@example.com',
    governorate: 'القاهرة',
    activity: 'سباكة وأدوات صحية',
    planId: 'monthly',
    planName: 'الباقة الشهرية',
    licensePlan: 'monthly',
    maxUsers: 5,
    maxBranches: 2,
    trialDays: 14,
    startDate: '2026-12-20T10:00:00.000Z',
    endDate: '2027-01-03T10:00:00.000Z',
    status: 'trial',
    approvalStatus: 'pending',
    notes: '',
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

test('Phase 38 (1/2): new request appears as new & overdue >24h; conversion NEVER duplicates row', () => {
  const reqNew = makeRequest({ id: 'req-2', requestNumber: 'REQ-1002', storeName: 'المتحدة', email: 'm@ex.com' });
  const reqConverted = makeRequest({
    id: 'req-1',
    requestNumber: 'REQ-1001',
    convertedClientId: 'cli-1',
    status: 'trial_active',
  });
  const cli = makeClient({ id: 'cli-1', requestId: 'req-1' });

  const rows = mergeUnifiedClientRows({
    requests: [reqNew, reqConverted],
    clients: [cli],
    trustedNowMs: NOW,
  });

  // Strictly 2 rows (NOT 3!)
  assert.equal(rows.length, 2);

  const overdueReqRow = rows.find((r) => r.kind === 'request');
  assert.ok(overdueReqRow);
  assert.equal(overdueReqRow.stage, 'new');
  assert.equal(overdueReqRow.isRequestOverdue24h, true);

  const convertedRow = rows.find((r) => r.kind === 'client');
  assert.ok(convertedRow);
  assert.equal(convertedRow.requestNumber, 'REQ-1001');
  assert.equal(convertedRow.requestNotes, 'يريد التفعيل سريعاً');
  assert.equal(convertedRow.requestedPlanName, 'الباقة الشهرية');
  assert.equal(convertedRow.approvalStatus, 'pending');
});

test('Phase 38 (3/6): summary counts, stage tabs, subscribedSince, online dot & VIP filter', () => {
  const cliSubscribed = makeClient({
    id: 'cli-sub',
    requestId: '',
    requestNumber: '',
    storeName: 'الرواد',
    status: 'active',
    approvalStatus: 'approved',
    approvedAt: '2026-09-01T00:00:00.000Z',
    endDate: '2027-01-05T00:00:00.000Z', // expiring within 30d
  });
  const c360 = createDefaultClient360(cliSubscribed, NOW);
  c360.tier = 'vip';
  c360.usage = {
    productsCount: 0,
    invoicesTotal: 0,
    invoicesThisMonth: 0,
    customersCount: 0,
    suppliersCount: 0,
    movementsCount: 0,
    usersCount: 0,
    branchesCount: 1,
    warehousesCount: 1,
    attachmentsCount: 0,
    attachmentsMb: 0,
    estimatedDbMb: 0,
    monthlyReads: 0,
    monthlyWrites: 0,
    loginsLast14Days: 0,
    dailyActivity30d: [],
    topScreens: [],
    peakHourLabel: '',
    updatedAt: new Date(NOW).toISOString(),
    ...(c360.usage || {}),
    lastActivityAt: new Date(NOW - 2 * 60 * 1000).toISOString(), // 2 min ago = online
  };

  const req = makeRequest({ id: 'req-fresh', createdAt: new Date(NOW - 60 * 60 * 1000).toISOString() });

  const rows = mergeUnifiedClientRows({
    requests: [req],
    clients: [cliSubscribed],
    client360Map: { 'cli-sub': c360 },
    trustedNowMs: NOW,
  });

  const summary = computeUnifiedClientsSummary(rows);
  assert.equal(summary.totalClients, 1);
  assert.equal(summary.activeSubscribers, 1);
  assert.equal(summary.newRequestsWaiting, 1);
  assert.equal(summary.overdue24hRequests, 0);
  assert.equal(summary.expiringSoon, 1);

  const counts = computeUnifiedStageCounts(rows);
  assert.equal(counts.all, 2);
  assert.equal(counts.new, 1);
  assert.equal(counts.subscribed, 1);

  const subRow = rows.find((r) => r.client?.id === 'cli-sub')!;
  assert.equal(subRow.isOnlineNow, true);
  assert.equal(subRow.tier, 'vip');
  assert.ok(subRow.subscribedSinceIso.startsWith('2026-09-01'));

  const vipOnly = filterUnifiedClientRows(rows, { ...DEFAULT_UNIFIED_FILTERS, onlyVip: true });
  assert.equal(vipOnly.length, 1);
  assert.equal(vipOnly[0].storeName, 'الرواد');

  const searchByReq = filterUnifiedClientRows(rows, { ...DEFAULT_UNIFIED_FILTERS, search: 'REQ-1001' });
  assert.equal(searchByReq.length, 1);
});

test('Phase 38 (2/4): column hide/reorder, locked store column, permission diff & WhatsApp URL', () => {
  const prefs = normalizeColumnPrefs({
    order: ['phone', 'store', 'tier'],
    hidden: ['store', 'activity'], // store is locked so it MUST remain visible
  });
  const visible = getVisibleOrderedColumns(prefs);
  assert.ok(visible.some((c) => c.key === 'store'));
  assert.ok(!visible.some((c) => c.key === 'activity'));
  assert.equal(visible[0].key, 'phone');

  const moved = moveColumnKey(prefs.order, 'phone', 'down');
  assert.equal(moved[0], 'store');
  assert.equal(moved[1], 'phone');

  const prevCfg = createDefaultTenantCustomization('t1');
  const nextCfg = { ...prevCfg, appliedPresetId: 'basic', hiddenTabs: ['partners', 'taxes'] as typeof prevCfg.hiddenTabs };
  const diff = computeQuickPermissionDiff(prevCfg, nextCfg);
  assert.match(diff, /basic/);
  assert.match(diff, /partners/);

  const sampleCatalog = [
    { tab: 'pos' as const, isCoreProtected: true },
    { tab: 'inventory' as const },
    { tab: 'partners' as const },
    { tab: 'taxes' as const },
  ];
  const count = countVisibleScreens(['partners', 'taxes'], sampleCatalog);
  assert.equal(count.visible, 2);
  assert.equal(count.total, 4);

  const wa = buildUnifiedWhatsAppUrl(
    {
      whatsapp: '01012345678',
      phone: '01012345678',
      storeName: 'النور',
      contactName: 'أحمد',
      requestNumber: 'REQ-1',
      endDate: '2027-01-01',
      remainingBalance: 500,
      currency: 'ج.م',
    },
    'request_welcome'
  );
  assert.ok(wa && wa.startsWith('https://wa.me/201012345678?text='));
});

test('Phase 38 (7): 200-client unified merge & filter completes in well under 2 seconds', () => {
  const manyRequests = Array.from({ length: 100 }, (_, i) =>
    makeRequest({ id: `r-${i}`, requestNumber: `REQ-${i}`, convertedClientId: i < 50 ? `c-${i}` : '' })
  );
  const manyClients = Array.from({ length: 200 }, (_, i) =>
    makeClient({
      id: `c-${i}`,
      requestId: i < 50 ? `r-${i}` : '',
      storeName: `متجر رقم ${i}`,
      status: i % 2 === 0 ? 'active' : 'trial',
    })
  );

  const t0 = performance.now();
  const rows = mergeUnifiedClientRows({
    requests: manyRequests,
    clients: manyClients,
    trustedNowMs: NOW,
  });
  const filtered = filterUnifiedClientRows(rows, { ...DEFAULT_UNIFIED_FILTERS, search: 'متجر رقم 15' });
  const elapsed = performance.now() - t0;

  assert.equal(rows.length, 250); // 200 clients + 50 unconverted requests (zero duplicates!)
  assert.ok(filtered.length >= 1);
  assert.ok(elapsed < 500, `Expected <500ms, got ${elapsed}ms`);
});
