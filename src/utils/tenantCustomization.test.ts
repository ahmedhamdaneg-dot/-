import test from 'node:test';
import assert from 'node:assert/strict';
import { FileText, ShoppingCart, Users } from 'lucide-react';
import {
  applyClientTemplateToConfig,
  applyTileCustomizationsToHomeSections,
  buildClientTemplateFromConfig,
  buildSettingsAuditEntry,
  canEditInvoiceByWindow,
  computeRollbackConfig,
  copyTenantCustomizationFromSource,
  createDefaultTenantCustomization,
  detectVersionConflict,
  evaluateTenantUsageLimits,
  filterProductsForPos,
  formatDateByTenantCalendar,
  getFieldDefaultValueForTenant,
  getFieldLabelForTenant,
  inspectTenantPermissions,
  isActionEnabledForTenant,
  isDashboardKpiVisible,
  isFieldReadOnlyForTenant,
  isFieldRequiredForTenant,
  isFieldVisibleForTenant,
  isSensitiveInfoVisible,
  isSettingGroupLocked,
  migrateTenantScreensOnce,
  normalizeTenantCustomization,
  resolveTenantTerm,
  runCustomizationEnforcementSelfCheck,
  syncDerivedCustomizationFlags,
} from './tenantCustomization';
import { resolveScreenAccess } from './navigation';
import type { HomeSectionConfig } from '../config/navigationConfig';
import type { NavTab, PagePermission, Product } from '../types/store';

function makeProduct(partial: Partial<Product> & { id: string; category: Product['category'] }): Product {
  return {
    name: `صنف ${partial.id}`,
    barcode: `1000${partial.id}`,
    unit: 'قطعة',
    purchasePrice: 50,
    sellPrice: 100,
    wholesalePrice: 90,
    stock: 10,
    minStock: 2,
    artwork: 'pipe' as Product['artwork'],
    ...partial,
  };
}

test('default customization enables standard features and hides sensitive data from cashier/warehouse', () => {
  const cfg = createDefaultTenantCustomization('tenant-1');
  assert.equal(cfg.tenantId, 'tenant-1');
  assert.deepEqual(cfg.hiddenTabs, []);
  assert.deepEqual(cfg.disabledActions, []);

  assert.equal(isSensitiveInfoVisible(cfg, 'admin', 'purchasePrice', false), true);
  assert.equal(isSensitiveInfoVisible(cfg, 'accountant', 'profits', false), true);
  assert.equal(isSensitiveInfoVisible(cfg, 'cashier', 'purchasePrice', false), false);
  assert.equal(isSensitiveInfoVisible(cfg, 'cashier', 'profits', false), false);
  assert.equal(isSensitiveInfoVisible(cfg, 'warehouse', 'treasuryBalance', false), false);
  assert.equal(isSensitiveInfoVisible(cfg, 'cashier', 'purchasePrice', true), true);
});

test('syncDerivedCustomizationFlags keeps disabledActions and required field flags synchronized', () => {
  const cfg = createDefaultTenantCustomization('tenant-1');
  cfg.actions.delete = false;
  cfg.actions.discount = false;
  const phoneField = cfg.forms.customer.fields.find((f) => f.fieldKey === 'phone');
  const barcodeField = cfg.forms.product.fields.find((f) => f.fieldKey === 'barcode');
  const notesField = cfg.forms.salesInvoice.fields.find((f) => f.fieldKey === 'notes');
  assert.ok(phoneField && barcodeField && notesField);

  phoneField.required = true;
  barcodeField.required = true;
  notesField.required = true;
  notesField.visibility = 'hidden';

  const synced = syncDerivedCustomizationFlags(cfg);
  assert.deepEqual(synced.disabledActions.sort(), ['delete', 'discount']);
  assert.equal(synced.requireCustomerPhone, true);
  assert.equal(synced.requireProductBarcode, true);
  // Hidden fields must not be enforced as required
  assert.equal(synced.requireInvoiceNotes, false);
});

test('isActionEnabledForTenant blocks disabled actions for tenant staff but allows effective owner preview', () => {
  const cfg = createDefaultTenantCustomization('tenant-1');
  cfg.actions.delete = false;
  cfg.actions.exportExcel = false;
  const synced = syncDerivedCustomizationFlags(cfg);

  assert.equal(isActionEnabledForTenant(synced, 'delete', false), false);
  assert.equal(isActionEnabledForTenant(synced, 'exportExcel', false), false);
  assert.equal(isActionEnabledForTenant(synced, 'print', false), true);
  assert.equal(isActionEnabledForTenant(synced, 'delete', true), true);
});

test('form rules support visible/readonly/hidden, required, custom label, defaultValue, and preserve customFields', () => {
  const cfg = createDefaultTenantCustomization('tenant-1');
  const phone = cfg.forms.customer.fields.find((f) => f.fieldKey === 'phone')!;
  phone.label = 'جوال العميل';
  phone.required = true;
  phone.defaultValue = '050';

  const taxNum = cfg.forms.customer.fields.find((f) => f.fieldKey === 'taxNumber')!;
  taxNum.visibility = 'hidden';

  const addr = cfg.forms.customer.fields.find((f) => f.fieldKey === 'address')!;
  addr.visibility = 'readonly';

  cfg.forms.customer.customFields = [
    {
      id: 'cf_1',
      formId: 'customer',
      label: 'رقم العمارة',
      type: 'text',
      visibility: 'visible',
      required: false,
      defaultValue: '',
      order: 0,
    },
  ];

  const normalized = normalizeTenantCustomization(cfg, 'tenant-1');
  assert.equal(getFieldLabelForTenant(normalized, 'customer', 'phone', 'رقم الهاتف'), 'جوال العميل');
  assert.equal(getFieldDefaultValueForTenant(normalized, 'customer', 'phone'), '050');
  assert.equal(isFieldRequiredForTenant(normalized, 'customer', 'phone'), true);
  assert.equal(isFieldVisibleForTenant(normalized, 'customer', 'taxNumber', false), false);
  assert.equal(isFieldReadOnlyForTenant(normalized, 'customer', 'address', false), true);
  assert.equal(normalized.forms.customer.customFields.length, 1);
  assert.equal(normalized.forms.customer.customFields[0].label, 'رقم العمارة');
});

test('applyTileCustomizationsToHomeSections renames and reorders while ignoring deprecated ov.hidden', () => {
  const sections: HomeSectionConfig[] = [
    {
      id: 'sales',
      groupTitle: 'المبيعات',
      accent: 'emerald',
      items: [
        { key: 'pos', tab: 'pos', label: 'نقطة البيع', description: 'بيع سريع', icon: ShoppingCart },
        { key: 'invoices', tab: 'invoices', label: 'الفواتير', description: 'سجل الفواتير', icon: FileText },
        { key: 'customers', tab: 'customers', label: 'العملاء', description: 'الذمم', icon: Users },
      ],
    },
  ];

  const cfg = createDefaultTenantCustomization('tenant-1');
  cfg.tileOrder = ['customers', 'pos', 'invoices'];
  cfg.tileOverrides = {
    pos: { tileKey: 'pos', label: 'الكاشير السريع', hidden: false },
    invoices: { tileKey: 'invoices', hidden: true },
  };

  // Phase 39: ov.hidden is NEVER applied at runtime; only label/icon/color/order apply
  const customized = applyTileCustomizationsToHomeSections(sections, cfg, false);
  assert.equal(customized.length, 1);
  assert.deepEqual(
    customized[0].items.map((i) => i.key),
    ['customers', 'pos', 'invoices']
  );
  assert.equal(customized[0].items[1].label, 'الكاشير السريع');
});

test('trade restrictions filter POS products by category and allowed IDs, and enforce invoice edit window', () => {
  const products: Product[] = [
    makeProduct({ id: 'p1', category: 'plumbing' }),
    makeProduct({ id: 'p2', category: 'electrical' }),
    makeProduct({ id: 'p3', category: 'plumbing' }),
  ];

  const cfg = createDefaultTenantCustomization('tenant-1');
  cfg.restrictions.posHiddenCategories = ['electrical'];
  cfg.restrictions.posAllowedProductIds = ['p1', 'p2'];
  cfg.restrictions.maxDiscountPercent = 15;
  cfg.restrictions.preventSellBelowCost = true;
  cfg.restrictions.invoiceEditWindowHours = 24;

  const filtered = filterProductsForPos(products, cfg, false);
  assert.deepEqual(filtered.map((p) => p.id), ['p1']);

  const now = Date.parse('2026-12-20T12:00:00Z');
  const recent = canEditInvoiceByWindow('2026-12-20T02:00:00Z', cfg, now, false);
  const old = canEditInvoiceByWindow('2026-12-18T00:00:00Z', cfg, now, false);
  assert.equal(recent.allowed, true);
  assert.equal(old.allowed, false);

  cfg.actions.edit = false;
  assert.equal(canEditInvoiceByWindow('2026-12-20T11:30:00Z', cfg, now, false).allowed, false);
  assert.equal(canEditInvoiceByWindow('2026-12-18T00:00:00Z', cfg, now, true).allowed, true);
});

test('dashboard KPI visibility and enforcement self-check reflect real config state', () => {
  const cfg = createDefaultTenantCustomization('tenant-1', ['partners']);
  cfg.dashboardKpis.sharePrice = false;
  cfg.actions.delete = false;
  cfg.forms.customer.fields.find((f) => f.fieldKey === 'phone')!.required = true;
  cfg.restrictions.maxDiscountPercent = 10;

  const synced = syncDerivedCustomizationFlags(cfg);
  assert.equal(isDashboardKpiVisible(synced, 'sharePrice', false), false);
  assert.equal(isDashboardKpiVisible(synced, 'todaySales', false), true);
  assert.equal(isDashboardKpiVisible(synced, 'sharePrice', true), true);

  const checks = runCustomizationEnforcementSelfCheck(synced);
  assert.equal(checks.length, 5);
  assert.ok(checks.every((c) => c.passed), `Expected all checks to pass: ${JSON.stringify(checks)}`);
});

test('Phase 28-C: two-client invoice template, terminology, Hijri date, and usage limits evaluation', () => {
  const clientA = createDefaultTenantCustomization('tenant-A');
  clientA.invoiceTemplate = {
    ...clientA.invoiceTemplate!,
    enabled: true,
    invoicePrefix: 'A-',
    footerText: 'شكراً لزيارة فرع أ',
    paperSize: '80mm',
    fontFamily: 'Tajawal',
    fontSize: 11,
    showPoweredBy: false,
    locked: true,
  };
  clientA.defaults = {
    ...clientA.defaults!,
    currency: 'ر.س',
    calendarType: 'hijri',
    timezone: 'Asia/Riyadh',
    fiscalYearStartMonth: 4,
    allowedPaymentMethods: ['cash', 'card'],
  };
  clientA.terminology!.terms.product = 'منتج';
  clientA.terminology!.welcomeMessage = 'أهلاً بكم في متجر النور';
  clientA.usageLimits = {
    maxMonthlyInvoices: 100,
    maxProducts: 50,
    maxUsers: 5,
    maxBranches: 2,
    maxDataMb: 10,
    alertThresholdPercent: 80,
    enforceHardStop: false,
  };

  const normalizedA = normalizeTenantCustomization(clientA, 'tenant-A');
  assert.equal(resolveTenantTerm(normalizedA, 'product', 'صنف'), 'منتج');
  assert.equal(normalizedA.invoiceTemplate?.showPoweredBy, false);
  assert.equal(normalizedA.invoiceTemplate?.invoicePrefix, 'A-');

  const hijriFormatted = formatDateByTenantCalendar('2026-12-20T12:00:00Z', normalizedA.defaults);
  assert.ok(hijriFormatted.length > 4);

  const limitsEval = evaluateTenantUsageLimits(normalizedA.usageLimits, {
    monthlyInvoices: 85, // warning (85% >= 80%)
    products: 55, // exceeded
    users: 2, // ok
    branches: 1, // ok
    dataMb: 3, // ok
  });
  assert.equal(limitsEval.find((r) => r.key === 'monthlyInvoices')?.status, 'warning');
  assert.equal(limitsEval.find((r) => r.key === 'products')?.status, 'exceeded');
  assert.equal(limitsEval.find((r) => r.key === 'users')?.status, 'ok');
});

test('Phase 28-C: copy settings between two clients without operational data, save & apply reusable template', () => {
  const clientA = createDefaultTenantCustomization('tenant-A');
  clientA.invoiceTemplate!.enabled = true;
  clientA.invoiceTemplate!.invoicePrefix = 'NUR-';
  clientA.terminology!.terms.product = 'منتج';
  clientA.usageLimits!.maxProducts = 250;

  const clientB = createDefaultTenantCustomization('tenant-B');
  clientB.invoiceTemplate!.invoicePrefix = 'OLD-';
  clientB.hiddenTabs = ['partners'];

  // Copy ONLY invoiceTemplate, terminology, usageLimits (preserve clientB screens & tenantId)
  const copiedToB = copyTenantCustomizationFromSource(
    clientA,
    clientB,
    ['invoiceTemplate', 'terminology', 'usageLimits'],
    'المالك'
  );
  assert.equal(copiedToB.tenantId, 'tenant-B');
  assert.equal(copiedToB.invoiceTemplate?.invoicePrefix, 'NUR-');
  assert.equal(copiedToB.terminology?.terms.product, 'منتج');
  assert.equal(copiedToB.usageLimits?.maxProducts, 250);
  // Untouched section preserved on clientB
  assert.deepEqual(copiedToB.hiddenTabs, ['partners']);

  // Save as reusable template and apply to clientC
  const tpl = buildClientTemplateFromConfig({
    name: 'قالب تجارة التجزئة',
    description: 'قالب جاهز بدون بيانات تشغيلية',
    source: clientA,
    sourceTenantName: 'شركة النور',
    sections: ['invoiceTemplate', 'terminology', 'usageLimits'],
    createdBy: 'المالك',
  });
  assert.equal('invoices' in tpl.payload, false);
  assert.equal('products' in tpl.payload, false);

  const clientC = createDefaultTenantCustomization('tenant-C');
  const appliedToC = applyClientTemplateToConfig(tpl, clientC, 'المالك');
  assert.equal(appliedToC.tenantId, 'tenant-C');
  assert.equal(appliedToC.invoiceTemplate?.invoicePrefix, 'NUR-');
  assert.equal(appliedToC.terminology?.terms.product, 'منتج');
  assert.equal(appliedToC.usageLimits?.maxProducts, 250);
});

test('Phase 28-C: owner group locks block client manager edits and audit log supports rollback/undo', () => {
  const prev = createDefaultTenantCustomization('tenant-A');
  const next = normalizeTenantCustomization(
    {
      ...prev,
      defaults: { ...prev.defaults!, currency: 'USD', vatRate: 5 },
      lockedGroups: { ...prev.lockedGroups!, defaults: true, invoiceTemplate: true },
    },
    'tenant-A'
  );

  // Manager (non-owner) is locked; owner bypasses lock
  assert.equal(isSettingGroupLocked(next, 'defaults', false), true);
  assert.equal(isSettingGroupLocked(next, 'invoiceTemplate', false), true);
  assert.equal(isSettingGroupLocked(next, 'terminology', false), false);
  assert.equal(isSettingGroupLocked(next, 'defaults', true), false);

  // Audit entry records old/new snapshot and changed sections
  const auditEntry = buildSettingsAuditEntry({
    prev,
    next,
    tenantName: 'شركة أ',
    actor: 'صاحب التطبيق',
  });
  assert.ok(auditEntry);
  assert.deepEqual(auditEntry!.changedSections.sort(), ['defaults', 'lockedGroups']);

  // Rollback restores exact previous values
  const rolledBack = computeRollbackConfig(auditEntry!, next, 'صاحب التطبيق');
  assert.equal(rolledBack.defaults?.currency, prev.defaults?.currency);
  assert.equal(rolledBack.defaults?.vatRate, prev.defaults?.vatRate);
  assert.equal(isSettingGroupLocked(rolledBack, 'defaults', false), false);
});

// ==================== Phase 39: Single Source of Truth, Migration, Conflict & Inspector Tests ====================

test('Phase 39 (2/6): one-time migration unions legacy screenConfigs + ov.hidden, strips ov.hidden, and never re-reads legacy afterwards', () => {
  const legacyRaw = {
    tenantId: 'al-nour',
    hiddenTabs: ['partners'] as NavTab[],
    tileOverrides: {
      taxesTile: { tileKey: 'taxesTile', label: 'الضرائب المخصصة', hidden: true },
      pos: { tileKey: 'pos', label: 'نقطة بيع النور', hidden: false },
    },
    migratedScreens: false,
    version: 1,
  };

  // First run: migrates union of current + legacy screenConfigs + hidden tiles
  const first = migrateTenantScreensOnce({
    raw: legacyRaw,
    tenantId: 'al-nour',
    legacyScreenHiddenTabs: ['branches', 'dashboard'], // dashboard is protected
    tileKeyToTab: { taxesTile: 'taxes', pos: 'pos' },
    protectedTabs: ['dashboard', 'pos', 'settings'],
  });
  assert.equal(first.migrated, true);
  assert.equal(first.config.migratedScreens, true);
  assert.equal(first.config.version, 2);
  assert.deepEqual(
    [...first.config.hiddenTabs].sort(),
    ['branches', 'partners', 'taxes']
  );
  // ov.hidden stripped cleanly while preserving label!
  assert.equal('hidden' in (first.config.tileOverrides.taxesTile || {}), false);
  assert.equal(first.config.tileOverrides.taxesTile?.label, 'الضرائب المخصصة');
  assert.equal(first.config.tileOverrides.pos?.label, 'نقطة بيع النور');

  // Owner now re-enables 'branches' and saves
  const unhidden = {
    ...first.config,
    hiddenTabs: first.config.hiddenTabs.filter((t) => t !== 'branches'),
  };

  // Second load: even if stale legacy screenConfigs still has ['branches'], it is NEVER re-read!
  const second = migrateTenantScreensOnce({
    raw: unhidden,
    tenantId: 'al-nour',
    legacyScreenHiddenTabs: ['branches', 'warehouses'],
    tileKeyToTab: { taxesTile: 'taxes' },
    protectedTabs: ['dashboard', 'pos', 'settings'],
  });
  assert.equal(second.migrated, false);
  assert.equal(second.config.hiddenTabs.includes('branches'), false);
  assert.equal(second.config.hiddenTabs.includes('warehouses'), false);
});

test('Phase 39 (1/3/7/8/9): resolveScreenAccess single decision matches inspector across two clients (النور والمتحدة) and roles', () => {
  const fullPerm: PagePermission = { view: true, create: true, edit: true, delete: true };
  const denyPerm: PagePermission = { view: false, create: false, edit: false, delete: false };
  const cashierPerms: Record<NavTab, PagePermission> = {
    dashboard: fullPerm,
    pos: fullPerm,
    invoices: fullPerm,
    customers: fullPerm,
    inventory: denyPerm,
    partners: denyPerm,
    taxes: denyPerm,
    branches: denyPerm,
    settings: denyPerm,
  } as Record<NavTab, PagePermission>;

  const warehousePerms: Record<NavTab, PagePermission> = {
    dashboard: fullPerm,
    pos: denyPerm,
    invoices: denyPerm,
    customers: denyPerm,
    inventory: fullPerm,
    partners: denyPerm,
    taxes: denyPerm,
    branches: denyPerm,
    settings: denyPerm,
  } as Record<NavTab, PagePermission>;

  // Client A (النور): hide 10 screens including pos/partners/taxes/branches
  const hiddenTen: NavTab[] = [
    'partners', 'taxes', 'branches', 'chequesInstallments', 'quotations',
    'deliveries', 'warranties', 'priceLists', 'onlineOrders', 'budgetPlanning',
  ];
  const alNour = normalizeTenantCustomization(
    { tenantId: 'al-nour', hiddenTabs: hiddenTen, migratedScreens: true, version: 3 },
    'al-nour'
  );
  // Client B (المتحدة): completely untouched
  const alMutahida = normalizeTenantCustomization(
    { tenantId: 'al-mutahida', hiddenTabs: [], migratedScreens: true, version: 1 },
    'al-mutahida'
  );

  // Direct URL / Ctrl+K check for hidden screen on النور -> tenant_hidden
  const dHidden = resolveScreenAccess({
    tab: 'partners',
    role: 'admin',
    permissions: { partners: fullPerm } as Record<NavTab, PagePermission>,
    isPlatformModuleEnabled: () => true,
    tenantHiddenTabs: alNour.hiddenTabs,
  });
  assert.equal(dHidden.allowed, false);
  assert.equal(dHidden.source, 'tenant_hidden');

  // Platform disabled beats tenant enabled -> platform_disabled
  const dPlatform = resolveScreenAccess({
    tab: 'taxes',
    role: 'admin',
    permissions: { taxes: fullPerm } as Record<NavTab, PagePermission>,
    isPlatformModuleEnabled: (t) => t !== 'taxes',
    tenantHiddenTabs: alMutahida.hiddenTabs,
  });
  assert.equal(dPlatform.allowed, false);
  assert.equal(dPlatform.source, 'platform_disabled');

  // Client B (المتحدة) unaffected by Client A's hidden tabs
  const dMutahida = resolveScreenAccess({
    tab: 'partners',
    role: 'admin',
    permissions: { partners: fullPerm } as Record<NavTab, PagePermission>,
    isPlatformModuleEnabled: () => true,
    tenantHiddenTabs: alMutahida.hiddenTabs,
  });
  assert.equal(dMutahida.allowed, true);
  assert.equal(dMutahida.source, 'allowed');

  // Show all on النور -> all 10 become allowed again
  const alNourShownAll = { ...alNour, hiddenTabs: [] };
  assert.equal(
    resolveScreenAccess({
      tab: 'partners',
      role: 'admin',
      permissions: { partners: fullPerm } as Record<NavTab, PagePermission>,
      isPlatformModuleEnabled: () => true,
      tenantHiddenTabs: alNourShownAll.hiddenTabs,
    }).allowed,
    true
  );

  // Inspector matches View As for cashier & warehouse
  const catalog = [
    { tab: 'pos' as NavTab, label: 'نقطة البيع', sectionLabel: 'المبيعات', isCoreProtected: true },
    { tab: 'inventory' as NavTab, label: 'المخزون', sectionLabel: 'المخزون' },
    { tab: 'partners' as NavTab, label: 'الشركاء', sectionLabel: 'الشركاء' },
  ];
  const cashierRows = inspectTenantPermissions({
    catalog,
    customization: alNour,
    role: 'cashier',
    rolePermissions: cashierPerms,
    isPlatformModuleEnabled: () => true,
  });
  assert.equal(cashierRows.find((r) => r.tab === 'pos')?.decision.allowed, true);
  assert.equal(cashierRows.find((r) => r.tab === 'inventory')?.decision.source, 'role_denied');
  assert.equal(cashierRows.find((r) => r.tab === 'partners')?.decision.source, 'tenant_hidden');

  const warehouseRows = inspectTenantPermissions({
    catalog,
    customization: alNour,
    role: 'warehouse',
    rolePermissions: warehousePerms,
    isPlatformModuleEnabled: () => true,
  });
  assert.equal(warehouseRows.find((r) => r.tab === 'inventory')?.decision.allowed, true);
  assert.equal(warehouseRows.find((r) => r.tab === 'pos')?.decision.source, 'role_denied');
});

test('Phase 39 (5): detectVersionConflict warns instead of silently overwriting newer cloud revision', () => {
  const cloudNewer = { version: 5, updatedAt: '2026-12-21T12:05:00.000Z' };
  const same = { version: 4, updatedAt: '2026-12-21T12:00:00.000Z' };

  assert.equal(detectVersionConflict(cloudNewer, 4, '2026-12-21T12:00:00.000Z'), true);
  assert.equal(detectVersionConflict(same, 4, '2026-12-21T12:00:00.000Z'), false);
  assert.equal(
    detectVersionConflict(
      { version: 4, updatedAt: '2026-12-21T12:01:00.000Z' },
      4,
      '2026-12-21T12:00:00.000Z'
    ),
    true
  );
});

test('Phase 39 (inspector conflicts): surfaces red conflict flags for legacy mismatch, ov.hidden, platform mismatch, and hidden landingScreen', () => {
  const fullPerm: PagePermission = { view: true, create: true, edit: true, delete: true };
  const rawWithLegacyTile = normalizeTenantCustomization(
    {
      tenantId: 'al-nour',
      hiddenTabs: ['partners'],
      landingScreen: 'partners',
      tileOverrides: { taxesTile: { tileKey: 'taxesTile', hidden: true } },
      migratedScreens: false,
    },
    'al-nour'
  );
  const rows = inspectTenantPermissions({
    catalog: [
      { tab: 'partners', label: 'الشركاء', sectionLabel: 'الشركاء' },
      { tab: 'taxes', label: 'الضرائب', sectionLabel: 'المالية' },
      { tab: 'branches', label: 'الفروع', sectionLabel: 'الإدارة' },
    ],
    customization: rawWithLegacyTile,
    legacyScreenHiddenTabs: ['branches'],
    tileKeyToTab: { taxesTile: 'taxes' },
    role: 'admin',
    rolePermissions: { partners: fullPerm, taxes: fullPerm, branches: fullPerm } as Record<NavTab, PagePermission>,
    isPlatformModuleEnabled: (t) => t !== 'branches',
  });
  assert.ok(rows.find((r) => r.tab === 'partners')!.conflicts.length >= 2); // legacy diff + hidden landingScreen
  assert.ok(rows.find((r) => r.tab === 'taxes')!.conflicts.length >= 1); // ov.hidden
  assert.ok(rows.find((r) => r.tab === 'branches')!.conflicts.length >= 2); // legacy diff + platform disabled
});

