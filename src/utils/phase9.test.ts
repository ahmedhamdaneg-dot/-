import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_STORE_STATE } from '../data/seedData';
import {
  DEFAULT_CHART_OF_ACCOUNTS,
  computeTrialBalance,
  createManualJournalEntry,
  getEffectiveAccountCatalog,
} from './accounting';
import { buildCsvContent } from './excel';
import { buildEscPosReceiptBytes } from './escpos';
import {
  attachInvoiceEInvoiceMetadata,
  buildPublicCatalogItems,
  buildPublicCatalogStore,
  convertOnlineOrderToSaleData,
  createOnlineOrderDraft,
} from './phase9';
import {
  buildEgyptianEInvoiceQrPayload,
  decodeTlvBase64QrPayload,
  generateEInvoiceUuid,
  generateQrSvg,
} from './qrCode';
import {
  DEFAULT_WHATSAPP_TEMPLATES,
  buildBulkDebtReminders,
  buildWhatsAppHref,
  normalizeEgyptPhone,
  renderWhatsAppTemplate,
} from './whatsapp';

test('buildPublicCatalogItems hides hidden items and strips all purchase costs', () => {
  const sampleProducts = [
    ...INITIAL_STORE_STATE.products.slice(0, 2),
    {
      ...INITIAL_STORE_STATE.products[2],
      id: 'p-hidden',
      showInCatalog: false,
    },
  ];
  const publicItems = buildPublicCatalogItems(sampleProducts);
  assert.equal(publicItems.length, 2);
  publicItems.forEach((item) => {
    const raw = item as unknown as Record<string, unknown>;
    assert.equal('purchasePrice' in raw, false);
    assert.equal('lastPurchaseCost' in raw, false);
    assert.equal('supplierId' in raw, false);
    assert.equal(item.showInCatalog, true);
  });

  const storeMeta = buildPublicCatalogStore(INITIAL_STORE_STATE);
  assert.equal(storeMeta.storeName, INITIAL_STORE_STATE.settings.storeName);
  assert.equal('taxNumber' in (storeMeta as unknown as Record<string, unknown>), false);
});

test('online order creation & one-click conversion validates stock and builds balanced accounting records', () => {
  const firstProd = INITIAL_STORE_STATE.products[0];
  const draft = createOnlineOrderDraft({
    orderNumber: 901,
    customerName: 'عميل تجريبي',
    customerPhone: '01099887766',
    address: 'القاهرة - مدينة نصر',
    items: [
      {
        productId: firstProd.id,
        barcode: firstProd.barcode,
        name: firstProd.name,
        unit: firstProd.unit,
        conversionFactor: 1,
        sellPrice: firstProd.sellPrice,
        quantity: 2,
        artwork: firstProd.artwork,
      },
    ],
    vatEnabled: true,
    vatRate: 14,
  });

  assert.equal(draft.status, 'new');
  assert.equal(draft.subtotal, Number((firstProd.sellPrice * 2).toFixed(2)));

  const converted = convertOnlineOrderToSaleData({
    order: draft,
    products: INITIAL_STORE_STATE.products,
    customers: INITIAL_STORE_STATE.customers,
    settings: INITIAL_STORE_STATE.settings,
    paymentMethod: 'cash',
    actorName: 'أحمد علي',
    nextInvoiceNumber: 3001,
    nextJournalNumber: 500,
    nextDeliveryNumber: 200,
    createDelivery: true,
    driverName: 'سائق 1',
    deliveryCost: 50,
  });

  assert.equal(converted.invoice.invoiceNumber, 3001);
  assert.ok(converted.invoice.eInvoiceUuid?.startsWith('EG-'));
  assert.ok(converted.invoice.eInvoiceQrPayload);
  assert.equal(
    converted.journalEntry.totalDebit,
    converted.journalEntry.totalCredit
  );
  assert.ok(converted.treasuryTx !== null);
  assert.equal(converted.deliveryOrder?.deliveryNumber, 200);
  assert.equal(converted.updatedOrder.convertedInvoiceId, converted.invoice.id);

  // Verify warranty expiry date calculation when product has warrantyMonths
  const warrantiedProd = {
    ...INITIAL_STORE_STATE.products[1],
    id: 'p-war-test',
    warrantyMonths: 12,
  };
  const draftWar = createOnlineOrderDraft({
    orderNumber: 902,
    customerName: 'عميل ضمان',
    customerPhone: '01099887765',
    address: 'الجيزة',
    items: [
      {
        productId: warrantiedProd.id,
        barcode: warrantiedProd.barcode,
        name: warrantiedProd.name,
        unit: warrantiedProd.unit,
        conversionFactor: 1,
        sellPrice: warrantiedProd.sellPrice,
        quantity: 1,
        artwork: warrantiedProd.artwork,
      },
    ],
    vatEnabled: false,
    vatRate: 14,
  });
  const convertedWar = convertOnlineOrderToSaleData({
    order: draftWar,
    products: [warrantiedProd],
    customers: INITIAL_STORE_STATE.customers,
    settings: INITIAL_STORE_STATE.settings,
    paymentMethod: 'cash',
    actorName: 'أحمد علي',
    nextInvoiceNumber: 3002,
    nextJournalNumber: 501,
    nextDeliveryNumber: 201,
  });
  assert.equal(convertedWar.warranties.length, 1);
  assert.equal(convertedWar.warranties[0].warrantyMonths, 12);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(convertedWar.warranties[0].expiryDate));
});

test('WhatsApp normalization, template rendering, and bulk debt reminder builder work properly', () => {
  assert.equal(normalizeEgyptPhone('010-2488-9910'), '201024889910');
  assert.equal(normalizeEgyptPhone('00201112223334'), '201112223334');

  const msg = renderWhatsAppTemplate(DEFAULT_WHATSAPP_TEMPLATES.debtReminder, {
    name: 'مؤسسة النهضة',
    balance: '1,250 ج.م',
    store: 'المخزن الشامل',
  });
  assert.ok(msg.includes('مؤسسة النهضة'));
  assert.ok(msg.includes('1,250 ج.م'));

  const href = buildWhatsAppHref('01024889910', msg);
  assert.ok(href.startsWith('https://wa.me/201024889910?text='));

  const bulk = buildBulkDebtReminders(
    [
      {
        customerId: 'c1',
        customerName: 'مقاول النهضة',
        phone: '01012345678',
        balance: 2143.2,
        oldestDays: 42,
      },
    ],
    DEFAULT_WHATSAPP_TEMPLATES.bulkDebtReminder,
    INITIAL_STORE_STATE.settings
  );
  assert.equal(bulk.length, 1);
  assert.ok(bulk[0].message.includes('42'));
  assert.ok(bulk[0].href.includes('201012345678'));
});

test('editable Chart of Accounts, manual journal entry, CSV export, ESC/POS, and E-Invoice QR work together', async () => {
  const customChart = [
    ...DEFAULT_CHART_OF_ACCOUNTS,
    {
      code: '5300',
      name: 'مصروفات تسويق وإعلان',
      group: 'expense' as const,
      normalSide: 'debit' as const,
      externalCode: 'EXP-MKT',
      isSystem: false,
      active: true,
    },
  ];
  const catalog = getEffectiveAccountCatalog(customChart);
  assert.equal(catalog['5300'].name, 'مصروفات تسويق وإعلان');

  const manualJe = createManualJournalEntry({
    id: 'je-man-1',
    entryNumber: 999,
    date: '2026-12-15T10:00:00.000Z',
    description: 'سداد إعلان مطبوع',
    lines: [
      { accountCode: '5300', debit: 450, credit: 0, memo: 'دعاية' },
      { accountCode: '1010', debit: 0, credit: 450, memo: 'نقدي' },
    ],
    createdBy: 'أحمد علي',
    customAccounts: customChart,
  });

  assert.equal(manualJe.totalDebit, 450);
  assert.equal(manualJe.totalCredit, 450);
  assert.throws(() =>
    createManualJournalEntry({
      id: 'je-bad',
      entryNumber: 1000,
      date: '2026-12-15T10:00:00.000Z',
      description: 'قيد غير متوازن',
      lines: [
        { accountCode: '5300', debit: 450, credit: 0 },
        { accountCode: '1010', debit: 0, credit: 400 },
      ],
      createdBy: 'أحمد علي',
      customAccounts: customChart,
    })
  );

  const tb = computeTrialBalance(
    [...INITIAL_STORE_STATE.journalEntries, manualJe],
    customChart
  );
  assert.equal(tb.isBalanced, true);
  assert.ok(tb.rows.some((r) => r.accountCode === '5300' && r.netDebit === 450));

  const csv = buildCsvContent([{ الحساب: '5300', الوصف: 'إعلان, مطبوع' }]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"إعلان, مطبوع"'));

  const enrichedInv = attachInvoiceEInvoiceMetadata(
    INITIAL_STORE_STATE.invoices[0],
    INITIAL_STORE_STATE.settings,
    INITIAL_STORE_STATE.customers[0]
  );
  assert.ok(enrichedInv.eInvoiceQrPayload);
  assert.equal(
    enrichedInv.eInvoiceUuid,
    generateEInvoiceUuid(
      INITIAL_STORE_STATE.invoices[0].id,
      INITIAL_STORE_STATE.invoices[0].invoiceNumber
    )
  );

  const tlv = buildEgyptianEInvoiceQrPayload({
    sellerName: 'المخزن الشامل',
    taxNumber: '305-842-910',
    timestampIso: '2026-12-15T10:00:00.000Z',
    totalWithVat: 1140,
    vatAmount: 140,
    invoiceUuid: 'EG-TEST-01',
  });
  const decoded = decodeTlvBase64QrPayload(tlv);
  assert.equal(decoded[1], 'المخزن الشامل');
  assert.equal(decoded[2], '305-842-910');
  assert.equal(decoded[4], '1140.00');
  assert.equal(decoded[5], '140.00');
  assert.equal(decoded[6], 'EG-TEST-01');

  const svg = await generateQrSvg(tlv, 140);
  assert.ok(svg.includes('<svg'));

  const esc80 = buildEscPosReceiptBytes(enrichedInv, INITIAL_STORE_STATE.settings, '80mm');
  assert.equal(esc80[0], 0x1b);
  assert.equal(esc80[1], 0x40);
  assert.ok(esc80.length > 80);
  assert.equal(esc80[esc80.length - 4], 0x1d);
  assert.equal(esc80[esc80.length - 3], 0x56);
});
