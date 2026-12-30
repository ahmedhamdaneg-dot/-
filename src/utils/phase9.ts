import {
  AuditLogEntry,
  CartItem,
  Customer,
  DeliveryOrder,
  Invoice,
  JournalEntry,
  OnlineOrder,
  OnlineOrderItem,
  PaymentMethod,
  Product,
  PublicCatalogProduct,
  PublicCatalogStore,
  StoreSettings,
  StoreState,
  TreasuryTransaction,
  WarrantyRecord,
} from '../types/store';
import { createSaleJournalEntry } from './accounting';
import { computeWarrantyExpiry } from './phase8';
import {
  buildEgyptianEInvoiceQrPayload,
  generateEInvoiceUuid,
} from './qrCode';
import { roundMoney, roundQuantity } from './rounding';
import { uniqueId } from './warehouseStock';

export const ONLINE_ORDER_STATUS_LABELS: Record<OnlineOrder['status'], string> = {
  new: 'جديد',
  preparing: 'قيد التجهيز',
  ready: 'جاهز',
  delivered: 'تم التسليم',
  cancelled: 'ملغي',
};

/**
 * Strips all cost/margin/financial fields before publishing store metadata to publicCatalog.
 */
export function buildPublicCatalogStore(
  state: Pick<StoreState, 'settings' | 'branches'>,
  storeId = 'main_store'
): PublicCatalogStore {
  return {
    storeId,
    storeName: state.settings.storeName,
    storeSubtitle: state.settings.storeSubtitle,
    phone: state.settings.phone,
    address: state.settings.address,
    currency: state.settings.currency,
    vatEnabled: Boolean(state.settings.vatEnabled),
    vatRate: Number(state.settings.vatRate) || 0,
    catalogEnabled: state.settings.catalogEnabled !== false,
    catalogWelcomeNote: state.settings.catalogWelcomeNote || '',
    branches: (state.branches || [])
      .filter((b) => b.active)
      .map((b) => ({
        id: b.id,
        name: b.name,
        location: b.location,
        phone: b.phone,
      })),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Maps internal Product documents into customer-safe PublicCatalogProduct objects.
 * Explicitly omits purchasePrice, lastPurchaseCost, supplierId, and contractorPrice.
 */
export function buildPublicCatalogItems(
  products: Product[],
  storeId = 'main_store'
): PublicCatalogProduct[] {
  return products
    .filter((p) => p.showInCatalog !== false)
    .map((p) => {
      const publicItem: PublicCatalogProduct = {
        id: p.id,
        storeId,
        barcode: p.barcode,
        name: p.name,
        category: p.category,
        unit: p.unit,
        sellPrice: roundMoney(p.sellPrice),
        wholesalePrice: roundMoney(p.wholesalePrice),
        stock: roundQuantity(Math.max(0, p.stock)),
        minStock: roundQuantity(Math.max(0, p.minStock)),
        artwork: p.artwork,
        showInCatalog: true,
      };
      if (p.subCategory) publicItem.subCategory = p.subCategory;
      if (p.imageUrl) publicItem.imageUrl = p.imageUrl;
      if (typeof p.warrantyMonths === 'number' && p.warrantyMonths > 0) {
        publicItem.warrantyMonths = p.warrantyMonths;
      }
      if (Array.isArray(p.units) && p.units.length > 0) {
        publicItem.units = p.units.map((u) => ({
          id: u.id,
          name: u.name,
          conversionFactor: u.conversionFactor,
          sellPrice: u.sellPrice,
          wholesalePrice: u.wholesalePrice,
          barcode: u.barcode,
        }));
      }
      return publicItem;
    });
}

export function attachInvoiceEInvoiceMetadata(
  invoice: Invoice,
  settings: StoreSettings,
  customer?: Pick<Customer, 'taxNumber' | 'buyerType'> | null
): Invoice {
  const taxNum = customer?.taxNumber?.trim() || invoice.customerTaxNumber;
  const invoiceTypeCode: 'B2B' | 'B2C' =
    taxNum || customer?.buyerType === 'B' ? 'B2B' : 'B2C';
  const eInvoiceUuid =
    invoice.eInvoiceUuid ||
    generateEInvoiceUuid(invoice.id, invoice.invoiceNumber);
  const eInvoiceQrPayload = buildEgyptianEInvoiceQrPayload({
    sellerName: settings.storeName,
    taxNumber: settings.taxNumber || '000-000-000',
    timestampIso: invoice.createdAt,
    totalWithVat: invoice.total,
    vatAmount: invoice.taxAmount || 0,
    invoiceUuid: eInvoiceUuid,
  });

  return {
    ...invoice,
    eInvoiceUuid,
    invoiceTypeCode,
    eInvoiceQrPayload,
    ...(taxNum ? { customerTaxNumber: taxNum } : {}),
  };
}

export function createOnlineOrderDraft(params: {
  id?: string;
  orderNumber: number;
  customerName: string;
  customerPhone: string;
  address: string;
  branchId?: string;
  notes?: string;
  items: OnlineOrderItem[];
  vatEnabled: boolean;
  vatRate: number;
  createdAt?: string;
}): OnlineOrder {
  const cleanName = params.customerName.trim();
  const cleanPhone = params.customerPhone.trim();
  const cleanAddress = params.address.trim();
  if (!cleanName) throw new Error('يرجى إدخال اسم العميل.');
  if (cleanPhone.length < 5) throw new Error('يرجى إدخال رقم هاتف صحيح.');
  if (!cleanAddress) throw new Error('يرجى إدخال عنوان التوصيل.');

  const cleanItems = params.items
    .filter((i) => i.quantity > 0)
    .map((i) => ({
      ...i,
      quantity: roundQuantity(i.quantity),
      sellPrice: roundMoney(Math.max(0, i.sellPrice)),
    }));
  if (cleanItems.length === 0) {
    throw new Error('سلة الطلب فارغة — أضف صنفاً واحداً على الأقل.');
  }

  const subtotal = roundMoney(
    cleanItems.reduce((sum, i) => sum + i.sellPrice * i.quantity, 0)
  );
  const taxAmount = params.vatEnabled
    ? roundMoney((subtotal * (Number(params.vatRate) || 0)) / 100)
    : 0;
  const total = roundMoney(subtotal + taxAmount);
  const now = params.createdAt || new Date().toISOString();

  return {
    id: params.id || `onl-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    orderNumber: params.orderNumber,
    createdAt: now,
    customerName: cleanName,
    customerPhone: cleanPhone,
    address: cleanAddress,
    ...(params.branchId ? { branchId: params.branchId } : {}),
    items: cleanItems,
    subtotal,
    taxAmount,
    total,
    status: 'new',
    ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
    updatedAt: now,
  };
}

export interface ConvertOnlineOrderResult {
  invoice: Invoice;
  journalEntry: JournalEntry;
  treasuryTx: TreasuryTransaction | null;
  warranties: WarrantyRecord[];
  deliveryOrder: DeliveryOrder | null;
  auditLog: AuditLogEntry;
  updatedOrder: OnlineOrder;
}

export function convertOnlineOrderToSaleData(params: {
  order: OnlineOrder;
  products: Product[];
  customers: Customer[];
  settings: StoreSettings;
  paymentMethod: PaymentMethod;
  actorName: string;
  nextInvoiceNumber: number;
  nextJournalNumber: number;
  nextDeliveryNumber: number;
  createDelivery?: boolean;
  driverName?: string;
  deliveryCost?: number;
}): ConvertOnlineOrderResult {
  const { order, products, customers, settings } = params;
  if (order.convertedInvoiceId) {
    throw new Error(
      `تم تحويل هذا الطلب مسبقاً إلى فاتورة رقم #${order.convertedInvoiceNumber || ''}.`
    );
  }
  if (order.status === 'cancelled') {
    throw new Error('لا يمكن تحويل طلب ملغي إلى فاتورة بيع.');
  }

  const now = new Date().toISOString();
  const productMap = new Map(products.map((p) => [p.id, p]));

  const cartItems: CartItem[] = order.items.map((item) => {
    const prod = productMap.get(item.productId);
    if (!prod) {
      throw new Error(`الصنف "${item.name}" غير موجود حالياً في المخزن.`);
    }
    const conv = item.conversionFactor || 1;
    const baseQuantity = roundQuantity(item.quantity * conv);
    if (prod.stock + 0.0001 < baseQuantity) {
      throw new Error(
        `الرصيد المتاح للصنف "${prod.name}" (${prod.stock} ${prod.unit}) غير كافٍ للكمية المطلوبة (${baseQuantity}).`
      );
    }
    return {
      productId: prod.id,
      barcode: prod.barcode,
      name: prod.name,
      unit: item.unit || prod.unit,
      conversionFactor: conv,
      baseQuantity,
      sellPrice: roundMoney(item.sellPrice),
      purchasePrice: roundMoney(prod.purchasePrice * conv),
      quantity: roundQuantity(item.quantity),
      artwork: prod.artwork,
    };
  });

  const matchedCustomer =
    customers.find(
      (c) =>
        c.type !== 'supplier' &&
        (c.phone.replace(/\s+/g, '') === order.customerPhone.replace(/\s+/g, '') ||
          c.name.trim() === order.customerName.trim())
    ) || null;

  const subtotal = roundMoney(
    cartItems.reduce((s, i) => s + i.sellPrice * i.quantity, 0)
  );
  const vatRate = settings.vatEnabled ? Number(settings.vatRate) || 0 : 0;
  const taxAmount = settings.vatEnabled
    ? roundMoney((subtotal * vatRate) / 100)
    : 0;
  const deliveryFee = roundMoney(Math.max(0, params.deliveryCost || 0));
  const total = roundMoney(subtotal + taxAmount + deliveryFee);

  const isCash = params.paymentMethod === 'cash';
  const paidAmount = isCash ? total : 0;
  const remainingAmount = isCash ? 0 : total;
  const invoiceId = uniqueId('inv-onl');

  const rawInvoice: Invoice = {
    id: invoiceId,
    invoiceNumber: params.nextInvoiceNumber,
    createdAt: now,
    customerId: matchedCustomer?.id || null,
    customerName: matchedCustomer?.name || order.customerName,
    items: cartItems,
    subtotal,
    discount: 0,
    ...(settings.vatEnabled ? { taxRate: vatRate, taxAmount } : {}),
    total,
    paymentMethod: isCash ? 'cash' : 'credit',
    paidAmount,
    remainingAmount,
    cashierName: params.actorName,
    ...(order.branchId ? { branchId: order.branchId } : {}),
    ...(deliveryFee > 0 ? { deliveryFee } : {}),
    notes: `محولة من طلب كتالوج أونلاين #${order.orderNumber} — هاتف: ${order.customerPhone}`,
  };

  const invoice = attachInvoiceEInvoiceMetadata(
    rawInvoice,
    settings,
    matchedCustomer
  );

  const journalEntry = createSaleJournalEntry(
    invoice,
    params.nextJournalNumber,
    params.actorName
  );

  const treasuryTx: TreasuryTransaction | null =
    paidAmount > 0
      ? {
          id: uniqueId('tr-sale-onl'),
          date: now,
          type: 'in',
          source: 'sale',
          title: `مبيعات طلب أونلاين #${order.orderNumber} (فاتورة #${invoice.invoiceNumber})`,
          amount: paidAmount,
          reference: `#${invoice.invoiceNumber}`,
          actor: params.actorName,
          ...(order.branchId ? { branchId: order.branchId } : {}),
        }
      : null;

  const warranties: WarrantyRecord[] = [];
  cartItems.forEach((ci) => {
    const prod = productMap.get(ci.productId);
    if (prod && (prod.warrantyMonths || 0) > 0) {
      warranties.push({
        id: `war-${invoice.id}-${prod.id}`,
        productId: prod.id,
        productName: prod.name,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        customerId: matchedCustomer?.id || null,
        customerName: invoice.customerName,
        customerPhone: order.customerPhone,
        ...(prod.supplierId ? { supplierId: prod.supplierId } : {}),
        warrantyMonths: prod.warrantyMonths!,
        startDate: now.slice(0, 10),
        expiryDate: computeWarrantyExpiry(
          now.slice(0, 10),
          prod.warrantyMonths!
        ),
        createdAt: now,
      });
    }
  });

  const deliveryOrder: DeliveryOrder | null = params.createDelivery
    ? {
        id: `del-onl-${Date.now()}`,
        deliveryNumber: params.nextDeliveryNumber,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        customerId: matchedCustomer?.id || null,
        customerName: invoice.customerName,
        customerPhone: order.customerPhone,
        address: order.address,
        driverName: params.driverName?.trim() || 'مندوب التوصيل',
        deliveryCost: deliveryFee,
        recordCostAsExpense: false,
        status: 'new',
        scheduledDate: now.slice(0, 10),
        notes: order.notes || `توصيل طلب أونلاين #${order.orderNumber}`,
        ...(order.branchId ? { branchId: order.branchId } : {}),
        createdAt: now,
        createdBy: params.actorName,
      }
    : null;

  const updatedOrder: OnlineOrder = {
    ...order,
    status: deliveryOrder ? 'ready' : 'delivered',
    convertedInvoiceId: invoice.id,
    convertedInvoiceNumber: invoice.invoiceNumber,
    ...(deliveryOrder ? { deliveryId: deliveryOrder.id } : {}),
    updatedAt: now,
  };

  const auditLog: AuditLogEntry = {
    id: `log-onl-${Date.now()}`,
    timestamp: now,
    actor: params.actorName,
    action: 'sale',
    entity: `طلب أونلاين #${order.orderNumber}`,
    details: `تحويل الطلب الأونلاين #${order.orderNumber} للعميل "${order.customerName}" إلى فاتورة بيع #${invoice.invoiceNumber} بإجمالي ${invoice.total}`,
  };

  return {
    invoice,
    journalEntry,
    treasuryTx,
    warranties,
    deliveryOrder,
    auditLog,
    updatedOrder,
  };
}
