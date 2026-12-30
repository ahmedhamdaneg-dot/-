import {
  AnnouncementConfig,
  AuthorizedDeviceRecord,
  BrandingConfig,
  DeviceActivationCodeRecord,
  DeviceProtectionConfig,
  EvaluatedLicenseStatus,
  LicenseAlertLevel,
  LicenseConfig,
  LicensePlan,
  LockedAdminControls,
  PlatformControlState,
  PlatformExportBundle,
  PlatformModuleId,
  PublicBrandingProjection,
  SecurityPolicyConfig,
  ServerClockState,
} from '../types/platform';
import { TenantStatusProjection } from '../types/marketing';
import { NavTab } from '../types/store';
import {
  DEFAULT_BUSINESS_SECTORS,
  DEFAULT_LOGIN_CARD_SUBTITLE,
  DEFAULT_LOGIN_CARD_TITLE,
  DEFAULT_SECTORS_MORE_TEXT,
  DEFAULT_SECTORS_TITLE,
  normalizeBusinessSectors,
  UNIVERSAL_STORE_SUBTITLE,
} from './loginAndSectors';
import {
  detectDeviceSummary,
  generateActivationCodeString,
  maskActivationCode,
  normalizeActivationCode,
  sha256Hex,
} from './ownerSecurity';

export interface PlatformModuleMeta {
  id: PlatformModuleId;
  label: string;
  description: string;
  category: string;
  tabs: NavTab[];
}

export const PLATFORM_MODULE_CATALOG: PlatformModuleMeta[] = [
  {
    id: 'pos',
    label: 'نقطة البيع (POS) والمبيعات السريعة',
    description: 'نقطة البيع، مرتجع البيع، عروض الأسعار، وورديات الكاشير',
    category: 'المبيعات',
    tabs: ['pos', 'salesReturns', 'quotations', 'cashierShifts'],
  },
  {
    id: 'onlineOrders',
    label: 'الكتالوج العام والطلبات أونلاين',
    description: 'واجهة المتجر الإلكترونية واستقبال طلبات العملاء أونلاين',
    category: 'المبيعات',
    tabs: ['onlineOrders'],
  },
  {
    id: 'deliveries',
    label: 'التوصيل والشحن والسائقون',
    description: 'إدارة أوامر التوصيل وتتبع السائقين وتوقيع الاستلام',
    category: 'المبيعات',
    tabs: ['deliveries'],
  },
  {
    id: 'warranties',
    label: 'الضمان والصيانة',
    description: 'شهادات الضمان وطلبات الصيانة والاستبدال من المورد',
    category: 'المبيعات والمخزون',
    tabs: ['warranties'],
  },
  {
    id: 'purchases',
    label: 'المشتريات والموردون',
    description: 'فواتير الشراء، أوامر الشراء، ومرتجع الشراء',
    category: 'المشتريات',
    tabs: ['purchases', 'purchaseOrders', 'purchaseReturns'],
  },
  {
    id: 'inventory',
    label: 'المخزون والجرد وقوائم الأسعار',
    description: 'الأصناف، الجرد الفعلي، التسويات الجردية، وقوائم الأسعار',
    category: 'المخزون',
    tabs: ['inventory', 'stocktake', 'stockAdjustments', 'priceLists'],
  },
  {
    id: 'warehouses',
    label: 'المخازن المتعددة والتحويلات',
    description: 'تعدد المخازن ونقل الكميات بين المخازن والصالات',
    category: 'المخزون',
    tabs: ['warehouses'],
  },
  {
    id: 'branches',
    label: 'الفروع المتعددة',
    description: 'إدارة الفروع وتقاريرها وعزل أرصدة الخزينة والمخازن',
    category: 'التنظيم',
    tabs: ['branches'],
  },
  {
    id: 'projects',
    label: 'مشاريع المقاولين والعملاء',
    description: 'متابعة مواقع المقاولين وميزانيات المشاريع ودفعاتها',
    category: 'المالية',
    tabs: ['projects'],
  },
  {
    id: 'chequesInstallments',
    label: 'الشيكات والأقساط',
    description: 'متابعة الشيكات الواردة والصادرة وجداول الأقساط والتنبيهات',
    category: 'المالية',
    tabs: ['chequesInstallments'],
  },
  {
    id: 'taxes',
    label: 'الضرائب والقيمة المضافة',
    description: 'إقرارات ضريبة القيمة المضافة والتسويات الضريبية والمدفوعات',
    category: 'المالية',
    tabs: ['taxes'],
  },
  {
    id: 'partners',
    label: 'الشركاء وسعر السهم والمسحوبات',
    description: 'تقييم الأسهم، توزيع الأرباح، مسحوبات الشركاء، وتقاريرهم',
    category: 'الشراكة',
    tabs: ['partners', 'partnerWithdrawals', 'partnerReport'],
  },
  {
    id: 'reports',
    label: 'التحليلات والتقارير المحاسبية',
    description: 'دفتر اليومية، ميزان المراجعة، الأرباح والخسائر، وتحليل المبيعات',
    category: 'التقارير',
    tabs: [
      'reports',
      'profitLoss',
      'salesAnalytics',
      'dailyMovements',
      'journalLedger',
      'executiveDashboard',
      'dataIntegrity',
      'auditLog',
    ],
  },
  {
    id: 'budgetPlanning',
    label: 'الميزانية والتخطيط',
    description: 'أهداف الأقسام وسقف المصروفات ومؤشر التجاوز',
    category: 'التقارير المتقدمة',
    tabs: ['budgetPlanning'],
  },
  {
    id: 'profitabilityDeep',
    label: 'تحليل الربحية العميق',
    description: 'ربحية العملاء والموردين والمشاريع ونقطة التعادل',
    category: 'التقارير المتقدمة',
    tabs: ['profitabilityDeep'],
  },
  {
    id: 'cashFlowForecast',
    label: 'توقعات التدفق النقدي',
    description: 'التنبؤ بالسيولة النقدية للأسابيع القادمة والحد الأدنى للخزينة',
    category: 'التقارير المتقدمة',
    tabs: ['cashFlowForecast'],
  },
  {
    id: 'invoiceDesigner',
    label: 'مصمم الفواتير والقوالب',
    description: 'تخصيص قوالب A4 و A5 والحرارية للطباعة',
    category: 'الإعدادات',
    tabs: ['invoiceDesigner'],
  },
  {
    id: 'aiAssistant',
    label: 'المساعد الذكي والتحليلات الذكية',
    description: 'توصيات الذكاء الاصطناعي ومساعد المبيعات والمخزون الذكي',
    category: 'الذكاء والأتمتة',
    tabs: [],
  },
];

const TAB_TO_MODULE_MAP: Partial<Record<NavTab, PlatformModuleId>> = (() => {
  const map: Partial<Record<NavTab, PlatformModuleId>> = {};
  for (const mod of PLATFORM_MODULE_CATALOG) {
    for (const tab of mod.tabs) {
      map[tab] = mod.id;
    }
  }
  return map;
})();

export function isTabEnabledByPlatformModules(
  tab: NavTab,
  disabledModules: PlatformModuleId[] = []
): boolean {
  if (tab === 'ownerPanel' || tab === 'settings' || tab === 'users' || tab === 'userGuide' || tab === 'whatsNew') {
    return true;
  }
  if (!disabledModules || disabledModules.length === 0) return true;
  const modId = TAB_TO_MODULE_MAP[tab];
  if (!modId) return true;
  return !disabledModules.includes(modId);
}

export function isModuleEnabled(
  moduleId: PlatformModuleId,
  disabledModules: PlatformModuleId[] = []
): boolean {
  return !disabledModules.includes(moduleId);
}

export const DEFAULT_BRANDING_CONFIG: BrandingConfig = {
  storeName: 'المخزن الشامل',
  storeSubtitle: UNIVERSAL_STORE_SUBTITLE,
  logoUrl: '',
  showLogoIn: {
    login: true,
    header: true,
    invoice: true,
    reports: true,
    pwaIcon: true,
    favicon: true,
  },
  primaryAccent: 'blue',
  customPrimaryHex: '',
  loginBackgroundUrl: '',
  footerCopyright: 'جميع الحقوق محفوظة © المخزن الشامل',
  supportPhone: '01270502567',
  supportWhatsapp: '201270502567',
  loginCardTitle: DEFAULT_LOGIN_CARD_TITLE,
  loginCardSubtitle: DEFAULT_LOGIN_CARD_SUBTITLE,
  sectorsSectionTitle: DEFAULT_SECTORS_TITLE,
  sectorsSectionVisible: true,
  sectorsMoreText: DEFAULT_SECTORS_MORE_TEXT,
  sectors: DEFAULT_BUSINESS_SECTORS.map((s) => ({ ...s })),
  businessActivity: 'general',
};

export function addDaysIsoDate(baseDateIso: string, days: number): string {
  const [y, m, d] = baseDateIso.split('-').map((n) => Number(n));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function addMonthsIsoDate(baseDateIso: string, months: number): string {
  const [y, m, d] = baseDateIso.split('-').map((n) => Number(n));
  const dt = new Date(Date.UTC(y, (m || 1) - 1 + months, d || 1));
  return dt.toISOString().slice(0, 10);
}

export function diffDaysIso(fromDateIso: string, toDateIso: string): number {
  const [y1, m1, d1] = fromDateIso.split('-').map((n) => Number(n));
  const [y2, m2, d2] = toDateIso.split('-').map((n) => Number(n));
  const ms1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const ms2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((ms2 - ms1) / 86400000);
}

export const DEFAULT_LICENSE_WARNING_MESSAGE =
  'اشتراكك ينتهي بعد {days} يوماً، تواصل معنا للتجديد';
export const DEFAULT_ALERT_DAYS = [30, 15, 7];
export const DEFAULT_URGENT_DAYS = 3;

export const DEFAULT_DEVICE_PROTECTION_CONFIG: DeviceProtectionConfig = {
  restrictToAuthorizedDevices: false,
  bindCopyToDevice: false,
  boundDeviceId: '',
  maxDevices: 5,
  authorizedDevices: [],
  deviceActivationCodes: [],
};

export function buildDefaultLicenseConfig(nowMs = Date.now()): LicenseConfig {
  const startDate = new Date(nowMs).toISOString().slice(0, 10);
  const endDate = addDaysIsoDate(startDate, 30);
  return {
    customerName: 'منصة المخزن الشامل',
    licenseKey: 'LIC-ALM-2026-0001',
    plan: 'trial',
    startDate,
    endDate,
    graceDays: 7,
    maxUsers: 15,
    maxBranches: 5,
    suspended: false,
    suspendReason: '',
    expiredActionMode: 'full_lock',
    alertDays: [...DEFAULT_ALERT_DAYS],
    urgentDays: DEFAULT_URGENT_DAYS,
    customWarningMessage: DEFAULT_LICENSE_WARNING_MESSAGE,
    renewalsHistory: [
      {
        id: 'ren-init',
        date: new Date(nowMs).toISOString(),
        actor: 'النظام',
        action: 'init',
        plan: 'trial',
        previousEndDate: startDate,
        newEndDate: endDate,
        durationDays: 30,
        note: 'تفعيل الترخيص التجريبي المبدئي (30 يوماً)',
      },
    ],
  };
}

export const DEFAULT_LOCKED_ADMIN_CONTROLS: LockedAdminControls = {
  lockBranding: true,
  lockSubscription: true,
  lockRolePermissions: false,
  lockUsersManagement: false,
  lockEnvironmentSwitch: false,
  lockBackupReset: false,
};

export const DEFAULT_SECURITY_POLICY: SecurityPolicyConfig = {
  idleTimeoutMinutes: 15,
  maxFailedAttempts: 5,
  lockoutMinutes: 15,
  minPasswordLength: 8,
  requireStrongPassword: true,
  forceLogoutEpoch: 1,
};

export function buildDefaultPlatformControlState(
  storeId = 'main_store',
  nowMs = Date.now()
): PlatformControlState {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  return {
    storeId,
    branding: { ...DEFAULT_BRANDING_CONFIG, showLogoIn: { ...DEFAULT_BRANDING_CONFIG.showLogoIn } },
    license: buildDefaultLicenseConfig(nowMs),
    disabledModules: [],
    lockedAdminControls: { ...DEFAULT_LOCKED_ADMIN_CONTROLS },
    userOverrides: {},
    maintenance: {
      enabled: false,
      message: 'النظام في وضع الصيانة المجدولة حالياً — سنعود للعمل خلال دقائق.',
    },
    announcement: {
      enabled: false,
      message: '',
      startDate: today,
      endDate: addDaysIsoDate(today, 7),
      tone: 'info',
    },
    securityPolicy: { ...DEFAULT_SECURITY_POLICY },
    deviceProtection: {
      ...DEFAULT_DEVICE_PROTECTION_CONFIG,
      authorizedDevices: [],
      deviceActivationCodes: [],
    },
    serverTimeAnchorMs: nowMs,
    updatedAt: new Date(nowMs).toISOString(),
  };
}

export function buildPublicBrandingProjection(
  control: PlatformControlState
): PublicBrandingProjection {
  return {
    storeId: control.storeId,
    storeName: control.branding.storeName,
    storeSubtitle: control.branding.storeSubtitle,
    logoUrl: control.branding.logoUrl,
    showLogoLogin: control.branding.showLogoIn.login,
    primaryAccent: control.branding.primaryAccent,
    customPrimaryHex: control.branding.customPrimaryHex || '',
    loginBackgroundUrl: control.branding.loginBackgroundUrl || '',
    footerCopyright: control.branding.footerCopyright,
    supportPhone: control.branding.supportPhone,
    supportWhatsapp: control.branding.supportWhatsapp,
    maintenanceEnabled: control.maintenance.enabled,
    maintenanceMessage: control.maintenance.message,
    licenseEndDate: control.license.endDate,
    licensePlan: control.license.plan,
    licenseGraceDays: control.license.graceDays,
    licenseSuspended: control.license.suspended,
    licenseSuspendReason: control.license.suspendReason || '',
    licenseAlertDays: Array.isArray(control.license.alertDays)
      ? control.license.alertDays
      : [...DEFAULT_ALERT_DAYS],
    licenseUrgentDays:
      typeof control.license.urgentDays === 'number'
        ? control.license.urgentDays
        : DEFAULT_URGENT_DAYS,
    licenseWarningTemplate:
      control.license.customWarningMessage || DEFAULT_LICENSE_WARNING_MESSAGE,
    loginCardTitle: control.branding.loginCardTitle || DEFAULT_LOGIN_CARD_TITLE,
    loginCardSubtitle: control.branding.loginCardSubtitle || DEFAULT_LOGIN_CARD_SUBTITLE,
    sectorsSectionTitle: control.branding.sectorsSectionTitle || DEFAULT_SECTORS_TITLE,
    sectorsSectionVisible: control.branding.sectorsSectionVisible !== false,
    sectorsMoreText: control.branding.sectorsMoreText ?? DEFAULT_SECTORS_MORE_TEXT,
    sectors: normalizeBusinessSectors(control.branding.sectors),
    businessActivity: control.branding.businessActivity || 'general',
    maxLoginFailedAttempts: Math.max(
      1,
      Math.min(20, Math.round(Number(control.securityPolicy?.maxFailedAttempts) || 5))
    ),
    loginLockoutMinutes: Math.max(
      0,
      Math.min(120, Math.round(Number(control.securityPolicy?.lockoutMinutes ?? 15)))
    ),
    updatedAt: control.updatedAt,
  };
}

export function formatSubscriptionWarningMessage(
  template: string | undefined,
  daysRemaining: number,
  endDate: string
): string {
  const base = (template || '').trim() || DEFAULT_LICENSE_WARNING_MESSAGE;
  return base
    .replace(/\{days\}/g, String(daysRemaining))
    .replace(/\{endDate\}/g, endDate);
}

export function evaluateLicenseStatus(
  license: LicenseConfig,
  trustedNowMs: number
): EvaluatedLicenseStatus {
  const trustedDateIso = new Date(trustedNowMs).toISOString().slice(0, 10);
  const postExpiryMode =
    license.expiredActionMode === 'read_only' ? 'read_only' : 'full_lock';

  if (license.suspended) {
    const msg =
      license.suspendReason || 'تم إيقاف الترخيص مؤقتاً — يرجى التواصل مع الدعم الفني.';
    return {
      status: 'suspended',
      daysRemaining: 0,
      graceDaysRemaining: 0,
      alertLevel: 'suspended',
      alertMessage: msg,
      formattedBannerMessage: msg,
      shouldShowWarningBanner: true,
      requiresUrgentDailyModal: false,
      postExpiryMode,
      isFullLockExpired: false,
      isReadOnly: true,
      isBlockedBySuspension: true,
      trustedDateIso,
      trustedNowMs,
    };
  }

  if (license.plan === 'lifetime') {
    return {
      status: 'active',
      daysRemaining: null,
      graceDaysRemaining: null,
      alertLevel: 'none',
      alertMessage: null,
      formattedBannerMessage: null,
      shouldShowWarningBanner: false,
      requiresUrgentDailyModal: false,
      postExpiryMode,
      isFullLockExpired: false,
      isReadOnly: false,
      isBlockedBySuspension: false,
      trustedDateIso,
      trustedNowMs,
    };
  }

  const daysRemaining = diffDaysIso(trustedDateIso, license.endDate);
  const graceDays = Math.max(0, Math.round(license.graceDays || 0));
  const alertThresholds =
    Array.isArray(license.alertDays) && license.alertDays.length > 0
      ? license.alertDays.filter((n) => Number.isFinite(n) && n > 0)
      : [...DEFAULT_ALERT_DAYS];
  const urgentThreshold = Math.max(
    1,
    Math.round(
      typeof license.urgentDays === 'number'
        ? license.urgentDays
        : DEFAULT_URGENT_DAYS
    )
  );
  const maxAlertThreshold = Math.max(...alertThresholds, urgentThreshold);

  if (daysRemaining > 0) {
    let alertLevel: LicenseAlertLevel = 'none';
    let alertMessage: string | null = null;

    if (daysRemaining <= urgentThreshold) {
      alertLevel = 'daily';
      alertMessage = `تنبيه يومي عاجل: ينتهي الاشتراك خلال ${daysRemaining} ${daysRemaining === 1 ? 'يوم واحد' : 'أيام'} (${license.endDate}). يرجى التجديد لتجنب إيقاف التطبيق.`;
    } else if (daysRemaining <= 7) {
      alertLevel = 'day7';
      alertMessage = `تنبيه الاشتراك: متبقي ${daysRemaining} أيام على انتهاء الباقة (${license.endDate}).`;
    } else if (daysRemaining <= 15) {
      alertLevel = 'day15';
      alertMessage = `تذكير: يتبقى ${daysRemaining} يوماً على موعد تجديد الاشتراك (${license.endDate}).`;
    } else if (daysRemaining <= maxAlertThreshold) {
      alertLevel = 'day30';
      alertMessage = `إشعار تجديد: ينتهي الاشتراك بعد ${daysRemaining} يوماً (${license.endDate}).`;
    }

    const shouldShowWarningBanner = daysRemaining <= maxAlertThreshold;
    const formattedBannerMessage = shouldShowWarningBanner
      ? formatSubscriptionWarningMessage(
          license.customWarningMessage,
          daysRemaining,
          license.endDate
        )
      : null;

    return {
      status: 'active',
      daysRemaining,
      graceDaysRemaining: graceDays,
      alertLevel,
      alertMessage,
      formattedBannerMessage,
      shouldShowWarningBanner,
      requiresUrgentDailyModal: daysRemaining <= urgentThreshold,
      postExpiryMode,
      isFullLockExpired: false,
      isReadOnly: false,
      isBlockedBySuspension: false,
      trustedDateIso,
      trustedNowMs,
    };
  }

  // daysRemaining <= 0: check grace period
  const daysPastExpiry = Math.abs(daysRemaining);
  if (daysPastExpiry <= graceDays && graceDays > 0) {
    const graceLeft = Math.max(0, graceDays - daysPastExpiry);
    const msg = `انتهى الاشتراك — أنت الآن في فترة السماح (متبقي ${graceLeft} ${graceLeft === 1 ? 'يوم' : 'أيام'}) قبل ${postExpiryMode === 'full_lock' ? 'إغلاق التطبيق مؤقتاً حتى التجديد' : 'التحول التلقائي لوضع القراءة فقط'}.`;
    return {
      status: 'grace',
      daysRemaining: 0,
      graceDaysRemaining: graceLeft,
      alertLevel: 'grace',
      alertMessage: msg,
      formattedBannerMessage: msg,
      shouldShowWarningBanner: true,
      requiresUrgentDailyModal: true,
      postExpiryMode,
      isFullLockExpired: false,
      isReadOnly: false,
      isBlockedBySuspension: false,
      trustedDateIso,
      trustedNowMs,
    };
  }

  const expiredMsg =
    postExpiryMode === 'full_lock'
      ? 'انتهى الاشتراك — يرجى تجديد الترخيص أو إدخال كود التفعيل لإعادة تشغيل التطبيق (كافة البيانات محفوظة بأمان).'
      : 'انتهى الاشتراك وفترة السماح — التطبيق الآن في وضع القراءة فقط (يمكن التصفح والطباعة والتصدير، ولا يسمح بالإضافة أو البيع أو التعديل حتى التجديد).';

  return {
    status: 'expired_readonly',
    daysRemaining: 0,
    graceDaysRemaining: 0,
    alertLevel: 'expired',
    alertMessage: expiredMsg,
    formattedBannerMessage: expiredMsg,
    shouldShowWarningBanner: true,
    requiresUrgentDailyModal: false,
    postExpiryMode,
    isFullLockExpired: postExpiryMode === 'full_lock',
    isReadOnly: true,
    isBlockedBySuspension: false,
    trustedDateIso,
    trustedNowMs,
  };
}

export function evaluatePublicBrandingLicenseAlert(
  publicBranding?: PublicBrandingProjection,
  trustedNowMs = Date.now()
): EvaluatedLicenseStatus | null {
  if (!publicBranding?.licenseEndDate) return null;
  const synthetic: LicenseConfig = {
    customerName: publicBranding.storeName,
    licenseKey: '',
    plan: publicBranding.licensePlan || 'trial',
    startDate: publicBranding.licenseEndDate,
    endDate: publicBranding.licenseEndDate,
    graceDays:
      typeof publicBranding.licenseGraceDays === 'number'
        ? publicBranding.licenseGraceDays
        : 7,
    maxUsers: 15,
    maxBranches: 5,
    suspended: Boolean(publicBranding.licenseSuspended),
    suspendReason: publicBranding.licenseSuspendReason || '',
    expiredActionMode: 'full_lock',
    alertDays: publicBranding.licenseAlertDays || [...DEFAULT_ALERT_DAYS],
    urgentDays: publicBranding.licenseUrgentDays ?? DEFAULT_URGENT_DAYS,
    customWarningMessage:
      publicBranding.licenseWarningTemplate || DEFAULT_LICENSE_WARNING_MESSAGE,
    renewalsHistory: [],
  };
  return evaluateLicenseStatus(synthetic, trustedNowMs);
}

export function getTrustedClockSnapshot(
  clock: ServerClockState,
  clientNowMs = Date.now()
): { trustedNowMs: number; tamperDetected: boolean; tamperReason?: string } {
  const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
  const FIVE_MINUTES_MS = 5 * 60 * 1000;

  const estimatedFromServer =
    clock.lastServerTimeMs !== null
      ? clientNowMs + clock.offsetMs
      : clientNowMs;

  let tamperDetected = false;
  let tamperReason: string | undefined;

  if (
    clock.maxObservedServerTimeMs > 0 &&
    clientNowMs + FIVE_MINUTES_MS < clock.maxObservedServerTimeMs
  ) {
    tamperDetected = true;
    tamperReason =
      'تم رصد إرجاع تاريخ/ساعة الجهاز للخلف مقارنة بآخر توقيت موثق من الخادم.';
  } else if (
    clock.lastServerTimeMs !== null &&
    Math.abs(clock.offsetMs) > TWO_HOURS_MS
  ) {
    tamperDetected = true;
    tamperReason =
      'يوجد فرق كبير بين ساعة الجهاز وتوقيت الخادم الموثق — يتم الاعتماد على توقيت الخادم.';
  }

  const trustedNowMs = Math.max(
    estimatedFromServer,
    clock.maxObservedServerTimeMs || 0
  );

  return { trustedNowMs, tamperDetected, tamperReason };
}

export function isAnnouncementActive(
  announcement: AnnouncementConfig,
  trustedDateIso: string
): boolean {
  if (!announcement.enabled || !announcement.message.trim()) return false;
  if (announcement.startDate && trustedDateIso < announcement.startDate) {
    return false;
  }
  if (announcement.endDate && trustedDateIso > announcement.endDate) {
    return false;
  }
  return true;
}

export function extendLicenseByDays(
  license: LicenseConfig,
  days: number,
  actor: string,
  trustedNowMs: number,
  note?: string,
  nextPlan?: LicensePlan,
  action: 'extend' | 'activation_code' = 'extend',
  redeemedCodeHash?: string
): LicenseConfig {
  const todayIso = new Date(trustedNowMs).toISOString().slice(0, 10);
  const baseDate = license.endDate > todayIso ? license.endDate : todayIso;
  const newEndDate = addDaysIsoDate(baseDate, days);
  const record = {
    id: `ren-${trustedNowMs}-${Math.random().toString(36).slice(2, 6)}`,
    date: new Date(trustedNowMs).toISOString(),
    actor,
    action,
    plan: nextPlan || license.plan,
    previousEndDate: license.endDate,
    newEndDate,
    durationDays: days,
    note: note || `تمديد الاشتراك لمدة ${days} يوماً`,
  };
  return {
    ...license,
    plan: nextPlan || license.plan,
    endDate: newEndDate,
    suspended: false,
    suspendReason: '',
    ...(redeemedCodeHash ? { lastRedeemedCodeHash: redeemedCodeHash } : {}),
    renewalsHistory: [record, ...license.renewalsHistory].slice(0, 100),
  };
}

export function extendLicenseByMonths(
  license: LicenseConfig,
  months: number,
  actor: string,
  trustedNowMs: number,
  note?: string
): LicenseConfig {
  const todayIso = new Date(trustedNowMs).toISOString().slice(0, 10);
  const baseDate = license.endDate > todayIso ? license.endDate : todayIso;
  const newEndDate = addMonthsIsoDate(baseDate, months);
  const nextPlan: LicensePlan =
    months >= 12 ? 'yearly' : license.plan === 'trial' ? 'monthly' : license.plan;
  const record = {
    id: `ren-${trustedNowMs}-${Math.random().toString(36).slice(2, 6)}`,
    date: new Date(trustedNowMs).toISOString(),
    actor,
    action: 'extend' as const,
    plan: nextPlan,
    previousEndDate: license.endDate,
    newEndDate,
    durationDays: diffDaysIso(baseDate, newEndDate),
    note: note || `تمديد سريع لمدة ${months} شهر`,
  };
  return {
    ...license,
    plan: nextPlan,
    endDate: newEndDate,
    suspended: false,
    suspendReason: '',
    renewalsHistory: [record, ...license.renewalsHistory].slice(0, 100),
  };
}

export const PLAN_LABELS_AR: Record<LicensePlan, string> = {
  trial: 'فترة تجربة',
  monthly: 'اشتراك شهري',
  yearly: 'اشتراك سنوي',
  lifetime: 'اشتراك دائم',
};

export const SUBSCRIPTION_LOADING_LABEL_AR = 'جاري التحقق';

const QUARTERLY_NAME_PATTERN = /(3\s*(أشهر|اشهر|شهور)|ثلاثة\s*(أشهر|اشهر|شهور)|ربع\s*سنوي)/i;

/**
 * Resolves the canonical Arabic plan label from the client's actual license plan.
 * Returns "جاري التحقق" if loading or no verified plan exists yet (never a fake default).
 */
export function resolveSubscriptionPlanDisplayLabel(
  plan?: LicensePlan | null,
  planNameHint?: string | null,
  isLoading = false
): string {
  if (isLoading) return SUBSCRIPTION_LOADING_LABEL_AR;
  if (!plan) return SUBSCRIPTION_LOADING_LABEL_AR;
  const cleanHint = String(planNameHint || '').trim();
  if (
    plan !== 'lifetime' &&
    plan !== 'yearly' &&
    plan !== 'trial' &&
    cleanHint &&
    QUARTERLY_NAME_PATTERN.test(cleanHint)
  ) {
    return 'اشتراك 3 أشهر';
  }
  return PLAN_LABELS_AR[plan] || SUBSCRIPTION_LOADING_LABEL_AR;
}

export interface EffectiveClientLicenseResolution {
  license: LicenseConfig;
  hasVerifiedPlan: boolean;
  isLoading: boolean;
  planLabel: string;
  suspendReason: string;
}

/**
 * Single source of truth for resolving a user's effective license configuration.
 * - Owner always keeps platformControl.license.
 * - Client strictly derives plan, startDate, endDate, graceDays, suspended, and suspendReason
 *   from their own `tenantStatus` projection — never displaying platformControl.license as theirs.
 */
export function resolveEffectiveClientLicense(params: {
  isOwnerSuperAdmin: boolean;
  platformLicense: LicenseConfig;
  tenantStatus: TenantStatusProjection | null;
  tenantStatusLoaded: boolean;
  planNameHint?: string | null;
}): EffectiveClientLicenseResolution {
  const {
    isOwnerSuperAdmin,
    platformLicense,
    tenantStatus,
    tenantStatusLoaded,
    planNameHint,
  } = params;

  if (isOwnerSuperAdmin) {
    return {
      license: platformLicense,
      hasVerifiedPlan: true,
      isLoading: false,
      planLabel: resolveSubscriptionPlanDisplayLabel(platformLicense.plan, null, false),
      suspendReason: platformLicense.suspendReason || '',
    };
  }

  const isLoading = !tenantStatusLoaded && !tenantStatus;
  const hasVerifiedPlan = Boolean(tenantStatus?.licensePlan);

  if (!tenantStatus) {
    return {
      license: platformLicense,
      hasVerifiedPlan: false,
      isLoading,
      planLabel: SUBSCRIPTION_LOADING_LABEL_AR,
      suspendReason: '',
    };
  }

  const suspendReason = tenantStatus.blockedReason || '';
  const mergedLicense: LicenseConfig = {
    ...platformLicense,
    plan: tenantStatus.licensePlan || platformLicense.plan,
    startDate: tenantStatus.startDate || platformLicense.startDate,
    endDate: tenantStatus.endDate || platformLicense.endDate,
    graceDays:
      typeof tenantStatus.graceDays === 'number'
        ? tenantStatus.graceDays
        : platformLicense.graceDays,
    suspended: Boolean(tenantStatus.suspended),
    suspendReason,
  };

  return {
    license: mergedLicense,
    hasVerifiedPlan,
    isLoading: false,
    planLabel: resolveSubscriptionPlanDisplayLabel(
      tenantStatus.licensePlan || null,
      planNameHint,
      false
    ),
    suspendReason,
  };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function mixHex(
  rgb: { r: number; g: number; b: number },
  target: { r: number; g: number; b: number },
  ratio: number
): string {
  const ch = (a: number, b: number) =>
    Math.round(a * (1 - ratio) + b * ratio)
      .toString(16)
      .padStart(2, '0');
  return `#${ch(rgb.r, target.r)}${ch(rgb.g, target.g)}${ch(rgb.b, target.b)}`;
}

let dynamicManifestObjectUrl: string | null = null;

export function applyDynamicBrandingToDocument(branding: BrandingConfig): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  // 1. Custom HEX palette vs preset accent
  const customRgb = branding.customPrimaryHex
    ? hexToRgb(branding.customPrimaryHex)
    : null;
  if (customRgb) {
    root.setAttribute('data-accent', 'custom');
    const white = { r: 255, g: 255, b: 255 };
    const dark = { r: 15, g: 23, b: 42 };
    root.style.setProperty('--accent-50', mixHex(customRgb, white, 0.92));
    root.style.setProperty('--accent-100', mixHex(customRgb, white, 0.82));
    root.style.setProperty('--accent-200', mixHex(customRgb, white, 0.65));
    root.style.setProperty('--accent-500', mixHex(customRgb, white, 0.14));
    root.style.setProperty('--accent-600', branding.customPrimaryHex!);
    root.style.setProperty('--accent-700', mixHex(customRgb, dark, 0.18));
  } else {
    root.style.removeProperty('--accent-50');
    root.style.removeProperty('--accent-100');
    root.style.removeProperty('--accent-200');
    root.style.removeProperty('--accent-500');
    root.style.removeProperty('--accent-600');
    root.style.removeProperty('--accent-700');
    root.setAttribute('data-accent', branding.primaryAccent || 'blue');
  }

  // 2. Document title & apple mobile title
  const appTitle = branding.storeName?.trim() || 'المخزن الشامل';
  const appSub = branding.storeSubtitle?.trim();
  document.title = appSub ? `${appTitle} - ${appSub}` : appTitle;

  const appleTitleMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="apple-mobile-web-app-title"]'
  );
  if (appleTitleMeta) {
    appleTitleMeta.content = appTitle.slice(0, 20);
  }

  // 3. Favicon update
  const faviconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (faviconLink) {
    if (branding.showLogoIn.favicon && branding.logoUrl) {
      faviconLink.type = branding.logoUrl.startsWith('data:image/svg')
        ? 'image/svg+xml'
        : 'image/png';
      faviconLink.href = branding.logoUrl;
    } else {
      faviconLink.type = 'image/svg+xml';
      faviconLink.href = '/icon.svg';
    }
  }

  // 4. Apple touch icon & dynamic PWA manifest icon
  const appleTouchLink = document.querySelector<HTMLLinkElement>(
    'link[rel="apple-touch-icon"]'
  );
  if (appleTouchLink) {
    appleTouchLink.href =
      branding.showLogoIn.pwaIcon && branding.logoUrl
        ? branding.logoUrl
        : '/apple-touch-icon.png';
  }

  const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifestLink && typeof URL !== 'undefined' && typeof Blob !== 'undefined') {
    if (dynamicManifestObjectUrl) {
      try {
        URL.revokeObjectURL(dynamicManifestObjectUrl);
      } catch {
        // ignore
      }
      dynamicManifestObjectUrl = null;
    }
    if (branding.showLogoIn.pwaIcon && branding.logoUrl) {
      const iconMime = branding.logoUrl.startsWith('data:image/svg+xml')
        ? 'image/svg+xml'
        : branding.logoUrl.startsWith('data:image/jpeg')
          ? 'image/jpeg'
          : branding.logoUrl.startsWith('data:image/webp')
            ? 'image/webp'
            : 'image/png';
      const manifestPayload = {
        id: '/',
        name: appTitle,
        short_name: appTitle.slice(0, 16),
        description: appSub || 'نظام إدارة المخزون ونقطة البيع',
        theme_color: branding.customPrimaryHex || '#1D4ED8',
        background_color: '#F4F8FF',
        display: 'standalone',
        dir: 'rtl',
        lang: 'ar',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: branding.logoUrl,
            sizes: '192x192',
            type: iconMime,
            purpose: 'any',
          },
          {
            src: branding.logoUrl,
            sizes: '512x512',
            type: iconMime,
            purpose: 'any',
          },
        ],
      };
      const blob = new Blob([JSON.stringify(manifestPayload)], {
        type: 'application/manifest+json',
      });
      dynamicManifestObjectUrl = URL.createObjectURL(blob);
      manifestLink.href = dynamicManifestObjectUrl;
    }
  }
}

export function buildPlatformExportBundle(
  control: PlatformControlState
): PlatformExportBundle {
  return {
    bundleType: 'almakhzan_platform_config_v1',
    exportedAt: new Date().toISOString(),
    branding: { ...control.branding, showLogoIn: { ...control.branding.showLogoIn } },
    disabledModules: [...control.disabledModules],
    lockedAdminControls: { ...control.lockedAdminControls },
    securityPolicy: { ...control.securityPolicy },
    licenseTemplate: {
      plan: control.license.plan,
      graceDays: control.license.graceDays,
      maxUsers: control.license.maxUsers,
      maxBranches: control.license.maxBranches,
    },
  };
}

export function parsePlatformImportBundle(
  rawText: string
): PlatformExportBundle | null {
  try {
    const parsed = JSON.parse(rawText) as Partial<PlatformExportBundle>;
    if (
      !parsed ||
      parsed.bundleType !== 'almakhzan_platform_config_v1' ||
      !parsed.branding ||
      !Array.isArray(parsed.disabledModules)
    ) {
      return null;
    }
    return parsed as PlatformExportBundle;
  } catch {
    return null;
  }
}

// ==================== Device Protection & Anti-Copy Controls ====================

const DEVICE_ID_STORAGE_KEY = 'almakhzan_device_id_v1';

export function getOrCreateCurrentDeviceId(): string {
  if (typeof window === 'undefined') {
    return 'DEV-NODE-TEST-0001';
  }
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim().length >= 8) {
      return existing.trim();
    }
    const bytes = new Uint8Array(6);
    if (window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    const id = `DEV-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    return id;
  } catch {
    return 'DEV-LOCAL-FALLBACK';
  }
}

export interface DeviceAccessEvaluation {
  allowed: boolean;
  reason?:
    | 'copy_bound_mismatch'
    | 'device_not_authorized'
    | 'device_suspended'
    | 'max_devices_reached';
  message?: string;
  matchedDevice?: AuthorizedDeviceRecord;
}

export function evaluateDeviceAccess(params: {
  deviceProtection?: DeviceProtectionConfig;
  currentDeviceId: string;
  isOwnerSuperAdmin: boolean;
}): DeviceAccessEvaluation {
  const { deviceProtection, currentDeviceId, isOwnerSuperAdmin } = params;
  if (isOwnerSuperAdmin || !deviceProtection) {
    return { allowed: true };
  }

  const devices = Array.isArray(deviceProtection.authorizedDevices)
    ? deviceProtection.authorizedDevices
    : [];
  const matched = devices.find((d) => d.id === currentDeviceId);

  if (deviceProtection.bindCopyToDevice && deviceProtection.boundDeviceId) {
    if (currentDeviceId !== deviceProtection.boundDeviceId) {
      return {
        allowed: false,
        reason: 'copy_bound_mismatch',
        message:
          'تم ربط هذه النسخة بجهاز أساسي محدد ولا يُسمح بتشغيلها على جهاز آخر.',
        matchedDevice: matched,
      };
    }
  }

  if (deviceProtection.restrictToAuthorizedDevices) {
    if (!matched) {
      const activeCount = devices.filter((d) => d.status === 'active').length;
      if (deviceProtection.maxDevices > 0 && activeCount >= deviceProtection.maxDevices) {
        return {
          allowed: false,
          reason: 'max_devices_reached',
          message: `تم بلوغ الحد الأقصى للأجهزة المصرح بها (${deviceProtection.maxDevices} أجهزة).`,
        };
      }
      return {
        allowed: false,
        reason: 'device_not_authorized',
        message:
          'هذا الجهاز غير مصرح له بتشغيل التطبيق. أدخل كود تفعيل الجهاز أو تواصل مع الدعم الفني للتصريح.',
      };
    }
    if (matched.status === 'suspended') {
      return {
        allowed: false,
        reason: 'device_suspended',
        message: 'تم إيقاف صلاحية هذا الجهاز مؤقتاً — تواصل مع الدعم الفني.',
        matchedDevice: matched,
      };
    }
  }

  return { allowed: true, matchedDevice: matched };
}

export function registerOrTouchDeviceInConfig(
  config: DeviceProtectionConfig,
  params: {
    deviceId: string;
    label?: string;
    osBrowser?: string;
    addedBy: string;
    nowIso: string;
    bindAsPrimary?: boolean;
  }
): DeviceProtectionConfig {
  const {
    deviceId,
    label,
    osBrowser = detectDeviceSummary(),
    addedBy,
    nowIso,
    bindAsPrimary = false,
  } = params;
  const existing = config.authorizedDevices.find((d) => d.id === deviceId);
  let nextDevices: AuthorizedDeviceRecord[];
  if (existing) {
    nextDevices = config.authorizedDevices.map((d) =>
      d.id === deviceId
        ? {
            ...d,
            label: label || d.label,
            osBrowser: osBrowser || d.osBrowser,
            lastSeenAt: nowIso,
            status: 'active',
            isBoundPrimary: bindAsPrimary ? true : d.isBoundPrimary,
          }
        : bindAsPrimary
          ? { ...d, isBoundPrimary: false }
          : d
    );
  } else {
    const newRec: AuthorizedDeviceRecord = {
      id: deviceId,
      label: label?.trim() || `جهاز (${osBrowser})`,
      osBrowser,
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
      status: 'active',
      isBoundPrimary: bindAsPrimary,
      addedBy,
    };
    const baseList = bindAsPrimary
      ? config.authorizedDevices.map((d) => ({ ...d, isBoundPrimary: false }))
      : config.authorizedDevices;
    nextDevices = [newRec, ...baseList].slice(0, 100);
  }

  return {
    ...config,
    boundDeviceId: bindAsPrimary ? deviceId : config.boundDeviceId,
    authorizedDevices: nextDevices,
  };
}

export async function issueDeviceActivationCodeInConfig(
  config: DeviceProtectionConfig,
  params: { label?: string; nowIso: string }
): Promise<{
  plainCode: string;
  record: DeviceActivationCodeRecord;
  nextConfig: DeviceProtectionConfig;
}> {
  const plainCode = generateActivationCodeString('DEV');
  const hash = await sha256Hex(normalizeActivationCode(plainCode));
  const record: DeviceActivationCodeRecord = {
    id: hash,
    codePreview: maskActivationCode(plainCode),
    label: params.label?.trim() || 'جهاز جديد',
    createdAt: params.nowIso,
    used: false,
  };
  return {
    plainCode,
    record,
    nextConfig: {
      ...config,
      deviceActivationCodes: [record, ...config.deviceActivationCodes].slice(0, 100),
    },
  };
}

export async function redeemDeviceActivationCodeInConfig(
  config: DeviceProtectionConfig,
  params: {
    rawCode: string;
    deviceId: string;
    deviceLabel?: string;
    osBrowser?: string;
    actorName: string;
    nowIso: string;
  }
): Promise<{
  ok: boolean;
  errorMessage?: string;
  nextConfig?: DeviceProtectionConfig;
}> {
  const { rawCode, deviceId, deviceLabel, osBrowser, actorName, nowIso } = params;
  const norm = normalizeActivationCode(rawCode);
  if (norm.length < 8) {
    return { ok: false, errorMessage: 'كود تفعيل الجهاز غير مكتمل أو غير صالح.' };
  }
  const codeHash = await sha256Hex(norm);
  const record = config.deviceActivationCodes.find((c) => c.id === codeHash);
  if (!record) {
    return { ok: false, errorMessage: 'كود تفعيل الجهاز غير صحيح أو غير مسجل.' };
  }
  if (record.used) {
    return { ok: false, errorMessage: 'تم استخدام كود تفعيل الجهاز هذا مسبقاً.' };
  }

  const activeOthers = config.authorizedDevices.filter(
    (d) => d.status === 'active' && d.id !== deviceId
  ).length;
  if (config.maxDevices > 0 && activeOthers >= config.maxDevices) {
    return {
      ok: false,
      errorMessage: `تم الوصول للحد الأقصى للأجهزة (${config.maxDevices}). يرجى رفع الحد أو إيقاف جهاز قديم من لوحة المالك.`,
    };
  }

  const labelToUse =
    deviceLabel?.trim() || record.label || `جهاز مفعل (${osBrowser || detectDeviceSummary()})`;

  const updatedCodes = config.deviceActivationCodes.map((c) =>
    c.id === codeHash
      ? {
          ...c,
          used: true,
          usedAt: nowIso,
          usedByDeviceId: deviceId,
          usedByDeviceLabel: labelToUse,
        }
      : c
  );

  const withDevice = registerOrTouchDeviceInConfig(
    { ...config, deviceActivationCodes: updatedCodes },
    {
      deviceId,
      label: labelToUse,
      osBrowser,
      addedBy: `${actorName} (كود جهاز ${record.codePreview})`,
      nowIso,
    }
  );

  return { ok: true, nextConfig: withDevice };
}

export interface OwnerUrlNavigationCheck {
  blockedAttempt: boolean;
  requestedOwner: boolean;
  cleanedRelativeUrl: string;
}

export function sanitizeOwnerUrlNavigation(
  search: string,
  hash: string,
  isOwnerSuperAdmin: boolean
): OwnerUrlNavigationCheck {
  const params = new URLSearchParams(search || '');
  const screenVal = (params.get('screen') || '').trim().toLowerCase();
  const tabVal = (params.get('tab') || '').trim().toLowerCase();
  const ownerFlag = (params.get('owner') || '').trim().toLowerCase();
  const cleanHash = (hash || '').trim().toLowerCase();

  const ownerTokens = new Set(['owner', 'ownerpanel', 'owner-console', 'ownerconsole']);
  const requestedOwner =
    ownerTokens.has(screenVal) ||
    ownerTokens.has(tabVal) ||
    ownerFlag === '1' ||
    ownerFlag === 'true' ||
    ownerTokens.has(cleanHash.replace(/^#\/?/, ''));

  if (!requestedOwner || isOwnerSuperAdmin) {
    return {
      blockedAttempt: false,
      requestedOwner,
      cleanedRelativeUrl: `${search || ''}${hash || ''}` || '/',
    };
  }

  if (ownerTokens.has(screenVal)) params.delete('screen');
  if (ownerTokens.has(tabVal)) params.delete('tab');
  if (ownerFlag === '1' || ownerFlag === 'true') params.delete('owner');
  const qs = params.toString();
  const nextHash = ownerTokens.has(cleanHash.replace(/^#\/?/, '')) ? '' : hash;
  const cleanedRelativeUrl = `${qs ? `?${qs}` : '/'}${nextHash}`;

  return {
    blockedAttempt: true,
    requestedOwner: true,
    cleanedRelativeUrl,
  };
}

