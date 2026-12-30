import { INITIAL_STORE_STATE } from '../data/seedData';
import { TenantAdaptiveState } from '../types/businessProfile';
import { SaaSClientRecord } from '../types/marketing';
import {
  BACKUP_RETENTION_DAYS,
  BoundRenewalCodeRecord,
  CODE_LOCKOUT_MINUTES,
  CODE_MAX_FAILED_ATTEMPTS,
  CodeRedemptionLockoutState,
  DeliveryChecklistItem,
  DeliveryChecklistState,
  ProvisionedClientAccount,
  ScreenCatalogEntry,
  ScreenPresetRecord,
  ScreenSectionId,
  ScreenSectionMeta,
  SUPPORT_PHONE_DISPLAY,
  TenantLifecycleData,
  TenantPreserveOptions,
  TenantResetBackupRecord,
  TenantResetItemCounts,
  TenantScreenConfig,
} from '../types/phase25';
import {
  LicensePlan,
  OwnerAuditEntry,
  PlatformControlState,
} from '../types/platform';
import { NavTab, StoreState, UserRole } from '../types/store';
import {
  generateActivationCodeString,
  hashPbkdf2Password,
  maskActivationCode,
  normalizeActivationCode,
  sha256Hex,
  verifyPbkdf2Password,
} from './ownerSecurity';
import { addDaysIsoDate, extendLicenseByDays, PLAN_LABELS_AR } from './platformControl';
import { buildEmptyStoreState } from './storePersistence';

export const SCREEN_SECTIONS: ScreenSectionMeta[] = [
  { id: 'sales', label: 'المبيعات', description: 'نقطة البيع، الفواتير، المرتجعات، العروض، والورديات' },
  { id: 'purchases', label: 'المشتريات', description: 'فواتير وأوامر ومرتجعات الشراء' },
  { id: 'inventory', label: 'المخزون', description: 'الأصناف، الجرد، التسويات، المخازن، وقوائم الأسعار' },
  { id: 'finance', label: 'المالية', description: 'الخزينة، القبض، الصرف، العملاء، الشيكات، والضرائب' },
  { id: 'partners', label: 'الشركاء', description: 'الشركاء وسعر السهم والمسحوبات والتقرير الدوري' },
  { id: 'reports', label: 'التقارير', description: 'الأرباح والخسائر والتحليلات والميزانية والتدفق النقدي' },
  { id: 'settings', label: 'الإعدادات', description: 'إعدادات المتجر والمستخدمين والفروع والدليل' },
  { id: 'advanced', label: 'الأدوات المتقدمة', description: 'الأونلاين، التوصيل، الضمان، المشاريع، وسلامة البيانات' },
];

export const TENANT_SCREEN_CATALOG: ScreenCatalogEntry[] = [
  // Sales
  { tab: 'pos', sectionId: 'sales', label: 'نقطة البيع (POS)', description: 'إصدار الفواتير السريعة والباركود', moduleId: 'pos' },
  { tab: 'invoices', sectionId: 'sales', label: 'الفواتير والمصروفات', description: 'سجل فواتير البيع والمصروفات' },
  { tab: 'salesReturns', sectionId: 'sales', label: 'مرتجع البيع', description: 'استرجاع الأصناف وتعديل الأرباح', moduleId: 'pos' },
  { tab: 'quotations', sectionId: 'sales', label: 'عروض الأسعار', description: 'إعداد العروض وتحويلها لفواتير', moduleId: 'pos' },
  { tab: 'cashierShifts', sectionId: 'sales', label: 'وردية الكاشير', description: 'فتح وإغلاق الدرج ومطابقة النقدية', moduleId: 'pos' },
  { tab: 'dailyMovements', sectionId: 'sales', label: 'الحركات اليومية', description: 'تقرير مجمّع لحركة اليوم', moduleId: 'reports' },

  // Purchases
  { tab: 'purchases', sectionId: 'purchases', label: 'فواتير الشراء', description: 'إضافة بضاعة وتوريدات الموردين', moduleId: 'purchases' },
  { tab: 'purchaseOrders', sectionId: 'purchases', label: 'أوامر الشراء', description: 'طلبات التوريد وتحويلها لفاتورة', moduleId: 'purchases' },
  { tab: 'purchaseReturns', sectionId: 'purchases', label: 'مرتجع الشراء', description: 'إرجاع البضاعة للموردين', moduleId: 'purchases' },

  // Inventory
  { tab: 'inventory', sectionId: 'inventory', label: 'إدارة المخزون والأصناف', description: 'الأصناف والوحدات والتصنيفات', moduleId: 'inventory' },
  { tab: 'stocktake', sectionId: 'inventory', label: 'الجرد الفعلي', description: 'العدّ الفعلي ومقارنة الدفتري', moduleId: 'inventory' },
  { tab: 'stockAdjustments', sectionId: 'inventory', label: 'التسويات الجردية', description: 'اعتماد الفروقات وتعديل الأرصدة', moduleId: 'inventory' },
  { tab: 'warehouses', sectionId: 'inventory', label: 'المخازن والتحويلات', description: 'نقل الكميات بين المخازن', moduleId: 'warehouses' },
  { tab: 'priceLists', sectionId: 'inventory', label: 'قوائم الأسعار', description: 'التسعير الجماعي وأسعار العملاء', moduleId: 'inventory' },

  // Finance
  { tab: 'treasury', sectionId: 'finance', label: 'الخزينة', description: 'الرصيد النقدي والإغلاق اليومي' },
  { tab: 'customers', sectionId: 'finance', label: 'العملاء والموردون', description: 'الحسابات وكشوف الحساب' },
  { tab: 'receipts', sectionId: 'finance', label: 'القبض (التحصيل)', description: 'تحصيل الآجل وسندات القبض' },
  { tab: 'disbursements', sectionId: 'finance', label: 'الصرف والرواتب', description: 'الرواتب والمصروفات وسداد الموردين' },
  { tab: 'chequesInstallments', sectionId: 'finance', label: 'الشيكات والأقساط', description: 'متابعة الشيكات وجداول الأقساط', moduleId: 'chequesInstallments' },
  { tab: 'debtAging', sectionId: 'finance', label: 'أعمار الديون', description: 'تحليل الديون المستحقة والمتأخرة' },
  { tab: 'taxes', sectionId: 'finance', label: 'الضرائب والقيمة المضافة', description: 'الإقرارات والتسويات الضريبية', moduleId: 'taxes' },

  // Partners
  { tab: 'partners', sectionId: 'partners', label: 'الشركاء وسعر السهم', description: 'تقييم الأسهم وتوزيع الأرباح', moduleId: 'partners' },
  { tab: 'partnerWithdrawals', sectionId: 'partners', label: 'مسحوبات الشركاء', description: 'السحب من الأرباح أو رأس المال', moduleId: 'partners' },
  { tab: 'partnerReport', sectionId: 'partners', label: 'التقرير الدوري للشركاء', description: 'كشف شهري قابل للطباعة وواتساب', moduleId: 'partners' },

  // Reports
  { tab: 'dashboard', sectionId: 'reports', label: 'لوحة التحكم', description: 'ملخص الأداء والرسوم البيانية' },
  { tab: 'executiveDashboard', sectionId: 'reports', label: 'الداشبورد التنفيذي', description: 'ملخص الربح والسيولة والديون', moduleId: 'reports' },
  { tab: 'profitLoss', sectionId: 'reports', label: 'الأرباح والخسائر', description: 'صافي الربح وتكلفة البضاعة', moduleId: 'reports' },
  { tab: 'salesAnalytics', sectionId: 'reports', label: 'تحليل المبيعات', description: 'الأصناف والأقسام الأكثر ربحية', moduleId: 'reports' },
  { tab: 'reports', sectionId: 'reports', label: 'المبيعات والتقارير', description: 'التقارير الإجمالية وحركة الفترات', moduleId: 'reports' },
  { tab: 'journalLedger', sectionId: 'reports', label: 'القيود وميزان المراجعة', description: 'القيود المزدوجة وميزان المراجعة', moduleId: 'reports' },
  { tab: 'budgetPlanning', sectionId: 'reports', label: 'الميزانية والتخطيط', description: 'أهداف الأقسام وسقف المصروفات', moduleId: 'budgetPlanning' },
  { tab: 'profitabilityDeep', sectionId: 'reports', label: 'تحليل الربحية العميق', description: 'ربحية العملاء والمشاريع والتعادل', moduleId: 'profitabilityDeep' },
  { tab: 'cashFlowForecast', sectionId: 'reports', label: 'توقعات التدفق النقدي', description: 'توقع السيولة للأسابيع القادمة', moduleId: 'cashFlowForecast' },
  { tab: 'auditLog', sectionId: 'reports', label: 'سجل العمليات', description: 'توثيق حركات المستخدمين', moduleId: 'reports' },

  // Settings
  { tab: 'settings', sectionId: 'settings', label: 'الإعدادات', description: 'بيانات المتجر والنسخ الاحتياطي', isCoreProtected: true },
  { tab: 'users', sectionId: 'settings', label: 'المستخدمون والصلاحيات', description: 'الحسابات والأدوار داخل المتجر', isCoreProtected: true },
  { tab: 'invoiceDesigner', sectionId: 'settings', label: 'مصمم الفاتورة', description: 'تخصيص قوالب A4 والحراري', moduleId: 'invoiceDesigner' },
  { tab: 'branches', sectionId: 'settings', label: 'الفروع المتعددة', description: 'إدارة الفروع وربطها بالمخازن', moduleId: 'branches' },
  { tab: 'userGuide', sectionId: 'settings', label: 'دليل الاستخدام', description: 'شرح الشاشات وطريقة العمل' },
  { tab: 'whatsNew', sectionId: 'settings', label: 'ما الجديد', description: 'سجل التحديثات والمراحل' },

  // Advanced
  { tab: 'onlineOrders', sectionId: 'advanced', label: 'الكتالوج والطلبات أونلاين', description: 'طلبات العملاء الإلكترونية', moduleId: 'onlineOrders' },
  { tab: 'deliveries', sectionId: 'advanced', label: 'التوصيل والشحن', description: 'السائقون وتوقيع الاستلام', moduleId: 'deliveries' },
  { tab: 'warranties', sectionId: 'advanced', label: 'الضمان والصيانة', description: 'شهادات الضمان والاستبدال', moduleId: 'warranties' },
  { tab: 'projects', sectionId: 'advanced', label: 'مشاريع المقاولين والعملاء', description: 'متابعة المواقع وميزانياتها', moduleId: 'projects' },
  { tab: 'adaptiveHub', sectionId: 'advanced', label: 'مركز النشاط المتكيف', description: 'التشغيلات، المقاسات، IMEI، والعروض' },
  { tab: 'dataIntegrity', sectionId: 'advanced', label: 'فحص سلامة البيانات', description: 'مطابقة الأرصدة وميزان المراجعة', moduleId: 'reports' },
];

export const ALL_MANAGED_TABS: NavTab[] = TENANT_SCREEN_CATALOG.map((e) => e.tab);

function hiddenExcept(allowed: NavTab[]): NavTab[] {
  const allowSet = new Set<NavTab>(allowed);
  return ALL_MANAGED_TABS.filter((tab) => {
    const entry = TENANT_SCREEN_CATALOG.find((e) => e.tab === tab);
    if (entry?.isCoreProtected) return false;
    return !allowSet.has(tab);
  });
}

export const BUILT_IN_SCREEN_PRESETS: ScreenPresetRecord[] = [
  {
    id: 'basic',
    name: 'أساسي: بيع ومخزون وعملاء وخزينة',
    description: 'نقطة البيع، الفواتير، الأصناف، العملاء، القبض، والخزينة فقط.',
    isBuiltIn: true,
    hiddenTabs: hiddenExcept([
      'dashboard',
      'pos',
      'invoices',
      'salesReturns',
      'inventory',
      'customers',
      'receipts',
      'treasury',
      'settings',
      'users',
      'userGuide',
    ]),
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'intermediate',
    name: 'متوسط: + مشتريات وجرد وتقارير',
    description: 'الأساسي مضافاً إليه المشتريات، الجرد، التسويات، الصرف، والتقارير الرئيسية.',
    isBuiltIn: true,
    hiddenTabs: hiddenExcept([
      'dashboard',
      'pos',
      'invoices',
      'salesReturns',
      'quotations',
      'cashierShifts',
      'dailyMovements',
      'purchases',
      'purchaseOrders',
      'purchaseReturns',
      'inventory',
      'stocktake',
      'stockAdjustments',
      'priceLists',
      'customers',
      'receipts',
      'disbursements',
      'treasury',
      'debtAging',
      'profitLoss',
      'salesAnalytics',
      'reports',
      'invoiceDesigner',
      'settings',
      'users',
      'userGuide',
      'whatsNew',
    ]),
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'full',
    name: 'كامل',
    description: 'تفعيل جميع الشاشات والأدوات المتاحة للباقة.',
    isBuiltIn: true,
    hiddenTabs: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'no_partners_taxes',
    name: 'بدون شركاء وضرائب',
    description: 'جميع الشاشات مع إخفاء قسم الشركاء وشاشة الضرائب والقيمة المضافة.',
    isBuiltIn: true,
    hiddenTabs: ['partners', 'partnerWithdrawals', 'partnerReport', 'taxes'],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export function buildEmptyLifecycleData(): TenantLifecycleData {
  return {
    backups: [],
    screenConfigs: {},
    screenPresets: [...BUILT_IN_SCREEN_PRESETS],
    provisionedAccounts: [],
    boundCodes: [],
    codeLockouts: {},
    deliveryChecklists: {},
  };
}

// ==================== Screen Gating Helpers ====================

export function getOrCreateTenantScreenConfig(
  configs: Record<string, TenantScreenConfig>,
  tenantId: string,
  maxAllowedScreens?: number
): TenantScreenConfig {
  return (
    configs[tenantId] || {
      tenantId,
      hiddenTabs: [],
      appliedPresetId: 'full',
      maxAllowedScreens,
      updatedAt: new Date().toISOString(),
      updatedBy: 'صاحب التطبيق',
    }
  );
}

export function isTabVisibleForTenant(
  tab: NavTab,
  tenantConfig?: TenantScreenConfig | null
): boolean {
  if (tab === 'ownerPanel') return false; // Strictly owner-only via super-admin guard
  if (!tenantConfig || !Array.isArray(tenantConfig.hiddenTabs)) return true;
  const entry = TENANT_SCREEN_CATALOG.find((e) => e.tab === tab);
  if (entry?.isCoreProtected) return true;
  return !tenantConfig.hiddenTabs.includes(tab);
}

export function getEnabledScreensCount(hiddenTabs: NavTab[]): number {
  const hiddenSet = new Set(hiddenTabs);
  return TENANT_SCREEN_CATALOG.filter((e) => !hiddenSet.has(e.tab)).length;
}

export function toggleTenantScreenTab(
  config: TenantScreenConfig,
  tab: NavTab,
  actor = 'صاحب التطبيق',
  nowIso = new Date().toISOString()
): { ok: boolean; config: TenantScreenConfig; errorMessage?: string } {
  const entry = TENANT_SCREEN_CATALOG.find((e) => e.tab === tab);
  if (entry?.isCoreProtected) {
    return {
      ok: false,
      config,
      errorMessage: 'هذه الشاشة الأساسية لا يمكن إخفاؤها حفاظاً على تشغيل النظام.',
    };
  }
  const currentlyHidden = config.hiddenTabs.includes(tab);
  if (currentlyHidden && typeof config.maxAllowedScreens === 'number' && config.maxAllowedScreens > 0) {
    const nextEnabledCount = getEnabledScreensCount(config.hiddenTabs.filter((t) => t !== tab));
    if (nextEnabledCount > config.maxAllowedScreens) {
      return {
        ok: false,
        config,
        errorMessage: `الحد الأقصى للشاشات في باقة هذا العميل هو ${config.maxAllowedScreens} شاشة.`,
      };
    }
  }
  const nextHidden = currentlyHidden
    ? config.hiddenTabs.filter((t) => t !== tab)
    : Array.from(new Set([...config.hiddenTabs, tab]));
  return {
    ok: true,
    config: {
      ...config,
      hiddenTabs: nextHidden,
      appliedPresetId: undefined,
      updatedAt: nowIso,
      updatedBy: actor,
    },
  };
}

export function toggleTenantScreenSection(
  config: TenantScreenConfig,
  sectionId: ScreenSectionId,
  enable: boolean,
  actor = 'صاحب التطبيق',
  nowIso = new Date().toISOString()
): { ok: boolean; config: TenantScreenConfig; errorMessage?: string } {
  const sectionTabs = TENANT_SCREEN_CATALOG.filter(
    (e) => e.sectionId === sectionId && !e.isCoreProtected
  ).map((e) => e.tab);
  const sectionSet = new Set(sectionTabs);
  const nextHidden = enable
    ? config.hiddenTabs.filter((t) => !sectionSet.has(t))
    : Array.from(new Set([...config.hiddenTabs, ...sectionTabs]));

  if (enable && typeof config.maxAllowedScreens === 'number' && config.maxAllowedScreens > 0) {
    const nextEnabledCount = getEnabledScreensCount(nextHidden);
    if (nextEnabledCount > config.maxAllowedScreens) {
      return {
        ok: false,
        config,
        errorMessage: `تفعيل هذا القسم سيتجاوز الحد الأقصى للشاشات بالباقة (${config.maxAllowedScreens} شاشة).`,
      };
    }
  }

  return {
    ok: true,
    config: {
      ...config,
      hiddenTabs: nextHidden,
      appliedPresetId: undefined,
      updatedAt: nowIso,
      updatedBy: actor,
    },
  };
}

export function applyScreenPreset(
  config: TenantScreenConfig,
  preset: ScreenPresetRecord,
  actor = 'صاحب التطبيق',
  nowIso = new Date().toISOString()
): { ok: boolean; config: TenantScreenConfig; errorMessage?: string } {
  const cleanHidden = preset.hiddenTabs.filter((t) => {
    const entry = TENANT_SCREEN_CATALOG.find((e) => e.tab === t);
    return !entry?.isCoreProtected;
  });
  if (typeof config.maxAllowedScreens === 'number' && config.maxAllowedScreens > 0) {
    const enabledCount = getEnabledScreensCount(cleanHidden);
    if (enabledCount > config.maxAllowedScreens) {
      return {
        ok: false,
        config,
        errorMessage: `القالب "${preset.name}" يفعّل ${enabledCount} شاشة بينما حد الباقة ${config.maxAllowedScreens} شاشة.`,
      };
    }
  }
  return {
    ok: true,
    config: {
      ...config,
      hiddenTabs: cleanHidden,
      appliedPresetId: preset.id,
      updatedAt: nowIso,
      updatedBy: actor,
    },
  };
}

export function createCustomScreenPreset(
  name: string,
  description: string,
  hiddenTabs: NavTab[],
  nowIso = new Date().toISOString()
): { ok: boolean; preset?: ScreenPresetRecord; errorMessage?: string } {
  const cleanName = name.trim();
  if (cleanName.length < 2) {
    return { ok: false, errorMessage: 'يرجى كتابة اسم واضح للقالب المخصص.' };
  }
  const safeHidden = Array.from(
    new Set(
      hiddenTabs.filter((t) => {
        const entry = TENANT_SCREEN_CATALOG.find((e) => e.tab === t);
        return !entry?.isCoreProtected;
      })
    )
  );
  return {
    ok: true,
    preset: {
      id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName.slice(0, 80),
      description: description.trim().slice(0, 200) || 'قالب شاشات مخصص محفوظ من لوحة المالك',
      isBuiltIn: false,
      hiddenTabs: safeHidden,
      createdAt: nowIso,
    },
  };
}

export function filterHiddenScreensFromSearch<T extends { tab: NavTab }>(
  items: T[],
  tenantConfig?: TenantScreenConfig | null
): T[] {
  return items.filter((item) => isTabVisibleForTenant(item.tab, tenantConfig));
}

// ==================== Reset for New Client (Yellow Button) & 30-day Restore ====================

export function computeResetItemCounts(state: StoreState): TenantResetItemCounts {
  return {
    products: state.products.length,
    invoices: state.invoices.length,
    customers: state.customers.filter((c) => c.type !== 'supplier').length,
    suppliers: state.customers.filter((c) => c.type === 'supplier').length,
    treasuryTransactions: state.treasuryTransactions.length,
    cheques: state.cheques.length,
    partners: state.partners.length,
    stocktakes: state.stocktakes.length,
    stockTransfers: state.stockTransfers.length,
    employees: state.employees.length,
    auditLogs: state.auditLogs.length,
    purchaseInvoices: state.purchaseInvoices.length,
  };
}

export function isStoreEmptyForOnboarding(state: StoreState): boolean {
  return (
    state.products.length === 0 &&
    state.invoices.length === 0 &&
    state.customers.length === 0 &&
    state.purchaseInvoices.length === 0 &&
    state.treasuryTransactions.length === 0
  );
}

export function validateResetConfirmation(params: {
  expectedClientName: string;
  typedClientName: string;
  typedConfirmWord: string;
}): { ok: boolean; errorMessage?: string } {
  const expected = params.expectedClientName.trim();
  const typedName = params.typedClientName.trim();
  const typedWord = params.typedConfirmWord.trim();

  if (!expected || typedName !== expected) {
    return {
      ok: false,
      errorMessage: `يجب كتابة اسم العميل مطابقاً تماماً: "${expected}"`,
    };
  }
  if (typedWord !== 'تأكيد') {
    return {
      ok: false,
      errorMessage: 'يجب كتابة كلمة "تأكيد" للمتابعة.',
    };
  }
  return { ok: true };
}

function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

export function executeTenantResetPure(params: {
  tenantId: string;
  clientName: string;
  actor: string;
  nowMs: number;
  preserveOptions: TenantPreserveOptions;
  currentStoreState: StoreState;
  currentAdaptiveState?: TenantAdaptiveState;
  currentPlatformControl?: PlatformControlState;
}): {
  backup: TenantResetBackupRecord;
  resetStoreState: StoreState;
  resetAdaptiveState?: TenantAdaptiveState;
  resetPlatformControl?: PlatformControlState;
  auditEntry: OwnerAuditEntry;
} {
  const {
    tenantId,
    clientName,
    actor,
    nowMs,
    preserveOptions,
    currentStoreState,
    currentAdaptiveState,
    currentPlatformControl,
  } = params;
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + BACKUP_RETENTION_DAYS * 86400000).toISOString();
  const itemCounts = computeResetItemCounts(currentStoreState);

  const backup: TenantResetBackupRecord = {
    id: `bak-${tenantId.replace(/[^a-zA-Z0-9_-]/g, '_')}-${nowMs}`,
    tenantId,
    storeName: clientName,
    createdAt,
    expiresAt,
    createdBy: actor,
    preserveOptions: { ...preserveOptions },
    itemCounts,
    storeSnapshot: deepClone(currentStoreState),
    adaptiveSnapshot: currentAdaptiveState ? deepClone(currentAdaptiveState) : undefined,
    platformSnapshot: currentPlatformControl ? deepClone(currentPlatformControl) : undefined,
  };

  // Build completely empty store state (zero operational data)
  const freshEmpty = buildEmptyStoreState();
  const resetStoreState: StoreState = {
    ...freshEmpty,
    lastSavedAt: createdAt,
    // Keep invoice design if checked
    invoiceTemplates: preserveOptions.invoiceDesign
      ? deepClone(currentStoreState.invoiceTemplates)
      : deepClone(INITIAL_STORE_STATE.invoiceTemplates),
    activeInvoiceTemplateId: preserveOptions.invoiceDesign
      ? currentStoreState.activeInvoiceTemplateId
      : INITIAL_STORE_STATE.activeInvoiceTemplateId,
    // Keep logo/identity in store settings if checked
    settings: preserveOptions.logoIdentity
      ? {
          ...freshEmpty.settings,
          storeName: currentStoreState.settings.storeName,
          phone: currentStoreState.settings.phone,
          address: currentStoreState.settings.address,
          logoUrl: currentStoreState.settings.logoUrl,
        }
      : {
          ...freshEmpty.settings,
          storeName: clientName,
        },
    // Keep role permissions & warehouses baseline
    rolePermissions: preserveOptions.enabledModules
      ? deepClone(currentStoreState.rolePermissions)
      : deepClone(INITIAL_STORE_STATE.rolePermissions),
    users: deepClone(currentStoreState.users),
  };

  // Reset adaptive operational records (batches, disposals, variants, serials, promos, logs) while optionally keeping profile & extra fields
  const resetAdaptiveState: TenantAdaptiveState | undefined = currentAdaptiveState
    ? {
        storeId: currentAdaptiveState.storeId,
        activeProfileId: preserveOptions.businessProfile
          ? currentAdaptiveState.activeProfileId
          : 'general',
        customTerminologyOverrides: preserveOptions.businessProfile
          ? deepClone(currentAdaptiveState.customTerminologyOverrides || {})
          : {},
        customFieldsExtra: preserveOptions.businessProfile
          ? deepClone(currentAdaptiveState.customFieldsExtra || [])
          : [],
        productCustomFieldValues: {},
        batches: [],
        disposals: [],
        variants: [],
        serials: [],
        promotions: [],
        loyaltyEnabled: preserveOptions.businessProfile
          ? currentAdaptiveState.loyaltyEnabled
          : false,
        loyaltyPointsPerCurrency: currentAdaptiveState.loyaltyPointsPerCurrency,
        loyaltyPointValue: currentAdaptiveState.loyaltyPointValue,
        loyaltyAccounts: [],
        demoItems: [],
        scheduledDrugLogs: [],
        updatedAt: createdAt,
      }
    : undefined;

  // Platform control preservation: NEVER overwrite global platform branding (name/logo)
  // when resetting or creating a client — tenant identity lives inside the tenant record only.
  let resetPlatformControl: PlatformControlState | undefined;
  if (currentPlatformControl) {
    resetPlatformControl = deepClone(currentPlatformControl);
    if (!preserveOptions.enabledModules) {
      resetPlatformControl.disabledModules = [];
    }
    if (!preserveOptions.packageSettings) {
      resetPlatformControl.license.maxUsers = 5;
      resetPlatformControl.license.maxBranches = 1;
    }
    if (!preserveOptions.subscriptionData) {
      resetPlatformControl.license.renewalsHistory = [];
    }
    resetPlatformControl.updatedAt = createdAt;
  }

  const totalWiped =
    itemCounts.products +
    itemCounts.invoices +
    itemCounts.customers +
    itemCounts.suppliers +
    itemCounts.treasuryTransactions +
    itemCounts.cheques +
    itemCounts.partners +
    itemCounts.stocktakes +
    itemCounts.stockTransfers +
    itemCounts.employees +
    itemCounts.purchaseInvoices;

  const auditEntry: OwnerAuditEntry = {
    id: `oa-reset-${nowMs}`,
    timestamp: createdAt,
    actor,
    action: 'tenant_reset_for_new_client',
    target: `${clientName} (${tenantId})`,
    details: `تصفير بيانات العميل (${totalWiped} سجل) وحفظ نسخة احتياطية تلقائية صالحة حتى ${expiresAt.slice(0, 10)}.`,
  };

  return {
    backup,
    resetStoreState,
    resetAdaptiveState,
    resetPlatformControl,
    auditEntry,
  };
}

export function getLatestActiveBackupForTenant(
  backups: TenantResetBackupRecord[],
  tenantId: string,
  nowMs = Date.now()
): TenantResetBackupRecord | null {
  const candidates = backups
    .filter((b) => {
      if (b.tenantId !== tenantId) return false;
      const expMs = new Date(b.expiresAt).getTime();
      return Number.isFinite(expMs) && expMs > nowMs;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return candidates[0] || null;
}

export function restoreTenantFromBackupPure(
  backup: TenantResetBackupRecord,
  nowMs = Date.now()
): {
  ok: boolean;
  errorMessage?: string;
  storeState?: StoreState;
  adaptiveState?: TenantAdaptiveState;
  platformControl?: PlatformControlState;
} {
  const expMs = new Date(backup.expiresAt).getTime();
  if (Number.isNaN(expMs) || expMs <= nowMs) {
    return {
      ok: false,
      errorMessage: 'انتهت صلاحية هذه النسخة الاحتياطية (تجاوزت 30 يوماً).',
    };
  }
  return {
    ok: true,
    storeState: deepClone(backup.storeSnapshot),
    adaptiveState: backup.adaptiveSnapshot ? deepClone(backup.adaptiveSnapshot) : undefined,
    platformControl: backup.platformSnapshot ? deepClone(backup.platformSnapshot) : undefined,
  };
}

// ==================== Provisioned Client Accounts & Strict Allowlist ====================

export function generateStrongTempPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$!%*?';
  const all = upper + lower + digits + symbols;
  const safeLen = Math.max(10, Math.min(24, Math.round(length)));
  const bytes = new Uint8Array(safeLen);
  globalThis.crypto.getRandomValues(bytes);

  const chars: string[] = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];
  for (let i = 4; i < safeLen; i++) {
    chars.push(all[bytes[i] % all.length]);
  }
  // Fisher-Yates shuffle with random bytes
  for (let i = chars.length - 1; i > 0; i--) {
    const j = bytes[i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export async function createProvisionedAccountRecord(params: {
  tenantId: string;
  email: string;
  username: string;
  fullName: string;
  role: UserRole;
  plainTempPassword?: string;
  existingTenantAccountsCount: number;
  maxUsers: number;
  createdBy: string;
  nowMs?: number;
}): Promise<{
  ok: boolean;
  errorMessage?: string;
  account?: ProvisionedClientAccount;
  oneTimePlainPassword?: string;
}> {
  const email = params.email.trim().toLowerCase();
  const username = params.username.trim().toLowerCase();
  const fullName = params.fullName.trim() || username || email.split('@')[0];
  const nowMs = params.nowMs ?? Date.now();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, errorMessage: 'صيغة البريد الإلكتروني غير صحيحة.' };
  }
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
    return {
      ok: false,
      errorMessage: 'اسم المستخدم المختصر يجب أن يكون بين 3 و32 حرفاً إنجليزياً أو أرقاماً بدون مسافات.',
    };
  }
  if (params.maxUsers > 0 && params.existingTenantAccountsCount >= params.maxUsers) {
    return {
      ok: false,
      errorMessage: `تم بلوغ الحد الأقصى لمستخدمي باقة هذا العميل (${params.maxUsers} مستخدم).`,
    };
  }

  const plainTempPassword =
    params.plainTempPassword && params.plainTempPassword.trim().length >= 8
      ? params.plainTempPassword.trim()
      : generateStrongTempPassword(12);

  const hashed = await hashPbkdf2Password(plainTempPassword);
  const id = `acc-${params.tenantId.replace(/[^a-zA-Z0-9_-]/g, '_')}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;

  const account: ProvisionedClientAccount = {
    id,
    tenantId: params.tenantId,
    email,
    username,
    fullName: fullName.slice(0, 120),
    role: params.role,
    tempPasswordSalt: hashed.saltHex,
    tempPasswordHash: hashed.hashHex,
    tempPasswordIterations: hashed.iterations,
    mustChangePassword: true,
    active: true,
    sessionVersion: 1,
    createdAt: new Date(nowMs).toISOString(),
    createdBy: params.createdBy,
  };

  return { ok: true, account, oneTimePlainPassword: plainTempPassword };
}

export async function verifyTempPasswordAndStatus(
  account: ProvisionedClientAccount,
  passwordInput: string
): Promise<{ ok: boolean; errorMessage?: string; requiresPasswordChange?: boolean }> {
  if (!account.active) {
    return {
      ok: false,
      errorMessage: `تم تعطيل هذا الحساب. تواصل مع الدعم الفني على ${SUPPORT_PHONE_DISPLAY}.`,
    };
  }
  const matches = await verifyPbkdf2Password(
    passwordInput,
    account.tempPasswordSalt,
    account.tempPasswordHash,
    account.tempPasswordIterations
  );
  if (!matches) {
    return { ok: false, errorMessage: 'كلمة المرور غير صحيحة.' };
  }
  return {
    ok: true,
    requiresPasswordChange: account.mustChangePassword,
  };
}

export async function applyForcedPasswordChange(
  account: ProvisionedClientAccount,
  newPassword: string,
  confirmPassword: string,
  nowMs = Date.now()
): Promise<{ ok: boolean; errorMessage?: string; updatedAccount?: ProvisionedClientAccount }> {
  if (newPassword.length < 8) {
    return { ok: false, errorMessage: 'كلمة المرور الجديدة يجب أن لا تقل عن 8 أحرف.' };
  }
  if (newPassword !== confirmPassword) {
    return { ok: false, errorMessage: 'كلمتا المرور غير متطابقتين.' };
  }
  const isSameAsTemp = await verifyPbkdf2Password(
    newPassword,
    account.tempPasswordSalt,
    account.tempPasswordHash,
    account.tempPasswordIterations
  );
  if (isSameAsTemp) {
    return {
      ok: false,
      errorMessage: 'يجب اختيار كلمة مرور جديدة مختلفة عن كلمة المرور المؤقتة.',
    };
  }
  const hashed = await hashPbkdf2Password(newPassword);
  return {
    ok: true,
    updatedAccount: {
      ...account,
      tempPasswordSalt: hashed.saltHex,
      tempPasswordHash: hashed.hashHex,
      tempPasswordIterations: hashed.iterations,
      mustChangePassword: false,
      sessionVersion: (account.sessionVersion || 1) + 1,
      updatedAt: new Date(nowMs).toISOString(),
    },
  };
}

export function buildWhatsAppCredentialsMessage(params: {
  storeName: string;
  appUrl: string;
  email: string;
  username: string;
  tempPassword: string;
}): string {
  return [
    `مرحباً بك في نظام *${params.storeName}* 🎉`,
    ``,
    `تم إنشاء حساب الدخول الخاص بك بنجاح:`,
    `🔗 رابط التطبيق: ${params.appUrl}`,
    `📧 البريد الإلكتروني: ${params.email}`,
    `👤 اسم المستخدم: ${params.username}`,
    `🔑 كلمة المرور المؤقتة: ${params.tempPassword}`,
    ``,
    `⚠️ ملاحظة أمان: سيطلب منك التطبيق تغيير كلمة المرور المؤقتة فور أول تسجيل دخول.`,
    `للدعم الفني: ${SUPPORT_PHONE_DISPLAY}`,
  ].join('\n');
}

export interface AllowlistCheckResult {
  allowed: boolean;
  reason?: 'not_provisioned' | 'disabled';
  message?: string;
  matchedAccount?: ProvisionedClientAccount;
}

export function evaluateStrictAllowlistAccess(params: {
  email: string;
  isBootstrapAdmin: boolean;
  isOwnerSuperAdmin: boolean;
  provisionedAccounts: ProvisionedClientAccount[];
  invitedEmails?: string[];
  existingActiveStaffEmails?: string[];
}): AllowlistCheckResult {
  const email = params.email.trim().toLowerCase();
  if (params.isBootstrapAdmin || params.isOwnerSuperAdmin) {
    return { allowed: true };
  }
  const acc = params.provisionedAccounts.find((a) => a.email.toLowerCase() === email);
  if (acc) {
    if (!acc.active) {
      return {
        allowed: false,
        reason: 'disabled',
        message: `حسابك معطّل حالياً، تواصل مع الدعم (${SUPPORT_PHONE_DISPLAY})`,
        matchedAccount: acc,
      };
    }
    return { allowed: true, matchedAccount: acc };
  }
  if (
    (params.invitedEmails || []).some((e) => e.trim().toLowerCase() === email) ||
    (params.existingActiveStaffEmails || []).some((e) => e.trim().toLowerCase() === email)
  ) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'not_provisioned',
    message: `حسابك غير مفعّل، تواصل مع الدعم (${SUPPORT_PHONE_DISPLAY})`,
  };
}

export function isTenantAccessAllowed(
  requestedTenantId: string,
  userTenantId: string | undefined,
  isOwnerSuperAdmin: boolean
): boolean {
  if (isOwnerSuperAdmin) return true;
  if (!userTenantId) return false;
  return requestedTenantId === userTenantId;
}

// ==================== Email-Bound Single-Use Renewal Codes ====================

export async function issueBoundRenewalCode(params: {
  tenantId: string;
  clientName: string;
  boundEmail: string;
  durationDays: number;
  plan: Exclude<LicensePlan, 'lifetime'>;
  unusedExpiryDays?: number;
  note?: string;
  nowMs?: number;
}): Promise<{
  ok: boolean;
  errorMessage?: string;
  plainCode?: string;
  record?: BoundRenewalCodeRecord;
}> {
  const cleanEmail = params.boundEmail.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, errorMessage: 'يجب ربط الكود ببريد إلكتروني صحيح للعميل.' };
  }
  const nowMs = params.nowMs ?? Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const todayIso = createdAt.slice(0, 10);
  const plainCode = generateActivationCodeString('RNW');
  const hash = await sha256Hex(normalizeActivationCode(plainCode));
  const durationDays = Math.max(1, Math.min(3650, Math.round(params.durationDays)));
  const expiresAt =
    typeof params.unusedExpiryDays === 'number' && params.unusedExpiryDays > 0
      ? addDaysIsoDate(todayIso, Math.round(params.unusedExpiryDays))
      : undefined;

  const record: BoundRenewalCodeRecord = {
    id: hash,
    codePreview: maskActivationCode(plainCode),
    tenantId: params.tenantId,
    clientName: params.clientName,
    boundEmail: cleanEmail,
    durationDays,
    plan: params.plan,
    createdAt,
    expiresAt,
    status: 'generated',
    note: params.note?.trim().slice(0, 200),
  };

  return { ok: true, plainCode, record };
}

export function resolveBoundCodeEffectiveStatus(
  record: BoundRenewalCodeRecord,
  todayIso: string
): BoundRenewalCodeRecord['status'] {
  if (record.status === 'used' || record.status === 'cancelled') return record.status;
  if (record.expiresAt && todayIso > record.expiresAt) return 'expired';
  return 'generated';
}

export interface BoundCodeRedeemResult {
  ok: boolean;
  errorMessage?: string;
  lockedRemainingMinutes?: number;
  updatedCode?: BoundRenewalCodeRecord;
  updatedControl?: PlatformControlState;
  nextLockoutState: CodeRedemptionLockoutState;
  auditEntry?: OwnerAuditEntry;
  addedDays?: number;
}

export async function redeemBoundRenewalCodePure(params: {
  rawCode: string;
  currentEmail: string;
  currentTenantId: string;
  actorName: string;
  deviceSummary: string;
  codes: BoundRenewalCodeRecord[];
  currentControl: PlatformControlState;
  lockoutState?: CodeRedemptionLockoutState;
  nowMs: number;
}): Promise<BoundCodeRedeemResult> {
  const {
    rawCode,
    currentEmail,
    currentTenantId,
    actorName,
    deviceSummary,
    codes,
    currentControl,
    nowMs,
  } = params;
  const nowIso = new Date(nowMs).toISOString();
  const todayIso = nowIso.slice(0, 10);
  const cleanEmail = currentEmail.trim().toLowerCase();
  const lockout: CodeRedemptionLockoutState = params.lockoutState
    ? { ...params.lockoutState }
    : { failedAttempts: 0 };

  // 1. Check lockout window
  if (lockout.lockedUntil) {
    const untilMs = new Date(lockout.lockedUntil).getTime();
    if (!Number.isNaN(untilMs) && untilMs > nowMs) {
      const remMin = Math.ceil((untilMs - nowMs) / 60000);
      return {
        ok: false,
        lockedRemainingMinutes: remMin,
        errorMessage: `تم إيقاف إدخال الأكواد مؤقتاً لمدة ${remMin} دقيقة بسبب تكرار المحاولات الفاشلة.`,
        nextLockoutState: lockout,
        auditEntry: {
          id: `oa-code-lock-${nowMs}`,
          timestamp: nowIso,
          actor: actorName,
          action: 'bound_code_blocked_lockout',
          target: `كود تجديد (${cleanEmail})`,
          details: `محاولة إدخال كود أثناء القفل المؤقت من ${deviceSummary}`,
        },
      };
    }
    lockout.failedAttempts = 0;
    lockout.lockedUntil = undefined;
  }

  const recordFailure = (reason: string, publicMessage: string): BoundCodeRedeemResult => {
    const nextAttempts = (lockout.failedAttempts || 0) + 1;
    const hitLimit = nextAttempts >= CODE_MAX_FAILED_ATTEMPTS;
    const lockedUntil = hitLimit
      ? new Date(nowMs + CODE_LOCKOUT_MINUTES * 60000).toISOString()
      : undefined;
    const nextLockoutState: CodeRedemptionLockoutState = {
      failedAttempts: nextAttempts,
      lockedUntil,
      lastAttemptAt: nowIso,
    };
    return {
      ok: false,
      lockedRemainingMinutes: hitLimit ? CODE_LOCKOUT_MINUTES : undefined,
      errorMessage: hitLimit
        ? `${publicMessage} — تم قفل إدخال الأكواد مؤقتاً لمدة ${CODE_LOCKOUT_MINUTES} دقيقة بعد ${CODE_MAX_FAILED_ATTEMPTS} محاولات فاشلة.`
        : publicMessage,
      nextLockoutState,
      auditEntry: {
        id: `oa-code-fail-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: nowIso,
        actor: `${actorName} (${cleanEmail || 'غير معروف'})`,
        action: hitLimit ? 'bound_code_lockout' : 'bound_code_rejected',
        target: `تجديد عميل (${currentTenantId})`,
        details: `${reason} — البريد المحاول: ${cleanEmail || '-'} — الجهاز: ${deviceSummary} (محاولة ${nextAttempts}/${CODE_MAX_FAILED_ATTEMPTS})`,
      },
    };
  };

  const normalized = normalizeActivationCode(rawCode);
  if (normalized.length < 8) {
    return recordFailure('كود قصير أو غير مكتمل', 'هذا الكود غير صالح لهذا الحساب');
  }
  const codeHash = await sha256Hex(normalized);
  const record = codes.find((c) => c.id === codeHash);
  if (!record) {
    return recordFailure('كود غير موجود بالسجل', 'هذا الكود غير صالح لهذا الحساب');
  }

  const effectiveStatus = resolveBoundCodeEffectiveStatus(record, todayIso);
  if (effectiveStatus === 'used') {
    return recordFailure(
      `محاولة إعادة استخدام كود مستعمل (${record.codePreview})`,
      'تم استخدام هذا الكود مسبقاً ولا يمكن إعادة استخدامه.'
    );
  }
  if (effectiveStatus === 'cancelled') {
    return recordFailure(
      `محاولة استخدام كود ملغى (${record.codePreview})`,
      'تم إلغاء هذا الكود من صاحب التطبيق.'
    );
  }
  if (effectiveStatus === 'expired') {
    return recordFailure(
      `محاولة استخدام كود منتهي الصلاحية (${record.codePreview})`,
      'انتهت صلاحية هذا الكود غير المستخدم.'
    );
  }

  // Strict email & tenant match
  if (
    !cleanEmail ||
    record.boundEmail.trim().toLowerCase() !== cleanEmail ||
    record.tenantId !== currentTenantId
  ) {
    return recordFailure(
      `عدم تطابق البريد أو العميل (المرتبط: ${record.boundEmail} / ${record.tenantId} ≠ المحاول: ${cleanEmail} / ${currentTenantId})`,
      'هذا الكود غير صالح لهذا الحساب'
    );
  }

  // Success! Extend subscription immediately and unlock even if expired (suspended remains owner-only except code issued? Requirement says expiry locks app without deleting data, valid code unlocks immediately with data intact!)
  const nextLicense = extendLicenseByDays(
    currentControl.license,
    record.durationDays,
    actorName,
    nowMs,
    `تجديد الاشتراك بكود مرتبط بالبريد (${record.codePreview}) — ${PLAN_LABELS_AR[record.plan]}`,
    record.plan,
    'activation_code',
    codeHash
  );
  const updatedControl: PlatformControlState = {
    ...currentControl,
    license: nextLicense,
    updatedAt: nowIso,
  };
  const updatedCode: BoundRenewalCodeRecord = {
    ...record,
    status: 'used',
    usedAt: nowIso,
    usedByEmail: cleanEmail,
  };

  return {
    ok: true,
    updatedCode,
    updatedControl,
    addedDays: record.durationDays,
    nextLockoutState: { failedAttempts: 0, lastAttemptAt: nowIso },
    auditEntry: {
      id: `oa-code-ok-${nowMs}`,
      timestamp: nowIso,
      actor: `${actorName} (${cleanEmail})`,
      action: 'bound_code_redeemed',
      target: `${record.clientName} (${record.tenantId})`,
      details: `تفعيل كود (${record.codePreview}) بنجاح (+${record.durationDays} يوم) حتى ${nextLicense.endDate}`,
    },
  };
}

// ==================== Delivery Checklist ("جاهزية التسليم") ====================

export function evaluateDeliveryChecklist(params: {
  client: SaaSClientRecord;
  screenConfig?: TenantScreenConfig;
  brandingLogoUrl?: string;
  brandingStoreName?: string;
  provisionedAccounts: ProvisionedClientAccount[];
  storeIsEmptyOfDemo: boolean;
  checklistState?: DeliveryChecklistState;
}): {
  items: DeliveryChecklistItem[];
  allReady: boolean;
  missingLabels: string[];
  completedCount: number;
  totalCount: number;
} {
  const tenantId = params.client.id;
  const tenantAccounts = params.provisionedAccounts.filter((a) => a.tenantId === tenantId);
  const activityDone = Boolean(params.client.businessProfileId || params.client.activity);
  const screensDone = Boolean(params.screenConfig && params.screenConfig.updatedAt);
  const identityDone = Boolean(
    (params.brandingStoreName && params.brandingStoreName.trim().length > 0) ||
      (params.brandingLogoUrl && params.brandingLogoUrl.trim().length > 0)
  );
  const accountDone = tenantAccounts.length > 0;
  const subscriptionDone = Boolean(
    params.client.startDate && params.client.endDate && params.client.trialDays > 0
  );
  const emptyDone = params.storeIsEmptyOfDemo;
  const sentDone = Boolean(
    params.checklistState?.credentialsSent ||
      tenantAccounts.some((a) => Boolean(a.credentialsSentAt))
  );

  const approvalDone = (params.client.approvalStatus ?? 'approved') === 'approved';

  const items: DeliveryChecklistItem[] = [
    {
      id: 'owner_approved',
      label: 'اعتماد المالك للتشغيل',
      done: approvalDone,
      detail:
        params.client.approvalStatus === 'blocked'
          ? 'الحساب محظور حالياً — لا يمكن التسليم'
          : approvalDone
            ? `معتمد${params.client.approvedAt ? ` (${params.client.approvedAt.slice(0, 10)})` : ''}`
            : 'بانتظار اعتماد المالك من جدول المشتركين قبل التسليم',
    },
    {
      id: 'activity_selected',
      label: 'النشاط مختار',
      done: activityDone,
      detail: activityDone ? params.client.businessProfileId || params.client.activity : 'لم يتم تحديد ملف النشاط بعد',
    },
    {
      id: 'screens_configured',
      label: 'الشاشات محددة',
      done: screensDone,
      detail: screensDone
        ? `تم ضبط الشاشات (${ALL_MANAGED_TABS.length - (params.screenConfig?.hiddenTabs.length || 0)} مفعّلة)`
        : 'اختر قالباً أو اضبط الشاشات من تبويب الشاشات والصلاحيات',
    },
    {
      id: 'identity_logo',
      label: 'الهوية والشعار',
      done: identityDone,
      detail: identityDone
        ? params.brandingStoreName || 'تم رفع الشعار والهوية'
        : 'يرجى ضبط اسم المتجر أو رفع الشعار',
    },
    {
      id: 'account_created',
      label: 'حساب العميل أُنشئ',
      done: accountDone,
      detail: accountDone
        ? `${tenantAccounts[0].email} (${tenantAccounts.length} حساب)`
        : 'أنشئ حساب الدخول الأول من تبويب حساب الدخول',
    },
    {
      id: 'subscription_set',
      label: 'الاشتراك والمدة مضبوطان',
      done: subscriptionDone,
      detail: subscriptionDone
        ? `${params.client.startDate} ← ${params.client.endDate} (${params.client.trialDays} يوم)`
        : 'اضبط تاريخ البداية والانتهاء',
    },
    {
      id: 'empty_of_demo',
      label: 'التطبيق فارغ من البيانات التجريبية',
      done: emptyDone,
      detail: emptyDone
        ? 'قاعدة البيانات نظيفة وجاهزة لرصيد العميل الافتتاحي'
        : 'اضغط "بدء من جديد" لتصفير البيانات التجريبية قبل التسليم',
    },
    {
      id: 'credentials_sent',
      label: 'تم إرسال بيانات الدخول',
      done: sentDone,
      detail: sentDone
        ? `تم النسخ / الإرسال${params.checklistState?.credentialsSentAt ? ` (${params.checklistState.credentialsSentAt.slice(0, 10)})` : ''}`
        : 'انسخ بيانات الدخول وأرسلها للعميل عبر واتساب',
    },
  ];

  const missingLabels = items.filter((i) => !i.done).map((i) => i.label);
  const completedCount = items.length - missingLabels.length;
  return {
    items,
    allReady: missingLabels.length === 0,
    missingLabels,
    completedCount,
    totalCount: items.length,
  };
}
