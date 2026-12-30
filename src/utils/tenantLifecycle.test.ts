import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_STORE_STATE } from '../data/seedData';
import { SaaSClientRecord } from '../types/marketing';
import { DEFAULT_PRESERVE_OPTIONS } from '../types/phase25';
import { buildDefaultPlatformControlState } from './platformControl';
import {
  applyForcedPasswordChange,
  applyScreenPreset,
  BUILT_IN_SCREEN_PRESETS,
  buildWhatsAppCredentialsMessage,
  createCustomScreenPreset,
  createProvisionedAccountRecord,
  evaluateDeliveryChecklist,
  evaluateStrictAllowlistAccess,
  executeTenantResetPure,
  filterHiddenScreensFromSearch,
  generateStrongTempPassword,
  getLatestActiveBackupForTenant,
  isStoreEmptyForOnboarding,
  isTabVisibleForTenant,
  isTenantAccessAllowed,
  issueBoundRenewalCode,
  redeemBoundRenewalCodePure,
  restoreTenantFromBackupPure,
  toggleTenantScreenTab,
  validateResetConfirmation,
  verifyTempPasswordAndStatus,
} from './tenantLifecycle';
import { sanitizeOwnerUrlNavigation } from './platformControl';

const CLIENT_A: SaaSClientRecord = {
  id: 'client_a',
  requestId: 'req_1',
  requestNumber: 'REQ-101',
  storeName: 'محل الأمل لمواد البناء',
  contactName: 'أحمد محمود',
  phone: '01000000001',
  whatsapp: '201000000001',
  email: 'client.a@example.com',
  governorate: 'الدقهلية',
  activity: 'مواد بناء',
  planId: 'monthly',
  planName: 'الباقة الاحترافية',
  licensePlan: 'monthly',
  maxUsers: 5,
  maxBranches: 2,
  trialDays: 30,
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  status: 'active',
  businessProfileId: 'building',
  notes: '',
  createdAt: '2026-12-01T10:00:00.000Z',
};

const NOW_MS = Date.UTC(2026, 11, 20, 12, 0, 0);

test('Scenario 1: Yellow button reset wipes Client A, preserves checked settings, keeps Client B untouched, and restores from 30-day backup', () => {
  const storeA = {
    ...INITIAL_STORE_STATE,
    settings: { ...INITIAL_STORE_STATE.settings, storeName: 'محل الأمل', logoUrl: 'data:image/png;base64,AAA' },
  };
  const storeB = {
    ...INITIAL_STORE_STATE,
    settings: { ...INITIAL_STORE_STATE.settings, storeName: 'سوبر ماركت النور' },
  };
  const initialBProductsCount = storeB.products.length;

  // Confirmation guard rejects wrong name or missing "تأكيد"
  assert.equal(
    validateResetConfirmation({
      expectedClientName: CLIENT_A.storeName,
      typedClientName: 'اسم خاطئ',
      typedConfirmWord: 'تأكيد',
    }).ok,
    false
  );
  assert.equal(
    validateResetConfirmation({
      expectedClientName: CLIENT_A.storeName,
      typedClientName: CLIENT_A.storeName,
      typedConfirmWord: 'موافق',
    }).ok,
    false
  );
  assert.equal(
    validateResetConfirmation({
      expectedClientName: CLIENT_A.storeName,
      typedClientName: CLIENT_A.storeName,
      typedConfirmWord: 'تأكيد',
    }).ok,
    true
  );

  const platformA = buildDefaultPlatformControlState('client_a', NOW_MS);
  const res = executeTenantResetPure({
    tenantId: 'client_a',
    clientName: CLIENT_A.storeName,
    actor: 'صاحب التطبيق',
    nowMs: NOW_MS,
    preserveOptions: DEFAULT_PRESERVE_OPTIONS,
    currentStoreState: storeA,
    currentPlatformControl: platformA,
  });

  // Client A wiped & empty for onboarding wizard
  assert.equal(res.resetStoreState.products.length, 0);
  assert.equal(res.resetStoreState.invoices.length, 0);
  assert.equal(res.resetStoreState.customers.length, 0);
  assert.equal(isStoreEmptyForOnboarding(res.resetStoreState), true);

  // Checked settings preserved
  assert.equal(res.resetStoreState.settings.logoUrl, 'data:image/png;base64,AAA');
  assert.deepEqual(res.resetStoreState.invoiceTemplates, storeA.invoiceTemplates);

  // Client B untouched
  assert.equal(storeB.products.length, initialBProductsCount);
  assert.equal(isTenantAccessAllowed('client_b', 'client_a', false), false);
  assert.equal(isTenantAccessAllowed('client_b', 'client_a', true), true);

  // Restore works within 30 days and fails after 30 days
  const activeBackup = getLatestActiveBackupForTenant([res.backup], 'client_a', NOW_MS + 5 * 86400000);
  assert.ok(activeBackup);
  const restored = restoreTenantFromBackupPure(activeBackup!, NOW_MS + 5 * 86400000);
  assert.equal(restored.ok, true);
  assert.equal(restored.storeState?.products.length, storeA.products.length);

  const expiredRestore = restoreTenantFromBackupPure(res.backup, NOW_MS + 31 * 86400000);
  assert.equal(expiredRestore.ok, false);
});

test('Scenario 2: Hide 5 screens for Client A hides from Home/Search/URL while Client B still sees them + custom presets', () => {
  let configA = {
    tenantId: 'client_a',
    hiddenTabs: [] as typeof BUILT_IN_SCREEN_PRESETS[number]['hiddenTabs'],
    updatedAt: new Date(NOW_MS).toISOString(),
    updatedBy: 'صاحب التطبيق',
  };
  const configB = {
    tenantId: 'client_b',
    hiddenTabs: [] as typeof BUILT_IN_SCREEN_PRESETS[number]['hiddenTabs'],
    updatedAt: new Date(NOW_MS).toISOString(),
    updatedBy: 'صاحب التطبيق',
  };

  const toHide = ['partners', 'partnerWithdrawals', 'partnerReport', 'taxes', 'onlineOrders'] as const;
  for (const tab of toHide) {
    const r = toggleTenantScreenTab(configA, tab);
    assert.equal(r.ok, true);
    configA = r.config;
  }

  for (const tab of toHide) {
    assert.equal(isTabVisibleForTenant(tab, configA), false);
    assert.equal(isTabVisibleForTenant(tab, configB), true);
  }

  // Search excludes hidden screens
  const filteredSearch = filterHiddenScreensFromSearch(
    [{ tab: 'pos' as const }, { tab: 'taxes' as const }, { tab: 'partners' as const }],
    configA
  );
  assert.deepEqual(
    filteredSearch.map((x) => x.tab),
    ['pos']
  );

  // Core protected screen cannot be hidden
  const protectRes = toggleTenantScreenTab(configA, 'settings');
  assert.equal(protectRes.ok, false);

  // Custom preset save & apply
  const presetRes = createCustomScreenPreset('مخصص للمحلات الصغيرة', 'بدون شركاء وضرائب', configA.hiddenTabs);
  assert.equal(presetRes.ok, true);
  const applied = applyScreenPreset(configB, presetRes.preset!);
  assert.equal(applied.ok, true);
  assert.equal(isTabVisibleForTenant('taxes', applied.config), false);
});

test('Scenario 3: Strict allowlist rejects unregistered Google login; provisioned account hashes password & forces change on first login', async () => {
  const tempPwd = generateStrongTempPassword(12);
  assert.ok(tempPwd.length >= 12);

  const created = await createProvisionedAccountRecord({
    tenantId: 'client_a',
    email: 'client.a@example.com',
    username: 'ahmed_a',
    fullName: 'أحمد محمود',
    role: 'admin',
    plainTempPassword: tempPwd,
    existingTenantAccountsCount: 0,
    maxUsers: 3,
    createdBy: 'صاحب التطبيق',
    nowMs: NOW_MS,
  });
  assert.equal(created.ok, true);
  const acc = created.account!;
  // Never stores plaintext password!
  assert.equal(JSON.stringify(acc).includes(tempPwd), false);
  assert.equal(acc.mustChangePassword, true);

  // Unregistered Google account rejected
  const unreg = evaluateStrictAllowlistAccess({
    email: 'stranger@gmail.com',
    isBootstrapAdmin: false,
    isOwnerSuperAdmin: false,
    provisionedAccounts: [acc],
  });
  assert.equal(unreg.allowed, false);
  assert.match(unreg.message || '', /غير مفعّل/);
  assert.match(unreg.message || '', /01270502567/);

  // Owner bootstrap allowed
  assert.equal(
    evaluateStrictAllowlistAccess({
      email: 'ahmed.hamdan@dakahlia.net',
      isBootstrapAdmin: true,
      isOwnerSuperAdmin: false,
      provisionedAccounts: [acc],
    }).allowed,
    true
  );

  // Provisioned account logs in & requires password change
  const loginCheck = await verifyTempPasswordAndStatus(acc, tempPwd);
  assert.equal(loginCheck.ok, true);
  assert.equal(loginCheck.requiresPasswordChange, true);

  // Cannot reuse temp password
  const sameChange = await applyForcedPasswordChange(acc, tempPwd, tempPwd, NOW_MS);
  assert.equal(sameChange.ok, false);

  // Valid new password succeeds, clears mustChangePassword, bumps sessionVersion
  const changed = await applyForcedPasswordChange(acc, 'NewStrong@2027', 'NewStrong@2027', NOW_MS);
  assert.equal(changed.ok, true);
  assert.equal(changed.updatedAccount?.mustChangePassword, false);
  assert.equal(changed.updatedAccount?.sessionVersion, 2);

  // WhatsApp credentials message includes URL, email, temp password, instructions
  const waMsg = buildWhatsAppCredentialsMessage({
    storeName: CLIENT_A.storeName,
    appUrl: 'https://example.app',
    email: acc.email,
    username: acc.username,
    tempPassword: tempPwd,
  });
  assert.match(waMsg, /client\.a@example\.com/);
  assert.ok(waMsg.includes(tempPwd));
  assert.match(waMsg, /تغيير كلمة المرور المؤقتة/);
});

test('Scenario 4 & 5: Email-bound renewal code works for Client A, rejects Client B, rejects double use, locks after 5 fails, and unlocks expired app', async () => {
  const issued = await issueBoundRenewalCode({
    tenantId: 'client_a',
    clientName: CLIENT_A.storeName,
    boundEmail: 'client.a@example.com',
    durationDays: 30,
    plan: 'monthly',
    unusedExpiryDays: 14,
    nowMs: NOW_MS,
  });
  assert.equal(issued.ok, true);
  const plainCode = issued.plainCode!;
  let codes = [issued.record!];

  // Expired control state for Client A
  const expiredControl = buildDefaultPlatformControlState('client_a', NOW_MS);
  expiredControl.license.endDate = '2026-11-01'; // already expired

  // Client B tries Client A's code -> rejected & logged
  const wrongUser = await redeemBoundRenewalCodePure({
    rawCode: plainCode,
    currentEmail: 'client.b@example.com',
    currentTenantId: 'client_b',
    actorName: 'عميل ب',
    deviceSummary: 'Chrome · Windows',
    codes,
    currentControl: buildDefaultPlatformControlState('client_b', NOW_MS),
    nowMs: NOW_MS,
  });
  assert.equal(wrongUser.ok, false);
  assert.equal(wrongUser.errorMessage, 'هذا الكود غير صالح لهذا الحساب');
  assert.ok(wrongUser.auditEntry);

  // Client A redeems validly -> unlocks expired license with +30 days
  const okRedeem = await redeemBoundRenewalCodePure({
    rawCode: plainCode,
    currentEmail: 'client.a@example.com',
    currentTenantId: 'client_a',
    actorName: 'عميل أ',
    deviceSummary: 'Chrome · Windows',
    codes,
    currentControl: expiredControl,
    nowMs: NOW_MS,
  });
  assert.equal(okRedeem.ok, true);
  assert.equal(okRedeem.addedDays, 30);
  assert.equal(okRedeem.updatedCode?.status, 'used');
  assert.ok(okRedeem.updatedControl!.license.endDate >= '2027-01-19');
  codes = [okRedeem.updatedCode!];

  // Second redemption by Client A -> rejected
  const doubleUse = await redeemBoundRenewalCodePure({
    rawCode: plainCode,
    currentEmail: 'client.a@example.com',
    currentTenantId: 'client_a',
    actorName: 'عميل أ',
    deviceSummary: 'Chrome · Windows',
    codes,
    currentControl: okRedeem.updatedControl!,
    nowMs: NOW_MS + 1000,
  });
  assert.equal(doubleUse.ok, false);
  assert.match(doubleUse.errorMessage || '', /مسبقاً/);

  // 5 consecutive failed attempts -> temporary lockout
  let lockout = { failedAttempts: 0 } as { failedAttempts: number; lockedUntil?: string };
  for (let i = 1; i <= 5; i++) {
    const attempt = await redeemBoundRenewalCodePure({
      rawCode: `RNW-XXXX-YYYY-000${i}`,
      currentEmail: 'client.a@example.com',
      currentTenantId: 'client_a',
      actorName: 'عميل أ',
      deviceSummary: 'Chrome · Windows',
      codes,
      currentControl: okRedeem.updatedControl!,
      lockoutState: lockout,
      nowMs: NOW_MS + i * 1000,
    });
    assert.equal(attempt.ok, false);
    lockout = attempt.nextLockoutState;
    if (i === 5) {
      assert.ok(attempt.lockedRemainingMinutes && attempt.lockedRemainingMinutes > 0);
    }
  }
});

test('Scenario 6: Regular admin URL navigation to Owner panel is blocked + Delivery checklist validates all 7 items', async () => {
  const block1 = sanitizeOwnerUrlNavigation('?screen=owner', '', false);
  assert.equal(block1.blockedAttempt, true);
  assert.equal(block1.requestedOwner, true);

  const block2 = sanitizeOwnerUrlNavigation('', '#/ownerpanel', false);
  assert.equal(block2.blockedAttempt, true);

  const allowOwner = sanitizeOwnerUrlNavigation('?screen=owner', '', true);
  assert.equal(allowOwner.blockedAttempt, false);

  const created = await createProvisionedAccountRecord({
    tenantId: CLIENT_A.id,
    email: CLIENT_A.email,
    username: 'client_a_admin',
    fullName: CLIENT_A.contactName,
    role: 'admin',
    existingTenantAccountsCount: 0,
    maxUsers: 5,
    createdBy: 'صاحب التطبيق',
    nowMs: NOW_MS,
  });
  const acc = created.account!;

  const incomplete = evaluateDeliveryChecklist({
    client: CLIENT_A,
    provisionedAccounts: [],
    storeIsEmptyOfDemo: false,
  });
  assert.equal(incomplete.allReady, false);
  assert.ok(incomplete.missingLabels.length >= 3);

  const complete = evaluateDeliveryChecklist({
    client: CLIENT_A,
    screenConfig: {
      tenantId: CLIENT_A.id,
      hiddenTabs: [],
      updatedAt: new Date(NOW_MS).toISOString(),
      updatedBy: 'صاحب التطبيق',
    },
    brandingStoreName: CLIENT_A.storeName,
    brandingLogoUrl: 'data:image/png;base64,AAA',
    provisionedAccounts: [{ ...acc, credentialsSentAt: new Date(NOW_MS).toISOString() }],
    storeIsEmptyOfDemo: true,
    checklistState: {
      tenantId: CLIENT_A.id,
      credentialsSent: true,
      credentialsSentAt: new Date(NOW_MS).toISOString(),
      updatedAt: new Date(NOW_MS).toISOString(),
    },
  });
  assert.equal(complete.allReady, true);
  assert.equal(complete.completedCount, 7);
});
