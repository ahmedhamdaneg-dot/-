/** Build target flags. VITE_APP_TARGET is set only by the Android/Windows builds. */
import { Capacitor } from '@capacitor/core';

export const isPackagedApp = import.meta.env?.VITE_APP_TARGET === 'app';

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform();
}

export const GOOGLE_SIGNIN_UNSUPPORTED =
  'تسجيل الدخول بحساب Google غير متاح داخل تطبيق الأندرويد. استخدم البريد الإلكتروني وكلمة المرور.';

export function assertGoogleSignInSupported(): void {
  if (isNativeAndroid()) throw new Error(GOOGLE_SIGNIN_UNSUPPORTED);
}
