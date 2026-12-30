/**
 * Phase 46: Strict Tenant & User Scoped Storage Utility
 *
 * Guarantees that every preference, UI setting, or cache key stored in localStorage / sessionStorage
 * is isolated by `tenantId` and (when user-specific) `uid`.
 *
 * In Preview / "View As" (impersonation) mode, ALL writes are hard no-ops so the owner inspecting
 * Client A or Client B can never pollute any client's localStorage or the platform's own preferences.
 */

import {
  AppDensity,
  AppFontFamily,
  APP_SCALE_MAX,
  APP_SCALE_MIN,
  applyAppearanceToDocument,
  clampScale,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
} from './appearance';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

export type AppUiLanguage = 'ar' | 'en';
export type AppUiFontFamily = AppFontFamily;
export type AppUiScale = number;

export interface UserUiPreferences {
  darkMode?: boolean;
  language?: AppUiLanguage;
  numeralSystem?: 'arab' | 'latn';
  calendarType?: 'gregorian' | 'hijri';
  fontFamily?: AppUiFontFamily;
  fontScale?: number;
  appScale?: number;
  density?: AppDensity;
  updatedAt?: string;
}

export const DEFAULT_USER_UI_PREFERENCES: UserUiPreferences = {
  language: 'ar',
  numeralSystem: 'latn',
  calendarType: 'gregorian',
  fontFamily: 'Cairo',
  fontScale: 1,
  appScale: 1,
  density: 'normal',
};

function sanitizeSegment(raw: string | null | undefined, fallback: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 96);
  return cleaned || fallback;
}

export function getBrowserLocalStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

/**
 * Builds a strictly isolated storage key scoped by `tenantId` and optionally `uid`.
 * Example:
 *   buildScopedStorageKey('almakhzan_ui_dark', 'cli_a', 'uid_1')
 *   => 'almakhzan_ui_dark__t_cli_a__u_uid_1'
 */
export function buildScopedStorageKey(
  baseKey: string,
  tenantId: string | null | undefined,
  uid?: string | null | undefined
): string {
  const safeBase = sanitizeSegment(baseKey, 'pref');
  const safeTenant = sanitizeSegment(tenantId, 'global');
  if (uid) {
    const safeUid = sanitizeSegment(uid, 'anon');
    return `${safeBase}__t_${safeTenant}__u_${safeUid}`;
  }
  return `${safeBase}__t_${safeTenant}`;
}

export function buildUserScopedStorageKey(
  baseKey: string,
  uid: string | null | undefined
): string {
  const safeBase = sanitizeSegment(baseKey, 'pref');
  const safeUid = sanitizeSegment(uid, 'anon');
  return `${safeBase}__u_${safeUid}`;
}

export function readScopedItem(
  baseKey: string,
  tenantId: string | null | undefined,
  uid?: string | null | undefined,
  storage: StorageLike | null = getBrowserLocalStorage()
): string | null {
  if (!storage || !tenantId) return null;
  try {
    return storage.getItem(buildScopedStorageKey(baseKey, tenantId, uid));
  } catch {
    return null;
  }
}

export function writeScopedItem(
  baseKey: string,
  value: string,
  tenantId: string | null | undefined,
  uid?: string | null | undefined,
  options?: { isPreview?: boolean; storage?: StorageLike | null }
): boolean {
  // Hard guard: preview / impersonation ("شاهد كـ") must NEVER write any preference or cache.
  if (options?.isPreview) return false;
  if (!tenantId) return false;
  const storage = options?.storage ?? getBrowserLocalStorage();
  if (!storage) return false;
  try {
    storage.setItem(buildScopedStorageKey(baseKey, tenantId, uid), value);
    return true;
  } catch {
    return false;
  }
}

export function removeScopedItem(
  baseKey: string,
  tenantId: string | null | undefined,
  uid?: string | null | undefined,
  storage: StorageLike | null = getBrowserLocalStorage()
): void {
  if (!storage || !tenantId) return;
  try {
    storage.removeItem(buildScopedStorageKey(baseKey, tenantId, uid));
  } catch {
    // ignore
  }
}

export function normalizeUserUiPreferences(
  raw: Partial<UserUiPreferences> | null | undefined
): UserUiPreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_USER_UI_PREFERENCES };
  const validLangs: AppUiLanguage[] = ['ar', 'en'];
  const validFonts: AppUiFontFamily[] = [
    'Cairo',
    'Tajawal',
    'Almarai',
    'Noto Kufi Arabic',
    'Amiri',
    'system',
  ];
  const validDensities: AppDensity[] = ['compact', 'normal', 'comfortable'];
  return {
    ...(typeof raw.darkMode === 'boolean' ? { darkMode: raw.darkMode } : {}),
    language: validLangs.includes(raw.language as AppUiLanguage)
      ? (raw.language as AppUiLanguage)
      : 'ar',
    numeralSystem: raw.numeralSystem === 'arab' ? 'arab' : 'latn',
    calendarType: raw.calendarType === 'hijri' ? 'hijri' : 'gregorian',
    fontFamily: validFonts.includes(raw.fontFamily as AppUiFontFamily)
      ? (raw.fontFamily as AppUiFontFamily)
      : 'Cairo',
    fontScale: clampScale(raw.fontScale, FONT_SCALE_MIN, FONT_SCALE_MAX, 1),
    appScale: clampScale(raw.appScale, APP_SCALE_MIN, APP_SCALE_MAX, 1),
    density: validDensities.includes(raw.density as AppDensity)
      ? (raw.density as AppDensity)
      : 'normal',
    ...(typeof raw.updatedAt === 'string' && raw.updatedAt
      ? { updatedAt: raw.updatedAt }
      : {}),
  };
}

/**
 * Legacy unscoped keys that could leak state across clients on a shared browser.
 * Safe to purge on logout or tenant switch (NEVER deletes another tenant's scoped data).
 */
export const LEGACY_UNSCOPED_SESSION_KEYS = [
  'almakhzan_cred_notice_seen_at_v1',
  'almakhzan_perk_notice_seen_at_v1',
  'almakhzan_onboarding_done_v1',
  'almakhzan_preview_online_orders_v1',
] as const;

export function clearLegacyUnscopedSessionKeys(
  storage: StorageLike | null = getBrowserLocalStorage()
): void {
  if (!storage) return;
  for (const key of LEGACY_UNSCOPED_SESSION_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

/**
 * Applies user UI preferences (`fontFamily`, `appScale`, `language` dir/lang) safely to document root.
 */
export function applyUserUiPreferencesToDocument(
  prefs: UserUiPreferences | null | undefined
): void {
  if (typeof document === 'undefined') return;
  const clean = normalizeUserUiPreferences(prefs);
  applyAppearanceToDocument({
    fontFamily: clean.fontFamily,
    fontScale: clean.fontScale,
    appScale: clean.appScale,
    density: clean.density,
  });
  if (clean.language) {
    document.documentElement.setAttribute('data-lang', clean.language);
    document.documentElement.setAttribute('lang', clean.language);
    document.documentElement.setAttribute('dir', clean.language === 'en' ? 'ltr' : 'rtl');
  }
  if (clean.numeralSystem) {
    document.documentElement.setAttribute('data-numerals', clean.numeralSystem);
  }
  if (clean.calendarType) {
    document.documentElement.setAttribute('data-calendar', clean.calendarType);
  }
}
