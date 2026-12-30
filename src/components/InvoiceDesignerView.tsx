import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Languages,
  Palette,
  Plus,
  Printer,
  Save,
  Star,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../i18n';
import {
  Invoice,
  InvoiceFontFamily,
  InvoicePaperSize,
  InvoiceTemplate,
  InvoiceTemplateDocType,
  StoreSettings,
} from '../types/store';
import {
  buildEscPosReceiptBytes,
  downloadEscPosBinary,
} from '../utils/escpos';
import {
  formatCurrency,
  formatDateTimeArabic,
  formatNumber,
} from '../utils/formatters';
import {
  buildEgyptianEInvoiceQrPayload,
  generateEInvoiceUuid,
  generateQrDataUrl,
} from '../utils/qrCode';
import { ConfirmModal } from './ConfirmModal';
import { StoreLogo } from './StoreLogo';
import { useUnsavedChangesGuard } from '../utils/navigationGuard';

interface InvoiceDesignerViewProps {
  templates: InvoiceTemplate[];
  activeTemplateId: string;
  settings: StoreSettings;
  sampleInvoice?: Invoice;
  allowInvoiceLogo?: boolean;
  onSaveTemplate: (template: InvoiceTemplate) => void;
  onDeleteTemplate: (id: string) => void;
  onSetDefaultTemplate: (id: string) => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

const FONT_OPTIONS: { id: InvoiceFontFamily; label: string }[] = [
  { id: 'Cairo', label: 'Cairo (كايرو)' },
  { id: 'Tajawal', label: 'Tajawal (تجوال)' },
  { id: 'Amiri', label: 'Amiri (أميري)' },
  { id: 'Almarai', label: 'Almarai (المراعي)' },
];

const PAPER_OPTIONS: { id: InvoicePaperSize; label: string; sub: string }[] = [
  { id: 'a4', label: 'ورق A4 مكتبي', sub: 'عرض كامل للتقارير والشركات' },
  { id: 'a5', label: 'ورق A5 نصفي', sub: 'نصف صفحة مكتب مثالي للفواتير' },
  { id: '80mm', label: 'رول حراري 80مم', sub: 'طابعة كاشير قياسية' },
  { id: '58mm', label: 'رول حراري 58مم', sub: 'طابعة كاشير مدمجة' },
];

const DOC_TYPE_OPTIONS: { id: InvoiceTemplateDocType; label: string }[] = [
  { id: 'invoice', label: 'فاتورة بيع / ضريبية' },
  { id: 'receipt', label: 'إيصال قبض / استلام' },
  { id: 'quotation', label: 'عرض سعر للعميل' },
  { id: 'shelf_label', label: 'ملصق رف / تسعيرة' },
];

const COLOR_SWATCHES = [
  '#2563EB',
  '#059669',
  '#0F172A',
  '#0284C7',
  '#7C3AED',
  '#B45309',
  '#DC2626',
];

export const InvoiceDesignerView: React.FC<InvoiceDesignerViewProps> = ({
  templates,
  activeTemplateId,
  settings,
  sampleInvoice,
  allowInvoiceLogo = true,
  onSaveTemplate,
  onDeleteTemplate,
  onSetDefaultTemplate,
  onNotify,
}) => {
  const { t: tUi } = useI18n();
  const [selectedId, setSelectedId] = useState<string>(
    activeTemplateId || templates[0]?.id || ''
  );
  const currentSource = useMemo(
    () => templates.find((t) => t.id === selectedId) || templates[0],
    [templates, selectedId]
  );

  const [draft, setDraft] = useState<InvoiceTemplate>(currentSource);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [sampleQrUrl, setSampleQrUrl] = useState<string>('');

  useEffect(() => {
    if (currentSource) {
      setDraft(currentSource);
    }
  }, [currentSource]);

  const isTemplateDirty = useMemo(
    () =>
      Boolean(
        currentSource && JSON.stringify(draft) !== JSON.stringify(currentSource)
      ),
    [draft, currentSource]
  );

  useUnsavedChangesGuard(isTemplateDirty);

  const demoInvoice: Invoice = useMemo(
    () =>
      sampleInvoice || {
        id: 'sample-inv',
        invoiceNumber: 2480,
        createdAt: new Date().toISOString(),
        customerId: 'c1',
        customerName: 'مؤسسة النهضة للمقاولات',
        items: [
          {
            productId: 'p1',
            barcode: '4230090140520',
            name: 'ماسورة PVC 1 بوصة (الشريف)',
            unit: 'متر',
            sellPrice: 45,
            purchasePrice: 32,
            quantity: 10,
            artwork: 'pvc_pipe',
          },
          {
            productId: 'p5',
            barcode: '4230090108729',
            name: 'خلاط مياه حوض تركي',
            unit: 'قطعة',
            sellPrice: 950,
            purchasePrice: 720,
            quantity: 1,
            artwork: 'faucet',
          },
        ],
        subtotal: 1400,
        discount: 50,
        taxRate: settings.vatRate || 14,
        taxAmount: 189,
        total: 1539,
        paymentMethod: 'cash',
        paidAmount: 1539,
        remainingAmount: 0,
        cashierName: settings.cashierName,
      },
    [sampleInvoice, settings.vatRate, settings.cashierName]
  );

  useEffect(() => {
    let cancelled = false;
    const payload = buildEgyptianEInvoiceQrPayload({
      sellerName: settings.storeName,
      taxNumber: settings.taxNumber || '000-000-000',
      timestampIso: demoInvoice.createdAt,
      totalWithVat: demoInvoice.total,
      vatAmount: demoInvoice.taxAmount || 0,
      invoiceUuid:
        demoInvoice.eInvoiceUuid ||
        generateEInvoiceUuid(demoInvoice.id, demoInvoice.invoiceNumber),
    });
    generateQrDataUrl(payload, 140)
      .then((url) => {
        if (!cancelled) setSampleQrUrl(url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    settings.storeName,
    settings.taxNumber,
    demoInvoice.createdAt,
    demoInvoice.total,
    demoInvoice.taxAmount,
    demoInvoice.eInvoiceUuid,
    demoInvoice.id,
    demoInvoice.invoiceNumber,
  ]);

  const handleCreateNew = () => {
    const newTpl: InvoiceTemplate = {
      ...draft,
      id: `tpl-${Date.now()}`,
      name: `قالب مخصص ${templates.length + 1}`,
    };
    onSaveTemplate(newTpl);
    setSelectedId(newTpl.id);
    onNotify('تم إنشاء قالب فاتورة جديد');
  };

  const handleDuplicate = () => {
    const copyTpl: InvoiceTemplate = {
      ...draft,
      id: `tpl-${Date.now()}`,
      name: `${draft.name} (نسخة)`,
    };
    onSaveTemplate(copyTpl);
    setSelectedId(copyTpl.id);
    onNotify('تم نسخ القالب بنجاح');
  };

  const handleSave = () => {
    if (!draft.name.trim()) {
      onNotify('يرجى كتابة اسم القالب', 'error');
      return;
    }
    onSaveTemplate(draft);
    onNotify(`تم حفظ قالب "${draft.name}"`);
  };

  const previewWidthClass =
    draft.paperSize === '58mm'
      ? 'w-[240px]'
      : draft.paperSize === '80mm'
      ? 'w-[330px]'
      : draft.paperSize === 'a5'
      ? 'w-full max-w-[490px]'
      : 'w-full max-w-[650px]';

  const isCompact = draft.paperSize === '80mm' || draft.paperSize === '58mm';
  const activeDocType: InvoiceTemplateDocType = draft.docType || 'invoice';

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-xl font-bold text-slate-900">مصمم الفواتير والقوالب</h1>
          <p className="text-xs text-slate-500">
            تصميم قوالب الفواتير A4 والحرارية 80مم / 58مم مع معاينة حية فورية
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={draft.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className="px-3 py-2 bg-white border border-blue-200 rounded-lg font-bold text-slate-800 focus:outline-none focus:border-blue-500"
          >
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.name} {tpl.id === activeTemplateId ? '★ (الافتراضي)' : ''}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleCreateNew}
            className="inline-flex items-center gap-1.5 px-3 py-2 font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>جديد</span>
          </button>

          <button
            type="button"
            onClick={handleDuplicate}
            className="inline-flex items-center gap-1.5 px-3 py-2 font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>نسخ</span>
          </button>

          {draft.id !== activeTemplateId ? (
            <button
              type="button"
              onClick={() => onSetDefaultTemplate(draft.id)}
              className="inline-flex items-center gap-1.5 px-3 py-2 font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg cursor-pointer"
            >
              <Star className="w-3.5 h-3.5" />
              <span>تعيين كافتراضي</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 px-3 py-2 font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>القالب الافتراضي</span>
            </span>
          )}

          {templates.length > 1 && (
            <button
              type="button"
              onClick={() => setDeleteTargetId(draft.id)}
              className="inline-flex items-center gap-1 px-3 py-2 font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Controls (Right) + Live Preview (Left) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Controls Column */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-blue-100 p-4 overflow-y-auto desktop-scroll space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">اسم القالب</label>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">نوع المستند</label>
              <select
                value={activeDocType}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    docType: e.target.value as InvoiceTemplateDocType,
                  })
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-blue-500"
              >
                {DOC_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Paper Size */}
          <div>
            <label className="block font-bold text-slate-700 mb-1.5">مقاس الورق</label>
            <div className="grid grid-cols-2 gap-2">
              {PAPER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraft({ ...draft, paperSize: opt.id })}
                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                    draft.paperSize === opt.id
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50'
                  }`}
                >
                  <div className="font-bold">{opt.label}</div>
                  <div
                    className={`text-[10px] mt-0.5 ${
                      draft.paperSize === opt.id ? 'text-blue-100' : 'text-slate-400'
                    }`}
                  >
                    {opt.id.toUpperCase()}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Independent Invoice Language (decoupled from UI language) */}
          <div data-testid="invoice-designer-language-section">
            <label className="flex items-center gap-1.5 font-bold text-slate-700 mb-1.5">
              <Languages className="w-3.5 h-3.5 text-blue-600" />
              <span>{tUi('invoice.languageLabel')}</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'ar', label: tUi('invoice.langAr') },
                { id: 'en', label: tUi('invoice.langEn') },
                { id: 'bilingual', label: tUi('invoice.langBilingual') },
              ] as const).map((opt) => {
                const active = (draft.language || 'ar') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`invoice-lang-opt-${opt.id}`}
                    onClick={() => setDraft({ ...draft, language: opt.id })}
                    className={`p-2 rounded-xl border text-center font-bold transition-all cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-slate-500 mt-1">
              {tUi('invoice.languageHint')}
            </p>
          </div>

          {/* Font & Size */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">نوع الخط</label>
              <select
                value={draft.fontFamily}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    fontFamily: e.target.value as InvoiceFontFamily,
                  })
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                حجم الخط الأساسي ({formatNumber(draft.fontSize)} px)
              </label>
              <input
                type="range"
                min="9"
                max="16"
                step="1"
                value={draft.fontSize}
                onChange={(e) =>
                  setDraft({ ...draft, fontSize: Number(e.target.value) })
                }
                className="w-full mt-2 accent-blue-600 cursor-pointer"
              />
            </div>
          </div>

          {/* Primary Color */}
          <div>
            <label className="flex items-center gap-1.5 font-bold text-slate-700 mb-1.5">
              <Palette className="w-3.5 h-3.5 text-blue-600" />
              <span>اللون الرئيسي للفاتورة</span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDraft({ ...draft, primaryColor: c })}
                  style={{ backgroundColor: c }}
                  className={`w-7 h-7 rounded-lg cursor-pointer transition-transform ${
                    draft.primaryColor === c
                      ? 'ring-2 ring-offset-2 ring-blue-500 scale-110'
                      : ''
                  }`}
                  aria-label={c}
                />
              ))}
              <input
                type="color"
                value={draft.primaryColor}
                onChange={(e) => setDraft({ ...draft, primaryColor: e.target.value })}
                className="w-8 h-7 rounded border border-slate-200 cursor-pointer"
              />
            </div>
          </div>

          {/* Show Logo & Header/Footer */}
          <div className="space-y-3 pt-1 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showLogo}
                onChange={(e) => setDraft({ ...draft, showLogo: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              <span>إظهار شعار المتجر في أعلى الفاتورة</span>
            </label>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                نص الترويسة (Header)
              </label>
              <input
                type="text"
                value={draft.headerText}
                onChange={(e) => setDraft({ ...draft, headerText: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                نص التذييل (Footer)
              </label>
              <textarea
                rows={2}
                value={draft.footerText}
                onChange={(e) => setDraft({ ...draft, footerText: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Show/Hide Columns */}
          <div className="pt-2 border-t border-slate-100">
            <div className="font-bold text-slate-800 mb-2">
              الأعمدة والبنود الظاهرة في الفاتورة
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { key: 'barcode' as const, label: 'عمود الباركود' },
                { key: 'unit' as const, label: 'عمود الوحدة' },
                { key: 'quantity' as const, label: 'عمود الكمية' },
                { key: 'price' as const, label: 'عمود سعر الوحدة' },
                { key: 'discount' as const, label: 'سطر الخصم' },
                { key: 'tax' as const, label: 'سطر الضريبة' },
                { key: 'total' as const, label: 'عمود الإجمالي' },
              ].map((col) => (
                <label
                  key={col.key}
                  className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 border border-slate-100 cursor-pointer hover:bg-blue-50/50"
                >
                  <input
                    type="checkbox"
                    checked={draft.columns[col.key]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        columns: {
                          ...draft.columns,
                          [col.key]: e.target.checked,
                        },
                      })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  <span className="font-semibold text-slate-700">{col.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="pt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>حفظ التعديلات على القالب</span>
            </button>
          </div>
        </div>

        {/* Live Preview Column */}
        <div className="lg:col-span-7 bg-[#F4F8FF] rounded-xl border border-blue-100 p-4 flex flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 shrink-0">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <FileText className="w-4 h-4 text-blue-600" />
              <span>
                معاينة حية ({draft.paperSize.toUpperCase()} —{' '}
                {DOC_TYPE_OPTIONS.find((d) => d.id === activeDocType)?.label})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const width: '80mm' | '58mm' =
                    draft.paperSize === '58mm' ? '58mm' : '80mm';
                  const bytes = buildEscPosReceiptBytes(
                    demoInvoice,
                    settings,
                    width
                  );
                  downloadEscPosBinary(bytes, `escpos-sample-${width}.prn`);
                  onNotify(`تم تنزيل ملف اختبار ESC/POS (${width})`);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>اختبار ESC/POS (.PRN)</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة تجريبية</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto desktop-scroll flex justify-center items-start py-2">
            <div
              id="printable-invoice-area"
              data-paper={draft.paperSize}
              style={{
                fontFamily: `'${draft.fontFamily}', 'Cairo', sans-serif`,
                fontSize: `${draft.fontSize}px`,
              }}
              className={`${previewWidthClass} bg-white text-slate-900 rounded-xl border border-slate-200 shadow-lg ${
                isCompact ? 'p-3.5 space-y-2.5' : 'p-6 space-y-4'
              } transition-all duration-200`}
            >
              {/* Header */}
              <div
                className="text-center border-b border-dashed pb-3"
                style={{ borderColor: draft.primaryColor }}
              >
                {draft.showLogo && allowInvoiceLogo && (
                  <div className="inline-flex items-center justify-center mb-1.5">
                    <StoreLogo
                      className={isCompact ? 'w-9 h-9' : 'w-12 h-12'}
                      logoUrl={settings.logoUrl}
                    />
                  </div>
                )}
                <h2
                  className="font-extrabold"
                  style={{
                    color: draft.primaryColor,
                    fontSize: `${draft.fontSize + 5}px`,
                  }}
                >
                  {settings.storeName}
                </h2>
                {settings.storeSubtitle && (
                  <p className="opacity-75" style={{ fontSize: `${draft.fontSize - 1}px` }}>
                    {settings.storeSubtitle}
                  </p>
                )}
                {draft.headerText && (
                  <p
                    className="font-bold mt-1"
                    style={{
                      color: draft.primaryColor,
                      fontSize: `${draft.fontSize - 1}px`,
                    }}
                  >
                    {draft.headerText}
                  </p>
                )}
                <p className="opacity-75 mt-1 tabular-nums" style={{ fontSize: `${draft.fontSize - 2}px` }}>
                  {settings.address} · ت: {settings.phone}
                </p>
                {settings.taxNumber && (
                  <p className="opacity-75 tabular-nums" style={{ fontSize: `${draft.fontSize - 2}px` }}>
                    الرقم الضريبي: {settings.taxNumber}
                  </p>
                )}
              </div>

              {/* Metadata */}
              <div
                className={`grid ${
                  draft.paperSize === '58mm' ? 'grid-cols-1 gap-1' : 'grid-cols-2 gap-1.5'
                } bg-slate-50 p-2.5 rounded-lg border border-slate-100`}
                style={{ fontSize: `${Math.max(9, draft.fontSize - 1)}px` }}
              >
                <div>
                  <span className="opacity-70">رقم الفاتورة: </span>
                  <strong className="tabular-nums">
                    {settings.invoicePrefix}
                    {formatNumber(demoInvoice.invoiceNumber)}
                  </strong>
                </div>
                <div className={draft.paperSize === '58mm' ? '' : 'text-left'}>
                  <span className="opacity-70">التاريخ: </span>
                  <span className="tabular-nums">
                    {formatDateTimeArabic(demoInvoice.createdAt)}
                  </span>
                </div>
                <div>
                  <span className="opacity-70">العميل: </span>
                  <strong>{demoInvoice.customerName}</strong>
                </div>
                <div className={draft.paperSize === '58mm' ? '' : 'text-left'}>
                  <span className="opacity-70">الدفع: </span>
                  <strong style={{ color: draft.primaryColor }}>
                    {demoInvoice.paymentMethod === 'cash' ? 'نقدي' : 'آجل'}
                  </strong>
                </div>
              </div>

              {/* Items Table */}
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr
                    className="border-b-2 text-white"
                    style={{
                      backgroundColor: draft.primaryColor,
                      borderColor: draft.primaryColor,
                    }}
                  >
                    <th className="py-1.5 px-1.5">الصنف</th>
                    {draft.columns.barcode && <th className="py-1.5 px-1 text-center">الباركود</th>}
                    {draft.columns.unit && <th className="py-1.5 px-1 text-center">الوحدة</th>}
                    {draft.columns.quantity && <th className="py-1.5 px-1 text-center">الكمية</th>}
                    {draft.columns.price && <th className="py-1.5 px-1 text-center">السعر</th>}
                    {draft.columns.total && <th className="py-1.5 px-1.5 text-left">الإجمالي</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {demoInvoice.items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 px-1.5 font-semibold">{item.name}</td>
                      {draft.columns.barcode && (
                        <td className="py-1.5 px-1 text-center font-mono text-[0.85em]">
                          {item.barcode}
                        </td>
                      )}
                      {draft.columns.unit && (
                        <td className="py-1.5 px-1 text-center">{item.unit}</td>
                      )}
                      {draft.columns.quantity && (
                        <td className="py-1.5 px-1 text-center tabular-nums">
                          {formatNumber(item.quantity)}
                        </td>
                      )}
                      {draft.columns.price && (
                        <td className="py-1.5 px-1 text-center tabular-nums">
                          {formatNumber(item.sellPrice)}
                        </td>
                      )}
                      {draft.columns.total && (
                        <td className="py-1.5 px-1.5 text-left font-bold tabular-nums">
                          {formatCurrency(
                            item.sellPrice * item.quantity,
                            settings.currency
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Totals */}
              <div className="border-t border-dashed border-slate-300 pt-2.5 space-y-1">
                <div className="flex justify-between">
                  <span className="opacity-75">المجموع الفرعي:</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(demoInvoice.subtotal, settings.currency)}
                  </span>
                </div>
                {draft.columns.discount && demoInvoice.discount > 0 && (
                  <div className="flex justify-between text-rose-600">
                    <span>الخصم:</span>
                    <span className="font-semibold tabular-nums">
                      -{formatCurrency(demoInvoice.discount, settings.currency)}
                    </span>
                  </div>
                )}
                {draft.columns.tax && (demoInvoice.taxAmount || 0) > 0 && (
                  <div className="flex justify-between" style={{ color: draft.primaryColor }}>
                    <span>ضريبة القيمة المضافة ({formatNumber(demoInvoice.taxRate || 14)}٪):</span>
                    <span className="font-semibold tabular-nums">
                      +{formatCurrency(demoInvoice.taxAmount || 0, settings.currency)}
                    </span>
                  </div>
                )}
                <div
                  className="flex justify-between font-extrabold pt-1.5 border-t border-slate-200"
                  style={{ fontSize: `${draft.fontSize + 2}px` }}
                >
                  <span>الصافي المطلوب:</span>
                  <span className="tabular-nums" style={{ color: draft.primaryColor }}>
                    {formatCurrency(demoInvoice.total, settings.currency)}
                  </span>
                </div>
              </div>

              {/* E-Invoice QR Code & Footer */}
              {settings.eInvoiceEnabled !== false && sampleQrUrl && activeDocType === 'invoice' && (
                <div className="pt-2.5 border-t border-dashed border-slate-300 flex items-center justify-between gap-3">
                  <div className="text-right space-y-0.5 flex-1">
                    <div className="font-bold text-slate-800">
                      رمز الاستجابة السريعة (E-Invoice QR)
                    </div>
                    <div className="text-[10px] text-slate-500">
                      متوافق مع بيانات ضريبة القيمة المضافة والرقم الضريبي للمنشأة
                    </div>
                  </div>
                  <img
                    src={sampleQrUrl}
                    alt="QR Code"
                    className="w-16 h-16 rounded border border-slate-200 bg-white p-0.5 shrink-0"
                  />
                </div>
              )}

              <div
                className="text-center opacity-80 pt-2.5 border-t border-dashed border-slate-300"
                style={{ fontSize: `${Math.max(9, draft.fontSize - 1)}px` }}
              >
                <p>{draft.footerText}</p>
                <p className="mt-1">الكاشير: {demoInvoice.cashierName}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteTargetId)}
        title="حذف قالب الفاتورة"
        message="هل أنت متأكد من حذف هذا القالب؟"
        confirmLabel="حذف القالب"
        onConfirm={() => {
          if (deleteTargetId) {
            onDeleteTemplate(deleteTargetId);
            const remaining = templates.filter((t) => t.id !== deleteTargetId);
            if (remaining[0]) setSelectedId(remaining[0].id);
            setDeleteTargetId(null);
          }
        }}
        onCancel={() => setDeleteTargetId(null)}
      />
    </div>
  );
};
