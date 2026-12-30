import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_STORE_STATE } from '../data/seedData';
import { HOME_SECTIONS, NAV_GROUPS, filterVisibleHomeSections } from '../config/navigationConfig';
import { canAccessNavTab, filterVisibleNavGroups } from './navigation';
import {
  buildInitialOwnerVault,
  changeOwnerPasswordInVault,
  DEFAULT_OWNER_USERNAME,
  evaluatePasswordStrength,
  generateActivationCodeString,
  hashPbkdf2Password,
  maskActivationCode,
  normalizeActivationCode,
  sha256Hex,
  validateOwnerUsername,
  verifyOwnerLoginAttempt,
} from './ownerSecurity';
import {
  buildDefaultPlatformControlState,
  buildPlatformExportBundle,
  buildPublicBrandingProjection,
  DEFAULT_BRANDING_CONFIG,
  evaluateLicenseStatus,
  extendLicenseByDays,
  extendLicenseByMonths,
  getTrustedClockSnapshot,
  isAnnouncementActive,
  isTabEnabledByPlatformModules,
  parsePlatformImportBundle,
} from './platformControl';

const SYNTHETIC_TEST_SECRET = 'UnitTest!Vault#42';

async function buildSeededTestVault() {
  const base = buildInitialOwnerVault();
  const hashed = await hashPbkdf2Password(SYNTHETIC_TEST_SECRET);
  return {
    ...base,
    username: 'ahmed.hamdan',
    passwordSalt: hashed.saltHex,
    passwordHash: hashed.hashHex,
    iterations: hashed.iterations,
  };
}

test('Phase 18: initial owner vault stores zero embedded password and verifies PBKDF2 hash dynamically', async () => {
  const emptyVault = buildInitialOwnerVault();
  assert.equal(emptyVault.username, DEFAULT_OWNER_USERNAME);
  assert.equal(emptyVault.passwordHash, '');
  assert.equal(emptyVault.passwordSalt, '');
  assert.equal(emptyVault.mustChangePassword, false);

  const vault = await buildSeededTestVault();
  assert.equal(vault.username, 'ahmed.hamdan');
  assert.equal(vault.passwordHash.length, 64);

  const t0 = Date.UTC(2026, 5, 1, 10, 0, 0);
  const bad = await verifyOwnerLoginAttempt({
    vault,
    usernameInput: 'owner',
    passwordInput: SYNTHETIC_TEST_SECRET,
    nowMs: t0,
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.nextVault.failedAttempts, 1);

  const badPass = await verifyOwnerLoginAttempt({
    vault: bad.nextVault,
    usernameInput: 'ahmed.hamdan',
    passwordInput: 'WrongPass!1',
    nowMs: t0 + 500,
  });
  assert.equal(badPass.ok, false);
  assert.equal(badPass.nextVault.failedAttempts, 2);

  const ok = await verifyOwnerLoginAttempt({
    vault: badPass.nextVault,
    usernameInput: 'ahmed.hamdan',
    passwordInput: SYNTHETIC_TEST_SECRET,
    nowMs: t0 + 1000,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.nextVault.failedAttempts, 0);
  assert.equal(ok.nextVault.mustChangePassword, false);
  assert.equal(ok.nextVault.loginHistory.length, 3);
  assert.equal(ok.nextVault.loginHistory[0].outcome, 'success');
});

test('Phase 18: locks owner account for 15 minutes after 5 failed attempts and unlocks after expiry', async () => {
  let vault = await buildSeededTestVault();
  const baseMs = Date.UTC(2026, 5, 1, 12, 0, 0);

  for (let i = 1; i <= 5; i++) {
    const res = await verifyOwnerLoginAttempt({
      vault,
      usernameInput: 'ahmed.hamdan',
      passwordInput: `bad-${i}`,
      nowMs: baseMs + i * 1000,
      maxAttempts: 5,
      lockoutMinutes: 15,
    });
    assert.equal(res.ok, false);
    vault = res.nextVault;
  }

  assert.ok(vault.lockedUntil);
  // Even valid password must be rejected while locked
  const duringLock = await verifyOwnerLoginAttempt({
    vault,
    usernameInput: 'ahmed.hamdan',
    passwordInput: SYNTHETIC_TEST_SECRET,
    nowMs: baseMs + 5 * 60 * 1000,
  });
  assert.equal(duringLock.ok, false);
  assert.ok((duringLock.lockedRemainingSeconds || 0) > 0);

  // After 15 minutes + 10s, valid password succeeds
  const afterLock = await verifyOwnerLoginAttempt({
    vault: duringLock.nextVault,
    usernameInput: 'ahmed.hamdan',
    passwordInput: SYNTHETIC_TEST_SECRET,
    nowMs: baseMs + 16 * 60 * 1000,
  });
  assert.equal(afterLock.ok, true);
  assert.equal(afterLock.nextVault.lockedUntil, undefined);
  assert.equal(afterLock.nextVault.failedAttempts, 0);
});

test('Phase 18: changing owner username and/or password validates inputs, hashes secret, and bumps sessionVersion', async () => {
  const vault = await buildSeededTestVault();
  const nowMs = Date.UTC(2026, 5, 2, 9, 0, 0);

  assert.equal(validateOwnerUsername('ab').valid, false);
  assert.equal(validateOwnerUsername('bad user').valid, false);
  assert.equal(validateOwnerUsername('ahmed.hamdan').valid, true);
  assert.equal(validateOwnerUsername('admin_owner@2026').valid, true);

  assert.equal(evaluatePasswordStrength('abc').valid, false);
  assert.equal(evaluatePasswordStrength('Str0ng!Pass#9').valid, true);

  const weakRes = await changeOwnerPasswordInVault({
    vault,
    currentPassword: SYNTHETIC_TEST_SECRET,
    newPassword: 'weak',
    confirmPassword: 'weak',
    nowMs,
  });
  assert.equal(weakRes.ok, false);

  const mismatchRes = await changeOwnerPasswordInVault({
    vault,
    currentPassword: SYNTHETIC_TEST_SECRET,
    newPassword: 'NewStrong!Password99',
    confirmPassword: 'Different!Password99',
    nowMs,
  });
  assert.equal(mismatchRes.ok, false);

  const noopRes = await changeOwnerPasswordInVault({
    vault,
    currentPassword: SYNTHETIC_TEST_SECRET,
    newUsername: 'ahmed.hamdan',
    nowMs,
  });
  assert.equal(noopRes.ok, false);

  // Change username only (keeps password)
  const userOnly = await changeOwnerPasswordInVault({
    vault,
    currentPassword: SYNTHETIC_TEST_SECRET,
    newUsername: 'super.ahmed',
    nowMs,
  });
  assert.equal(userOnly.ok, true);
  assert.ok(userOnly.nextVault);
  assert.equal(userOnly.nextVault.username, 'super.ahmed');
  assert.equal(userOnly.nextVault.passwordHash, vault.passwordHash);
  assert.equal(userOnly.nextVault.sessionVersion, vault.sessionVersion + 1);
  assert.equal(userOnly.auditEntry?.action, 'username_changed');

  const oldUserAttempt = await verifyOwnerLoginAttempt({
    vault: userOnly.nextVault,
    usernameInput: 'ahmed.hamdan',
    passwordInput: SYNTHETIC_TEST_SECRET,
    nowMs: nowMs + 1000,
  });
  assert.equal(oldUserAttempt.ok, false);

  const newUserAttempt = await verifyOwnerLoginAttempt({
    vault: oldUserAttempt.nextVault,
    usernameInput: 'super.ahmed',
    passwordInput: SYNTHETIC_TEST_SECRET,
    nowMs: nowMs + 1500,
  });
  assert.equal(newUserAttempt.ok, true);

  // Change both username and password
  const strongNew = 'NewStrong!Password99';
  const changed = await changeOwnerPasswordInVault({
    vault: newUserAttempt.nextVault,
    currentPassword: SYNTHETIC_TEST_SECRET,
    newUsername: 'owner.final',
    newPassword: strongNew,
    confirmPassword: strongNew,
    nowMs: nowMs + 2000,
  });
  assert.equal(changed.ok, true);
  assert.ok(changed.nextVault);
  assert.equal(changed.nextVault.username, 'owner.final');
  assert.equal(changed.nextVault.mustChangePassword, false);
  assert.equal(changed.nextVault.sessionVersion, newUserAttempt.nextVault.sessionVersion + 1);
  assert.notEqual(changed.nextVault.passwordHash, vault.passwordHash);
  assert.equal(changed.auditEntry?.action, 'credentials_changed');

  // Old password rejected, new username + new password accepted
  const oldAttempt = await verifyOwnerLoginAttempt({
    vault: changed.nextVault,
    usernameInput: 'owner.final',
    passwordInput: SYNTHETIC_TEST_SECRET,
    nowMs: nowMs + 3000,
  });
  assert.equal(oldAttempt.ok, false);

  const newAttempt = await verifyOwnerLoginAttempt({
    vault: oldAttempt.nextVault,
    usernameInput: 'owner.final',
    passwordInput: strongNew,
    nowMs: nowMs + 4000,
  });
  assert.equal(newAttempt.ok, true);
});

test('Phase 18: regular admin is strictly blocked from ownerPanel while Super Admin has access; module toggles hide pages immediately', () => {
  const adminPerms = INITIAL_STORE_STATE.rolePermissions.admin;

  assert.equal(canAccessNavTab('admin', adminPerms, 'ownerPanel', 'view'), false);
  assert.equal(
    canAccessNavTab('admin', adminPerms, 'ownerPanel', 'view', { isSuperAdmin: false }),
    false
  );
  assert.equal(
    canAccessNavTab('admin', adminPerms, 'ownerPanel', 'view', { isSuperAdmin: true }),
    true
  );

  // Disabling partners + taxes hides all related tabs even for admin
  const isTabEnabled = (t: Parameters<typeof isTabEnabledByPlatformModules>[0]) =>
    isTabEnabledByPlatformModules(t, ['partners', 'taxes']);

  assert.equal(
    canAccessNavTab('admin', adminPerms, 'partners', 'view', {
      isSuperAdmin: false,
      isTabModuleEnabled: isTabEnabled,
    }),
    false
  );
  assert.equal(
    canAccessNavTab('admin', adminPerms, 'partnerWithdrawals', 'view', {
      isSuperAdmin: true,
      isTabModuleEnabled: isTabEnabled,
    }),
    false
  );
  assert.equal(
    canAccessNavTab('admin', adminPerms, 'taxes', 'view', {
      isSuperAdmin: false,
      isTabModuleEnabled: isTabEnabled,
    }),
    false
  );

  const visibleGroups = filterVisibleNavGroups(NAV_GROUPS, 'admin', adminPerms, {
    isSuperAdmin: false,
    isTabModuleEnabled: isTabEnabled,
  });
  const allNavIds = visibleGroups.flatMap((g) => g.items.map((i) => i.id));
  assert.equal(allNavIds.includes('partners'), false);
  assert.equal(allNavIds.includes('taxes'), false);

  const homeVisible = filterVisibleHomeSections(HOME_SECTIONS, (tab, action) =>
    canAccessNavTab('admin', adminPerms, tab, action, {
      isSuperAdmin: false,
      isTabModuleEnabled: isTabEnabled,
    })
  );
  const allHomeTabs = homeVisible.flatMap((s) => s.items.map((i) => i.tab));
  assert.equal(allHomeTabs.includes('partners'), false);
  assert.equal(allHomeTabs.includes('taxes'), false);
});

test('Phase 18: license alerts fire at 30/15/7/3/daily intervals, grace period, read-only mode, suspension, and anti-clock rollback', () => {
  const control = buildDefaultPlatformControlState('main_store');
  const dayMs = 86400000;
  const endDateMs = Date.UTC(2026, 6, 30); // 2026-07-30
  const baseLicense = {
    ...control.license,
    plan: 'yearly' as const,
    startDate: '2025-07-30',
    endDate: '2026-07-30',
    graceDays: 7,
    suspended: false,
  };

  assert.equal(
    evaluateLicenseStatus(baseLicense, endDateMs - 40 * dayMs).alertLevel,
    'none'
  );
  assert.equal(
    evaluateLicenseStatus(baseLicense, endDateMs - 25 * dayMs).alertLevel,
    'day30'
  );
  assert.equal(
    evaluateLicenseStatus(baseLicense, endDateMs - 14 * dayMs).alertLevel,
    'day15'
  );
  assert.equal(
    evaluateLicenseStatus(baseLicense, endDateMs - 6 * dayMs).alertLevel,
    'day7'
  );
  assert.equal(
    evaluateLicenseStatus(baseLicense, endDateMs - 3 * dayMs).alertLevel,
    'daily'
  );
  assert.equal(
    evaluateLicenseStatus(baseLicense, endDateMs - 1 * dayMs).alertLevel,
    'daily'
  );

  // Within 7-day grace period: writable still allowed
  const graceStatus = evaluateLicenseStatus(baseLicense, endDateMs + 3 * dayMs);
  assert.equal(graceStatus.status, 'grace');
  assert.equal(graceStatus.alertLevel, 'grace');
  assert.equal(graceStatus.isReadOnly, false);

  // Past grace period: enters read-only mode
  const expiredStatus = evaluateLicenseStatus(baseLicense, endDateMs + 9 * dayMs);
  assert.equal(expiredStatus.status, 'expired_readonly');
  assert.equal(expiredStatus.alertLevel, 'expired');
  assert.equal(expiredStatus.isReadOnly, true);

  // Lifetime plan never alerts or locks
  const lifetimeStatus = evaluateLicenseStatus(
    { ...baseLicense, plan: 'lifetime' },
    endDateMs + 365 * dayMs
  );
  assert.equal(lifetimeStatus.isReadOnly, false);
  assert.equal(lifetimeStatus.alertLevel, 'none');

  // Suspension blocks access cleanly
  const suspendedStatus = evaluateLicenseStatus(
    { ...baseLicense, suspended: true, suspendReason: 'تأخر السداد' },
    endDateMs - 20 * dayMs
  );
  assert.equal(suspendedStatus.isBlockedBySuspension, true);
  assert.equal(suspendedStatus.isReadOnly, true);

  // Extend helpers work deterministically
  const extMonths = extendLicenseByMonths(
    baseLicense,
    3,
    'صاحب التطبيق',
    endDateMs - 10 * dayMs,
    'تجديد 3 شهور'
  );
  assert.equal(extMonths.endDate, '2026-10-30');
  assert.equal(extMonths.renewalsHistory.length, 2);

  const extDays = extendLicenseByDays(
    { ...baseLicense, endDate: '2026-07-01' },
    30,
    'المدير',
    Date.UTC(2026, 6, 15),
    'كود تفعيل',
    'monthly',
    'activation_code',
    'hash1'
  );
  assert.equal(extDays.endDate, '2026-08-14');

  // Clock rollback detection: if client clock rolls back 5 hours behind maxObservedServerTimeMs
  const rollbackCheck = getTrustedClockSnapshot(
    {
      offsetMs: 0,
      lastServerTimeMs: endDateMs,
      maxObservedServerTimeMs: endDateMs + 5 * 60 * 60 * 1000,
      tamperDetected: false,
    },
    endDateMs
  );
  assert.equal(rollbackCheck.tamperDetected, true);
  assert.ok(rollbackCheck.trustedNowMs >= endDateMs + 5 * 60 * 60 * 1000);
});

test('Phase 18: branding projection, activation code hashing/masking, announcements, and bundle export/import', async () => {
  const control = buildDefaultPlatformControlState('main_store');
  control.branding = {
    ...DEFAULT_BRANDING_CONFIG,
    storeName: 'شركة النخبة للتوريدات',
    showLogoIn: {
      login: true,
      header: false,
      invoice: true,
      reports: false,
      pwaIcon: true,
      favicon: false,
    },
  };
  const proj = buildPublicBrandingProjection(control);
  assert.equal(proj.storeName, 'شركة النخبة للتوريدات');
  assert.equal(proj.showLogoLogin, true);
  assert.equal(proj.footerCopyright, control.branding.footerCopyright);

  const code = generateActivationCodeString('ALM');
  assert.ok(code.startsWith('ALM-'));
  const norm = normalizeActivationCode(code);
  assert.equal(norm.length, 15);
  assert.ok(maskActivationCode(code).includes('****'));
  const hash1 = await sha256Hex(norm);
  const hash2 = await sha256Hex(norm.toLowerCase());
  assert.notEqual(hash1, hash2);
  assert.equal(hash1.length, 64);

  const activeAnn = isAnnouncementActive(
    {
      enabled: true,
      message: 'تحديث هام للنظام',
      tone: 'info',
      startDate: '2026-06-01',
      endDate: '2026-06-10',
    },
    '2026-06-05'
  );
  assert.equal(activeAnn, true);

  const inactiveAnn = isAnnouncementActive(
    {
      enabled: true,
      message: 'تحديث هام للنظام',
      tone: 'info',
      startDate: '2026-06-01',
      endDate: '2026-06-10',
    },
    '2026-06-15'
  );
  assert.equal(inactiveAnn, false);

  const bundleObj = buildPlatformExportBundle(control);
  const parsed = parsePlatformImportBundle(JSON.stringify(bundleObj));
  assert.ok(parsed);
  assert.equal(parsed.branding.storeName, 'شركة النخبة للتوريدات');
  assert.equal(parsed.branding.showLogoIn.header, false);
});
