import { PrimaryAccentColor, StoreSettings } from '../types/store';
import {
  TenantBrandingAuditEntry,
  TenantBrandingAuditStatus,
  TenantBrandingFieldKey,
  TenantBrandingPendingChange,
  TenantBrandingPermissionsConfig,
  TenantBrandingValuesSnapshot,
  TenantCustomizationConfig,
} from '../types/tenantCustomization';

export const MAX_LOGO_UPLOAD_BYTES = 1024 * 1024; // 1 MB
export const MAX_COMPRESSED_LOGO_DATA_URL_LEN = 140_000;
export const LOGO_OUTPUT_SIZE_PX = 256;
export const MAX_BRANDING_AUDIT_ENTRIES = 50;

export const BRANDING_FIELD_META: {
  key: TenantBrandingFieldKey;
  permKey:
    | 'allowStoreName'
    | 'allowStoreSubtitle'
    | 'allowLogoUrl'
    | 'allowPrimaryAccent'
    | 'allowPhoneAndAddress';
  label: string;
  description: string;
}[] = [
  {
    key: 'storeName',
    permKey: 'allowStoreName',
    label: 'اسم المحل / المتجر',
    description: 'يظهر في الشريط العلوي، شاشة الدخول، الفاتورة، التقارير، وعنوان التبويب',
  },
  {
    key: 'storeSubtitle',
    permKey: 'allowStoreSubtitle',
    label: 'الوصف المختصر',
    description: 'النص التعريفي أسفل اسم المحل في الشريط العلوي وشاشة الدخول',
  },
  {
    key: 'logoUrl',
    permKey: 'allowLogoUrl',
    label: 'الشعار (Logo)',
    description: 'رفع شعار PNG/JPG/SVG (حتى 1MB) مع ضغط وقص تلقائي وأيقونة PWA',
  },
  {
    key: 'primaryAccent',
    permKey: 'allowPrimaryAccent',
    label: 'اللون الرئيسي',
    description: 'اختيار لون الأزرار والعناصر النشطة داخل تطبيق العميل فقط',
  },
  {
    key: 'phoneAndAddress',
    permKey: 'allowPhoneAndAddress',
    label: 'رقم الهاتف والعنوان',
    description: 'بيانات التواصل المطبوعة في رأس الفاتورة والتقارير وكشف الحساب',
  },
];

export interface EffectiveBrandingLockState {
  permissions: TenantBrandingPermissionsConfig;
  lockStoreName: boolean;
  lockStoreSubtitle: boolean;
  lockLogoUrl: boolean;
  lockPrimaryAccent: boolean;
  lockPhoneAndAddress: boolean;
  anyFieldUnlocked: boolean;
  allFieldsLocked: boolean;
  requireOwnerApproval: boolean;
  showPoweredBy: boolean;
}

export function buildDefaultBrandingPermissions(
  globalLockBrandingDefault = true
): TenantBrandingPermissionsConfig {
  const allow = !globalLockBrandingDefault;
  return {
    allowStoreName: allow,
    allowStoreSubtitle: allow,
    allowLogoUrl: allow,
    allowPrimaryAccent: allow,
    allowPhoneAndAddress: allow,
    requireOwnerApproval: false,
    showPoweredBy: true,
  };
}

export function normalizeBrandingPermissions(
  raw: Partial<TenantBrandingPermissionsConfig> | null | undefined,
  globalLockBrandingDefault = true
): TenantBrandingPermissionsConfig {
  const base = buildDefaultBrandingPermissions(globalLockBrandingDefault);
  if (!raw || typeof raw !== 'object') return base;
  return {
    allowStoreName:
      typeof raw.allowStoreName === 'boolean' ? raw.allowStoreName : base.allowStoreName,
    allowStoreSubtitle:
      typeof raw.allowStoreSubtitle === 'boolean'
        ? raw.allowStoreSubtitle
        : base.allowStoreSubtitle,
    allowLogoUrl:
      typeof raw.allowLogoUrl === 'boolean' ? raw.allowLogoUrl : base.allowLogoUrl,
    allowPrimaryAccent:
      typeof raw.allowPrimaryAccent === 'boolean'
        ? raw.allowPrimaryAccent
        : base.allowPrimaryAccent,
    allowPhoneAndAddress:
      typeof raw.allowPhoneAndAddress === 'boolean'
        ? raw.allowPhoneAndAddress
        : base.allowPhoneAndAddress,
    requireOwnerApproval: Boolean(raw.requireOwnerApproval),
    showPoweredBy:
      typeof raw.showPoweredBy === 'boolean' ? raw.showPoweredBy : true,
  };
}

export function areAllBrandingFieldsLocked(
  perms: TenantBrandingPermissionsConfig
): boolean {
  return (
    !perms.allowStoreName &&
    !perms.allowStoreSubtitle &&
    !perms.allowLogoUrl &&
    !perms.allowPrimaryAccent &&
    !perms.allowPhoneAndAddress
  );
}

/**
 * Resolves per-field branding locks strictly for a single tenant.
 * Priority:
 * 1) Verified Owner Super Admin -> never locked
 * 2) Per-client `config.brandingPermissions` -> single source of truth
 * 3) Legacy `config.lockedGroups.branding === true` (without explicit permissions) -> all locked
 * 4) Global `lockBranding` -> default fallback ONLY when client has no explicit config
 */
export function resolveEffectiveBrandingLocks(
  config: TenantCustomizationConfig | null | undefined,
  globalLockBranding = true,
  isOwnerSuperAdmin = false
): EffectiveBrandingLockState {
  if (isOwnerSuperAdmin) {
    return {
      permissions: {
        allowStoreName: true,
        allowStoreSubtitle: true,
        allowLogoUrl: true,
        allowPrimaryAccent: true,
        allowPhoneAndAddress: true,
        requireOwnerApproval: false,
        showPoweredBy:
          config?.brandingPermissions?.showPoweredBy !== undefined
            ? config.brandingPermissions.showPoweredBy
            : true,
      },
      lockStoreName: false,
      lockStoreSubtitle: false,
      lockLogoUrl: false,
      lockPrimaryAccent: false,
      lockPhoneAndAddress: false,
      anyFieldUnlocked: true,
      allFieldsLocked: false,
      requireOwnerApproval: false,
      showPoweredBy:
        config?.brandingPermissions?.showPoweredBy !== undefined
          ? config.brandingPermissions.showPoweredBy
          : true,
    };
  }

  let permissions: TenantBrandingPermissionsConfig;
  if (config?.brandingPermissions) {
    permissions = normalizeBrandingPermissions(
      config.brandingPermissions,
      globalLockBranding
    );
  } else if (config?.lockedGroups?.branding === true) {
    permissions = buildDefaultBrandingPermissions(true);
  } else if (config?.lockedGroups?.branding === false) {
    permissions = buildDefaultBrandingPermissions(false);
  } else {
    permissions = buildDefaultBrandingPermissions(globalLockBranding);
  }

  const lockStoreName = !permissions.allowStoreName;
  const lockStoreSubtitle = !permissions.allowStoreSubtitle;
  const lockLogoUrl = !permissions.allowLogoUrl;
  const lockPrimaryAccent = !permissions.allowPrimaryAccent;
  const lockPhoneAndAddress = !permissions.allowPhoneAndAddress;
  const anyFieldUnlocked =
    !lockStoreName ||
    !lockStoreSubtitle ||
    !lockLogoUrl ||
    !lockPrimaryAccent ||
    !lockPhoneAndAddress;

  return {
    permissions,
    lockStoreName,
    lockStoreSubtitle,
    lockLogoUrl,
    lockPrimaryAccent,
    lockPhoneAndAddress,
    anyFieldUnlocked,
    allFieldsLocked: !anyFieldUnlocked,
    requireOwnerApproval: Boolean(permissions.requireOwnerApproval),
    showPoweredBy: permissions.showPoweredBy !== false,
  };
}

export function extractBrandingSnapshot(
  settings: Pick<
    StoreSettings,
    'storeName' | 'storeSubtitle' | 'logoUrl' | 'primaryAccent' | 'phone' | 'address'
  >
): TenantBrandingValuesSnapshot {
  return {
    storeName: String(settings.storeName || ''),
    storeSubtitle: String(settings.storeSubtitle || ''),
    logoUrl: String(settings.logoUrl || ''),
    primaryAccent: (settings.primaryAccent || 'blue') as PrimaryAccentColor,
    phone: String(settings.phone || ''),
    address: String(settings.address || ''),
  };
}

/**
 * Strips changes to any branding field that is locked for this client.
 */
export function filterAllowedBrandingUpdates(
  prev: StoreSettings,
  next: StoreSettings,
  lockState: EffectiveBrandingLockState
): StoreSettings {
  return {
    ...next,
    storeName: lockState.lockStoreName ? prev.storeName : next.storeName,
    storeSubtitle: lockState.lockStoreSubtitle
      ? prev.storeSubtitle
      : next.storeSubtitle,
    logoUrl: lockState.lockLogoUrl ? prev.logoUrl : next.logoUrl,
    primaryAccent: lockState.lockPrimaryAccent
      ? prev.primaryAccent
      : next.primaryAccent,
    phone: lockState.lockPhoneAndAddress ? prev.phone : next.phone,
    address: lockState.lockPhoneAndAddress ? prev.address : next.address,
  };
}

export interface BrandingDiffResult {
  changedFields: TenantBrandingFieldKey[];
  oldValues: TenantBrandingValuesSnapshot;
  newValues: TenantBrandingValuesSnapshot;
  summary: string;
}

function shortenLogoLabel(url?: string): string {
  if (!url) return 'الشعار الافتراضي';
  if (url.startsWith('data:image/svg')) return 'شعار SVG مخصص';
  if (url.startsWith('data:image/')) return 'شعار صورة مخصص';
  return url.slice(0, 40);
}

const ACCENT_LABEL_AR: Record<string, string> = {
  blue: 'أزرق ملكي',
  emerald: 'أخضر زمردي',
  indigo: 'نيلي',
  teal: 'تركوازي',
  amber: 'كهرماني',
  rose: 'عنابي',
};

export function formatBrandingValueLabel(
  field: keyof TenantBrandingValuesSnapshot | TenantBrandingFieldKey,
  value: unknown
): string {
  if (field === 'logoUrl') return shortenLogoLabel(typeof value === 'string' ? value : '');
  if (field === 'primaryAccent') {
    const key = typeof value === 'string' ? value : 'blue';
    return ACCENT_LABEL_AR[key] || key;
  }
  const str = String(value ?? '').trim();
  return str || '(فارغ)';
}

export function diffBrandingValues(
  prev: TenantBrandingValuesSnapshot,
  next: TenantBrandingValuesSnapshot
): BrandingDiffResult {
  const changedFields: TenantBrandingFieldKey[] = [];
  const oldValues: TenantBrandingValuesSnapshot = {};
  const newValues: TenantBrandingValuesSnapshot = {};
  const parts: string[] = [];

  if ((prev.storeName || '') !== (next.storeName || '')) {
    changedFields.push('storeName');
    oldValues.storeName = prev.storeName || '';
    newValues.storeName = next.storeName || '';
    parts.push(`الاسم: "${prev.storeName || '—'}" ← "${next.storeName || '—'}"`);
  }
  if ((prev.storeSubtitle || '') !== (next.storeSubtitle || '')) {
    changedFields.push('storeSubtitle');
    oldValues.storeSubtitle = prev.storeSubtitle || '';
    newValues.storeSubtitle = next.storeSubtitle || '';
    parts.push(`الوصف: "${prev.storeSubtitle || '—'}" ← "${next.storeSubtitle || '—'}"`);
  }
  if ((prev.logoUrl || '') !== (next.logoUrl || '')) {
    changedFields.push('logoUrl');
    oldValues.logoUrl = prev.logoUrl || '';
    newValues.logoUrl = next.logoUrl || '';
    parts.push(`الشعار: ${shortenLogoLabel(prev.logoUrl)} ← ${shortenLogoLabel(next.logoUrl)}`);
  }
  if ((prev.primaryAccent || 'blue') !== (next.primaryAccent || 'blue')) {
    changedFields.push('primaryAccent');
    oldValues.primaryAccent = prev.primaryAccent || 'blue';
    newValues.primaryAccent = next.primaryAccent || 'blue';
    parts.push(
      `اللون: ${formatBrandingValueLabel('primaryAccent', prev.primaryAccent)} ← ${formatBrandingValueLabel('primaryAccent', next.primaryAccent)}`
    );
  }
  const phoneChanged = (prev.phone || '') !== (next.phone || '');
  const addressChanged = (prev.address || '') !== (next.address || '');
  if (phoneChanged || addressChanged) {
    changedFields.push('phoneAndAddress');
    if (phoneChanged) {
      oldValues.phone = prev.phone || '';
      newValues.phone = next.phone || '';
      parts.push(`الهاتف: "${prev.phone || '—'}" ← "${next.phone || '—'}"`);
    }
    if (addressChanged) {
      oldValues.address = prev.address || '';
      newValues.address = next.address || '';
      parts.push(`العنوان: "${prev.address || '—'}" ← "${next.address || '—'}"`);
    }
  }

  return {
    changedFields,
    oldValues,
    newValues,
    summary: parts.join(' | '),
  };
}

export function buildBrandingPendingChange(params: {
  tenantId: string;
  tenantName: string;
  requestedBy: string;
  diff: BrandingDiffResult;
  nowIso?: string;
}): TenantBrandingPendingChange {
  const nowIso = params.nowIso || new Date().toISOString();
  return {
    id: `brp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    tenantId: params.tenantId,
    tenantName: params.tenantName,
    requestedBy: params.requestedBy,
    requestedAt: nowIso,
    oldValues: params.diff.oldValues,
    newValues: params.diff.newValues,
    changedFields: params.diff.changedFields,
    status: 'pending',
  };
}

export function buildBrandingAuditEntry(params: {
  tenantId: string;
  tenantName: string;
  actor: string;
  diff: BrandingDiffResult;
  status: TenantBrandingAuditStatus;
  summaryOverride?: string;
  nowIso?: string;
}): TenantBrandingAuditEntry {
  const nowIso = params.nowIso || new Date().toISOString();
  return {
    id: `bra_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    tenantId: params.tenantId,
    tenantName: params.tenantName,
    actor: params.actor,
    changedFields: params.diff.changedFields,
    oldValues: params.diff.oldValues,
    newValues: params.diff.newValues,
    summary: params.summaryOverride || params.diff.summary || 'تعديل هوية المحل',
    timestamp: nowIso,
    status: params.status,
  };
}

export function mergeBrandingSnapshotIntoSettings(
  settings: StoreSettings,
  snapshot: TenantBrandingValuesSnapshot
): StoreSettings {
  return {
    ...settings,
    ...(snapshot.storeName !== undefined ? { storeName: snapshot.storeName } : {}),
    ...(snapshot.storeSubtitle !== undefined
      ? { storeSubtitle: snapshot.storeSubtitle }
      : {}),
    ...(snapshot.logoUrl !== undefined ? { logoUrl: snapshot.logoUrl } : {}),
    ...(snapshot.primaryAccent !== undefined
      ? { primaryAccent: snapshot.primaryAccent }
      : {}),
    ...(snapshot.phone !== undefined ? { phone: snapshot.phone } : {}),
    ...(snapshot.address !== undefined ? { address: snapshot.address } : {}),
  };
}

export function applyBrandingAuditRollback(
  current: TenantBrandingValuesSnapshot,
  entry: TenantBrandingAuditEntry
): TenantBrandingValuesSnapshot {
  return {
    ...current,
    ...(entry.oldValues.storeName !== undefined
      ? { storeName: entry.oldValues.storeName }
      : {}),
    ...(entry.oldValues.storeSubtitle !== undefined
      ? { storeSubtitle: entry.oldValues.storeSubtitle }
      : {}),
    ...(entry.oldValues.logoUrl !== undefined ? { logoUrl: entry.oldValues.logoUrl } : {}),
    ...(entry.oldValues.primaryAccent !== undefined
      ? { primaryAccent: entry.oldValues.primaryAccent }
      : {}),
    ...(entry.oldValues.phone !== undefined ? { phone: entry.oldValues.phone } : {}),
    ...(entry.oldValues.address !== undefined ? { address: entry.oldValues.address } : {}),
  };
}

export function appendBrandingAuditCapped(
  list: TenantBrandingAuditEntry[] | undefined,
  entry: TenantBrandingAuditEntry
): TenantBrandingAuditEntry[] {
  return [entry, ...(Array.isArray(list) ? list : [])].slice(
    0,
    MAX_BRANDING_AUDIT_ENTRIES
  );
}

// ==================== Logo Validation, SVG Sanitization & Auto-Crop Compression ====================

const ALLOWED_LOGO_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/svg+xml',
]);

export function validateLogoFileMeta(file: {
  name?: string;
  type?: string;
  size: number;
}): { ok: boolean; kind?: 'raster' | 'svg'; error?: string } {
  const nameLower = String(file.name || '').toLowerCase();
  const mimeLower = String(file.type || '').toLowerCase();
  const isSvg = mimeLower === 'image/svg+xml' || nameLower.endsWith('.svg');
  const isRaster =
    mimeLower === 'image/png' ||
    mimeLower === 'image/jpeg' ||
    mimeLower === 'image/jpg' ||
    nameLower.endsWith('.png') ||
    nameLower.endsWith('.jpg') ||
    nameLower.endsWith('.jpeg');

  if (!isSvg && !isRaster && !ALLOWED_LOGO_MIME.has(mimeLower)) {
    return {
      ok: false,
      error: 'يرجى اختيار ملف صورة صالح بصيغة PNG أو JPG أو SVG فقط.',
    };
  }
  if (file.size > MAX_LOGO_UPLOAD_BYTES) {
    return {
      ok: false,
      error: 'حجم ملف الشعار يتجاوز الحد الأقصى المسموح (1 ميجابايت).',
    };
  }
  return { ok: true, kind: isSvg ? 'svg' : 'raster' };
}

export function sanitizeSvgMarkup(rawSvg: string): string {
  return rawSvg
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '');
}

/**
 * Validates, center-crops (1:1 square), resizes to max 256×256, and compresses
 * a PNG/JPG/SVG logo file into a compact data URL suitable for Firestore & PWA icons.
 */
export async function processLogoUploadFile(file: File): Promise<{
  ok: boolean;
  dataUrl?: string;
  originalBytes: number;
  finalBytes?: number;
  cropped?: boolean;
  error?: string;
}> {
  const check = validateLogoFileMeta(file);
  if (!check.ok) {
    return { ok: false, originalBytes: file.size, error: check.error };
  }

  if (check.kind === 'svg') {
    const rawText = await file.text();
    if (!rawText.includes('<svg')) {
      return {
        ok: false,
        originalBytes: file.size,
        error: 'ملف SVG غير صالح.',
      };
    }
    const cleanSvg = sanitizeSvgMarkup(rawText);
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleanSvg)}`;
    if (encoded.length > MAX_COMPRESSED_LOGO_DATA_URL_LEN) {
      return {
        ok: false,
        originalBytes: file.size,
        error: 'ملف SVG معقّد وكبير جداً بعد المعالجة — استخدم شعاراً أبسط أو بصيغة PNG/JPG.',
      };
    }
    return {
      ok: true,
      dataUrl: encoded,
      originalBytes: file.size,
      finalBytes: encoded.length,
      cropped: false,
    };
  }

  // Raster PNG/JPG: center-crop to square and compress via Canvas
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      return {
        ok: false,
        originalBytes: file.size,
        error: 'أبعاد الصورة غير صالحة.',
      };
    }

    const side = Math.min(natW, natH);
    const sx = Math.floor((natW - side) / 2);
    const sy = Math.floor((natH - side) / 2);
    const targetSide = Math.min(LOGO_OUTPUT_SIZE_PX, Math.max(64, side));

    const canvas = document.createElement('canvas');
    canvas.width = targetSide;
    canvas.height = targetSide;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        ok: false,
        originalBytes: file.size,
        error: 'تعذر تهيئة معالج الصور في المتصفح.',
      };
    }
    ctx.clearRect(0, 0, targetSide, targetSide);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSide, targetSide);

    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > MAX_COMPRESSED_LOGO_DATA_URL_LEN) {
      dataUrl = canvas.toDataURL('image/webp', 0.85);
    }
    if (dataUrl.length > MAX_COMPRESSED_LOGO_DATA_URL_LEN) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    }
    if (dataUrl.length > MAX_COMPRESSED_LOGO_DATA_URL_LEN) {
      canvas.width = 160;
      canvas.height = 160;
      const ctx2 = canvas.getContext('2d');
      ctx2?.drawImage(img, sx, sy, side, side, 0, 0, 160, 160);
      dataUrl = canvas.toDataURL('image/webp', 0.78);
    }
    if (dataUrl.length > MAX_COMPRESSED_LOGO_DATA_URL_LEN) {
      return {
        ok: false,
        originalBytes: file.size,
        error: 'تعذر ضغط الشعار للحجم المطلوب للمزامنة السحابية.',
      };
    }

    return {
      ok: true,
      dataUrl,
      originalBytes: file.size,
      finalBytes: Math.round(dataUrl.length * 0.75),
      cropped: natW !== natH,
    };
  } catch {
    return {
      ok: false,
      originalBytes: file.size,
      error: 'تعذر معالجة صورة الشعار، يرجى اختيار ملف آخر.',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function isAccentColorValue(val: unknown): val is PrimaryAccentColor {
  return (
    val === 'blue' ||
    val === 'emerald' ||
    val === 'indigo' ||
    val === 'teal' ||
    val === 'amber' ||
    val === 'rose'
  );
}
