import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OWNER_REQUEST_ALERT_PREFS,
  detectNewSubscriptionRequests,
  evaluateEmailRateLimit,
  formatNewRequestToastText,
  formatTabTitleWithCount,
  normalizeOwnerRequestAlertPrefs,
} from './ownerRequestAlerts.ts';

test('initial load never alerts for pre-existing requests (local then server)', () => {
  const localLoad = detectNewSubscriptionRequests({
    initialized: false,
    prevSeenIds: new Set(),
    incomingRequests: [{ id: 'req_old_1', status: 'new', storeName: 'A' }],
    fromServerSnapshot: false,
  });
  assert.equal(localLoad.nextInitialized, false);
  assert.deepEqual(localLoad.newlyArrived, []);
  assert.equal(localLoad.nextSeenIds.has('req_old_1'), true);

  const firstCloud = detectNewSubscriptionRequests({
    initialized: localLoad.nextInitialized,
    prevSeenIds: localLoad.nextSeenIds,
    incomingRequests: [
      { id: 'req_old_1', status: 'new', storeName: 'A' },
      { id: 'req_old_2', status: 'new', storeName: 'B' },
      { id: 'req_old_3', status: 'contacted', storeName: 'C' },
    ],
    fromServerSnapshot: true,
  });
  assert.equal(firstCloud.nextInitialized, true);
  assert.deepEqual(firstCloud.newlyArrived, []);
  assert.equal(firstCloud.nextSeenIds.size, 3);
});

test('alerts once for newly arrived status=new request and never duplicates', () => {
  const seeded = new Set(['req_1', 'req_2']);
  const snap1 = detectNewSubscriptionRequests({
    initialized: true,
    prevSeenIds: seeded,
    incomingRequests: [
      { id: 'req_1', status: 'new', storeName: 'Old' },
      { id: 'req_3', status: 'new', storeName: 'New Store' },
      { id: 'req_4', status: 'contacted', storeName: 'Already Contacted' },
    ],
    fromServerSnapshot: true,
  });
  assert.equal(snap1.newlyArrived.length, 1);
  assert.equal(snap1.newlyArrived[0].id, 'req_3');

  // Re-emitting the exact same list must NOT alert again
  const snap2 = detectNewSubscriptionRequests({
    initialized: snap1.nextInitialized,
    prevSeenIds: snap1.nextSeenIds,
    incomingRequests: [
      { id: 'req_1', status: 'new', storeName: 'Old' },
      { id: 'req_3', status: 'new', storeName: 'New Store' },
      { id: 'req_4', status: 'contacted', storeName: 'Already Contacted' },
    ],
    fromServerSnapshot: true,
  });
  assert.deepEqual(snap2.newlyArrived, []);
});

test('formats tab title with red-alert count prefix and restores full title when zero', () => {
  assert.equal(formatTabTitleWithCount(0), 'المخزن الشامل - إدارة محلات مستلزمات البناء ونقطة البيع');
  assert.equal(formatTabTitleWithCount(1), '(1) المخزن الشامل');
  assert.equal(formatTabTitleWithCount(5), '(5) المخزن الشامل');
  assert.equal(formatTabTitleWithCount(-2), 'المخزن الشامل - إدارة محلات مستلزمات البناء ونقطة البيع');
});

test('formats Arabic toast text with store, governorate, and plan', () => {
  const text = formatNewRequestToastText({
    id: 'r1',
    storeName: 'شركة الفتح لمواد البناء',
    governorate: 'الجيزة',
    planName: 'الباقة السنوية',
  });
  assert.equal(text, 'طلب جديد من شركة الفتح لمواد البناء — الجيزة — الباقة السنوية');
});

test('normalizes alert prefs and clamps volume within [0, 1]', () => {
  assert.deepEqual(normalizeOwnerRequestAlertPrefs(null), DEFAULT_OWNER_REQUEST_ALERT_PREFS);
  const res = normalizeOwnerRequestAlertPrefs({
    soundEnabled: false,
    toastEnabled: true,
    browserNotificationsEnabled: false,
    volume: 1.8,
  });
  assert.equal(res.soundEnabled, false);
  assert.equal(res.toastEnabled, true);
  assert.equal(res.browserNotificationsEnabled, false);
  assert.equal(res.volume, 1);
  assert.equal(normalizeOwnerRequestAlertPrefs({ volume: -0.5 }).volume, 0);
});

test('enforces max 5 emails per minute rate limit and resets after window', () => {
  const t0 = 1_700_000_000_000;
  let state = null;
  for (let i = 1; i <= 5; i++) {
    const res = evaluateEmailRateLimit(state, t0 + i * 1000, 5, 60_000);
    assert.equal(res.allowed, true);
    state = res.nextState;
  }
  const sixth = evaluateEmailRateLimit(state, t0 + 10_000, 5, 60_000);
  assert.equal(sixth.allowed, false);
  assert.equal(sixth.remaining, 0);

  const afterMinute = evaluateEmailRateLimit(sixth.nextState, t0 + 62_000, 5, 60_000);
  assert.equal(afterMinute.allowed, true);
  assert.equal(afterMinute.nextState.countInWindow, 1);
});
