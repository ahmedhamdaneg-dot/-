import {
  Customer,
  InventoryValuationMethod,
  Invoice,
  Partner,
  Product,
  PurchaseInvoice,
  PurchaseReturn,
  SalesReturn,
  TreasuryTransaction,
} from '../types/store';
import { roundMoney } from './rounding';

export interface VatSummaryResult {
  outputVat: number;
  salesReturnsVat: number;
  netOutputVat: number;
  inputVat: number;
  returnsVat: number;
  netInputVat: number;
  vatRemitted: number;
  vatLiability: number;
}

export function computeVatSummary(params: {
  invoices: Invoice[];
  salesReturns?: SalesReturn[];
  purchaseInvoices: PurchaseInvoice[];
  purchaseReturns?: PurchaseReturn[];
  treasuryTransactions: TreasuryTransaction[];
}): VatSummaryResult {
  const outputVat = roundMoney(
    params.invoices.reduce((s, i) => s + (i.taxAmount || 0), 0)
  );
  const salesReturnsVat = roundMoney(
    (params.salesReturns || []).reduce((s, r) => s + (r.taxAmount || 0), 0)
  );
  const netOutputVat = roundMoney(Math.max(0, outputVat - salesReturnsVat));
  const inputVat = roundMoney(
    params.purchaseInvoices.reduce((s, p) => s + (p.taxAmount || 0), 0)
  );
  const returnsVat = roundMoney(
    (params.purchaseReturns || []).reduce((s, r) => s + (r.taxAmount || 0), 0)
  );
  const netInputVat = roundMoney(Math.max(0, inputVat - returnsVat));
  const vatRemitted = roundMoney(
    params.treasuryTransactions
      .filter((t) => t.source === 'tax_payment' && t.type === 'out')
      .reduce((s, t) => s + t.amount, 0)
  );
  const vatLiability = roundMoney(
    Math.max(0, netOutputVat - netInputVat - vatRemitted)
  );

  return {
    outputVat,
    salesReturnsVat,
    netOutputVat,
    inputVat,
    returnsVat,
    netInputVat,
    vatRemitted,
    vatLiability,
  };
}

export function getValuationMethodLabel(
  method?: InventoryValuationMethod,
  midpointPercent = 50
): string {
  if (method === 'sell') return 'بسعر البيع';
  if (method === 'midpoint') {
    return `بسعر وسط (${Math.min(100, Math.max(0, Number(midpointPercent) || 0))}٪ من الهامش)`;
  }
  return 'بسعر التكلفة';
}

export interface CompanyValuationResult {
  inventoryCost: number;
  inventorySellValue: number;
  inventoryValuation: number;
  valuationMethod: InventoryValuationMethod;
  valuationMidpointPercent: number;
  goodwillAmount: number;
  treasuryBalance: number;
  receivables: number;
  supplierPayables: number;
  vatLiability: number;
  otherLiabilities: number;
  payables: number;
  companyEquity: number;
  activePartnerShares: number;
  totalShares: number;
  sharePrice: number;
}

export function computeCompanyValuation(params: {
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  salesReturns?: SalesReturn[];
  purchaseInvoices: PurchaseInvoice[];
  purchaseReturns?: PurchaseReturn[];
  treasuryOpeningBalance: number;
  treasuryTransactions: TreasuryTransaction[];
  ownerShares: number;
  partners: Partner[];
  otherLiabilities?: number;
  valuationMethod?: InventoryValuationMethod;
  valuationMidpointPercent?: number;
  goodwillAmount?: number;
}): CompanyValuationResult {
  const valuationMethod: InventoryValuationMethod = params.valuationMethod || 'cost';
  const rawMidpoint = Number(params.valuationMidpointPercent);
  const valuationMidpointPercent = Math.min(
    100,
    Math.max(0, Number.isFinite(rawMidpoint) ? rawMidpoint : 50)
  );
  const goodwillAmount = roundMoney(Math.max(0, Number(params.goodwillAmount) || 0));

  const inventoryCost = roundMoney(
    params.products.reduce((s, p) => s + p.stock * p.purchasePrice, 0)
  );
  const inventorySellValue = roundMoney(
    params.products.reduce((s, p) => s + p.stock * p.sellPrice, 0)
  );

  let inventoryValuation = inventoryCost;
  if (valuationMethod === 'sell') {
    inventoryValuation = inventorySellValue;
  } else if (valuationMethod === 'midpoint') {
    const ratio = valuationMidpointPercent / 100;
    inventoryValuation = roundMoney(
      params.products.reduce(
        (s, p) =>
          s +
          p.stock * (p.purchasePrice + (p.sellPrice - p.purchasePrice) * ratio),
        0
      )
    );
  }

  const totalIn = roundMoney(
    params.treasuryTransactions
      .filter((t) => t.type === 'in')
      .reduce((s, t) => s + t.amount, 0)
  );
  const totalOut = roundMoney(
    params.treasuryTransactions
      .filter((t) => t.type === 'out')
      .reduce((s, t) => s + t.amount, 0)
  );
  const treasuryBalance = roundMoney(
    params.treasuryOpeningBalance + totalIn - totalOut
  );

  const receivables = roundMoney(
    params.customers
      .filter((c) => c.type !== 'supplier' && c.balance > 0)
      .reduce((s, c) => s + c.balance, 0)
  );

  const supplierPayables = roundMoney(
    params.customers
      .filter((c) => c.type === 'supplier' && c.balance > 0)
      .reduce((s, c) => s + c.balance, 0)
  );

  const { vatLiability } = computeVatSummary({
    invoices: params.invoices,
    salesReturns: params.salesReturns,
    purchaseInvoices: params.purchaseInvoices,
    purchaseReturns: params.purchaseReturns,
    treasuryTransactions: params.treasuryTransactions,
  });

  const otherLiab = roundMoney(params.otherLiabilities || 0);
  const payables = roundMoney(supplierPayables + vatLiability + otherLiab);

  const companyEquity = roundMoney(
    inventoryValuation + treasuryBalance + receivables + goodwillAmount - payables
  );

  const activePartnerShares = params.partners
    .filter((p) => p.status === 'active')
    .reduce((s, p) => s + Math.max(0, Number(p.shares) || 0), 0);

  const safeOwnerShares = Math.max(0, Number(params.ownerShares) || 0);
  const totalShares = Number((safeOwnerShares + activePartnerShares).toFixed(4));
  const sharePrice =
    totalShares > 0 && Number.isFinite(companyEquity)
      ? roundMoney(companyEquity / totalShares)
      : 0;

  return {
    inventoryCost,
    inventorySellValue,
    inventoryValuation,
    valuationMethod,
    valuationMidpointPercent,
    goodwillAmount,
    treasuryBalance,
    receivables,
    supplierPayables,
    vatLiability,
    otherLiabilities: otherLiab,
    payables,
    companyEquity,
    activePartnerShares,
    totalShares,
    sharePrice,
  };
}
