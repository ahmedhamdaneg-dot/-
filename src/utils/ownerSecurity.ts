import {
  OwnerAuditEntry,
  OwnerLoginEntry,
  OwnerVaultState,
} from '../types/platform';

const DEFAULT_PBKDF2_ITERATIONS = 120000;

export const DEFAULT_OWNER_USERNAME = 'platform_owner';

const OWNER_USERNAME_PATTERN = /^[a-zA-Z0-9._@-]{3,64}$/;

export function validateOwnerUsername(raw: string): {
  valid: boolean;
  normalized: string;
  errorMessage?: string;
} {
  const normalized = raw.trim();
  if (normalized.length < 3 || normalized.length > 64) {
    return {
      valid: false,
      normalized,
      errorMessage: 'يجب أن يتراوح اسم المستخدم بين 3 و64 حرفاً.',
    };
  }
  if (!OWNER_USERNAME_PATTERN.test(normalized)) {
    return {
      valid: false,
      normalized,
      errorMessage:
        'اسم المستخدم يجب أن يحتوي على حروف إنجليزية أو أرقام أو الرموز (. _ - @) فقط بدون مسافات.',
    };
  }
  return { valid: true, normalized };
}

export function buildInitialOwnerVault(): OwnerVaultState {
  return {
    username: DEFAULT_OWNER_USERNAME,
    passwordSalt: '',
    passwordHash: '',
    iterations: 0,
    mustChangePassword: false,
    failedAttempts: 0,
    sessionVersion: 1,
    loginHistory: [],
    activationCodes: [],
  };
}

function getSubtleCrypto(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) {
    throw new Error('WEB_CRYPTO_UNAVAILABLE');
  }
  return c.subtle;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateRandomHex(byteLength = 16): string {
  const arr = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(arr);
  return toHex(arr);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function hashPbkdf2Password(
  password: string,
  saltHex?: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS
): Promise<{ saltHex: string; hashHex: string; iterations: number }> {
  const subtle = getSubtleCrypto();
  const salt = saltHex || generateRandomHex(16);
  const enc = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    saltHex: salt,
    hashHex: toHex(new Uint8Array(bits)),
    iterations,
  };
}

export async function verifyPbkdf2Password(
  password: string,
  saltHex: string,
  expectedHashHex: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS
): Promise<boolean> {
  if (!password || !saltHex || !expectedHashHex) return false;
  const derived = await hashPbkdf2Password(password, saltHex, iterations);
  return timingSafeEqualHex(derived.hashHex, expectedHashHex);
}

export async function sha256Hex(value: string): Promise<string> {
  const subtle = getSubtleCrypto();
  const bytes = new TextEncoder().encode(value);
  const digest = await subtle.digest('SHA-256', bytes);
  return toHex(new Uint8Array(digest));
}

export function normalizeActivationCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatActivationCodeDisplay(cleanOrRaw: string): string {
  const clean = normalizeActivationCode(cleanOrRaw);
  const parts: string[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    parts.push(clean.slice(i, i + 4));
  }
  return parts.join('-');
}

export function maskActivationCode(rawCode: string): string {
  const clean = normalizeActivationCode(rawCode);
  if (clean.length <= 4) return '****';
  const head = clean.slice(0, 3);
  const tail = clean.slice(-4);
  return `${head}-****-****-${tail}`;
}

export function generateActivationCodeString(prefix = 'ALM'): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let body = '';
  for (let i = 0; i < bytes.length; i++) {
    body += alphabet[bytes[i] % alphabet.length];
  }
  return `${prefix}-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  valid: boolean;
  hints: string[];
}

export function evaluatePasswordStrength(
  password: string,
  minLength = 8,
  requireStrong = true
): PasswordStrengthResult {
  const hints: string[] = [];
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  const longEnough = password.length >= minLength;

  if (!longEnough) hints.push(`يجب أن لا تقل عن ${minLength} أحرف`);
  if (!hasUpper) hints.push('أضف حرفاً إنجليزياً كبيراً (A-Z)');
  if (!hasLower) hints.push('أضف حرفاً إنجليزياً صغيراً (a-z)');
  if (!hasDigit) hints.push('أضف رقماً واحداً على الأقل');
  if (!hasSpecial) hints.push('أضف رمزاً خاصاً مثل (@ # $ % !)');

  const checksPassed = [longEnough, hasLower, hasUpper, hasDigit, hasSpecial].filter(
    Boolean
  ).length;

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  let label = 'ضعيفة جداً';
  if (password.length === 0) {
    score = 0;
    label = 'غير مدخلة';
  } else if (checksPassed <= 2) {
    score = 1;
    label = 'ضعيفة';
  } else if (checksPassed === 3) {
    score = 2;
    label = 'متوسطة';
  } else if (checksPassed === 4) {
    score = 3;
    label = 'قوية';
  } else {
    score = 4;
    label = 'ممتازة وقوية جداً';
  }

  const valid = requireStrong
    ? longEnough && hasUpper && hasLower && hasDigit && hasSpecial
    : longEnough;

  return { score, label, valid, hints };
}

export function detectDeviceSummary(): string {
  if (typeof navigator === 'undefined') return 'بيئة تشغيل غير متصفح';
  const ua = navigator.userAgent || '';
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Android/i.test(ua)
      ? 'Android'
      : /iPhone|iPad/i.test(ua)
        ? 'iOS'
        : /Mac OS X/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'جهاز غير معروف';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'متصفح';
  return `${browser} · ${os}`;
}

export interface OwnerAuthAttemptResult {
  ok: boolean;
  lockedRemainingSeconds?: number;
  errorMessage?: string;
  nextVault: OwnerVaultState;
  auditEntry: OwnerAuditEntry;
}

export async function verifyOwnerLoginAttempt(params: {
  vault: OwnerVaultState;
  usernameInput: string;
  passwordInput: string;
  nowMs: number;
  maxAttempts?: number;
  lockoutMinutes?: number;
}): Promise<OwnerAuthAttemptResult> {
  const {
    vault,
    usernameInput,
    passwordInput,
    nowMs,
    maxAttempts = 5,
    lockoutMinutes = 15,
  } = params;
  const nowIso = new Date(nowMs).toISOString();
  const deviceSummary = detectDeviceSummary();
  const userAgent =
    typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 180) : 'node';

  if (vault.lockedUntil) {
    const lockedMs = new Date(vault.lockedUntil).getTime();
    if (!Number.isNaN(lockedMs) && lockedMs > nowMs) {
      const remainingSec = Math.ceil((lockedMs - nowMs) / 1000);
      const remainingMin = Math.ceil(remainingSec / 60);
      const loginEntry: OwnerLoginEntry = {
        id: `ol-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowIso,
        deviceSummary,
        userAgent,
        outcome: 'locked',
      };
      return {
        ok: false,
        lockedRemainingSeconds: remainingSec,
        errorMessage: `تم قفل دخول المالك مؤقتاً لمدة ${remainingMin} دقيقة بعد استنفاد المحاولات المسموحة.`,
        nextVault: {
          ...vault,
          loginHistory: [loginEntry, ...vault.loginHistory].slice(0, 100),
        },
        auditEntry: {
          id: `oa-${nowMs}`,
          timestamp: nowIso,
          actor: usernameInput.trim() || 'غير معروف',
          action: 'login_blocked_lockout',
          target: 'حساب المالك',
          details: `محاولة دخول أثناء القفل من الجهاز (${deviceSummary})`,
        },
      };
    }
  }

  const normalizedUser = usernameInput.trim().toLowerCase();
  const userMatches = normalizedUser === vault.username.toLowerCase();
  const passwordMatches = userMatches
    ? await verifyPbkdf2Password(
        passwordInput,
        vault.passwordSalt,
        vault.passwordHash,
        vault.iterations
      )
    : false;

  if (!userMatches || !passwordMatches) {
    const nextAttempts = (vault.failedAttempts || 0) + 1;
    const hitLimit = nextAttempts >= maxAttempts;
    const lockedUntil = hitLimit
      ? new Date(nowMs + lockoutMinutes * 60 * 1000).toISOString()
      : undefined;

    const loginEntry: OwnerLoginEntry = {
      id: `ol-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowIso,
      deviceSummary,
      userAgent,
      outcome: hitLimit ? 'locked' : 'failed',
    };

    return {
      ok: false,
      lockedRemainingSeconds: hitLimit ? lockoutMinutes * 60 : undefined,
      errorMessage: hitLimit
        ? `تم تجاوز ${maxAttempts} محاولات خاطئة. تم قفل الحساب لمدة ${lockoutMinutes} دقيقة.`
        : `بيانات الدخول غير صحيحة. المتبقي قبل القفل: ${maxAttempts - nextAttempts} محاولات.`,
      nextVault: {
        ...vault,
        failedAttempts: nextAttempts,
        lockedUntil,
        loginHistory: [loginEntry, ...vault.loginHistory].slice(0, 100),
      },
      auditEntry: {
        id: `oa-${nowMs}`,
        timestamp: nowIso,
        actor: usernameInput.trim() || 'مجهول',
        action: hitLimit ? 'account_locked' : 'login_failed',
        target: 'حساب المالك',
        details: hitLimit
          ? `قفل الحساب لمدة ${lockoutMinutes} دقيقة بعد ${nextAttempts} محاولات فاشلة (${deviceSummary})`
          : `محاولة دخول فاشلة رقم ${nextAttempts} (${deviceSummary})`,
      },
    };
  }

  const loginEntry: OwnerLoginEntry = {
    id: `ol-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowIso,
    deviceSummary,
    userAgent,
    outcome: 'success',
  };

  return {
    ok: true,
    nextVault: {
      ...vault,
      failedAttempts: 0,
      lockedUntil: undefined,
      loginHistory: [loginEntry, ...vault.loginHistory].slice(0, 100),
    },
    auditEntry: {
      id: `oa-${nowMs}`,
      timestamp: nowIso,
      actor: `صاحب التطبيق (${vault.username})`,
      action: 'login_success',
      target: 'لوحة المالك',
      details: `تسجيل دخول ناجح للمالك من الجهاز (${deviceSummary})`,
    },
  };
}

export async function changeOwnerPasswordInVault(params: {
  vault: OwnerVaultState;
  currentPassword: string;
  newUsername?: string;
  newPassword?: string;
  confirmPassword?: string;
  nowMs: number;
  minLength?: number;
  requireStrong?: boolean;
}): Promise<{ ok: boolean; errorMessage?: string; nextVault?: OwnerVaultState; auditEntry?: OwnerAuditEntry }> {
  const {
    vault,
    currentPassword,
    newUsername,
    newPassword = '',
    confirmPassword = '',
    nowMs,
    minLength = 8,
    requireStrong = true,
  } = params;

  const currentOk = await verifyPbkdf2Password(
    currentPassword,
    vault.passwordSalt,
    vault.passwordHash,
    vault.iterations
  );
  if (!currentOk) {
    return { ok: false, errorMessage: 'كلمة المرور الحالية غير صحيحة.' };
  }

  let nextUsername = vault.username;
  let usernameChanged = false;
  if (typeof newUsername === 'string' && newUsername.trim().length > 0) {
    const check = validateOwnerUsername(newUsername);
    if (!check.valid) {
      return { ok: false, errorMessage: check.errorMessage };
    }
    if (check.normalized !== vault.username) {
      nextUsername = check.normalized;
      usernameChanged = true;
    }
  }

  const wantsPasswordChange = newPassword.length > 0 || confirmPassword.length > 0;
  if (!usernameChanged && !wantsPasswordChange) {
    return {
      ok: false,
      errorMessage: 'لم يتم إدخال اسم مستخدم جديد أو كلمة مرور جديدة.',
    };
  }

  let nextSalt = vault.passwordSalt;
  let nextHashHex = vault.passwordHash;
  let nextIterations = vault.iterations;
  let passwordChanged = false;

  if (wantsPasswordChange) {
    if (newPassword !== confirmPassword) {
      return { ok: false, errorMessage: 'كلمتا المرور الجديدتان غير متطابقتين.' };
    }
    if (newPassword === currentPassword) {
      return {
        ok: false,
        errorMessage: 'يجب اختيار كلمة مرور جديدة مختلفة عن كلمة المرور الحالية.',
      };
    }
    const strength = evaluatePasswordStrength(newPassword, minLength, requireStrong);
    if (!strength.valid) {
      return {
        ok: false,
        errorMessage: `كلمة المرور الجديدة ضعيفة: ${strength.hints.join('، ')}`,
      };
    }
    const nextHash = await hashPbkdf2Password(newPassword, undefined, vault.iterations);
    nextSalt = nextHash.saltHex;
    nextHashHex = nextHash.hashHex;
    nextIterations = nextHash.iterations;
    passwordChanged = true;
  }

  const nowIso = new Date(nowMs).toISOString();
  const deviceSummary = detectDeviceSummary();
  const userAgent =
    typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 180) : 'node';

  const loginEntry: OwnerLoginEntry = {
    id: `ol-${nowMs}`,
    timestamp: nowIso,
    deviceSummary,
    userAgent,
    outcome: 'password_changed',
  };

  const nextVault: OwnerVaultState = {
    ...vault,
    username: nextUsername,
    passwordSalt: nextSalt,
    passwordHash: nextHashHex,
    iterations: nextIterations,
    mustChangePassword: passwordChanged ? false : vault.mustChangePassword,
    failedAttempts: 0,
    lockedUntil: undefined,
    sessionVersion: (vault.sessionVersion || 1) + 1,
    passwordUpdatedAt: passwordChanged ? nowIso : vault.passwordUpdatedAt,
    loginHistory: [loginEntry, ...vault.loginHistory].slice(0, 100),
  };

  const action =
    usernameChanged && passwordChanged
      ? 'credentials_changed'
      : usernameChanged
        ? 'username_changed'
        : 'password_changed';
  const details =
    usernameChanged && passwordChanged
      ? `تم تغيير اسم المستخدم إلى (${nextUsername}) وكلمة مرور المالك وإنهاء كافة الجلسات الأخرى (${deviceSummary})`
      : usernameChanged
        ? `تم تغيير اسم مستخدم المالك إلى (${nextUsername}) وإنهاء كافة الجلسات الأخرى (${deviceSummary})`
        : `تم تغيير كلمة مرور المالك بنجاح وإنهاء كافة الجلسات الأخرى (${deviceSummary})`;

  const auditEntry: OwnerAuditEntry = {
    id: `oa-${nowMs}`,
    timestamp: nowIso,
    actor: `صاحب التطبيق (${nextUsername})`,
    action,
    target: 'أمان المالك',
    details,
  };

  return { ok: true, nextVault, auditEntry };
}
