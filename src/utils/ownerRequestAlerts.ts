export interface OwnerRequestAlertPrefs {
  soundEnabled: boolean;
  toastEnabled: boolean;
  browserNotificationsEnabled: boolean;
  volume: number; // 0..1
}

export interface MinimalSubscriptionRequest {
  id: string;
  requestNumber?: string;
  storeName?: string;
  contactName?: string;
  phone?: string;
  whatsapp?: string;
  governorate?: string;
  activity?: string;
  planName?: string;
  notes?: string;
  status?: string;
  createdAt?: string;
}

export const OWNER_REQUEST_ALERT_PREFS_STORAGE_KEY =
  'almakhzan_owner_request_alert_prefs_v1';

export const OWNER_APP_FULL_TITLE =
  'المخزن الشامل - إدارة محلات مستلزمات البناء ونقطة البيع';

export const OWNER_APP_SHORT_TITLE = 'المخزن الشامل';

export const DEFAULT_OWNER_REQUEST_ALERT_PREFS: OwnerRequestAlertPrefs = {
  soundEnabled: true,
  toastEnabled: true,
  browserNotificationsEnabled: true,
  volume: 0.6,
};

export function clampAlertVolume(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_OWNER_REQUEST_ALERT_PREFS.volume;
  return Math.max(0, Math.min(1, num));
}

export function normalizeOwnerRequestAlertPrefs(
  raw: unknown
): OwnerRequestAlertPrefs {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_OWNER_REQUEST_ALERT_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    soundEnabled:
      typeof obj.soundEnabled === 'boolean'
        ? obj.soundEnabled
        : DEFAULT_OWNER_REQUEST_ALERT_PREFS.soundEnabled,
    toastEnabled:
      typeof obj.toastEnabled === 'boolean'
        ? obj.toastEnabled
        : DEFAULT_OWNER_REQUEST_ALERT_PREFS.toastEnabled,
    browserNotificationsEnabled:
      typeof obj.browserNotificationsEnabled === 'boolean'
        ? obj.browserNotificationsEnabled
        : DEFAULT_OWNER_REQUEST_ALERT_PREFS.browserNotificationsEnabled,
    volume: clampAlertVolume(obj.volume),
  };
}

export function loadOwnerRequestAlertPrefs(): OwnerRequestAlertPrefs {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_OWNER_REQUEST_ALERT_PREFS };
  }
  try {
    const raw = window.localStorage.getItem(OWNER_REQUEST_ALERT_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_OWNER_REQUEST_ALERT_PREFS };
    return normalizeOwnerRequestAlertPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_OWNER_REQUEST_ALERT_PREFS };
  }
}

export function saveOwnerRequestAlertPrefs(
  prefs: OwnerRequestAlertPrefs
): OwnerRequestAlertPrefs {
  const normalized = normalizeOwnerRequestAlertPrefs(prefs);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(
        OWNER_REQUEST_ALERT_PREFS_STORAGE_KEY,
        JSON.stringify(normalized)
      );
    } catch {
      // ignore storage quota errors
    }
  }
  return normalized;
}

export function detectNewSubscriptionRequests<T extends MinimalSubscriptionRequest>(params: {
  initialized: boolean;
  prevSeenIds: ReadonlySet<string>;
  incomingRequests: readonly T[];
  fromServerSnapshot: boolean;
}): {
  nextInitialized: boolean;
  nextSeenIds: Set<string>;
  newlyArrived: T[];
} {
  const nextSeenIds = new Set<string>(params.prevSeenIds);
  const incoming = Array.isArray(params.incomingRequests) ? params.incomingRequests : [];

  // Before the first confirmed server snapshot completes, silently seed all IDs
  // so pre-existing requests never trigger false alerts on app load.
  if (!params.initialized) {
    for (const req of incoming) {
      if (req?.id) nextSeenIds.add(req.id);
    }
    return {
      nextInitialized: params.fromServerSnapshot,
      nextSeenIds,
      newlyArrived: [],
    };
  }

  const newlyArrived: T[] = [];
  for (const req of incoming) {
    if (!req?.id) continue;
    if (nextSeenIds.has(req.id)) continue;
    nextSeenIds.add(req.id);
    if (req.status === 'new') {
      newlyArrived.push(req);
    }
  }

  return {
    nextInitialized: true,
    nextSeenIds,
    newlyArrived,
  };
}

export function formatTabTitleWithCount(
  count: number,
  shortTitle = OWNER_APP_SHORT_TITLE,
  fullTitle = OWNER_APP_FULL_TITLE
): string {
  const safeCount = Math.max(0, Math.floor(Number(count) || 0));
  if (safeCount > 0) {
    return `(${safeCount}) ${shortTitle}`;
  }
  return fullTitle;
}

export function formatNewRequestToastText(req: MinimalSubscriptionRequest): string {
  const storeName = String(req.storeName || 'محل جديد').trim() || 'محل جديد';
  const governorate = String(req.governorate || 'غير محددة').trim() || 'غير محددة';
  const planName = String(req.planName || 'باقة اشتراك').trim() || 'باقة اشتراك';
  return `طلب جديد من ${storeName} — ${governorate} — ${planName}`;
}

export function buildOwnerRequestAlertWhatsAppText(
  req: MinimalSubscriptionRequest
): string {
  const name = String(req.contactName || req.storeName || 'أهلاً بحضرتك').trim();
  const store = String(req.storeName || '').trim();
  const plan = String(req.planName || '').trim();
  const num = String(req.requestNumber || '').trim();
  const parts = [
    `مرحباً ${name}،`,
    `تلقينا طلب الاشتراك الخاص بـ ${store || 'محلكم'} في نظام المخزن الشامل`,
    plan ? `(باقة: ${plan})` : '',
    num ? `رقم الطلب: ${num}.` : '.',
    'يسعدنا التواصل معكم وتفعيل حسابكم فوراً.',
  ].filter(Boolean);
  return parts.join(' ');
}

export interface EmailRateLimitState {
  windowStartMs: number;
  countInWindow: number;
}

export function evaluateEmailRateLimit(
  state: EmailRateLimitState | null | undefined,
  nowMs: number,
  maxPerMinute = 5,
  windowMs = 60_000
): {
  allowed: boolean;
  nextState: EmailRateLimitState;
  remaining: number;
} {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const limit = Math.max(1, Math.floor(maxPerMinute));
  if (
    !state ||
    !Number.isFinite(state.windowStartMs) ||
    safeNow - state.windowStartMs >= windowMs
  ) {
    return {
      allowed: true,
      nextState: { windowStartMs: safeNow, countInWindow: 1 },
      remaining: Math.max(0, limit - 1),
    };
  }
  const currentCount = Math.max(0, Math.floor(Number(state.countInWindow) || 0));
  if (currentCount >= limit) {
    return {
      allowed: false,
      nextState: { windowStartMs: state.windowStartMs, countInWindow: currentCount },
      remaining: 0,
    };
  }
  const nextCount = currentCount + 1;
  return {
    allowed: true,
    nextState: { windowStartMs: state.windowStartMs, countInWindow: nextCount },
    remaining: Math.max(0, limit - nextCount),
  };
}

export function playOwnerRequestChime(volume = 0.6): boolean {
  if (typeof window === 'undefined') return false;
  const safeVol = clampAlertVolume(volume);
  if (safeVol <= 0.001) return false;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes = [
      { freq: 587.33, start: 0, duration: 0.18, peak: 0.22 * safeVol }, // D5
      { freq: 880.0, start: 0.15, duration: 0.28, peak: 0.26 * safeVol }, // A5
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, n.peak), now + n.start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.duration + 0.02);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 900);
    return true;
  } catch {
    return false;
  }
}

export type BrowserNotificationPermissionState =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

export function getBrowserNotificationPermission(): BrowserNotificationPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestOwnerBrowserNotificationPermission(): Promise<BrowserNotificationPermissionState> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission || 'denied';
  }
}

export function showOwnerBrowserNotification(
  req: MinimalSubscriptionRequest,
  options?: {
    force?: boolean;
    onOpen?: () => void;
  }
): boolean {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }
  const isBackground =
    typeof document !== 'undefined' && document.visibilityState !== 'visible';
  if (!options?.force && !isBackground) {
    return false;
  }

  try {
    const storeName = String(req.storeName || 'عميل جديد').trim();
    const gov = String(req.governorate || '').trim();
    const plan = String(req.planName || '').trim();
    const bodyParts = [
      storeName,
      gov,
      plan ? `الباقة: ${plan}` : '',
    ].filter(Boolean);

    const notification = new Notification(`طلب اشتراك جديد — ${storeName}`, {
      body: bodyParts.join(' — '),
      icon: '/pwa-192x192.png',
      tag: `owner-sub-req-${req.id || 'test'}`,
      dir: 'rtl',
      lang: 'ar',
    });

    notification.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus errors
      }
      notification.close();
      options?.onOpen?.();
    };
    return true;
  } catch {
    return false;
  }
}

export function createSampleTestRequest(): MinimalSubscriptionRequest {
  return {
    id: `test_${Date.now()}`,
    requestNumber: 'TEST-001',
    storeName: 'محل النور التجريبي',
    contactName: 'أحمد محمود',
    phone: '01000000000',
    whatsapp: '01000000000',
    governorate: 'القاهرة',
    activity: 'مواد بناء وسباكة',
    planName: 'الباقة السنوية',
    notes: 'هذا تنبيه تجريبي للتأكد من الصوت والإشعار.',
    status: 'new',
    createdAt: new Date().toISOString(),
  };
}
