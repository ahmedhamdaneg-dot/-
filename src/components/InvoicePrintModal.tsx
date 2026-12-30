import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  MessageCircle,
  Printer,
  QrCode,
  ShieldAlert,
  Usb,
  X,
} from 'lucide-react';
import {
  Customer,
  Invoice,
  InvoicePaperSize,
  InvoiceTemplate,
  StoreSettings,
} from '../types/store';
import {
  buildEscPosReceiptBytes,
  downloadEscPosBinary,
  isWebSerialSupported,
  printViaWebSerial,
} from '../utils/escpos';
import {
  formatCurrency,
  formatDateTimeArabic,
  formatNumber,
} from '../utils/formatters';
import { attachInvoiceEInvoiceMetadata } from '../utils/phase9';
import { generateQrDataUrl } from '../utils/qrCode';
import { buildInvoiceWhatsAppMessage } from '../utils/whatsapp';
import { InteractiveIconButton } from './InteractiveIconButton';
import { StoreLogo } from './StoreLogo';
import { WhatsAppSendModal } from './WhatsAppSendModal';
import { useTenantCustomization } from '../context/TenantCustomizationContext';

interface InvoicePrintModalProps {
  invoice: Invoice | null;
  settings: StoreSettings;
  template?: InvoiceTemplate;
  templates?: InvoiceTemplate[];
  customers?: Customer[];
  allowInvoiceLogo?: boolean;
  platformBrandName?: string;
  showPoweredByOverride?: boolean;
  onNotify?: (message: string, type?: 'success' | 'error') => void;
  onClose: () => void;
}

export const InvoicePrintModal: React.FC<InvoicePrintModalProps> = ({
  invoice,
  settings,
  template,
  templates,
  customers = [],
  allowInvoiceLogo = true,
  platformBrandName = 'المخزن الشامل',
  showPoweredByOverride,
  onNotify,
  onClose,
}) => {
  const {
    invoiceTemplate: ownerInvTpl,
    config: tenantConfig,
    isGroupLocked,
    t,
    formatDate,
  } = useTenantCustomization();
  const isInvoiceLocked = Boolean(ownerInvTpl?.locked || isGroupLocked('invoiceTemplate'));
  const showPoweredBy =
    showPoweredByOverride !== undefined
      ? showPoweredByOverride
      : tenantConfig?.brandingPermissions?.showPoweredBy !== undefined
        ? tenantConfig.brandingPermissions.showPoweredBy
        : tenantConfig?.invoiceTemplate?.showPoweredBy !== false;
  const effectivePrefix =
    (ownerInvTpl?.invoicePrefix && ownerInvTpl.invoicePrefix.trim()) ||
    settings.invoicePrefix ||
    '#';

  const [selectedTplId, setSelectedTplId] = useState<string>(template?.id || '');
  const [paperOverride, setPaperOverride] = useState<InvoicePaperSize | ''>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [printingThermal, setPrintingThermal] = useState(false);

  useEffect(() => {
    if (template?.id) {
      setSelectedTplId(template.id);
    }
    setPaperOverride('');
  }, [template?.id, invoice?.id]);

  const matchedCustomer = useMemo(() => {
    if (!invoice?.customerId) return null;
    return customers.find((c) => c.id === invoice.customerId) || null;
  }, [customers, invoice?.customerId]);

  const enrichedInvoice = useMemo(() => {
    if (!invoice) return null;
    return attachInvoiceEInvoiceMetadata(invoice, settings, matchedCustomer);
  }, [invoice, settings, matchedCustomer]);

  useEffect(() => {
    let cancelled = false;
    if (!enrichedInvoice?.eInvoiceQrPayload || settings.eInvoiceEnabled === false) {
      setQrDataUrl('');
      return;
    }
    generateQrDataUrl(enrichedInvoice.eInvoiceQrPayload, 160)
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [enrichedInvoice?.eInvoiceQrPayload, settings.eInvoiceEnabled]);

  if (!invoice || !enrichedInvoice) return null;

  const baseTpl: InvoiceTemplate =
    templates?.find((t) => t.id === selectedTplId) ||
    template || {
      id: 'fallback',
      name: 'الافتراضي',
      fontFamily: 'Cairo',
      fontSize: 12,
      primaryColor: '#2563EB',
      showLogo: true,
      headerText: '',
      footerText: settings.invoiceFooter,
      paperSize: settings.printerPaperDefault || 'a4',
      columns: {
        barcode: false,
        unit: true,
        quantity: true,
        price: true,
        discount: true,
        tax: true,
        total: true,
      },
    };

  const activePaperSize: InvoicePaperSize = isInvoiceLocked && ownerInvTpl
    ? ownerInvTpl.paperSize
    : paperOverride || ownerInvTpl?.paperSize || baseTpl.paperSize || settings.printerPaperDefault || 'a4';
  const activeTpl: InvoiceTemplate = ownerInvTpl
    ? {
        ...baseTpl,
        fontFamily: ownerInvTpl.fontFamily,
        fontSize: ownerInvTpl.fontSize,
        primaryColor: ownerInvTpl.primaryColor,
        showLogo: ownerInvTpl.showLogo,
        headerText: ownerInvTpl.headerText || baseTpl.headerText,
        footerText: ownerInvTpl.footerText || baseTpl.footerText,
        paperSize: activePaperSize,
        columns: { ...ownerInvTpl.columns },
      }
    : {
        ...baseTpl,
        paperSize: activePaperSize,
      };
  const effectiveLogoUrl = ownerInvTpl?.logoUrl?.trim() || settings.logoUrl;
  const showQrEffective =
    settings.eInvoiceEnabled !== false &&
    (ownerInvTpl ? ownerInvTpl.showQrCode : true) &&
    Boolean(qrDataUrl);

  const isCompact = activePaperSize === '80mm' || activePaperSize === '58mm';
  const paperWidthClass =
    activePaperSize === '58mm'
      ? 'max-w-[260px] mx-auto'
      : activePaperSize === '80mm'
      ? 'max-w-[350px] mx-auto'
      : activePaperSize === 'a5'
      ? 'max-w-[520px] mx-auto'
      : 'w-full';

  const modalMaxWidth =
    activePaperSize === 'a4'
      ? 'max-w-3xl'
      : activePaperSize === 'a5'
      ? 'max-w-xl'
      : 'max-w-lg';

  const handlePrint = () => {
    window.print();
  };

  const handleThermalEscPos = async (downloadOnly: boolean) => {
    const thermalWidth: '80mm' | '58mm' =
      activePaperSize === '58mm' ? '58mm' : '80mm';
    const bytes = buildEscPosReceiptBytes(
      enrichedInvoice,
      settings,
      thermalWidth
    );
    if (downloadOnly || !isWebSerialSupported()) {
      downloadEscPosBinary(
        bytes,
        `invoice-${enrichedInvoice.invoiceNumber}-${thermalWidth}.prn`
      );
      onNotify?.(
        downloadOnly
          ? `تم تنزيل ملف الطباعة الحرارية ESC/POS (${thermalWidth})`
          : 'المتصفح الحالي لا يدعم USB المباشر — تم تنزيل ملف .prn للطابعة الحرارية',
        'success'
      );
      return;
    }
    setPrintingThermal(true);
    try {
      await printViaWebSerial(bytes);
      onNotify?.('تم إرسال الفاتورة إلى الطابعة الحرارية عبر USB بنجاح', 'success');
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'تعذر الاتصال بالطابعة الحرارية',
        'error'
      );
    } finally {
      setPrintingThermal(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div
        className={`bg-white rounded-2xl border border-blue-100 shadow-2xl w-full ${modalMaxWidth} overflow-hidden flex flex-col max-h-[92vh]`}
      >
        {/* Modal Toolbar (hidden during print) */}
        <div className="no-print px-5 py-3.5 bg-[#F4F8FF] border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900 tabular-nums">
              معاينة {t('invoice', 'الفاتورة')} {effectivePrefix}
              {formatNumber(enrichedInvoice.invoiceNumber)}
            </h3>
            {isInvoiceLocked && (
              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                القالب مقفل من المالك
              </span>
            )}
            {templates && templates.length > 0 && !isInvoiceLocked && (
              <select
                value={baseTpl.id}
                onChange={(e) => {
                  setSelectedTplId(e.target.value);
                  setPaperOverride('');
                }}
                aria-label="قالب الفاتورة"
                className="px-2.5 py-1 text-[11px] font-bold bg-white border border-blue-200 rounded-lg text-slate-700"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.paperSize.toUpperCase()})
                  </option>
                ))}
              </select>
            )}
            <select
              value={activePaperSize}
              disabled={isInvoiceLocked}
              onChange={(e) =>
                setPaperOverride(e.target.value as InvoicePaperSize)
              }
              aria-label="مقاس الورق"
              data-testid="invoice-paper-size-select"
              className="px-2.5 py-1 text-[11px] font-bold bg-white border border-slate-200 rounded-lg text-slate-700 disabled:opacity-60"
            >
              <option value="a4">A4 قياسي</option>
              <option value="a5">A5 نصفي</option>
              <option value="80mm">حراري 80mm</option>
              <option value="58mm">حراري 58mm</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWhatsappOpen(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>واتساب</span>
            </button>
            <button
              type="button"
              disabled={printingThermal}
              onClick={() => handleThermalEscPos(false)}
              title="طباعة حرارية مباشرة USB (ESC/POS)"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer"
            >
              <Usb className="w-3.5 h-3.5 text-blue-600" />
              <span>حراري USB</span>
            </button>
            <button
              type="button"
              onClick={() => handleThermalEscPos(true)}
              title="تنزيل أمر طباعة ESC/POS (.prn)"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>.PRN</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة</span>
            </button>
            <InteractiveIconButton
              onClick={onClose}
              className="w-8 h-8 rounded-lg text-slate-500 hover:bg-white"
            >
              <X className="w-4 h-4" />
            </InteractiveIconButton>
          </div>
        </div>

        {/* Printable Receipt Body */}
        {(() => {
          const invLang = activeTpl.language || 'ar';
          const lbl = (arText: string, enText: string) =>
            invLang === 'en' ? enText : invLang === 'bilingual' ? `${arText} / ${enText}` : arText;
          const invDir = invLang === 'en' ? 'ltr' : 'rtl';
          const invCurrency = invLang === 'en' ? 'EGP' : settings.currency;
          return (
        <div className="overflow-y-auto desktop-scroll p-4 bg-slate-50/70">
          <div
            id="printable-invoice-area"
            dir={invDir}
            data-invoice-lang={invLang}
            data-paper={activePaperSize}
            style={{
              fontFamily:
                invLang === 'en'
                  ? `'Inter', '${activeTpl.fontFamily}', 'Cairo', sans-serif`
                  : `'${activeTpl.fontFamily}', 'Cairo', sans-serif`,
              fontSize: `${activeTpl.fontSize}px`,
            }}
            className={`${paperWidthClass} ${
              isCompact ? 'p-4 space-y-3' : 'p-6 space-y-4'
            } text-slate-800 bg-white rounded-xl border border-slate-200 shadow-xs`}
          >
            {/* Store Header */}
            <div
              className="text-center border-b border-dashed pb-3"
              style={{ borderColor: activeTpl.primaryColor }}
            >
              {activeTpl.showLogo && allowInvoiceLogo && (
                <div className="inline-flex items-center justify-center mb-1.5">
                  <StoreLogo
                    className={isCompact ? 'w-9 h-9' : 'w-12 h-12'}
                    logoUrl={effectiveLogoUrl}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <h2
                  className="font-extrabold"
                  style={{
                    color: activeTpl.primaryColor,
                    fontSize: `${activeTpl.fontSize + 5}px`,
                  }}
                >
                  {settings.storeName}
                </h2>
                {settings.eInvoiceEnabled !== false && (
                  <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-bold text-[10px] border border-blue-200">
                    {enrichedInvoice.invoiceTypeCode === 'B2B'
                      ? lbl('فاتورة ضريبية B2B', 'Tax Invoice B2B')
                      : lbl('إيصال ضريبي B2C', 'Tax Receipt B2C')}
                  </span>
                )}
              </div>
              <p
                className="opacity-75"
                style={{ fontSize: `${activeTpl.fontSize - 1}px` }}
              >
                {settings.storeSubtitle}
              </p>
              {activeTpl.headerText && (
                <p
                  className="font-bold mt-1"
                  style={{
                    color: activeTpl.primaryColor,
                    fontSize: `${activeTpl.fontSize - 1}px`,
                  }}
                >
                  {activeTpl.headerText}
                </p>
              )}
              <p
                className="opacity-75 mt-0.5 tabular-nums"
                style={{ fontSize: `${Math.max(9, activeTpl.fontSize - 2)}px` }}
              >
                {settings.address} · {lbl('ت', 'Tel')}: <span dir="ltr">{settings.phone}</span>
              </p>
              {settings.taxNumber && (
                <p
                  className="opacity-80 tabular-nums font-semibold"
                  style={{ fontSize: `${Math.max(9, activeTpl.fontSize - 2)}px` }}
                >
                  {lbl('الرقم الضريبي', 'Tax No.')}: {settings.taxNumber}
                  {settings.taxActivityCode
                    ? ` · ${lbl('كود النشاط', 'Activity Code')}: ${settings.taxActivityCode}`
                    : ''}
                  {settings.branchTaxCode
                    ? ` · ${lbl('فرع', 'Branch')}: ${settings.branchTaxCode}`
                    : ''}
                </p>
              )}
            </div>

            {/* Invoice Metadata */}
            <div
              className={`grid ${
                activePaperSize === '58mm'
                  ? 'grid-cols-1 gap-1'
                  : 'grid-cols-2 gap-y-1.5'
              } bg-slate-50 p-3 rounded-lg border border-slate-100`}
              style={{ fontSize: `${Math.max(9, activeTpl.fontSize - 1)}px` }}
            >
              <div>
                <span className="text-slate-500">
                  {invLang === 'en'
                    ? 'Invoice No.: '
                    : invLang === 'bilingual'
                      ? `رقم ${t('invoice', 'الفاتورة')} / Invoice No.: `
                      : `رقم ${t('invoice', 'الفاتورة')}: `}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {effectivePrefix}
                  {formatNumber(enrichedInvoice.invoiceNumber)}
                </span>
              </div>
              <div className={activePaperSize === '58mm' ? '' : 'text-end'}>
                <span className="text-slate-500">{lbl('التاريخ', 'Date')}: </span>
                <span className="font-semibold tabular-nums">
                  {tenantConfig?.defaults?.calendarType === 'hijri'
                    ? formatDate(enrichedInvoice.createdAt)
                    : formatDateTimeArabic(enrichedInvoice.createdAt)}
                </span>
              </div>
              <div>
                <span className="text-slate-500">{lbl('العميل', 'Customer')}: </span>
                <span className="font-bold text-slate-900">
                  {enrichedInvoice.customerName}
                </span>
              </div>
              <div className={activePaperSize === '58mm' ? '' : 'text-end'}>
                <span className="text-slate-500">{lbl('طريقة الدفع', 'Payment')}: </span>
                <span
                  className="font-bold"
                  style={{ color: activeTpl.primaryColor }}
                >
                  {enrichedInvoice.paymentMethod === 'cash'
                    ? lbl('نقدي (مدفوع)', 'Cash (Paid)')
                    : lbl('آجل على الحساب', 'Credit')}
                </span>
              </div>
              {(enrichedInvoice.customerTaxNumber || matchedCustomer?.taxNumber) && (
                <div>
                  <span className="text-slate-500">{lbl('الرقم الضريبي للعميل', 'Customer Tax No.')}: </span>
                  <span className="font-mono font-bold text-slate-800">
                    {enrichedInvoice.customerTaxNumber ||
                      matchedCustomer?.taxNumber}
                  </span>
                </div>
              )}
              {matchedCustomer?.commercialRegister && (
                <div className={activePaperSize === '58mm' ? '' : 'text-end'}>
                  <span className="text-slate-500">{lbl('سجل تجاري', 'CR No.')}: </span>
                  <span className="font-mono font-semibold text-slate-800">
                    {matchedCustomer.commercialRegister}
                  </span>
                </div>
              )}
            </div>

            {/* Items Table */}
            <table className="w-full text-start border-collapse">
              <thead>
                <tr
                  className="text-white font-bold"
                  style={{ backgroundColor: activeTpl.primaryColor }}
                >
                  <th className="py-1.5 px-1.5 text-start">
                    {invLang === 'en'
                      ? 'Item'
                      : invLang === 'bilingual'
                        ? `${t('product', 'الصنف')} / Item`
                        : t('product', 'الصنف')}
                  </th>
                  {activeTpl.columns.barcode && (
                    <th className="py-1.5 px-1 text-center">{lbl('الباركود', 'Barcode')}</th>
                  )}
                  {activeTpl.columns.unit && (
                    <th className="py-1.5 px-1 text-center">{lbl('الوحدة', 'Unit')}</th>
                  )}
                  {activeTpl.columns.quantity && (
                    <th className="py-1.5 px-1 text-center">{lbl('الكمية', 'Qty')}</th>
                  )}
                  {activeTpl.columns.price && (
                    <th className="py-1.5 px-1 text-center">{lbl('السعر', 'Price')}</th>
                  )}
                  {activeTpl.columns.total && (
                    <th className="py-1.5 px-1.5 text-end">{lbl('الإجمالي', 'Total')}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {enrichedInvoice.items.map((item, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 px-1.5 font-semibold text-slate-800 text-start">
                      {item.name}
                    </td>
                    {activeTpl.columns.barcode && (
                      <td className="py-1.5 px-1 text-center font-mono text-[0.85em]">
                        {item.barcode}
                      </td>
                    )}
                    {activeTpl.columns.unit && (
                      <td className="py-1.5 px-1 text-center">{item.unit}</td>
                    )}
                    {activeTpl.columns.quantity && (
                      <td className="py-1.5 px-1 text-center tabular-nums">
                        {formatNumber(item.quantity)}
                      </td>
                    )}
                    {activeTpl.columns.price && (
                      <td className="py-1.5 px-1 text-center tabular-nums">
                        {formatCurrency(item.sellPrice, invCurrency)}
                      </td>
                    )}
                    {activeTpl.columns.total && (
                      <td className="py-1.5 px-1.5 text-end font-bold tabular-nums">
                        {formatCurrency(
                          item.sellPrice * item.quantity,
                          invCurrency
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals */}
            <div className="border-t border-dashed border-slate-300 pt-3 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-600">{lbl('المجموع الفرعي', 'Subtotal')}:</span>
                <span className="font-semibold tabular-nums">
                  {formatCurrency(enrichedInvoice.subtotal, invCurrency)}
                </span>
              </div>
              {activeTpl.columns.discount && enrichedInvoice.discount > 0 && (
                <div className="flex justify-between text-rose-600">
                  <span>{lbl('الخصم', 'Discount')}:</span>
                  <span className="font-semibold tabular-nums">
                    -{formatCurrency(enrichedInvoice.discount, invCurrency)}
                  </span>
                </div>
              )}
              {activeTpl.columns.tax && (enrichedInvoice.taxAmount || 0) > 0 && (
                <div
                  className="flex justify-between"
                  style={{ color: activeTpl.primaryColor }}
                >
                  <span>
                    {lbl('ضريبة القيمة المضافة', 'VAT')} (
                    {formatNumber(enrichedInvoice.taxRate || settings.vatRate)}%):
                  </span>
                  <span className="font-semibold tabular-nums">
                    +
                    {formatCurrency(
                      enrichedInvoice.taxAmount || 0,
                      invCurrency
                    )}
                  </span>
                </div>
              )}
              <div
                className="flex justify-between font-extrabold text-slate-900 pt-1.5 border-t border-slate-200"
                style={{ fontSize: `${activeTpl.fontSize + 2}px` }}
              >
                <span>{lbl('الصافي المطلوب', 'Net Total')}:</span>
                <span
                  className="tabular-nums"
                  style={{ color: activeTpl.primaryColor }}
                >
                  {formatCurrency(enrichedInvoice.total, invCurrency)}
                </span>
              </div>
              {enrichedInvoice.paymentMethod === 'credit' && (
                <div className="flex justify-between text-[11px] text-amber-800 bg-amber-50 px-2.5 py-1.5 rounded">
                  <span>
                    {lbl('المدفوع', 'Paid')}:{' '}
                    {formatCurrency(enrichedInvoice.paidAmount, invCurrency)}
                  </span>
                  <span className="font-bold">
                    {lbl('المتبقي آجل', 'Remaining')}:{' '}
                    {formatCurrency(
                      enrichedInvoice.remainingAmount,
                      invCurrency
                    )}
                  </span>
                </div>
              )}
            </div>

            {/* E-Invoice QR Code & Reference */}
            {showQrEffective && (
              <div className="pt-3 border-t border-dashed border-slate-300 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 flex-1 min-w-[140px]">
                  <div className="inline-flex items-center gap-1 font-bold text-slate-800 text-[11px]">
                    <QrCode className="w-3.5 h-3.5 text-blue-600" />
                    <span>{lbl('رمز الفاتورة الإلكترونية (TLV QR)', 'E-Invoice QR Code (TLV)')}</span>
                  </div>
                  {enrichedInvoice.eInvoiceUuid && (
                    <div
                      dir="ltr"
                      className="font-mono text-[9px] text-slate-500 break-all"
                    >
                      UUID: {enrichedInvoice.eInvoiceUuid}
                    </div>
                  )}
                  <div className="flex items-start gap-1 text-[9px] text-amber-700 leading-snug">
                    <ShieldAlert className="w-3 h-3 shrink-0 mt-0.5" />
                    <span>
                      {lbl(
                        'جاهز للطباعة والتحقق الضريبي المحلي (TLV QR) — الربط الرسمي يتطلب التوقيع الإلكتروني وبوابة مصلحة الضرائب (ETA).',
                        'Ready for local print and TLV QR verification — official filing requires digital signature and ETA portal integration.'
                      )}
                    </span>
                  </div>
                </div>
                <img
                  src={qrDataUrl}
                  alt={lbl('رمز الفاتورة الإلكترونية QR', 'E-Invoice QR Code')}
                  data-testid="invoice-einvoice-qr"
                  className={`${
                    isCompact ? 'w-20 h-20' : 'w-24 h-24'
                  } rounded-lg border border-slate-200 bg-white p-1 shrink-0`}
                />
              </div>
            )}

            <div
              className="text-center text-slate-500 pt-3 border-t border-dashed border-slate-300"
              style={{ fontSize: `${Math.max(9, activeTpl.fontSize - 1)}px` }}
            >
              <p>{activeTpl.footerText || settings.invoiceFooter}</p>
              <p className="mt-1">{lbl('الكاشير', 'Cashier')}: {enrichedInvoice.cashierName}</p>
              {showPoweredBy && (
                <p className="mt-1 text-[10px] text-slate-400">
                  {lbl('مدعوم من', 'Powered by')} {platformBrandName}
                </p>
              )}
            </div>
          </div>
        </div>
          );
        })()}
      </div>

      <WhatsAppSendModal
        open={whatsappOpen}
        title={`إرسال الفاتورة #${formatNumber(
          enrichedInvoice.invoiceNumber
        )} عبر واتساب`}
        initialPhone={matchedCustomer?.phone || ''}
        initialMessage={buildInvoiceWhatsAppMessage(enrichedInvoice, settings)}
        onClose={() => setWhatsappOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
};
