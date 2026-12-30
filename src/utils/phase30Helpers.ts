import {
  isOwnerEmail,
  isOwnerLoginAlias,
  OWNER_EMAIL,
} from '../config/ownerConfig';
import {
  buildInternalEmployeeEmail,
  normalizeShopCode,
} from './employeeSecurity';
import {
  KnownDeviceProfile,
  resolveEmailFromUsername,
} from './loginAndSectors';
import { CloudUser, UserInvite } from '../types/store';
import { sanitizeOwnerUrlNavigation } from './platformControl';

export const USERNAME_REQUIRES_SHOP_LINK_MESSAGE =
  'لتسجيل الدخول باسم المستخدم، يرجى فتح الرابط الخاص بمتجرك (مثال: ?shop=...) أو تسجيل الدخول باستخدام البريد الإلكتروني.';

export interface LoginIdentifierResolution {
  ok: boolean;
  isEmployeeUsernameLogin: boolean;
  isOwnerAlias?: boolean;
  resolvedEmail: string | null;
  resolvedTenantId: string;
  error?: string;
}

/**
 * Resolves a unified login identifier ("البريد الإلكتروني أو اسم المستخدم")
 * WITHOUT requiring the user to type a shop code field.
 * Owner username alias resolves ONLY to OWNER_EMAIL for Firebase Auth login —
 * owner privileges are NEVER granted from username (verified email only in Firestore rules).
 */
export function resolveLoginIdentifier(params: {
  rawIdentifier: string;
  urlShopCode?: string;
  savedDeviceShopCode?: string;
  knownProfile?: KnownDeviceProfile | null;
  cloudUsers?: CloudUser[];
  userInvites?: UserInvite[];
  ownerUsernameAlias?: string;
}): LoginIdentifierResolution {
  const clean = (params.rawIdentifier || '').trim();
  if (!clean) {
    return {
      ok: false,
      isEmployeeUsernameLogin: false,
      isOwnerAlias: false,
      resolvedEmail: null,
      resolvedTenantId: '',
    };
  }

  // Owner login by email OR username alias (always resolves to the single owner email in Firebase Auth)
  if (isOwnerLoginAlias(clean, params.ownerUsernameAlias)) {
    return {
      ok: true,
      isEmployeeUsernameLogin: false,
      isOwnerAlias: true,
      resolvedEmail: OWNER_EMAIL,
      resolvedTenantId: '',
    };
  }

  // Standard email login (client admin or invited user)
  if (clean.includes('@')) {
    return {
      ok: true,
      isEmployeeUsernameLogin: false,
      isOwnerAlias: false,
      resolvedEmail: clean.toLowerCase(),
      resolvedTenantId: normalizeShopCode(params.urlShopCode || params.savedDeviceShopCode || ''),
    };
  }

  // Employee username login — requires tenant identity from URL ?shop= or saved device profile
  const cleanTenant = normalizeShopCode(
    params.urlShopCode || params.savedDeviceShopCode || ''
  );

  const matchedEmail = resolveEmailFromUsername(
    clean,
    params.knownProfile || null,
    params.cloudUsers || [],
    params.userInvites || []
  );
  if (matchedEmail) {
    return {
      ok: true,
      isEmployeeUsernameLogin: true,
      isOwnerAlias: isOwnerEmail(matchedEmail),
      resolvedEmail: matchedEmail.toLowerCase(),
      resolvedTenantId: cleanTenant,
    };
  }

  if (!cleanTenant) {
    return {
      ok: false,
      isEmployeeUsernameLogin: true,
      isOwnerAlias: false,
      resolvedEmail: null,
      resolvedTenantId: '',
      error: USERNAME_REQUIRES_SHOP_LINK_MESSAGE,
    };
  }

  return {
    ok: true,
    isEmployeeUsernameLogin: true,
    isOwnerAlias: false,
    resolvedEmail: buildInternalEmployeeEmail(clean, cleanTenant),
    resolvedTenantId: cleanTenant,
  };
}

/**
 * Resolves a forgot-password input safely: if owner username alias or owner email is entered,
 * always targets the verified owner email in Firebase Auth.
 */
export function resolvePasswordResetEmail(
  rawIdentifier: string,
  ownerUsernameAlias?: string
): string | null {
  const clean = (rawIdentifier || '').trim();
  if (!clean) return null;
  if (isOwnerLoginAlias(clean, ownerUsernameAlias)) {
    return OWNER_EMAIL;
  }
  if (clean.includes('@') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return clean.toLowerCase();
  }
  return null;
}

/**
 * Determines whether the authenticated verified owner should see the
 * standalone full-screen Owner Panel directly (with zero operational app UI).
 */
export function shouldShowOwnerPanelOnly(
  isOwnerSuperAdmin: boolean,
  hasActiveImpersonation: boolean
): boolean {
  return Boolean(isOwnerSuperAdmin && !hasActiveImpersonation);
}

/**
 * Strict Owner Panel URL guard covering query params, hash, AND pathname (/owner).
 */
export function checkOwnerUrlAccess(
  pathname: string,
  search: string,
  hash: string,
  isOwnerSuperAdmin: boolean
): {
  blockedAttempt: boolean;
  requestedOwner: boolean;
  cleanedRelativeUrl: string;
} {
  const pathClean = (pathname || '').trim().toLowerCase().replace(/\/+$/, '');
  const pathRequestsOwner =
    pathClean === '/owner' ||
    pathClean === '/owner-panel' ||
    pathClean === '/ownerpanel' ||
    pathClean === '/owner-console' ||
    pathClean.startsWith('/owner/');

  const baseCheck = sanitizeOwnerUrlNavigation(search, hash, isOwnerSuperAdmin);
  const requestedOwner = baseCheck.requestedOwner || pathRequestsOwner;

  if (!requestedOwner || isOwnerSuperAdmin) {
    return {
      blockedAttempt: false,
      requestedOwner,
      cleanedRelativeUrl: baseCheck.cleanedRelativeUrl,
    };
  }

  return {
    blockedAttempt: true,
    requestedOwner: true,
    cleanedRelativeUrl: pathRequestsOwner ? '/' : baseCheck.cleanedRelativeUrl,
  };
}

export interface QuickTrialClientInput {
  storeName: string;
  contactName?: string;
  email: string;
  password: string;
  phone?: string;
  activity: string;
  businessProfileId?: string;
  trialDays: number;
  includeDemoData: boolean;
}

export interface QuickTrialValidationResult {
  ok: boolean;
  error?: string;
  cleanEmail: string;
  cleanStoreName: string;
  cleanTrialDays: number;
}

export function validateQuickTrialClientInput(
  input: QuickTrialClientInput
): QuickTrialValidationResult {
  const cleanStoreName = (input.storeName || '').trim();
  const cleanEmail = (input.email || '').trim().toLowerCase();
  const password = input.password || '';
  const cleanTrialDays = Math.min(365, Math.max(1, Math.round(Number(input.trialDays) || 14)));

  if (cleanStoreName.length < 2) {
    return {
      ok: false,
      error: 'يرجى إدخال اسم المتجر التجريبي (حرفين على الأقل).',
      cleanEmail,
      cleanStoreName,
      cleanTrialDays,
    };
  }

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      error: 'يرجى إدخال بريد إلكتروني صحيح لحساب العميل التجريبي.',
      cleanEmail,
      cleanStoreName,
      cleanTrialDays,
    };
  }

  if (isOwnerEmail(cleanEmail)) {
    return {
      ok: false,
      error: 'لا يمكن استخدام بريد المالك لإنشاء عميل تجريبي. أدخل بريداً إلكترونياً آخر.',
      cleanEmail,
      cleanStoreName,
      cleanTrialDays,
    };
  }

  if (cleanEmail.endsWith('.internal')) {
    return {
      ok: false,
      error: 'يرجى إدخال بريد إلكتروني عادي للعميل التجريبي.',
      cleanEmail,
      cleanStoreName,
      cleanTrialDays,
    };
  }

  if (password.length < 8) {
    return {
      ok: false,
      error: 'كلمة المرور يجب أن لا تقل عن 8 أحرف.',
      cleanEmail,
      cleanStoreName,
      cleanTrialDays,
    };
  }

  return {
    ok: true,
    cleanEmail,
    cleanStoreName,
    cleanTrialDays,
  };
}
