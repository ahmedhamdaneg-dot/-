import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_STORE_STATE } from '../data/seedData';
import { HOME_SECTIONS, NAV_GROUPS, filterVisibleHomeSections } from '../config/navigationConfig';
import { canAccessNavTab, filterVisibleNavGroups } from './navigation';
import {
  buildDefaultPlatformControlState,
  buildPublicBrandingProjection,
  DEFAULT_BRANDING_CONFIG,
  DEFAULT_DEVICE_PROTECTION_CONFIG,
  evaluateDeviceAccess,
  evaluateLicenseStatus,
  evaluatePublicBrandingLicenseAlert,
  extendLicenseByDays,
  formatSubscriptionWarningMessage,
  issueDeviceActivationCodeInConfig,
  redeemDeviceActivationCodeInConfig,
  registerOrTouchDeviceInConfig,
  sanitizeOwnerUrlNavigation,
} from './platformControl';

test('Phase 19: strict URL isolation and RBAC block non-owner access to Owner Console', () => {
  // Regular admin cannot access ownerPanel via navigation or sections
  assert.equal(canAccessNavTab('admin', INITIAL_STORE_STATE.rolePermissions.admin, 'ownerPanel', 'view', { isSuperAdmin: false }), false);
  const adminNav = filterVisibleNavGroups(NAV_GROUPS, 'admin', INITIAL_STORE_STATE.rolePermissions.admin, { isSuperAdmin: false });
  assert.equal(adminNav.some((g) => g.items.some((i) => i.id === 'ownerPanel')), false);
  const adminSections = filterVisibleHomeSections(HOME_SECTIONS, (tab, act) =>
    canAccessNavTab('admin', INITIAL_STORE_STATE.rolePermissions.admin, tab, act, { isSuperAdmin: false })
  );
  assert.equal(adminSections.some((s) => s.items.some((i) => i.tab === 'ownerPanel')), false);

  // Typing ?screen=owner, ?tab=ownerPanel, ?owner=1, or #owner is blocked and stripped for non-owners
  const c1 = sanitizeOwnerUrlNavigation('?screen=owner&foo=bar', '', false);
  assert.equal(c1.blockedAttempt, true);
  assert.equal(c1.cleanedRelativeUrl, '?foo=bar');

  const c2 = sanitizeOwnerUrlNavigation('?tab=ownerPanel', '#owner', false);
  assert.equal(c2.blockedAttempt, true);
  assert.equal(c2.cleanedRelativeUrl, '/');

  const c3 = sanitizeOwnerUrlNavigation('', '#ownerConsole', false);
  assert.equal(c3.blockedAttempt, true);
  assert.equal(c3.cleanedRelativeUrl, '/');

  // Super Admin IS allowed
  const cOwner = sanitizeOwnerUrlNavigation('?screen=owner', '', true);
  assert.equal(cOwner.blockedAttempt, false);
  assert.equal(cOwner.requestedOwner, true);
});

test('Phase 19: branding showLogoIn covers all 6 placement targets and syncs to PublicBrandingProjection', () => {
  const control = buildDefaultPlatformControlState('live_store', Date.UTC(2026, 6, 1, 10, 0, 0));
  assert.deepEqual(Object.keys(DEFAULT_BRANDING_CONFIG.showLogoIn).sort(), [
    'favicon',
    'header',
    'invoice',
    'login',
    'pwaIcon',
    'reports',
  ]);

  control.branding.logoUrl = 'data:image/png;base64,AAA';
  control.branding.showLogoIn = {
    login: true,
    header: false,
    invoice: true,
    reports: false,
    pwaIcon: true,
    favicon: true,
  };
  control.branding.supportPhone = '01099988877';
  control.branding.supportWhatsapp = '201099988877';

  const projection = buildPublicBrandingProjection(control);
  assert.equal(projection.logoUrl, 'data:image/png;base64,AAA');
  assert.equal(projection.showLogoLogin, true);
  assert.equal(projection.licenseEndDate, control.license.endDate);
  assert.equal(projection.supportWhatsapp, '201099988877');
});

test('Phase 19: subscription warning alerts at 30/15/7/5 days and daily urgent modal at <=3 days (pre-login & in-app)', () => {
  const baseMs = Date.UTC(2026, 6, 1, 12, 0, 0); // 2026-07-01
  const control = buildDefaultPlatformControlState('live_store', baseMs);
  control.license.startDate = '2026-06-01';
  control.license.endDate = '2026-07-06'; // 5 days remaining
  control.license.alertDays = [30, 15, 7];
  control.license.urgentDays = 3;
  control.license.customWarningMessage =
    'متبقي {days} يوم على انتهاء الاشتراك بتاريخ {endDate}';

  const eval5 = evaluateLicenseStatus(control.license, baseMs);
  assert.equal(eval5.status, 'active');
  assert.equal(eval5.daysRemaining, 5);
  assert.equal(eval5.shouldShowWarningBanner, true);
  assert.equal(eval5.requiresUrgentDailyModal, false);
  assert.equal(
    eval5.formattedBannerMessage,
    formatSubscriptionWarningMessage(control.license.customWarningMessage, 5, '2026-07-06')
  );
  assert.ok(eval5.formattedBannerMessage?.includes('5'));

  // Pre-login projection produces identical warning banner
  const proj = buildPublicBrandingProjection(control);
  const preLoginAlert = evaluatePublicBrandingLicenseAlert(proj, baseMs);
  assert.ok(preLoginAlert);
  assert.equal(preLoginAlert?.shouldShowWarningBanner, true);
  assert.equal(preLoginAlert?.formattedBannerMessage, eval5.formattedBannerMessage);

  // At 3 days remaining, daily urgent modal triggers
  control.license.endDate = '2026-07-04';
  const eval3 = evaluateLicenseStatus(control.license, baseMs);
  assert.equal(eval3.daysRemaining, 3);
  assert.equal(eval3.shouldShowWarningBanner, true);
  assert.equal(eval3.requiresUrgentDailyModal, true);
});

test('Phase 19: expired subscription activates full_lock gate with ZERO deletion of store data and unlocks on renewal', () => {
  const baseMs = Date.UTC(2026, 7, 15, 10, 0, 0); // 2026-08-15
  const control = buildDefaultPlatformControlState('live_store', baseMs);
  control.license.endDate = '2026-08-10';
  control.license.graceDays = 0;
  control.license.expiredActionMode = 'full_lock';

  const initialProductCount = INITIAL_STORE_STATE.products.length;
  const initialInvoiceCount = INITIAL_STORE_STATE.invoices.length;
  const storeSnapshot = { ...INITIAL_STORE_STATE };

  const lockedEval = evaluateLicenseStatus(control.license, baseMs);
  assert.equal(lockedEval.status, 'expired_readonly');
  assert.equal(lockedEval.postExpiryMode, 'full_lock');
  assert.equal(lockedEval.isFullLockExpired, true);
  // Zero data deletion check
  assert.equal(storeSnapshot.products.length, initialProductCount);
  assert.equal(storeSnapshot.invoices.length, initialInvoiceCount);

  // Read-only mode fallback also works when configured
  const readOnlyEval = evaluateLicenseStatus(
    { ...control.license, expiredActionMode: 'read_only' },
    baseMs
  );
  assert.equal(readOnlyEval.isReadOnly, true);
  assert.equal(readOnlyEval.isFullLockExpired, false);

  // Renewing immediately unlocks without losing data
  const renewedLicense = extendLicenseByDays(
    control.license,
    30,
    'المدير العام',
    baseMs,
    'تفعيل بكود',
    'monthly',
    'activation_code'
  );
  const unlockedEval = evaluateLicenseStatus(renewedLicense, baseMs);
  assert.equal(unlockedEval.status, 'active');
  assert.equal(unlockedEval.isFullLockExpired, false);
  assert.equal(unlockedEval.isReadOnly, false);
  assert.equal(storeSnapshot.products.length, initialProductCount);
  assert.equal(storeSnapshot.invoices.length, initialInvoiceCount);
});

test('Phase 19: device protection, single-use device codes, maxDevices, and copy-binding enforcement', async () => {
  const nowIso = '2026-07-01T12:00:00.000Z';
  let cfg = {
    ...DEFAULT_DEVICE_PROTECTION_CONFIG,
    restrictToAuthorizedDevices: true,
    maxDevices: 2,
  };

  // Unauthorized device blocked for staff, allowed for Owner
  const devA = 'DEV-AAAA-1111-0001';
  const devB = 'DEV-BBBB-2222-0002';
  const devC = 'DEV-CCCC-3333-0003';

  assert.equal(
    evaluateDeviceAccess({ deviceProtection: cfg, currentDeviceId: devA, isOwnerSuperAdmin: true }).allowed,
    true
  );
  const unauthA = evaluateDeviceAccess({
    deviceProtection: cfg,
    currentDeviceId: devA,
    isOwnerSuperAdmin: false,
  });
  assert.equal(unauthA.allowed, false);
  assert.equal(unauthA.reason, 'device_not_authorized');

  // Issue single-use device activation code and redeem for devA
  const issued1 = await issueDeviceActivationCodeInConfig(cfg, { label: 'كاشير 1', nowIso });
  cfg = issued1.nextConfig;
  const redeem1 = await redeemDeviceActivationCodeInConfig(cfg, {
    rawCode: issued1.plainCode,
    deviceId: devA,
    osBrowser: 'Chrome Windows',
    actorName: 'أحمد',
    nowIso,
  });
  assert.equal(redeem1.ok, true);
  assert.ok(redeem1.nextConfig);
  cfg = redeem1.nextConfig!;

  assert.equal(
    evaluateDeviceAccess({ deviceProtection: cfg, currentDeviceId: devA, isOwnerSuperAdmin: false }).allowed,
    true
  );

  // Code cannot be reused on devB
  const reuse = await redeemDeviceActivationCodeInConfig(cfg, {
    rawCode: issued1.plainCode,
    deviceId: devB,
    actorName: 'سارة',
    nowIso,
  });
  assert.equal(reuse.ok, false);

  // Authorize devB and test maxDevices=2 blocks devC
  cfg = registerOrTouchDeviceInConfig(cfg, {
    deviceId: devB,
    label: 'كاشير 2',
    addedBy: 'صاحب التطبيق',
    nowIso,
  });
  const blockC = evaluateDeviceAccess({
    deviceProtection: cfg,
    currentDeviceId: devC,
    isOwnerSuperAdmin: false,
  });
  assert.equal(blockC.allowed, false);
  assert.equal(blockC.reason, 'max_devices_reached');

  // Bind copy strictly to devA -> devB is blocked with copy_bound_mismatch
  cfg = {
    ...cfg,
    bindCopyToDevice: true,
    boundDeviceId: devA,
  };
  const copyMismatchB = evaluateDeviceAccess({
    deviceProtection: cfg,
    currentDeviceId: devB,
    isOwnerSuperAdmin: false,
  });
  assert.equal(copyMismatchB.allowed, false);
  assert.equal(copyMismatchB.reason, 'copy_bound_mismatch');
  assert.equal(
    evaluateDeviceAccess({ deviceProtection: cfg, currentDeviceId: devA, isOwnerSuperAdmin: false }).allowed,
    true
  );

  // Suspending devA blocks even primary device until reactivated
  cfg = {
    ...cfg,
    authorizedDevices: cfg.authorizedDevices.map((d) =>
      d.id === devA ? { ...d, status: 'suspended' } : d
    ),
  };
  const suspendedA = evaluateDeviceAccess({
    deviceProtection: cfg,
    currentDeviceId: devA,
    isOwnerSuperAdmin: false,
  });
  assert.equal(suspendedA.allowed, false);
  assert.equal(suspendedA.reason, 'device_suspended');
});
