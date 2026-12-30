import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkOwnerUrlAccess,
  resolveLoginIdentifier,
  resolvePasswordResetEmail,
  shouldShowOwnerPanelOnly,
  USERNAME_REQUIRES_SHOP_LINK_MESSAGE,
  validateQuickTrialClientInput,
} from './phase30Helpers';
import {
  OWNER_DEFAULT_USERNAME,
  OWNER_EMAIL,
  OWNER_LOCKOUT_MINUTES,
  OWNER_MAX_FAILED_ATTEMPTS,
  validateOwnerUsernameAlias,
  validateStrongOwnerPassword,
} from '../config/ownerConfig';
import { recordLoginFailure } from './loginAndSectors';

test('Phase 30: email login works without any shop link or saved tenant', () => {
  const res = resolveLoginIdentifier({
    rawIdentifier: 'Client@Example.com',
    urlShopCode: '',
    savedDeviceShopCode: '',
  });
  assert.equal(res.ok, true);
  assert.equal(res.isEmployeeUsernameLogin, false);
  assert.equal(res.resolvedEmail, 'client@example.com');
  assert.equal(res.resolvedTenantId, '');
});

test('Phase 30: non-email username without ?shop= or saved tenant returns clear guidance message', () => {
  const res = resolveLoginIdentifier({
    rawIdentifier: 'cashier1',
    urlShopCode: '',
    savedDeviceShopCode: '',
  });
  assert.equal(res.ok, false);
  assert.equal(res.isEmployeeUsernameLogin, true);
  assert.equal(res.resolvedEmail, null);
  assert.equal(res.error, USERNAME_REQUIRES_SHOP_LINK_MESSAGE);
});

test('Phase 30: non-email username auto-resolves tenant from URL ?shop= parameter', () => {
  const res = resolveLoginIdentifier({
    rawIdentifier: 'cashier1',
    urlShopCode: 'shop_noor',
    savedDeviceShopCode: 'old_shop',
  });
  assert.equal(res.ok, true);
  assert.equal(res.isEmployeeUsernameLogin, true);
  assert.equal(res.resolvedTenantId, 'shop_noor');
  assert.equal(res.resolvedEmail, 'cashier1@shop_noor.internal');
});

test('Phase 30: non-email username auto-resolves tenant from saved device identity on return visits', () => {
  const res = resolveLoginIdentifier({
    rawIdentifier: 'sales2',
    urlShopCode: '',
    savedDeviceShopCode: 'trial_abc123',
  });
  assert.equal(res.ok, true);
  assert.equal(res.isEmployeeUsernameLogin, true);
  assert.equal(res.resolvedTenantId, 'trial_abc123');
  assert.equal(res.resolvedEmail, 'sales2@trial_abc123.internal');
});

test('Phase 30: owner always routes directly to Owner Panel unless impersonating a client', () => {
  assert.equal(shouldShowOwnerPanelOnly(true, false), true);
  assert.equal(shouldShowOwnerPanelOnly(true, true), false);
  assert.equal(shouldShowOwnerPanelOnly(false, false), false);
  assert.equal(shouldShowOwnerPanelOnly(false, true), false);
});

test('Phase 30: non-owner navigating to Owner Panel URLs is strictly blocked (404)', () => {
  assert.equal(checkOwnerUrlAccess('/owner', '', '', false).blockedAttempt, true);
  assert.equal(checkOwnerUrlAccess('/owner-panel', '', '', false).blockedAttempt, true);
  assert.equal(checkOwnerUrlAccess('/', '?tab=ownerPanel', '', false).blockedAttempt, true);
  assert.equal(checkOwnerUrlAccess('/', '?screen=owner', '', false).blockedAttempt, true);
  assert.equal(checkOwnerUrlAccess('/', '?owner=1', '', false).blockedAttempt, true);
  assert.equal(checkOwnerUrlAccess('/', '', '#owner', false).blockedAttempt, true);

  // Regular app routes are NOT blocked
  assert.equal(checkOwnerUrlAccess('/', '?shop=trial_abc', '', false).blockedAttempt, false);

  // Verified owner IS allowed
  assert.equal(checkOwnerUrlAccess('/owner', '', '', true).blockedAttempt, false);
  assert.equal(checkOwnerUrlAccess('/', '?tab=ownerPanel', '', true).blockedAttempt, false);
});

test('Phase 30: quick trial client validation rejects owner email, internal emails, and short passwords', () => {
  const ownerAttempt = validateQuickTrialClientInput({
    storeName: 'متجر تجربة',
    email: OWNER_EMAIL,
    password: 'StrongPassword123',
    activity: 'تجارة عامة',
    trialDays: 14,
    includeDemoData: true,
  });
  assert.equal(ownerAttempt.ok, false);
  assert.match(ownerAttempt.error || '', /المالك/);

  const internalAttempt = validateQuickTrialClientInput({
    storeName: 'متجر تجربة',
    email: 'admin@shop1.internal',
    password: 'StrongPassword123',
    activity: 'تجارة عامة',
    trialDays: 14,
    includeDemoData: false,
  });
  assert.equal(internalAttempt.ok, false);

  const shortPwd = validateQuickTrialClientInput({
    storeName: 'متجر تجربة',
    email: 'demo@client.com',
    password: '123',
    activity: 'تجارة عامة',
    trialDays: 14,
    includeDemoData: true,
  });
  assert.equal(shortPwd.ok, false);

  const valid = validateQuickTrialClientInput({
    storeName: 'متجر النور التجريبي',
    email: '  Demo@Client.com ',
    password: 'DemoPassword123',
    activity: 'مواد بناء وأدوات',
    trialDays: 14,
    includeDemoData: true,
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.cleanEmail, 'demo@client.com');
  assert.equal(valid.cleanTrialDays, 14);
});

test('Phase 30.5: owner login accepts verified email OR default/custom username alias and resolves to OWNER_EMAIL', () => {
  const byEmail = resolveLoginIdentifier({
    rawIdentifier: '  AHMED.HAMDAN.EG@GMAIL.COM  ',
  });
  assert.equal(byEmail.ok, true);
  assert.equal(byEmail.isOwnerAlias, true);
  assert.equal(byEmail.isEmployeeUsernameLogin, false);
  assert.equal(byEmail.resolvedEmail, OWNER_EMAIL);

  const byDefaultUsername = resolveLoginIdentifier({
    rawIdentifier: OWNER_DEFAULT_USERNAME,
  });
  assert.equal(byDefaultUsername.ok, true);
  assert.equal(byDefaultUsername.isOwnerAlias, true);
  assert.equal(byDefaultUsername.isEmployeeUsernameLogin, false);
  assert.equal(byDefaultUsername.resolvedEmail, OWNER_EMAIL);

  const byCustomAlias = resolveLoginIdentifier({
    rawIdentifier: 'Boss_2026',
    ownerUsernameAlias: 'boss_2026',
  });
  assert.equal(byCustomAlias.ok, true);
  assert.equal(byCustomAlias.isOwnerAlias, true);
  assert.equal(byCustomAlias.resolvedEmail, OWNER_EMAIL);

  const unrelatedUser = resolveLoginIdentifier({
    rawIdentifier: 'cashier_x',
    ownerUsernameAlias: 'boss_2026',
  });
  assert.equal(unrelatedUser.ok, false);
  assert.equal(unrelatedUser.isOwnerAlias, false);
});

test('Phase 30.5: forgot password targets verified OWNER_EMAIL for owner email or username alias', () => {
  assert.equal(resolvePasswordResetEmail(OWNER_EMAIL), OWNER_EMAIL);
  assert.equal(resolvePasswordResetEmail(OWNER_DEFAULT_USERNAME), OWNER_EMAIL);
  assert.equal(resolvePasswordResetEmail('boss_2026', 'boss_2026'), OWNER_EMAIL);
  assert.equal(resolvePasswordResetEmail('client@example.com'), 'client@example.com');
  assert.equal(resolvePasswordResetEmail('not-an-email'), null);
  assert.equal(resolvePasswordResetEmail(''), null);
});

test('Phase 30.5: strong owner password policy enforces 5 rules, blocks reuse, and checks confirmation', () => {
  const weak = validateStrongOwnerPassword('abc123', 'abc123');
  assert.equal(weak.ok, false);
  assert.equal(weak.checks.minLength, false);
  assert.equal(weak.checks.hasUpper, false);
  assert.equal(weak.checks.hasSymbol, false);

  const missingSymbol = validateStrongOwnerPassword('Abcdef12', 'Abcdef12');
  assert.equal(missingSymbol.ok, false);
  assert.equal(missingSymbol.checks.hasSymbol, false);

  const reused = validateStrongOwnerPassword('Sample!A1', 'Sample!A1', 'Sample!A1');
  assert.equal(reused.ok, false);
  assert.match(reused.error || '', /إعادة استخدام/);

  const mismatch = validateStrongOwnerPassword('Sample!A1', 'Sample!A2', 'Other!B9');
  assert.equal(mismatch.ok, false);

  const valid = validateStrongOwnerPassword('Sample!A1', 'Sample!A1', 'Other!B9');
  assert.equal(valid.ok, true);
  assert.equal(valid.checks.score, 5);
});

test('Phase 30.5: owner username alias validation accepts valid aliases and rejects invalid ones', () => {
  assert.equal(validateOwnerUsernameAlias('ahmed.hamdan').ok, true);
  assert.equal(validateOwnerUsernameAlias('owner_2026').ok, true);
  assert.equal(validateOwnerUsernameAlias('ab').ok, false);
  assert.equal(validateOwnerUsernameAlias('bad user').ok, false);
  assert.equal(validateOwnerUsernameAlias('user@name').ok, false);
});

test('Phase 30.5: owner account locks out for exactly 15 minutes after 5 failed attempts', () => {
  assert.equal(OWNER_MAX_FAILED_ATTEMPTS, 5);
  assert.equal(OWNER_LOCKOUT_MINUTES, 15);

  const t0 = Date.UTC(2026, 11, 20, 10, 0, 0);
  let state: { failedAttempts: number; lockedUntilMs: number | null } = {
    failedAttempts: 0,
    lockedUntilMs: null,
  };

  for (let i = 0; i < 4; i++) {
    state = recordLoginFailure(state, t0 + i * 1000, OWNER_MAX_FAILED_ATTEMPTS, OWNER_LOCKOUT_MINUTES);
    assert.equal(state.lockedUntilMs, null);
  }
  state = recordLoginFailure(state, t0 + 4000, OWNER_MAX_FAILED_ATTEMPTS, OWNER_LOCKOUT_MINUTES);
  assert.equal(state.failedAttempts, 5);
  assert.equal(state.lockedUntilMs, t0 + 4000 + 15 * 60 * 1000);
});
