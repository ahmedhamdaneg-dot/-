import assert from 'node:assert/strict';
import test from 'node:test';
import { StoreSettings } from '../types/store';
import {
  areAllBrandingFieldsLocked,
  buildBrandingAuditEntry,
  buildBrandingPendingChange,
  buildDefaultBrandingPermissions,
  diffBrandingValues,
  extractBrandingSnapshot,
  filterAllowedBrandingUpdates,
  MAX_LOGO_UPLOAD_BYTES,
  mergeBrandingSnapshotIntoSettings,
  normalizeBrandingPermissions,
  resolveEffectiveBrandingLocks,
  sanitizeSvgMarkup,
  validateLogoFileMeta,
  applyBrandingAuditRollback,
} from './tenantBranding';
import {
  createDefaultTenantCustomization,
  extractTemplatePayload,
} from './tenantCustomization';

const BASE_SETTINGS: StoreSettings = {
  storeName: 'متجر المنصة الرئيسي',
  storeSubtitle: 'إدارة مخزون ومبيعات',
  address: 'القاهرة - مدينة نصر',
  phone: '01000000000',
  currency: 'ج.م',
  shiftName: 'الصباحية',
  defaultMinStock: 5,
  vatEnabled: false,
  vatRate: 14,
  invoiceFooter: 'شكراً لتعاملكم',
  darkMode: false,
  logoUrl: '',
  primaryAccent: 'blue',
  taxNumber: '',
  invoicePrefix: 'INV-',
  cashierName: 'كاشير رئيسي',
};

test('new client branding permissions default to locked', () => {
  const cfg = createDefaultTenantCustomization('cli_new_1');
  assert.equal(cfg.lockedGroups?.branding, true);
  assert.equal(areAllBrandingFieldsLocked(cfg.brandingPermissions!), true);

  const locks = resolveEffectiveBrandingLocks(cfg, false, false);
  assert.equal(locks.lockStoreName, true);
  assert.equal(locks.lockStoreSubtitle, true);
  assert.equal(locks.lockLogoUrl, true);
  assert.equal(locks.lockPrimaryAccent, true);
  assert.equal(locks.lockPhoneAndAddress, true);
  assert.equal(locks.anyFieldUnlocked, false);
  assert.equal(locks.showPoweredBy, true);
});

test('global lockBranding is only a fallback when client has no explicit config', () => {
  const unlockedFallback = resolveEffectiveBrandingLocks(null, false, false);
  assert.equal(unlockedFallback.anyFieldUnlocked, true);
  assert.equal(unlockedFallback.lockStoreName, false);

  const lockedFallback = resolveEffectiveBrandingLocks(null, true, false);
  assert.equal(lockedFallback.anyFieldUnlocked, false);
  assert.equal(lockedFallback.lockStoreName, true);
});

test('partial unlock allows only permitted fields and blocks others', () => {
  const cfg = createDefaultTenantCustomization('cli_partial');
  cfg.brandingPermissions = {
    ...buildDefaultBrandingPermissions(true),
    allowStoreName: true,
    allowLogoUrl: true,
  };
  cfg.lockedGroups!.branding = areAllBrandingFieldsLocked(cfg.brandingPermissions);
  assert.equal(cfg.lockedGroups!.branding, false);

  const locks = resolveEffectiveBrandingLocks(cfg, true, false);
  assert.equal(locks.anyFieldUnlocked, true);
  assert.equal(locks.lockStoreName, false);
  assert.equal(locks.lockLogoUrl, false);
  assert.equal(locks.lockStoreSubtitle, true);
  assert.equal(locks.lockPrimaryAccent, true);
  assert.equal(locks.lockPhoneAndAddress, true);

  const attempted: StoreSettings = {
    ...BASE_SETTINGS,
    storeName: 'محل النور',
    logoUrl: 'data:image/png;base64,AAA',
    storeSubtitle: 'محاولة غير مسموحة',
    primaryAccent: 'rose',
    phone: '01299999999',
    address: 'عنوان جديد ممنوع',
  };
  const filtered = filterAllowedBrandingUpdates(BASE_SETTINGS, attempted, locks);
  assert.equal(filtered.storeName, 'محل النور');
  assert.equal(filtered.logoUrl, 'data:image/png;base64,AAA');
  assert.equal(filtered.storeSubtitle, BASE_SETTINGS.storeSubtitle);
  assert.equal(filtered.primaryAccent, BASE_SETTINGS.primaryAccent);
  assert.equal(filtered.phone, BASE_SETTINGS.phone);
  assert.equal(filtered.address, BASE_SETTINGS.address);
});

test('unlocked client diff, pending approval queue, and audit rollback work accurately', () => {
  const prevSnap = extractBrandingSnapshot(BASE_SETTINGS);
  const updatedSettings = {
    ...BASE_SETTINGS,
    storeName: 'سوبر ماركت الهدى',
    logoUrl: 'data:image/png;base64,NEWLOGO',
  };
  const nextSnap = extractBrandingSnapshot(updatedSettings);
  const diff = diffBrandingValues(prevSnap, nextSnap);
  assert.deepEqual(diff.changedFields, ['storeName', 'logoUrl']);

  const pending = buildBrandingPendingChange({
    tenantId: 'cli_huda',
    tenantName: BASE_SETTINGS.storeName,
    requestedBy: 'أحمد علي',
    diff,
  });
  assert.equal(pending.status, 'pending');
  assert.equal(pending.newValues.storeName, 'سوبر ماركت الهدى');

  const audit = buildBrandingAuditEntry({
    tenantId: 'cli_huda',
    tenantName: BASE_SETTINGS.storeName,
    actor: 'أحمد علي',
    diff,
    status: 'applied',
  });
  const rolledBack = applyBrandingAuditRollback(nextSnap, audit);
  assert.equal(rolledBack.storeName, BASE_SETTINGS.storeName);
  assert.equal(rolledBack.logoUrl, '');

  const merged = mergeBrandingSnapshotIntoSettings(updatedSettings, rolledBack);
  assert.equal(merged.storeName, BASE_SETTINGS.storeName);
});

test('template extraction copies brandingPermissions only, never client name or logo', () => {
  const cfg = createDefaultTenantCustomization('cli_source');
  cfg.brandingPermissions = normalizeBrandingPermissions({
    allowStoreName: true,
    allowLogoUrl: true,
    requireOwnerApproval: true,
    showPoweredBy: false,
  });
  cfg.tenantBranding = {
    storeName: 'براند سري لعميل أ',
    logoUrl: 'data:image/png;base64,SECRET',
  };
  const payload = extractTemplatePayload(cfg, ['branding']);
  assert.equal(payload.brandingPermissions?.allowStoreName, true);
  assert.equal(payload.brandingPermissions?.requireOwnerApproval, true);
  assert.equal('tenantBranding' in payload, false);
});

test('logo upload validation enforces 1MB limit and PNG/JPG/SVG MIME types', () => {
  assert.equal(validateLogoFileMeta({ name: 'logo.png', type: 'image/png', size: 120_000 }).ok, true);
  assert.equal(validateLogoFileMeta({ name: 'logo.jpg', type: 'image/jpeg', size: MAX_LOGO_UPLOAD_BYTES }).ok, true);
  assert.equal(validateLogoFileMeta({ name: 'logo.svg', type: 'image/svg+xml', size: 20_000 }).ok, true);
  assert.equal(validateLogoFileMeta({ name: 'huge.png', type: 'image/png', size: MAX_LOGO_UPLOAD_BYTES + 1 }).ok, false);
  assert.equal(validateLogoFileMeta({ name: 'doc.pdf', type: 'application/pdf', size: 1000 }).ok, false);
  assert.equal(validateLogoFileMeta({ name: 'anim.gif', type: 'image/gif', size: 1000 }).ok, false);
});

test('SVG sanitizer strips scripts, event handlers, and javascript URLs', () => {
  const dirty =
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><rect width="10" height="10"/><a href="javascript:alert(2)">x</a></svg>';
  const clean = sanitizeSvgMarkup(dirty);
  assert.equal(clean.includes('<script'), false);
  assert.equal(clean.includes('onload='), false);
  assert.equal(clean.includes('javascript:'), false);
  assert.equal(clean.includes('<rect'), true);
});
