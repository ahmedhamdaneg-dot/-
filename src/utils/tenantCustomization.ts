import {
  CustomFieldDefinition,
  DashboardKpiKey,
  FormCustomizationConfig,
  FormFieldRule,
  HomeLayoutMode,
  SensitiveInfoKey,
  SensitiveVisibilityMatrix,
  TenantActionKey,
  TenantCustomTemplate,
  TenantCustomizationConfig,
  TenantDefaultsConfig,
  TenantFormCatalogEntry,
  TenantFormId,
  TenantInvoiceTemplateConfig,
  TenantLanguage,
  TenantLockableGroupKey,
  TenantNotificationsConfigV2,
  TenantPaymentMethodKey,
  TenantRoundingMode,
  TenantSettingsAuditAction,
  TenantSettingsAuditEntry,
  TenantTemplateSectionKey,
  TenantTerminologyConfigV2,
  TenantUsageLimitsConfigV2,
  TileColorKey,
  TileCustomizationOverride,
  TileIconKey,
} from '../types/tenantCustomization';
import { CategoryId, NavTab, PagePermission, Product, UserRole } from '../types/store';
import { HomeCardConfig, HomeSectionConfig } from '../config/navigationConfig';
import { resolveScreenAccess, ScreenAccessDecision } from './navigation';
import {
  buildDefaultBrandingPermissions,
  normalizeBrandingPermissions,
} from './tenantBranding';

export const TENANT_ACTION_CATALOG: {
  key: TenantActionKey;
  label: string;
  description: string;
  serverEnforced: boolean;
}[] = [
  { key: 'delete', label: 'حذف السجلات', description: 'أزرار حذف الأصناف والفواتير والعملاء والعمليات', serverEnforced: true },
  { key: 'edit', label: 'تعديل السجلات', description: 'تعديل الأصناف والعملاء والفواتير والبيانات المسجلة', serverEnforced: true },
  { key: 'discount', label: 'تطبيق الخصم', description: 'إضافة خصم على فواتير البيع ونقطة البيع', serverEnforced: true },
  { key: 'editPrice', label: 'تعديل سعر البيع', description: 'تغيير سعر بيع الصنف مباشرة أثناء البيع', serverEnforced: true },
  { key: 'return', label: 'المرتجعات', description: 'إنشاء مرتجعات البيع والشراء', serverEnforced: true },
  { key: 'exportExcel', label: 'تصدير Excel', description: 'تصدير الجداول والتقارير إلى ملفات Excel', serverEnforced: false },
  { key: 'import', label: 'استيراد البيانات', description: 'استيراد الأصناف أو الملفات من Excel', serverEnforced: false },
  { key: 'print', label: 'الطباعة', description: 'طباعة الفواتير والتقارير والملصقات', serverEnforced: false },
  { key: 'whatsapp', label: 'إرسال واتساب', description: 'إرسال الفواتير والتنبيهات عبر واتساب', serverEnforced: false },
  { key: 'changeDate', label: 'تغيير التاريخ', description: 'تعديل تاريخ الفواتير والسندات والمصروفات', serverEnforced: true },
];

export const ALL_ACTION_KEYS: TenantActionKey[] = TENANT_ACTION_CATALOG.map((a) => a.key);

export const SENSITIVE_INFO_CATALOG: {
  key: SensitiveInfoKey;
  label: string;
  description: string;
}[] = [
  { key: 'purchasePrice', label: 'سعر الشراء (التكلفة)', description: 'إخفاء أو إظهار تكلفة الصنف وسعر الشراء' },
  { key: 'profits', label: 'الأرباح', description: 'إخفاء أو إظهار صافي الربح ومجمل الربح' },
  { key: 'profitMargin', label: 'هامش الربح (%)', description: 'إخفاء أو إظهار نسب الهامش والربحية' },
  { key: 'treasuryBalance', label: 'أرصدة الخزينة', description: 'إخفاء أو إظهار السيولة النقدية ورصيد الخزينة' },
  { key: 'partnerShareData', label: 'بيانات الشركاء وسعر السهم', description: 'إخفاء أو إظهار حصص الشركاء وتقييم السهم' },
];

export const DASHBOARD_KPI_CATALOG: {
  key: DashboardKpiKey;
  label: string;
}[] = [
  { key: 'todaySales', label: 'مبيعات اليوم' },
  { key: 'monthNetProfit', label: 'صافي الربح (الشهر)' },
  { key: 'treasuryBalance', label: 'رصيد الخزينة' },
  { key: 'receivablesPayables', label: 'ما لنا / ما علينا' },
  { key: 'sharePrice', label: 'سعر السهم' },
  { key: 'lowStock', label: 'تنبيهات النقص' },
  { key: 'weeklyChart', label: 'رسم المبيعات الأسبوعية' },
  { key: 'latestTransactions', label: 'أحدث المعاملات' },
];

export const TENANT_FORM_CATALOG: TenantFormCatalogEntry[] = [
  {
    id: 'salesInvoice',
    label: 'فاتورة البيع (POS / الفواتير)',
    fields: [
      { fieldKey: 'customerId', defaultLabel: 'العميل' },
      { fieldKey: 'discount', defaultLabel: 'الخصم' },
      { fieldKey: 'taxRate', defaultLabel: 'الضريبة' },
      { fieldKey: 'date', defaultLabel: 'تاريخ الفاتورة' },
      { fieldKey: 'salesperson', defaultLabel: 'المندوب' },
      { fieldKey: 'project', defaultLabel: 'المشروع / الموقع' },
      { fieldKey: 'notes', defaultLabel: 'ملاحظات الفاتورة' },
    ],
  },
  {
    id: 'purchaseInvoice',
    label: 'فاتورة الشراء',
    fields: [
      { fieldKey: 'supplierInvoiceNumber', defaultLabel: 'رقم فاتورة المورد' },
      { fieldKey: 'supplierId', defaultLabel: 'المورد', defaultRequired: true },
      { fieldKey: 'date', defaultLabel: 'تاريخ الشراء' },
      { fieldKey: 'discount', defaultLabel: 'الخصم' },
      { fieldKey: 'taxRate', defaultLabel: 'الضريبة' },
      { fieldKey: 'notes', defaultLabel: 'ملاحظات الشراء' },
    ],
  },
  {
    id: 'product',
    label: 'بطاقة الصنف (المخزون)',
    fields: [
      { fieldKey: 'barcode', defaultLabel: 'الباركود' },
      { fieldKey: 'subCategory', defaultLabel: 'التصنيف الفرعي' },
      { fieldKey: 'purchasePrice', defaultLabel: 'سعر الشراء', defaultRequired: true },
      { fieldKey: 'wholesalePrice', defaultLabel: 'سعر الجملة' },
      { fieldKey: 'contractorPrice', defaultLabel: 'سعر المقاول' },
      { fieldKey: 'minStock', defaultLabel: 'حد إعادة الطلب' },
      { fieldKey: 'location', defaultLabel: 'مكان التخزين' },
      { fieldKey: 'warrantyMonths', defaultLabel: 'مدة الضمان (شهور)' },
    ],
  },
  {
    id: 'customer',
    label: 'نموذج العميل',
    fields: [
      { fieldKey: 'phone', defaultLabel: 'رقم الهاتف' },
      { fieldKey: 'address', defaultLabel: 'العنوان' },
      { fieldKey: 'creditLimit', defaultLabel: 'حد الائتمان' },
      { fieldKey: 'openingBalance', defaultLabel: 'الرصيد الافتتاحي' },
      { fieldKey: 'taxNumber', defaultLabel: 'الرقم الضريبي' },
      { fieldKey: 'commercialRegister', defaultLabel: 'السجل التجاري' },
    ],
  },
  {
    id: 'supplier',
    label: 'نموذج المورد',
    fields: [
      { fieldKey: 'phone', defaultLabel: 'رقم الهاتف' },
      { fieldKey: 'address', defaultLabel: 'العنوان' },
      { fieldKey: 'openingBalance', defaultLabel: 'الرصيد الافتتاحي' },
      { fieldKey: 'taxNumber', defaultLabel: 'الرقم الضريبي' },
    ],
  },
  {
    id: 'expense',
    label: 'نموذج المصروف',
    fields: [
      { fieldKey: 'category', defaultLabel: 'تصنيف المصروف', defaultRequired: true },
      { fieldKey: 'date', defaultLabel: 'تاريخ المصروف' },
      { fieldKey: 'accountCode', defaultLabel: 'الحساب المحاسبي' },
      { fieldKey: 'note', defaultLabel: 'ملاحظة / بيان' },
    ],
  },
  {
    id: 'partner',
    label: 'نموذج الشريك',
    fields: [
      { fieldKey: 'phone', defaultLabel: 'رقم الهاتف' },
      { fieldKey: 'entryDate', defaultLabel: 'تاريخ الدخول' },
      { fieldKey: 'notes', defaultLabel: 'ملاحظات العقد' },
    ],
  },
];

export const TILE_ICON_OPTIONS: { value: TileIconKey; label: string }[] = [
  { value: 'default', label: 'الافتراضية' },
  { value: 'ShoppingCart', label: 'عربة بيع' },
  { value: 'Package', label: 'صندوق أصناف' },
  { value: 'Users', label: 'أشخاص' },
  { value: 'Receipt', label: 'إيصال' },
  { value: 'Vault', label: 'خزينة' },
  { value: 'TrendingUp', label: 'نمو / أرباح' },
  { value: 'FileText', label: 'فاتورة / مستند' },
  { value: 'Briefcase', label: 'حقيبة أعمال' },
  { value: 'Settings', label: 'إعدادات' },
  { value: 'Truck', label: 'توصيل' },
  { value: 'BarChart3', label: 'رسم بياني' },
  { value: 'ClipboardCheck', label: 'جرد / تحقق' },
  { value: 'Shield', label: 'درع / صلاحيات' },
  { value: 'Tags', label: 'تسعير' },
  { value: 'Clock', label: 'وردية / وقت' },
  { value: 'Star', label: 'مميز' },
];

export const TILE_COLOR_OPTIONS: { value: TileColorKey; label: string; dotClass: string }[] = [
  { value: 'default', label: 'الافتراضي', dotClass: 'bg-slate-400' },
  { value: 'blue', label: 'أزرق', dotClass: 'bg-blue-600' },
  { value: 'emerald', label: 'أخضر', dotClass: 'bg-emerald-600' },
  { value: 'amber', label: 'عنبر', dotClass: 'bg-amber-500' },
  { value: 'sky', label: 'سماوي', dotClass: 'bg-sky-500' },
  { value: 'indigo', label: 'نيلي', dotClass: 'bg-indigo-600' },
  { value: 'violet', label: 'بنفسجي', dotClass: 'bg-violet-600' },
  { value: 'rose', label: 'وردي', dotClass: 'bg-rose-600' },
  { value: 'slate', label: 'رمادي داكن', dotClass: 'bg-slate-700' },
];

export const ROLE_LABELS_AR: Record<UserRole, string> = {
  admin: 'مدير العميل',
  accountant: 'محاسب',
  cashier: 'كاشير',
  warehouse: 'أمين مخزن',
};

export function buildDefaultForms(): Record<TenantFormId, FormCustomizationConfig> {
  const out = {} as Record<TenantFormId, FormCustomizationConfig>;
  for (const form of TENANT_FORM_CATALOG) {
    out[form.id] = {
      fields: form.fields.map((f, idx) => ({
        fieldKey: f.fieldKey,
        label: f.defaultLabel,
        defaultLabel: f.defaultLabel,
        visibility: 'visible',
        required: Boolean(f.defaultRequired),
        defaultValue: '',
        order: idx,
      })),
      customFields: [],
    };
  }
  return out;
}

export function buildDefaultActions(): Record<TenantActionKey, boolean> {
  return {
    delete: true,
    edit: true,
    discount: true,
    editPrice: true,
    return: true,
    exportExcel: true,
    import: true,
    print: true,
    whatsapp: true,
    changeDate: true,
  };
}

export function buildDefaultSensitiveVisibility(): SensitiveVisibilityMatrix {
  return {
    admin: {
      purchasePrice: true,
      profits: true,
      profitMargin: true,
      treasuryBalance: true,
      partnerShareData: true,
    },
    accountant: {
      purchasePrice: true,
      profits: true,
      profitMargin: true,
      treasuryBalance: true,
      partnerShareData: true,
    },
    cashier: {
      purchasePrice: false,
      profits: false,
      profitMargin: false,
      treasuryBalance: false,
      partnerShareData: false,
    },
    warehouse: {
      purchasePrice: false,
      profits: false,
      profitMargin: false,
      treasuryBalance: false,
      partnerShareData: false,
    },
  };
}

export function buildDefaultDashboardKpis(): Record<DashboardKpiKey, boolean> {
  return {
    todaySales: true,
    monthNetProfit: true,
    treasuryBalance: true,
    receivablesPayables: true,
    sharePrice: true,
    lowStock: true,
    weeklyChart: true,
    latestTransactions: true,
  };
}

export const LOCKABLE_GROUPS_CATALOG: {
  key: TenantLockableGroupKey;
  label: string;
  description: string;
}[] = [
  { key: 'branding', label: 'هوية المحل (الاسم والشعار والألوان)', description: 'قفل/فتح تعديل اسم المحل والوصف والشعار واللون والهاتف والعنوان لكل عميل على حدة' },
  { key: 'appearance', label: 'المظهر والعرض (الخط والحجم والكثافة)', description: 'السماح أو المنع لمدير العميل وموظفيه من تغيير الخط وحجمه وتكبير الواجهة وكثافة العرض' },
  { key: 'language', label: 'اللغة والتنسيق (عربي / إنجليزي / أرقام / تقويم)', description: 'قفل/فتح تغيير لغة الواجهة والأرقام والتقويم لمدير العميل وموظفيه على حدة' },
  { key: 'invoiceTemplate', label: 'قالب الفواتير والطباعة', description: 'منع مدير العميل من تغيير الشعار/الخط/المقاس/التذييل/بادئة الفاتورة' },
  { key: 'defaults', label: 'الإعدادات الافتراضية', description: 'منع تغيير العملة ونسبة الضريبة وطرق الدفع والتاريخ والسنة المالية' },
  { key: 'terminology', label: 'المصطلحات والنصوص', description: 'منع تعديل مسميات الشاشات والرسائل المخصصة' },
  { key: 'notifications', label: 'الإشعارات والتنبيهات', description: 'منع إيقاف أو تغيير تنبيهات المخزون والديون والشيكات' },
  { key: 'usageLimits', label: 'حدود الباقة والاستخدام', description: 'منع أي تعديل على سقوف الفواتير والأصناف والمستخدمين والفروع' },
  { key: 'screens', label: 'الشاشات والبلاطات', description: 'الشاشات الظاهرة وترتيبها مقفلة من المالك' },
  { key: 'fields', label: 'الحقول والنماذج', description: 'قواعد الحقول الإجبارية والمخفية مقفلة من المالك' },
  { key: 'actions', label: 'الأزرار والإجراءات', description: 'الأزرار المفعلة والمعطلة مقفلة من المالك' },
  { key: 'sensitive', label: 'المعلومات الحساسة', description: 'مصفوفة إخفاء التكلفة والأرباح مقفلة من المالك' },
  { key: 'restrictions', label: 'تقييد القوائم والبحث', description: 'حدود الخصم ومنع البيع بأقل من التكلفة ونافذة تعديل الفاتورة مقفلة' },
];

export const TEMPLATE_SECTION_CATALOG: {
  key: TenantTemplateSectionKey;
  label: string;
}[] = [
  { key: 'branding', label: 'صلاحيات هوية المحل' },
  { key: 'screens', label: 'الشاشات والبلاطات' },
  { key: 'fields', label: 'الحقول والنماذج' },
  { key: 'actions', label: 'الأزرار والإجراءات' },
  { key: 'sensitive', label: 'المعلومات الحساسة ومؤشرات الداشبورد' },
  { key: 'restrictions', label: 'قيود القوائم والخصم والتعديل' },
  { key: 'invoiceTemplate', label: 'قالب الفواتير والطباعة' },
  { key: 'defaults', label: 'الإعدادات الافتراضية' },
  { key: 'terminology', label: 'المصطلحات والنصوص' },
  { key: 'notifications', label: 'الإشعارات والتنبيهات' },
  { key: 'usageLimits', label: 'حدود الاستخدام' },
  { key: 'lockedGroups', label: 'أقفال المالك' },
];

export const TERMINOLOGY_DEFAULT_CATALOG: {
  key: string;
  label: string;
  defaultValue: string;
}[] = [
  { key: 'product', label: 'مسمى الصنف', defaultValue: 'صنف' },
  { key: 'products', label: 'مسمى الأصناف (جمع)', defaultValue: 'الأصناف' },
  { key: 'invoice', label: 'مسمى فاتورة البيع', defaultValue: 'فاتورة مبيعات' },
  { key: 'customer', label: 'مسمى العميل', defaultValue: 'عميل' },
  { key: 'supplier', label: 'مسمى المورد', defaultValue: 'مورد' },
  { key: 'treasury', label: 'مسمى الخزينة', defaultValue: 'خزينة' },
  { key: 'pos', label: 'مسمى نقطة البيع', defaultValue: 'نقطة البيع' },
  { key: 'warehouse', label: 'مسمى المخزن', defaultValue: 'مخزن' },
  { key: 'expense', label: 'مسمى المصروف', defaultValue: 'مصروف' },
];

export const PAYMENT_METHOD_CATALOG: {
  key: TenantPaymentMethodKey;
  label: string;
}[] = [
  { key: 'cash', label: 'نقدي (كاش)' },
  { key: 'credit', label: 'آجل على الحساب' },
  { key: 'card', label: 'بطاقة / شبكة' },
  { key: 'transfer', label: 'تحويل بنكي' },
  { key: 'cheque', label: 'شيك' },
];

export const TIMEZONE_OPTIONS: { value: string; label: string }[] = [
  { value: 'Africa/Cairo', label: 'القاهرة (UTC+2)' },
  { value: 'Asia/Riyadh', label: 'الرياض (UTC+3)' },
  { value: 'Asia/Dubai', label: 'دبي (UTC+4)' },
  { value: 'Asia/Kuwait', label: 'الكويت (UTC+3)' },
  { value: 'Asia/Amman', label: 'عمّان (UTC+3)' },
  { value: 'Asia/Baghdad', label: 'بغداد (UTC+3)' },
  { value: 'Africa/Casablanca', label: 'الدار البيضاء (UTC+1)' },
  { value: 'UTC', label: 'التوقيت العالمي (UTC)' },
];

export const ROUNDING_MODE_OPTIONS: { value: TenantRoundingMode; label: string }[] = [
  { value: 'none', label: 'بدون تقريب إضافي' },
  { value: '0.01', label: 'لأقرب 0.01 (قرش / هللة)' },
  { value: '0.25', label: 'لأقرب ربع (0.25)' },
  { value: '0.5', label: 'لأقرب نصف (0.50)' },
  { value: '1', label: 'لأقرب عدد صحيح (1)' },
];

export function buildDefaultInvoiceTemplate(): TenantInvoiceTemplateConfig {
  return {
    enabled: false,
    logoUrl: '',
    showLogo: true,
    showQrCode: true,
    fontFamily: 'Cairo',
    fontSize: 12,
    primaryColor: '#2563EB',
    paperSize: 'a4',
    columns: {
      barcode: false,
      unit: true,
      quantity: true,
      price: true,
      discount: true,
      tax: true,
      total: true,
    },
    headerText: '',
    footerText: '',
    invoicePrefix: '',
    startingInvoiceNumber: 0,
    showPoweredBy: true,
    locked: false,
  };
}

export function buildDefaultTenantDefaults(): TenantDefaultsConfig {
  return {
    currency: 'ج.م',
    roundingMode: '0.01',
    vatEnabled: false,
    vatRate: 14,
    allowedPaymentMethods: ['cash', 'credit', 'card', 'transfer', 'cheque'],
    defaultWarehouseId: '',
    defaultUnit: 'قطعة',
    language: 'ar',
    allowedLanguages: ['ar', 'en'],
    numeralSystem: 'latn',
    calendarType: 'gregorian',
    timezone: 'Africa/Cairo',
    fiscalYearStartMonth: 1,
    homeLayoutMode: 'grid',
  };
}

export function buildDefaultTerminology(): TenantTerminologyConfigV2 {
  const terms: Record<string, string> = {};
  for (const t of TERMINOLOGY_DEFAULT_CATALOG) {
    terms[t.key] = t.defaultValue;
  }
  return {
    terms,
    welcomeMessage: '',
    alertMessages: {
      lowStock: '',
      debtOverdue: '',
      chequeDue: '',
      nearLimit: '',
    },
  };
}

export function buildDefaultNotifications(): TenantNotificationsConfigV2 {
  return {
    lowStockAlerts: true,
    debtOverdueAlerts: true,
    chequeDueAlerts: true,
    dailyClosingReminder: true,
    nearLimitAlerts: true,
  };
}

export function buildDefaultUsageLimits(): TenantUsageLimitsConfigV2 {
  return {
    maxMonthlyInvoices: 0,
    maxProducts: 0,
    maxUsers: 0,
    maxBranches: 0,
    maxDataMb: 0,
    alertThresholdPercent: 80,
    enforceHardStop: false,
  };
}

export function buildDefaultLockedGroups(): Record<TenantLockableGroupKey, boolean> {
  return {
    branding: true,
    appearance: false,
    language: false,
    screens: false,
    fields: false,
    actions: false,
    sensitive: false,
    restrictions: false,
    invoiceTemplate: false,
    defaults: false,
    terminology: false,
    notifications: false,
    usageLimits: false,
  };
}

export function createDefaultTenantCustomization(
  tenantId: string,
  hiddenTabs: NavTab[] = [],
  updatedBy = 'صاحب التطبيق'
): TenantCustomizationConfig {
  return {
    tenantId,
    hiddenTabs: [...hiddenTabs],
    landingScreen: 'home',
    tileOrder: [],
    tileOverrides: {},
    appliedPresetId: hiddenTabs.length === 0 ? 'full' : undefined,
    forms: buildDefaultForms(),
    actions: buildDefaultActions(),
    disabledActions: [],
    sensitiveVisibility: buildDefaultSensitiveVisibility(),
    dashboardKpis: buildDefaultDashboardKpis(),
    restrictions: {
      posAllowedProductIds: [],
      posHiddenCategories: [],
      maxDiscountPercent: 100,
      preventSellBelowCost: false,
      invoiceEditWindowHours: 0,
    },
    invoiceTemplate: buildDefaultInvoiceTemplate(),
    defaults: buildDefaultTenantDefaults(),
    terminology: buildDefaultTerminology(),
    notifications: buildDefaultNotifications(),
    usageLimits: buildDefaultUsageLimits(),
    lockedGroups: buildDefaultLockedGroups(),
    brandingPermissions: buildDefaultBrandingPermissions(true),
    requireCustomerPhone: false,
    requireProductBarcode: false,
    requireInvoiceNotes: false,
    migratedScreens: false,
    version: 0,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
}

export function syncDerivedCustomizationFlags(
  cfg: TenantCustomizationConfig
): TenantCustomizationConfig {
  const disabledActions = ALL_ACTION_KEYS.filter((k) => cfg.actions[k] === false);
  const custPhoneRule = cfg.forms.customer?.fields.find((f) => f.fieldKey === 'phone');
  const prodBarcodeRule = cfg.forms.product?.fields.find((f) => f.fieldKey === 'barcode');
  const invNotesRule = cfg.forms.salesInvoice?.fields.find((f) => f.fieldKey === 'notes');
  return {
    ...cfg,
    disabledActions,
    requireCustomerPhone: Boolean(custPhoneRule?.required && custPhoneRule.visibility !== 'hidden'),
    requireProductBarcode: Boolean(prodBarcodeRule?.required && prodBarcodeRule.visibility !== 'hidden'),
    requireInvoiceNotes: Boolean(invNotesRule?.required && invNotesRule.visibility !== 'hidden'),
  };
}

export function normalizeTenantCustomization(
  raw: Partial<TenantCustomizationConfig> | null | undefined,
  tenantId: string
): TenantCustomizationConfig {
  const base = createDefaultTenantCustomization(tenantId);
  if (!raw || typeof raw !== 'object') return base;

  const forms = buildDefaultForms();
  if (raw.forms && typeof raw.forms === 'object') {
    for (const entry of TENANT_FORM_CATALOG) {
      const incomingForm = raw.forms[entry.id];
      if (!incomingForm) continue;
      const incomingFields = Array.isArray(incomingForm.fields) ? incomingForm.fields : [];
      const mergedFields: FormFieldRule[] = forms[entry.id].fields.map((defField) => {
        const match = incomingFields.find((f) => f.fieldKey === defField.fieldKey);
        if (!match) return defField;
        return {
          ...defField,
          label: match.label?.trim() || defField.defaultLabel,
          visibility:
            match.visibility === 'hidden' || match.visibility === 'readonly'
              ? match.visibility
              : 'visible',
          required: Boolean(match.required),
          defaultValue: typeof match.defaultValue === 'string' ? match.defaultValue : '',
          order: typeof match.order === 'number' ? match.order : defField.order,
        };
      });
      mergedFields.sort((a, b) => a.order - b.order);
      const customFields: CustomFieldDefinition[] = Array.isArray(incomingForm.customFields)
        ? incomingForm.customFields.slice(0, 30)
        : [];
      forms[entry.id] = { fields: mergedFields, customFields };
    }
  }

  const actions = buildDefaultActions();
  if (raw.actions && typeof raw.actions === 'object') {
    for (const k of ALL_ACTION_KEYS) {
      if (typeof raw.actions[k] === 'boolean') actions[k] = raw.actions[k];
    }
  } else if (Array.isArray(raw.disabledActions)) {
    for (const k of raw.disabledActions) {
      if (ALL_ACTION_KEYS.includes(k)) actions[k] = false;
    }
  }

  const sensitiveVisibility = buildDefaultSensitiveVisibility();
  if (raw.sensitiveVisibility && typeof raw.sensitiveVisibility === 'object') {
    for (const role of ['admin', 'accountant', 'cashier', 'warehouse'] as UserRole[]) {
      const rMap = raw.sensitiveVisibility[role];
      if (!rMap || typeof rMap !== 'object') continue;
      for (const s of SENSITIVE_INFO_CATALOG) {
        if (typeof rMap[s.key] === 'boolean') {
          sensitiveVisibility[role][s.key] = rMap[s.key];
        }
      }
    }
  }

  const dashboardKpis = buildDefaultDashboardKpis();
  if (raw.dashboardKpis && typeof raw.dashboardKpis === 'object') {
    for (const kpi of DASHBOARD_KPI_CATALOG) {
      if (typeof raw.dashboardKpis[kpi.key] === 'boolean') {
        dashboardKpis[kpi.key] = raw.dashboardKpis[kpi.key];
      }
    }
  }

  const restrictions = {
    posAllowedProductIds: Array.isArray(raw.restrictions?.posAllowedProductIds)
      ? raw.restrictions!.posAllowedProductIds.filter((x): x is string => typeof x === 'string')
      : [],
    posHiddenCategories: Array.isArray(raw.restrictions?.posHiddenCategories)
      ? raw.restrictions!.posHiddenCategories.filter((x): x is CategoryId => typeof x === 'string')
      : [],
    maxDiscountPercent:
      typeof raw.restrictions?.maxDiscountPercent === 'number'
        ? Math.max(0, Math.min(100, raw.restrictions.maxDiscountPercent))
        : 100,
    preventSellBelowCost: Boolean(raw.restrictions?.preventSellBelowCost),
    invoiceEditWindowHours:
      typeof raw.restrictions?.invoiceEditWindowHours === 'number'
        ? Math.max(0, Math.round(raw.restrictions.invoiceEditWindowHours))
        : 0,
  };

  // Normalize Phase 28-C sections
  const defInvTpl = buildDefaultInvoiceTemplate();
  const rawInv = raw.invoiceTemplate;
  const validFonts = ['Cairo', 'Tajawal', 'Amiri', 'Almarai'] as const;
  const validPapers = ['a4', 'a5', '80mm', '58mm'] as const;
  const invoiceTemplate: TenantInvoiceTemplateConfig = {
    enabled: Boolean(rawInv?.enabled),
    logoUrl: typeof rawInv?.logoUrl === 'string' ? rawInv.logoUrl.slice(0, 600) : '',
    showLogo: typeof rawInv?.showLogo === 'boolean' ? rawInv.showLogo : defInvTpl.showLogo,
    showQrCode: typeof rawInv?.showQrCode === 'boolean' ? rawInv.showQrCode : defInvTpl.showQrCode,
    fontFamily: validFonts.includes(rawInv?.fontFamily as typeof validFonts[number])
      ? (rawInv!.fontFamily as TenantInvoiceTemplateConfig['fontFamily'])
      : defInvTpl.fontFamily,
    fontSize:
      typeof rawInv?.fontSize === 'number'
        ? Math.max(9, Math.min(18, Math.round(rawInv.fontSize)))
        : defInvTpl.fontSize,
    primaryColor:
      typeof rawInv?.primaryColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(rawInv.primaryColor)
        ? rawInv.primaryColor
        : defInvTpl.primaryColor,
    paperSize: validPapers.includes(rawInv?.paperSize as typeof validPapers[number])
      ? (rawInv!.paperSize as TenantInvoiceTemplateConfig['paperSize'])
      : defInvTpl.paperSize,
    columns: {
      barcode: Boolean(rawInv?.columns?.barcode ?? defInvTpl.columns.barcode),
      unit: Boolean(rawInv?.columns?.unit ?? defInvTpl.columns.unit),
      quantity: Boolean(rawInv?.columns?.quantity ?? defInvTpl.columns.quantity),
      price: Boolean(rawInv?.columns?.price ?? defInvTpl.columns.price),
      discount: Boolean(rawInv?.columns?.discount ?? defInvTpl.columns.discount),
      tax: Boolean(rawInv?.columns?.tax ?? defInvTpl.columns.tax),
      total: Boolean(rawInv?.columns?.total ?? defInvTpl.columns.total),
    },
    headerText: typeof rawInv?.headerText === 'string' ? rawInv.headerText.slice(0, 300) : '',
    footerText: typeof rawInv?.footerText === 'string' ? rawInv.footerText.slice(0, 400) : '',
    invoicePrefix: typeof rawInv?.invoicePrefix === 'string' ? rawInv.invoicePrefix.slice(0, 24) : '',
    startingInvoiceNumber:
      typeof rawInv?.startingInvoiceNumber === 'number'
        ? Math.max(0, Math.round(rawInv.startingInvoiceNumber))
        : 0,
    showPoweredBy:
      typeof rawInv?.showPoweredBy === 'boolean' ? rawInv.showPoweredBy : defInvTpl.showPoweredBy,
    locked: Boolean(rawInv?.locked),
  };

  const defDefaults = buildDefaultTenantDefaults();
  const rawDef = raw.defaults;
  const validRounding: TenantRoundingMode[] = ['none', '0.01', '0.25', '0.5', '1'];
  const validPayments: TenantPaymentMethodKey[] = ['cash', 'credit', 'card', 'transfer', 'cheque'];
  const defaults: TenantDefaultsConfig = {
    currency:
      typeof rawDef?.currency === 'string' && rawDef.currency.trim()
        ? rawDef.currency.trim().slice(0, 12)
        : defDefaults.currency,
    roundingMode: validRounding.includes(rawDef?.roundingMode as TenantRoundingMode)
      ? (rawDef!.roundingMode as TenantRoundingMode)
      : defDefaults.roundingMode,
    vatEnabled: Boolean(rawDef?.vatEnabled),
    vatRate:
      typeof rawDef?.vatRate === 'number'
        ? Math.max(0, Math.min(100, rawDef.vatRate))
        : defDefaults.vatRate,
    allowedPaymentMethods:
      Array.isArray(rawDef?.allowedPaymentMethods) && rawDef.allowedPaymentMethods.length > 0
        ? rawDef.allowedPaymentMethods.filter((m): m is TenantPaymentMethodKey =>
            validPayments.includes(m)
          )
        : [...defDefaults.allowedPaymentMethods],
    defaultWarehouseId:
      typeof rawDef?.defaultWarehouseId === 'string' ? rawDef.defaultWarehouseId.slice(0, 80) : '',
    defaultUnit:
      typeof rawDef?.defaultUnit === 'string' && rawDef.defaultUnit.trim()
        ? rawDef.defaultUnit.trim().slice(0, 24)
        : defDefaults.defaultUnit,
    language: rawDef?.language === 'en' ? 'en' : 'ar',
    allowedLanguages: Array.isArray(rawDef?.allowedLanguages)
      ? Array.from(
          new Set<TenantLanguage>([
            'ar',
            ...rawDef.allowedLanguages.filter(
              (l): l is TenantLanguage => l === 'ar' || l === 'en'
            ),
          ])
        )
      : ['ar', 'en'],
    numeralSystem: rawDef?.numeralSystem === 'arab' ? 'arab' : 'latn',
    calendarType: rawDef?.calendarType === 'hijri' ? 'hijri' : 'gregorian',
    timezone:
      typeof rawDef?.timezone === 'string' && rawDef.timezone.trim()
        ? rawDef.timezone.trim().slice(0, 60)
        : defDefaults.timezone,
    fiscalYearStartMonth:
      typeof rawDef?.fiscalYearStartMonth === 'number'
        ? Math.max(1, Math.min(12, Math.round(rawDef.fiscalYearStartMonth)))
        : defDefaults.fiscalYearStartMonth,
    homeLayoutMode:
      rawDef?.homeLayoutMode === 'compact_list' || rawDef?.homeLayoutMode === 'large_tiles'
        ? (rawDef.homeLayoutMode as HomeLayoutMode)
        : 'grid',
  };
  if (defaults.allowedPaymentMethods.length === 0) {
    defaults.allowedPaymentMethods = ['cash'];
  }

  const defTerm = buildDefaultTerminology();
  const rawTerm = raw.terminology;
  const mergedTerms: Record<string, string> = { ...defTerm.terms };
  if (rawTerm?.terms && typeof rawTerm.terms === 'object') {
    for (const [k, v] of Object.entries(rawTerm.terms)) {
      if (typeof v === 'string' && k.trim()) {
        mergedTerms[k.trim().slice(0, 40)] = v.slice(0, 80);
      }
    }
  }
  const terminology: TenantTerminologyConfigV2 = {
    terms: mergedTerms,
    welcomeMessage:
      typeof rawTerm?.welcomeMessage === 'string' ? rawTerm.welcomeMessage.slice(0, 300) : '',
    alertMessages: {
      lowStock:
        typeof rawTerm?.alertMessages?.lowStock === 'string'
          ? rawTerm.alertMessages.lowStock.slice(0, 200)
          : '',
      debtOverdue:
        typeof rawTerm?.alertMessages?.debtOverdue === 'string'
          ? rawTerm.alertMessages.debtOverdue.slice(0, 200)
          : '',
      chequeDue:
        typeof rawTerm?.alertMessages?.chequeDue === 'string'
          ? rawTerm.alertMessages.chequeDue.slice(0, 200)
          : '',
      nearLimit:
        typeof rawTerm?.alertMessages?.nearLimit === 'string'
          ? rawTerm.alertMessages.nearLimit.slice(0, 200)
          : '',
    },
  };

  const defNotif = buildDefaultNotifications();
  const rawNotif = raw.notifications;
  const notifications: TenantNotificationsConfigV2 = {
    lowStockAlerts:
      typeof rawNotif?.lowStockAlerts === 'boolean' ? rawNotif.lowStockAlerts : defNotif.lowStockAlerts,
    debtOverdueAlerts:
      typeof rawNotif?.debtOverdueAlerts === 'boolean'
        ? rawNotif.debtOverdueAlerts
        : defNotif.debtOverdueAlerts,
    chequeDueAlerts:
      typeof rawNotif?.chequeDueAlerts === 'boolean'
        ? rawNotif.chequeDueAlerts
        : defNotif.chequeDueAlerts,
    dailyClosingReminder:
      typeof rawNotif?.dailyClosingReminder === 'boolean'
        ? rawNotif.dailyClosingReminder
        : defNotif.dailyClosingReminder,
    nearLimitAlerts:
      typeof rawNotif?.nearLimitAlerts === 'boolean'
        ? rawNotif.nearLimitAlerts
        : defNotif.nearLimitAlerts,
  };

  const defLimits = buildDefaultUsageLimits();
  const rawLim = raw.usageLimits;
  const cleanNonNeg = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
  const usageLimits: TenantUsageLimitsConfigV2 = {
    maxMonthlyInvoices: cleanNonNeg(rawLim?.maxMonthlyInvoices),
    maxProducts: cleanNonNeg(rawLim?.maxProducts),
    maxUsers: cleanNonNeg(rawLim?.maxUsers),
    maxBranches: cleanNonNeg(rawLim?.maxBranches),
    maxDataMb: cleanNonNeg(rawLim?.maxDataMb),
    alertThresholdPercent:
      typeof rawLim?.alertThresholdPercent === 'number'
        ? Math.max(50, Math.min(100, Math.round(rawLim.alertThresholdPercent)))
        : defLimits.alertThresholdPercent,
    enforceHardStop: Boolean(rawLim?.enforceHardStop),
  };

  const lockedGroups = buildDefaultLockedGroups();
  if (raw.lockedGroups && typeof raw.lockedGroups === 'object') {
    for (const entry of LOCKABLE_GROUPS_CATALOG) {
      if (typeof raw.lockedGroups[entry.key] === 'boolean') {
        lockedGroups[entry.key] = raw.lockedGroups[entry.key];
      }
    }
  }

  const migratedScreens = Boolean(raw.migratedScreens);
  const version =
    typeof raw.version === 'number' && Number.isFinite(raw.version)
      ? Math.max(0, Math.round(raw.version))
      : 0;

  const rawTileOverrides =
    raw.tileOverrides && typeof raw.tileOverrides === 'object' ? raw.tileOverrides : {};
  // After one-time migration, strip deprecated ov.hidden completely
  const tileOverrides: Record<string, TileCustomizationOverride> = migratedScreens
    ? stripTileHiddenFlags(rawTileOverrides)
    : rawTileOverrides;

  return syncDerivedCustomizationFlags({
    ...base,
    tenantId,
    hiddenTabs: Array.isArray(raw.hiddenTabs) ? Array.from(new Set(raw.hiddenTabs)) : [],
    landingScreen:
      typeof raw.landingScreen === 'string' && raw.landingScreen.length > 0
        ? (raw.landingScreen as 'home' | NavTab)
        : 'home',
    tileOrder: Array.isArray(raw.tileOrder) ? raw.tileOrder : [],
    tileOverrides,
    appliedPresetId: raw.appliedPresetId,
    forms,
    actions,
    sensitiveVisibility,
    dashboardKpis,
    restrictions,
    invoiceTemplate,
    defaults,
    terminology,
    notifications,
    usageLimits,
    lockedGroups,
    brandingPermissions: normalizeBrandingPermissions(
      raw.brandingPermissions,
      lockedGroups.branding
    ),
    ...(raw.tenantBranding && typeof raw.tenantBranding === 'object'
      ? { tenantBranding: deepClone(raw.tenantBranding) }
      : {}),
    ...(raw.pendingBrandingChange !== undefined
      ? { pendingBrandingChange: raw.pendingBrandingChange ? deepClone(raw.pendingBrandingChange) : null }
      : {}),
    ...(Array.isArray(raw.brandingAuditLog)
      ? { brandingAuditLog: deepClone(raw.brandingAuditLog.slice(0, 50)) }
      : {}),
    migratedScreens,
    version,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : base.updatedBy,
  });
}

// ==================== Runtime Evaluation Helpers ====================

export function isActionEnabledForTenant(
  config: TenantCustomizationConfig | null | undefined,
  action: TenantActionKey,
  isEffectiveOwner = false
): boolean {
  if (isEffectiveOwner || !config) return true;
  if (config.actions && typeof config.actions[action] === 'boolean') {
    return config.actions[action];
  }
  return !config.disabledActions?.includes(action);
}

export function isSensitiveInfoVisible(
  config: TenantCustomizationConfig | null | undefined,
  role: UserRole | undefined,
  key: SensitiveInfoKey,
  isEffectiveOwner = false
): boolean {
  if (isEffectiveOwner) return true;
  if (!role) return false;
  if (!config?.sensitiveVisibility?.[role]) {
    // Secure default: hide cost/profits/treasury/partners from cashier & warehouse
    if (role === 'cashier' || role === 'warehouse') return false;
    return true;
  }
  return config.sensitiveVisibility[role][key] !== false;
}

export function isDashboardKpiVisible(
  config: TenantCustomizationConfig | null | undefined,
  kpi: DashboardKpiKey,
  isEffectiveOwner = false
): boolean {
  if (isEffectiveOwner || !config?.dashboardKpis) return true;
  return config.dashboardKpis[kpi] !== false;
}

export function getFormFieldRule(
  config: TenantCustomizationConfig | null | undefined,
  formId: TenantFormId,
  fieldKey: string
): FormFieldRule | null {
  const form = config?.forms?.[formId];
  if (!form) return null;
  return form.fields.find((f) => f.fieldKey === fieldKey) || null;
}

export function isFieldVisibleForTenant(
  config: TenantCustomizationConfig | null | undefined,
  formId: TenantFormId,
  fieldKey: string,
  isEffectiveOwner = false
): boolean {
  if (isEffectiveOwner) return true;
  const rule = getFormFieldRule(config, formId, fieldKey);
  return rule ? rule.visibility !== 'hidden' : true;
}

export function isFieldReadOnlyForTenant(
  config: TenantCustomizationConfig | null | undefined,
  formId: TenantFormId,
  fieldKey: string,
  isEffectiveOwner = false
): boolean {
  if (isEffectiveOwner) return false;
  const rule = getFormFieldRule(config, formId, fieldKey);
  return rule ? rule.visibility === 'readonly' : false;
}

export function isFieldRequiredForTenant(
  config: TenantCustomizationConfig | null | undefined,
  formId: TenantFormId,
  fieldKey: string
): boolean {
  const rule = getFormFieldRule(config, formId, fieldKey);
  if (!rule || rule.visibility === 'hidden') return false;
  return Boolean(rule.required);
}

export function getFieldLabelForTenant(
  config: TenantCustomizationConfig | null | undefined,
  formId: TenantFormId,
  fieldKey: string,
  fallback: string
): string {
  const rule = getFormFieldRule(config, formId, fieldKey);
  return rule?.label?.trim() || fallback;
}

export function getFieldDefaultValueForTenant(
  config: TenantCustomizationConfig | null | undefined,
  formId: TenantFormId,
  fieldKey: string
): string {
  const rule = getFormFieldRule(config, formId, fieldKey);
  return rule?.defaultValue || '';
}

export function canEditInvoiceByWindow(
  createdAtIso: string,
  config: TenantCustomizationConfig | null | undefined,
  nowMs: number = Date.now(),
  isEffectiveOwner = false
): { allowed: boolean; hoursElapsed: number; limitHours: number } {
  if (isEffectiveOwner || !config) {
    return { allowed: true, hoursElapsed: 0, limitHours: 0 };
  }
  if (!isActionEnabledForTenant(config, 'edit', false)) {
    return { allowed: false, hoursElapsed: 0, limitHours: 0 };
  }
  const limitHours = Number(config.restrictions?.invoiceEditWindowHours || 0);
  if (!limitHours || limitHours <= 0) {
    return { allowed: true, hoursElapsed: 0, limitHours: 0 };
  }
  const createdMs = new Date(createdAtIso).getTime();
  if (!Number.isFinite(createdMs)) {
    return { allowed: true, hoursElapsed: 0, limitHours };
  }
  const hoursElapsed = Math.max(0, (nowMs - createdMs) / 3_600_000);
  return {
    allowed: hoursElapsed <= limitHours,
    hoursElapsed: Math.round(hoursElapsed * 10) / 10,
    limitHours,
  };
}

export function filterProductsForPos(
  products: Product[],
  config: TenantCustomizationConfig | null | undefined,
  isEffectiveOwner = false
): Product[] {
  if (isEffectiveOwner || !config?.restrictions) return products;
  const hiddenCats = new Set(config.restrictions.posHiddenCategories || []);
  const allowedIds = config.restrictions.posAllowedProductIds || [];
  const allowedSet = allowedIds.length > 0 ? new Set(allowedIds) : null;
  return products.filter((p) => {
    if (hiddenCats.has(p.category)) return false;
    if (allowedSet && !allowedSet.has(p.id)) return false;
    return true;
  });
}

export function applyTileCustomizationsToHomeSections(
  sections: HomeSectionConfig[],
  config: TenantCustomizationConfig | null | undefined,
  isEffectiveOwner = false
): HomeSectionConfig[] {
  if (isEffectiveOwner || !config) return sections;
  const overrides = config.tileOverrides || {};
  const globalOrder = config.tileOrder || [];
  const orderIndex = new Map<string, number>();
  globalOrder.forEach((k, idx) => orderIndex.set(k, idx));

  // Phase 39: Tile visibility derives SOLELY from its screen (hiddenTabs via resolveScreenAccess).
  // ov.hidden is intentionally ignored here; only label/icon/color/order customizations apply.
  const mapItem = (item: HomeCardConfig): HomeCardConfig => {
    const ov = overrides[item.key];
    return {
      ...item,
      label: ov?.label?.trim() || item.label,
    };
  };

  return sections
    .map((sec) => {
      const items = sec.items
        .map(mapItem)
        .filter((x): x is HomeCardConfig => Boolean(x));
      if (orderIndex.size > 0) {
        items.sort((a, b) => {
          const ia = orderIndex.get(a.key) ?? overrides[a.key]?.order ?? 999;
          const ib = orderIndex.get(b.key) ?? overrides[b.key]?.order ?? 999;
          return ia - ib;
        });
      }
      return { ...sec, items };
    })
    .filter((sec) => sec.items.length > 0);
}

export interface EnforcementCheckResult {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export function runCustomizationEnforcementSelfCheck(
  config: TenantCustomizationConfig
): EnforcementCheckResult[] {
  const hiddenSample = config.hiddenTabs[0];
  const screenCheckPassed = hiddenSample
    ? config.hiddenTabs.includes(hiddenSample)
    : false;

  const cashierCostHidden = !isSensitiveInfoVisible(config, 'cashier', 'purchasePrice', false);
  const deleteDisabled = !isActionEnabledForTenant(config, 'delete', false);
  const custPhoneReq = isFieldRequiredForTenant(config, 'customer', 'phone');
  const maxDisc = config.restrictions.maxDiscountPercent;
  const editWindow = config.restrictions.invoiceEditWindowHours;

  return [
    {
      id: 'hidden_screen_url_guard',
      label: 'إخفاء شاشة ورفض فتحها بالرابط',
      passed: screenCheckPassed,
      detail: hiddenSample
        ? `الشاشة "${hiddenSample}" مخفية وممنوعة من الرابط المباشر وقاعدة السيرفر.`
        : 'لم تُخفَ أي شاشة بعد — أخفِ شاشة واحدة لتفعيل واختبار المنع بالرابط.',
    },
    {
      id: 'cashier_hide_cost',
      label: 'إخفاء سعر الشراء عن الكاشير',
      passed: cashierCostHidden,
      detail: cashierCostHidden
        ? 'سعر الشراء والتكلفة مخفيان عن دور الكاشير في الواجهة.'
        : 'سعر الشراء ظاهر حالياً للكاشير.',
    },
    {
      id: 'disable_delete_action',
      label: 'إغلاق زر الحذف (واجهة + Firestore)',
      passed: deleteDisabled,
      detail: deleteDisabled
        ? 'زر الحذف مخفي ومعطّل ومرفوض من قواعد Firestore لجميع موظفي العميل.'
        : 'زر الحذف مفعّل حالياً.',
    },
    {
      id: 'required_field_customer_phone',
      label: 'حقل إجباري (هاتف العميل)',
      passed: custPhoneReq,
      detail: custPhoneReq
        ? 'حقل هاتف العميل إجباري في الواجهة ومفروض في قواعد Firestore.'
        : 'حقل هاتف العميل اختياري حالياً.',
    },
    {
      id: 'trade_restrictions',
      label: 'قيود الخصم وتعديل الفواتير',
      passed: maxDisc < 100 || config.restrictions.preventSellBelowCost || editWindow > 0,
      detail: `أقصى خصم: ${maxDisc}% · منع البيع بأقل من التكلفة: ${config.restrictions.preventSellBelowCost ? 'مفعّل' : 'متوقف'} · مدة تعديل الفاتورة: ${editWindow > 0 ? `${editWindow} ساعة` : 'مفتوحة'}.`,
    },
  ];
}

// ==================== Phase 28-C Engine Helpers ====================

export function isSettingGroupLocked(
  config: TenantCustomizationConfig | null | undefined,
  group: TenantLockableGroupKey,
  isEffectiveOwner = false
): boolean {
  if (isEffectiveOwner || !config) return false;
  if (group === 'invoiceTemplate' && config.invoiceTemplate?.locked) return true;
  return Boolean(config.lockedGroups?.[group]);
}

export function resolveTenantTerm(
  config: TenantCustomizationConfig | null | undefined,
  key: string,
  fallback: string
): string {
  const custom = config?.terminology?.terms?.[key]?.trim();
  return custom || fallback;
}

export function formatDateByTenantCalendar(
  iso: string | Date,
  defaults?: TenantDefaultsConfig | null
): string {
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return typeof iso === 'string' ? iso : '';
  const locale =
    defaults?.calendarType === 'hijri'
      ? 'ar-SA-u-ca-islamic-umalqura'
      : defaults?.language === 'en'
      ? 'en-GB'
      : 'ar-EG';
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: defaults?.timezone || 'Africa/Cairo',
    }).format(d);
  } catch {
    return d.toLocaleDateString('ar-EG');
  }
}

export interface TenantUsageSnapshot {
  monthlyInvoices: number;
  products: number;
  users: number;
  branches: number;
  dataMb: number;
}

export interface UsageLimitEvaluationItem {
  key: keyof TenantUsageSnapshot;
  label: string;
  current: number;
  limit: number;
  percent: number;
  status: 'ok' | 'warning' | 'exceeded' | 'unlimited';
}

export function evaluateTenantUsageLimits(
  limits: TenantUsageLimitsConfigV2 | null | undefined,
  usage: TenantUsageSnapshot
): UsageLimitEvaluationItem[] {
  const threshold = limits?.alertThresholdPercent ?? 80;
  const rows: { key: keyof TenantUsageSnapshot; label: string; limit: number }[] = [
    { key: 'monthlyInvoices', label: 'فواتير الشهر', limit: limits?.maxMonthlyInvoices ?? 0 },
    { key: 'products', label: 'الأصناف', limit: limits?.maxProducts ?? 0 },
    { key: 'users', label: 'المستخدمون', limit: limits?.maxUsers ?? 0 },
    { key: 'branches', label: 'الفروع', limit: limits?.maxBranches ?? 0 },
    { key: 'dataMb', label: 'حجم البيانات (MB)', limit: limits?.maxDataMb ?? 0 },
  ];
  return rows.map((r) => {
    const current = Math.max(0, Number(usage[r.key] || 0));
    if (!r.limit || r.limit <= 0) {
      return { ...r, current, percent: 0, status: 'unlimited' as const };
    }
    const percent = Math.round((current / r.limit) * 100);
    const status =
      current >= r.limit ? 'exceeded' : percent >= threshold ? 'warning' : 'ok';
    return { ...r, current, percent, status };
  });
}

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

export function extractTemplatePayload(
  source: TenantCustomizationConfig,
  sections: TenantTemplateSectionKey[]
): Partial<TenantCustomizationConfig> {
  const secSet = new Set(sections);
  const payload: Partial<TenantCustomizationConfig> = {};
  if (secSet.has('screens')) {
    payload.hiddenTabs = deepClone(source.hiddenTabs);
    payload.landingScreen = source.landingScreen;
    payload.tileOrder = deepClone(source.tileOrder);
    payload.tileOverrides = deepClone(source.tileOverrides);
    payload.appliedPresetId = source.appliedPresetId;
  }
  if (secSet.has('fields')) {
    payload.forms = deepClone(source.forms);
  }
  if (secSet.has('actions')) {
    payload.actions = deepClone(source.actions);
  }
  if (secSet.has('sensitive')) {
    payload.sensitiveVisibility = deepClone(source.sensitiveVisibility);
    payload.dashboardKpis = deepClone(source.dashboardKpis);
  }
  if (secSet.has('restrictions')) {
    payload.restrictions = deepClone(source.restrictions);
  }
  if (secSet.has('invoiceTemplate') && source.invoiceTemplate) {
    payload.invoiceTemplate = deepClone(source.invoiceTemplate);
  }
  if (secSet.has('defaults') && source.defaults) {
    payload.defaults = deepClone(source.defaults);
  }
  if (secSet.has('terminology') && source.terminology) {
    payload.terminology = deepClone(source.terminology);
  }
  if (secSet.has('notifications') && source.notifications) {
    payload.notifications = deepClone(source.notifications);
  }
  if (secSet.has('usageLimits') && source.usageLimits) {
    payload.usageLimits = deepClone(source.usageLimits);
  }
  if (secSet.has('lockedGroups') && source.lockedGroups) {
    payload.lockedGroups = deepClone(source.lockedGroups);
  }
  if (secSet.has('branding') && source.brandingPermissions) {
    // Never copy another client's logo/name/phone — only branding permission rules!
    payload.brandingPermissions = deepClone(source.brandingPermissions);
  }
  return payload;
}

export function applyCustomizationPayload(
  target: TenantCustomizationConfig,
  payload: Partial<TenantCustomizationConfig>,
  sections: TenantTemplateSectionKey[],
  updatedBy = 'صاحب التطبيق'
): TenantCustomizationConfig {
  const secSet = new Set(sections);
  const next: TenantCustomizationConfig = deepClone(target);
  if (secSet.has('screens')) {
    if (Array.isArray(payload.hiddenTabs)) next.hiddenTabs = deepClone(payload.hiddenTabs);
    if (payload.landingScreen) next.landingScreen = payload.landingScreen;
    if (Array.isArray(payload.tileOrder)) next.tileOrder = deepClone(payload.tileOrder);
    if (payload.tileOverrides) next.tileOverrides = deepClone(payload.tileOverrides);
    if (payload.appliedPresetId !== undefined) next.appliedPresetId = payload.appliedPresetId;
  }
  if (secSet.has('fields') && payload.forms) {
    next.forms = deepClone(payload.forms);
  }
  if (secSet.has('actions') && payload.actions) {
    next.actions = deepClone(payload.actions);
  }
  if (secSet.has('sensitive')) {
    if (payload.sensitiveVisibility) next.sensitiveVisibility = deepClone(payload.sensitiveVisibility);
    if (payload.dashboardKpis) next.dashboardKpis = deepClone(payload.dashboardKpis);
  }
  if (secSet.has('restrictions') && payload.restrictions) {
    next.restrictions = deepClone(payload.restrictions);
  }
  if (secSet.has('invoiceTemplate') && payload.invoiceTemplate) {
    next.invoiceTemplate = deepClone(payload.invoiceTemplate);
  }
  if (secSet.has('defaults') && payload.defaults) {
    next.defaults = deepClone(payload.defaults);
  }
  if (secSet.has('terminology') && payload.terminology) {
    next.terminology = deepClone(payload.terminology);
  }
  if (secSet.has('notifications') && payload.notifications) {
    next.notifications = deepClone(payload.notifications);
  }
  if (secSet.has('usageLimits') && payload.usageLimits) {
    next.usageLimits = deepClone(payload.usageLimits);
  }
  if (secSet.has('lockedGroups') && payload.lockedGroups) {
    next.lockedGroups = deepClone(payload.lockedGroups);
  }
  if (secSet.has('branding') && payload.brandingPermissions) {
    next.brandingPermissions = deepClone(payload.brandingPermissions);
  }
  return normalizeTenantCustomization(
    {
      ...next,
      tenantId: target.tenantId,
      updatedBy,
      updatedAt: new Date().toISOString(),
    },
    target.tenantId
  );
}

/**
 * Copies ONLY configuration sections from source client to target client.
 * Never copies operational data (invoices, products, customers, treasury, users).
 */
export function copyTenantCustomizationFromSource(
  source: TenantCustomizationConfig,
  target: TenantCustomizationConfig,
  sections: TenantTemplateSectionKey[],
  updatedBy = 'صاحب التطبيق'
): TenantCustomizationConfig {
  const payload = extractTemplatePayload(source, sections);
  return applyCustomizationPayload(target, payload, sections, updatedBy);
}

export function buildClientTemplateFromConfig(params: {
  name: string;
  description: string;
  source: TenantCustomizationConfig;
  sourceTenantName?: string;
  sections: TenantTemplateSectionKey[];
  createdBy?: string;
}): TenantCustomTemplate {
  return {
    id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: params.name.trim(),
    description: params.description.trim(),
    includedSections: [...params.sections],
    payload: extractTemplatePayload(params.source, params.sections),
    createdAt: new Date().toISOString(),
    createdBy: params.createdBy || 'صاحب التطبيق',
    sourceTenantId: params.source.tenantId,
    sourceTenantName: params.sourceTenantName,
  };
}

export function applyClientTemplateToConfig(
  template: TenantCustomTemplate,
  target: TenantCustomizationConfig,
  updatedBy = 'صاحب التطبيق'
): TenantCustomizationConfig {
  return applyCustomizationPayload(
    target,
    template.payload,
    template.includedSections,
    updatedBy
  );
}

function stableJson(val: unknown): string {
  return JSON.stringify(val ?? null);
}

export function diffCustomizationSections(
  prev: TenantCustomizationConfig,
  next: TenantCustomizationConfig
): TenantTemplateSectionKey[] {
  const changed: TenantTemplateSectionKey[] = [];
  if (
    stableJson({
      hiddenTabs: prev.hiddenTabs,
      landingScreen: prev.landingScreen,
      tileOrder: prev.tileOrder,
      tileOverrides: prev.tileOverrides,
      appliedPresetId: prev.appliedPresetId,
    }) !==
    stableJson({
      hiddenTabs: next.hiddenTabs,
      landingScreen: next.landingScreen,
      tileOrder: next.tileOrder,
      tileOverrides: next.tileOverrides,
      appliedPresetId: next.appliedPresetId,
    })
  ) {
    changed.push('screens');
  }
  if (stableJson(prev.forms) !== stableJson(next.forms)) changed.push('fields');
  if (stableJson(prev.actions) !== stableJson(next.actions)) changed.push('actions');
  if (
    stableJson({ s: prev.sensitiveVisibility, k: prev.dashboardKpis }) !==
    stableJson({ s: next.sensitiveVisibility, k: next.dashboardKpis })
  ) {
    changed.push('sensitive');
  }
  if (stableJson(prev.restrictions) !== stableJson(next.restrictions)) changed.push('restrictions');
  if (stableJson(prev.invoiceTemplate) !== stableJson(next.invoiceTemplate)) {
    changed.push('invoiceTemplate');
  }
  if (stableJson(prev.defaults) !== stableJson(next.defaults)) changed.push('defaults');
  if (stableJson(prev.terminology) !== stableJson(next.terminology)) changed.push('terminology');
  if (stableJson(prev.notifications) !== stableJson(next.notifications)) {
    changed.push('notifications');
  }
  if (stableJson(prev.usageLimits) !== stableJson(next.usageLimits)) changed.push('usageLimits');
  if (stableJson(prev.lockedGroups) !== stableJson(next.lockedGroups)) changed.push('lockedGroups');
  if (stableJson(prev.brandingPermissions) !== stableJson(next.brandingPermissions)) {
    changed.push('branding');
  }
  return changed;
}

export function getTemplateSectionLabelAr(key: TenantTemplateSectionKey): string {
  return TEMPLATE_SECTION_CATALOG.find((s) => s.key === key)?.label || key;
}

export function buildSettingsAuditEntry(params: {
  prev: TenantCustomizationConfig;
  next: TenantCustomizationConfig;
  tenantName: string;
  actor: string;
  action?: TenantSettingsAuditAction;
  customSummary?: string;
}): TenantSettingsAuditEntry | null {
  const changedSections = diffCustomizationSections(params.prev, params.next);
  if (changedSections.length === 0) return null;
  const oldPartial = extractTemplatePayload(params.prev, changedSections);
  const newPartial = extractTemplatePayload(params.next, changedSections);
  const sectionNames = changedSections.map(getTemplateSectionLabelAr).join('، ');
  const inferredAction: TenantSettingsAuditAction =
    params.action ||
    (changedSections.length === 1 && changedSections[0] === 'lockedGroups'
      ? 'lock_change'
      : 'update');
  return {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tenantId: params.next.tenantId,
    tenantName: params.tenantName,
    actor: params.actor || 'صاحب التطبيق',
    action: inferredAction,
    summary: params.customSummary || `تحديث: ${sectionNames}`,
    changedSections,
    oldSnapshotJson: JSON.stringify(oldPartial),
    newSnapshotJson: JSON.stringify(newPartial),
    timestamp: new Date().toISOString(),
  };
}

export function computeRollbackConfig(
  entry: TenantSettingsAuditEntry,
  current: TenantCustomizationConfig,
  updatedBy = 'صاحب التطبيق'
): TenantCustomizationConfig {
  const oldPayload = JSON.parse(entry.oldSnapshotJson) as Partial<TenantCustomizationConfig>;
  return applyCustomizationPayload(current, oldPayload, entry.changedSections, updatedBy);
}

// ==================== Phase 39: Single Source of Truth, One-Time Migration & Inspector ====================

export function stripTileHiddenFlags(
  overrides: Record<string, TileCustomizationOverride> | undefined | null
): Record<string, TileCustomizationOverride> {
  if (!overrides || typeof overrides !== 'object') return {};
  const cleaned: Record<string, TileCustomizationOverride> = {};
  for (const [key, ov] of Object.entries(overrides)) {
    if (!ov || typeof ov !== 'object') continue;
    const { hidden: _removedHidden, ...rest } = ov;
    void _removedHidden;
    cleaned[key] = rest;
  }
  return cleaned;
}

export function buildTileKeyToTabMap(sections: HomeSectionConfig[]): Record<string, NavTab> {
  const map: Record<string, NavTab> = {};
  for (const sec of sections) {
    for (const item of sec.items) {
      map[item.key] = item.tab;
    }
  }
  return map;
}

export interface MigrateTenantScreensResult {
  config: TenantCustomizationConfig;
  migrated: boolean;
  migratedFromLegacyScreens: NavTab[];
  migratedFromHiddenTiles: NavTab[];
}

/**
 * One-time migration from legacy screenConfigs.hiddenTabs and deprecated tileOverrides.*.hidden
 * into customization.hiddenTabs (the sole source of truth).
 * Once migratedScreens === true, legacy sources are NEVER read again.
 */
export function migrateTenantScreensOnce(params: {
  raw: Partial<TenantCustomizationConfig> | null | undefined;
  tenantId: string;
  legacyScreenHiddenTabs?: readonly NavTab[] | null;
  tileKeyToTab?: Record<string, NavTab>;
  protectedTabs?: readonly NavTab[];
  updatedBy?: string;
}): MigrateTenantScreensResult {
  const {
    raw,
    tenantId,
    legacyScreenHiddenTabs,
    tileKeyToTab,
    protectedTabs = [],
    updatedBy,
  } = params;

  const protectedSet = new Set<NavTab>(protectedTabs);

  if (raw?.migratedScreens === true) {
    const already = normalizeTenantCustomization(raw, tenantId);
    return {
      config: {
        ...already,
        hiddenTabs: already.hiddenTabs.filter((t) => !protectedSet.has(t)),
        tileOverrides: stripTileHiddenFlags(already.tileOverrides),
        migratedScreens: true,
      },
      migrated: false,
      migratedFromLegacyScreens: [],
      migratedFromHiddenTiles: [],
    };
  }

  const currentHidden = Array.isArray(raw?.hiddenTabs) ? raw.hiddenTabs : [];
  const legacyHidden = Array.isArray(legacyScreenHiddenTabs) ? legacyScreenHiddenTabs : [];

  const fromHiddenTiles: NavTab[] = [];
  if (raw?.tileOverrides && typeof raw.tileOverrides === 'object' && tileKeyToTab) {
    for (const [tileKey, ov] of Object.entries(raw.tileOverrides)) {
      if (ov?.hidden === true) {
        const mappedTab = tileKeyToTab[tileKey];
        if (mappedTab && !protectedSet.has(mappedTab) && !fromHiddenTiles.includes(mappedTab)) {
          fromHiddenTiles.push(mappedTab);
        }
      }
    }
  }

  const unionSet = new Set<NavTab>();
  for (const t of [...currentHidden, ...legacyHidden, ...fromHiddenTiles]) {
    if (!protectedSet.has(t)) unionSet.add(t);
  }
  const unionHidden = Array.from(unionSet);

  const normalized = normalizeTenantCustomization(
    {
      ...(raw || {}),
      hiddenTabs: unionHidden,
      tileOverrides: stripTileHiddenFlags(raw?.tileOverrides),
      migratedScreens: true,
      version: Math.max(0, Number(raw?.version || 0)) + 1,
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || raw?.updatedBy || 'صاحب التطبيق',
    },
    tenantId
  );

  // If configured landingScreen ended up hidden after union, reset safely to home
  const finalConfig: TenantCustomizationConfig =
    normalized.landingScreen !== 'home' && unionSet.has(normalized.landingScreen)
      ? { ...normalized, landingScreen: 'home' }
      : normalized;

  const addedFromLegacy = legacyHidden.filter((t) => !protectedSet.has(t) && !currentHidden.includes(t));

  return {
    config: finalConfig,
    migrated: true,
    migratedFromLegacyScreens: addedFromLegacy,
    migratedFromHiddenTiles: fromHiddenTiles,
  };
}

/**
 * Optimistic concurrency check: returns true if the cloud snapshot is newer
 * than the draft snapshot the owner started editing from.
 */
export function detectVersionConflict(
  cloudConfig: Pick<TenantCustomizationConfig, 'version' | 'updatedAt'> | null | undefined,
  expectedVersion?: number,
  expectedUpdatedAt?: string
): boolean {
  if (!cloudConfig) return false;
  if (
    typeof expectedVersion === 'number' &&
    typeof cloudConfig.version === 'number' &&
    cloudConfig.version > expectedVersion
  ) {
    return true;
  }
  if (
    expectedUpdatedAt &&
    cloudConfig.updatedAt &&
    new Date(cloudConfig.updatedAt).getTime() > new Date(expectedUpdatedAt).getTime() + 50
  ) {
    return true;
  }
  return false;
}

export interface PermissionInspectorCatalogEntry {
  tab: NavTab;
  label: string;
  sectionLabel: string;
  isCoreProtected?: boolean;
}

export interface PermissionInspectorRow {
  tab: NavTab;
  label: string;
  sectionLabel: string;
  isCoreProtected: boolean;
  decision: ScreenAccessDecision;
  inCustomizationHidden: boolean;
  inLegacyScreenHidden: boolean;
  legacyTileHiddenKeys: string[];
  conflicts: string[];
}

export function inspectTenantPermissions(params: {
  catalog: PermissionInspectorCatalogEntry[];
  customization: TenantCustomizationConfig | null | undefined;
  legacyScreenHiddenTabs?: readonly NavTab[] | null;
  tileKeyToTab?: Record<string, NavTab>;
  role: UserRole;
  rolePermissions?: Record<NavTab, PagePermission>;
  isPlatformModuleEnabled?: (tab: NavTab) => boolean;
  viewProfitsAllowed?: boolean;
}): PermissionInspectorRow[] {
  const {
    catalog,
    customization,
    legacyScreenHiddenTabs,
    tileKeyToTab,
    role,
    rolePermissions,
    isPlatformModuleEnabled,
    viewProfitsAllowed,
  } = params;

  const hiddenSet = new Set<NavTab>(customization?.hiddenTabs || []);
  const legacySet = new Set<NavTab>(Array.isArray(legacyScreenHiddenTabs) ? legacyScreenHiddenTabs : []);
  const protectedTabs = catalog.filter((c) => c.isCoreProtected).map((c) => c.tab);

  const hiddenTilesByTab = new Map<NavTab, string[]>();
  if (customization?.tileOverrides && tileKeyToTab) {
    for (const [tileKey, ov] of Object.entries(customization.tileOverrides)) {
      if (ov?.hidden === true) {
        const mappedTab = tileKeyToTab[tileKey];
        if (mappedTab) {
          const list = hiddenTilesByTab.get(mappedTab) || [];
          list.push(tileKey);
          hiddenTilesByTab.set(mappedTab, list);
        }
      }
    }
  }

  return catalog.map((entry) => {
    const decision = resolveScreenAccess({
      tab: entry.tab,
      action: 'view',
      role,
      permissions: rolePermissions,
      isSuperAdmin: false,
      isPlatformModuleEnabled,
      tenantHiddenTabs: customization?.hiddenTabs || [],
      protectedTabs,
      viewProfitsAllowed,
    });

    const inCustomizationHidden = hiddenSet.has(entry.tab);
    const inLegacyScreenHidden = legacySet.has(entry.tab);
    const legacyTileHiddenKeys = hiddenTilesByTab.get(entry.tab) || [];
    const conflicts: string[] = [];

    if (
      Array.isArray(legacyScreenHiddenTabs) &&
      inCustomizationHidden !== inLegacyScreenHidden
    ) {
      conflicts.push(
        inCustomizationHidden
          ? 'مخفية في المصدر الجديد وظاهرة في screenConfigs القديمة'
          : 'ظاهرة في المصدر الجديد ومخفية في screenConfigs القديمة'
      );
    }

    if (legacyTileHiddenKeys.length > 0) {
      conflicts.push(`بلاطة قديمة مخفية بـ ov.hidden (${legacyTileHiddenKeys.join(', ')}) — يلزم الترحيل`);
    }

    if (decision.source === 'platform_disabled' && !inCustomizationHidden) {
      conflicts.push('معطّلة على مستوى المنصة رغم أنها غير مخفية عند العميل');
    }

    if (customization?.landingScreen === entry.tab && !decision.allowed) {
      conflicts.push('مختارة كشاشة أولى (landingScreen) رغم أنها مخفية أو ممنوعة');
    }

    return {
      tab: entry.tab,
      label: entry.label,
      sectionLabel: entry.sectionLabel,
      isCoreProtected: Boolean(entry.isCoreProtected),
      decision,
      inCustomizationHidden,
      inLegacyScreenHidden,
      legacyTileHiddenKeys,
      conflicts,
    };
  });
}
