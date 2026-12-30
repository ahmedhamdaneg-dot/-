import { getActiveRuntimeLocale } from '../i18n/engine';
import type { AppLanguage } from '../i18n/types';
import {
  Invoice,
  Quotation,
  ReceiptVoucher,
  StoreSettings,
  WhatsAppTemplatesConfig,
} from '../types/store';
import { formatCurrency } from './formatters';

export const DEFAULT_WHATSAPP_TEMPLATES_AR: WhatsAppTemplatesConfig = {
  invoice:
    'مرحباً {name}،\nنرسل لحضرتك تفاصيل فاتورة رقم #{number} من {store}.\nالإجمالي: {total}\nالمدفوع: {paid}\nالمتبقي: {remaining}\nشكراً لتعاملكم معنا.',
  quotation:
    'مرحباً {name}،\nيسعدنا إرسال عرض سعر رقم #{number} من {store}.\nقيمة العرض: {total}\nصالح حتى: {validUntil}\nللاستفسار يسعدنا تواصلكم.',
  receipt:
    'مرحباً {name}،\nتم استلام دفعة بمبلغ {amount} (إيصال قبض #{number}) في {store}.\nالرصيد المتبقي الحالي: {balance}\nشكراً لثقتكم.',
  debtReminder:
    'مرحباً {name}،\nتذكير لطيف من {store} بخصوص الرصيد المستحق حالياً وقدره {balance}.\nنرجو التكرم بالسداد أو التواصل لتحديد موعد التحصيل. شاكرين تعاونكم.',
  bulkDebtReminder:
    'أهلاً {name}،\nنرجو مراجعة رصيد حسابكم المستحق لدى {store} بمبلغ {balance} (أقدم فاتورة متأخرة منذ {oldestDays} يوم).\nيسعدنا تواصلكم لترتيب السداد.',
};

export const DEFAULT_WHATSAPP_TEMPLATES_EN: WhatsAppTemplatesConfig = {
  invoice:
    'Hello {name},\nHere are the details for Invoice #{number} from {store}.\nTotal: {total}\nPaid: {paid}\nRemaining: {remaining}\nThank you for doing business with us.',
  quotation:
    'Hello {name},\nWe are pleased to share Quotation #{number} from {store}.\nTotal Value: {total}\nValid Until: {validUntil}\nFeel free to contact us for any questions.',
  receipt:
    'Hello {name},\nWe received your payment of {amount} (Receipt #{number}) at {store}.\nCurrent Remaining Balance: {balance}\nThank you for your trust.',
  debtReminder:
    'Hello {name},\nA friendly reminder from {store} regarding your current balance due of {balance}.\nPlease settle the balance or reach out to schedule collection. Thank you for your cooperation.',
  bulkDebtReminder:
    'Hello {name},\nPlease review your outstanding balance with {store} of {balance} (oldest overdue invoice: {oldestDays} days).\nFeel free to reach out to arrange payment.',
};

/** Backwards-compatible Arabic default templates alias */
export const DEFAULT_WHATSAPP_TEMPLATES: WhatsAppTemplatesConfig =
  DEFAULT_WHATSAPP_TEMPLATES_AR;

export function getDefaultWhatsAppTemplates(
  lang?: AppLanguage
): WhatsAppTemplatesConfig {
  const effectiveLang = lang || getActiveRuntimeLocale().language;
  return effectiveLang === 'en'
    ? DEFAULT_WHATSAPP_TEMPLATES_EN
    : DEFAULT_WHATSAPP_TEMPLATES_AR;
}

export function resolveWhatsAppTemplate(
  settings: StoreSettings,
  key: keyof WhatsAppTemplatesConfig,
  lang?: AppLanguage
): string {
  const effectiveLang = lang || getActiveRuntimeLocale().language;
  if (effectiveLang === 'en') {
    return (
      settings.whatsappTemplatesEn?.[key]?.trim() ||
      DEFAULT_WHATSAPP_TEMPLATES_EN[key]
    );
  }
  return (
    settings.whatsappTemplates?.[key]?.trim() ||
    DEFAULT_WHATSAPP_TEMPLATES_AR[key]
  );
}

export function normalizeEgyptPhone(rawPhone?: string): string {
  const digits = String(rawPhone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('20') && digits.length >= 11) return digits;
  if (digits.startsWith('0') && digits.length >= 10) return `2${digits}`;
  if (digits.length === 10 && digits.startsWith('1')) return `20${digits}`;
  return digits;
}

export function renderWhatsAppTemplate(
  template: string,
  vars: Record<string, string | number | undefined>
): string {
  let output = template || '';
  for (const [key, val] of Object.entries(vars)) {
    const safeVal = val === undefined || val === null ? '' : String(val);
    output = output.split(`{${key}}`).join(safeVal);
  }
  return output.trim();
}

export function buildWhatsAppHref(phone: string | undefined, message: string): string {
  const normalized = normalizeEgyptPhone(phone);
  const encoded = encodeURIComponent(message);
  return normalized
    ? `https://wa.me/${normalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function buildInvoiceWhatsAppMessage(
  invoice: Invoice,
  settings: StoreSettings,
  lang?: AppLanguage
): string {
  const effectiveLang = lang || getActiveRuntimeLocale().language;
  const template = resolveWhatsAppTemplate(settings, 'invoice', effectiveLang);
  const itemsLines = invoice.items
    .slice(0, 8)
    .map(
      (i) =>
        `• ${i.name} (${i.quantity} ${i.unit}) = ${formatCurrency(
          i.sellPrice * i.quantity,
          settings.currency
        )}`
    )
    .join('\n');
  const base = renderWhatsAppTemplate(template, {
    name: invoice.customerName,
    number: invoice.invoiceNumber,
    store: settings.storeName,
    total: formatCurrency(invoice.total, settings.currency),
    paid: formatCurrency(invoice.paidAmount, settings.currency),
    remaining: formatCurrency(invoice.remainingAmount, settings.currency),
  });
  const itemsHeading = effectiveLang === 'en' ? 'Items:' : 'الأصناف:';
  return itemsLines ? `${base}\n\n${itemsHeading}\n${itemsLines}` : base;
}

export function buildQuotationWhatsAppMessage(
  quotation: Quotation,
  settings: StoreSettings,
  lang?: AppLanguage
): string {
  const effectiveLang = lang || getActiveRuntimeLocale().language;
  const template = resolveWhatsAppTemplate(settings, 'quotation', effectiveLang);
  const itemsLines = quotation.items
    .slice(0, 8)
    .map(
      (i) =>
        `• ${i.name} × ${i.quantity} ${i.unit} = ${formatCurrency(
          i.lineTotal,
          settings.currency
        )}`
    )
    .join('\n');
  const base = renderWhatsAppTemplate(template, {
    name: quotation.customerName,
    number: quotation.quotationNumber,
    store: settings.storeName,
    total: formatCurrency(quotation.total, settings.currency),
    validUntil: quotation.validUntil.slice(0, 10),
  });
  const itemsHeading = effectiveLang === 'en' ? 'Items:' : 'الأصناف:';
  return itemsLines ? `${base}\n\n${itemsHeading}\n${itemsLines}` : base;
}

export function buildReceiptWhatsAppMessage(
  receipt: ReceiptVoucher,
  currentBalance: number,
  settings: StoreSettings,
  lang?: AppLanguage
): string {
  const effectiveLang = lang || getActiveRuntimeLocale().language;
  const template = resolveWhatsAppTemplate(settings, 'receipt', effectiveLang);
  return renderWhatsAppTemplate(template, {
    name: receipt.customerName,
    number: receipt.receiptNumber,
    amount: formatCurrency(receipt.amount, settings.currency),
    balance: formatCurrency(Math.max(0, currentBalance), settings.currency),
    store: settings.storeName,
  });
}

export interface BulkReminderTarget {
  customerId: string;
  customerName: string;
  phone: string;
  balance: number;
  oldestDays: number;
}

export interface RenderedBulkReminder extends BulkReminderTarget {
  message: string;
  href: string;
}

export function buildBulkDebtReminders(
  targets: BulkReminderTarget[],
  template: string,
  settings: StoreSettings,
  lang?: AppLanguage
): RenderedBulkReminder[] {
  const resolvedTemplate =
    template?.trim() || resolveWhatsAppTemplate(settings, 'bulkDebtReminder', lang);
  return targets.map((t) => {
    const message = renderWhatsAppTemplate(resolvedTemplate, {
      name: t.customerName,
      balance: formatCurrency(t.balance, settings.currency),
      oldestDays: t.oldestDays,
      store: settings.storeName,
    });
    return {
      ...t,
      message,
      href: buildWhatsAppHref(t.phone, message),
    };
  });
}
