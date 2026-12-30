/**
 * أدوات التقريب المالي الموحد (قرشين) ومنع القيم السالبة غير المنطقية.
 */

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function clampNonNegative(value: number): number {
  const r = roundMoney(value);
  return r < 0 ? 0 : r;
}

export function roundQuantity(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 10000) / 10000;
  return Object.is(rounded, -0) || rounded < 0 ? 0 : rounded;
}

export function assertNonNegative(value: number, fieldLabel: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`قيمة غير منطقية في "${fieldLabel}": لا يُسمح بأرقام سالبة أو غير صالحة`);
  }
  return roundMoney(value);
}

export function assertPositive(value: number, fieldLabel: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`قيمة غير صالحة في "${fieldLabel}": يجب أن تكون أكبر من صفر`);
  }
  return roundMoney(value);
}

export function hasUnroundedPrecision(value: number): boolean {
  if (!Number.isFinite(value)) return true;
  return Math.abs(value - roundMoney(value)) > 0.001;
}

const ARABIC_INDIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٫': '.',
  '٬': '',
  '−': '-',
};

export function normalizeDigits(raw: string): string {
  if (!raw) return '';
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    out += ARABIC_INDIC_DIGITS[ch] ?? ch;
  }
  return out.replace(/,/g, '').trim();
}

export function parseLocalizedNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value !== 'string') return fallback;
  const normalized = normalizeDigits(value);
  if (!normalized || normalized === '-' || normalized === '.') return fallback;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function safeDivide(
  numerator: number,
  denominator: number,
  fallback = 0
): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return fallback;
  }
  const res = numerator / denominator;
  return Number.isFinite(res) ? res : fallback;
}

export function computeCartLineCost(item: {
  purchasePrice: number;
  quantity: number;
}): number {
  const unitCost = Number(item.purchasePrice) || 0;
  const qty = Number(item.quantity) || 0;
  return roundMoney(unitCost * qty);
}

