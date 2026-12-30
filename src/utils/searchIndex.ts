import { Invoice, Product } from '../types/store';

export interface PaginationWindow {
  currentPage: number;
  totalPages: number;
  pageSize: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  pages: number[];
}

export function paginateSlice<T>(
  items: T[],
  page: number,
  pageSize: number
): { rows: T[]; meta: PaginationWindow } {
  const safePageSize = Math.max(1, pageSize);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const startIndex = (currentPage - 1) * safePageSize;
  const endIndex = Math.min(totalItems, startIndex + safePageSize);
  const rows = items.slice(startIndex, endIndex);

  const windowSize = 5;
  let winStart = Math.max(1, currentPage - Math.floor(windowSize / 2));
  const winEnd = Math.min(totalPages, winStart + windowSize - 1);
  if (winEnd - winStart + 1 < windowSize) {
    winStart = Math.max(1, winEnd - windowSize + 1);
  }
  const pages: number[] = [];
  for (let p = winStart; p <= winEnd; p++) pages.push(p);

  return {
    rows,
    meta: {
      currentPage,
      totalPages,
      pageSize: safePageSize,
      totalItems,
      startIndex,
      endIndex,
      pages,
    },
  };
}

export function normalizeArabicSearch(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip harakat
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

export interface ProductSearchEntry {
  product: Product;
  haystack: string;
}

export class ProductSearchIndex {
  private readonly entries: ProductSearchEntry[];
  private readonly barcodeMap: Map<string, Product>;
  private readonly idMap: Map<string, Product>;
  private readonly tokenIndex: Map<string, number[]>;

  constructor(products: Product[]) {
    this.entries = new Array(products.length);
    this.barcodeMap = new Map();
    this.idMap = new Map();
    this.tokenIndex = new Map();

    for (let i = 0; i < products.length; i++) {
      const p = products[i];
      this.idMap.set(p.id, p);
      if (p.barcode) {
        this.barcodeMap.set(p.barcode.trim().toLowerCase(), p);
      }
      if (p.units) {
        for (const u of p.units) {
          if (u.barcode) {
            this.barcodeMap.set(u.barcode.trim().toLowerCase(), p);
          }
        }
      }

      const normName = normalizeArabicSearch(p.name);
      const normSub = p.subCategory ? normalizeArabicSearch(p.subCategory) : '';
      const normLoc = p.location ? normalizeArabicSearch(p.location) : '';
      const normBarcode = p.barcode ? p.barcode.toLowerCase() : '';
      const haystack = `${normName} ${normBarcode} ${normSub} ${normLoc}`;
      this.entries[i] = { product: p, haystack };

      // Inverted prefix index on 2-3 char Arabic/alphanumeric prefixes for O(k) lookup
      const tokens = haystack.split(/\s+/).filter(Boolean);
      const indexedKeys = new Set<string>();
      for (const tok of tokens) {
        if (tok.length >= 2) indexedKeys.add(tok.slice(0, 2));
        if (tok.length >= 3) indexedKeys.add(tok.slice(0, 3));
      }
      indexedKeys.forEach((key) => {
        const list = this.tokenIndex.get(key);
        if (list) list.push(i);
        else this.tokenIndex.set(key, [i]);
      });
    }
  }

  getById(id: string): Product | undefined {
    return this.idMap.get(id);
  }

  findByBarcodeExact(code: string): Product | undefined {
    const clean = code.trim().toLowerCase();
    if (!clean) return undefined;
    return this.barcodeMap.get(clean);
  }

  search(
    query: string,
    filterFn?: (p: Product) => boolean
  ): Product[] {
    const cleanQ = normalizeArabicSearch(query);
    if (!cleanQ) {
      if (!filterFn) return this.entries.map((e) => e.product);
      const out: Product[] = [];
      for (let i = 0; i < this.entries.length; i++) {
        if (filterFn(this.entries[i].product)) out.push(this.entries[i].product);
      }
      return out;
    }

    // Exact barcode fast-path
    const exactBarcode = this.barcodeMap.get(cleanQ);
    if (exactBarcode && (!filterFn || filterFn(exactBarcode))) {
      // Also return prefix barcode matches below if needed, but prioritize exact
    }

    const qTokens = cleanQ.split(/\s+/).filter(Boolean);
    let candidateIndices: number[] | null = null;

    // Intersect inverted prefix buckets for tokens >= 2 chars
    for (const tok of qTokens) {
      if (tok.length < 2) continue;
      const key = tok.length >= 3 ? tok.slice(0, 3) : tok.slice(0, 2);
      const bucket = this.tokenIndex.get(key) || [];
      if (candidateIndices === null || bucket.length < candidateIndices.length) {
        candidateIndices = bucket;
      }
    }

    const results: Product[] = [];
    if (candidateIndices !== null) {
      for (let k = 0; k < candidateIndices.length; k++) {
        const entry = this.entries[candidateIndices[k]];
        if (filterFn && !filterFn(entry.product)) continue;
        let allMatch = true;
        for (const tok of qTokens) {
          if (!entry.haystack.includes(tok)) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) results.push(entry.product);
      }
      return results;
    }

    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      if (filterFn && !filterFn(entry.product)) continue;
      if (entry.haystack.includes(cleanQ)) results.push(entry.product);
    }
    return results;
  }
}

export class InvoiceSearchIndex {
  private readonly entries: { invoice: Invoice; haystack: string }[];
  private readonly numMap: Map<string, Invoice>;

  constructor(invoices: Invoice[]) {
    this.entries = new Array(invoices.length);
    this.numMap = new Map();
    for (let i = 0; i < invoices.length; i++) {
      const inv = invoices[i];
      this.numMap.set(String(inv.invoiceNumber), inv);
      this.entries[i] = {
        invoice: inv,
        haystack: `${inv.invoiceNumber} ${normalizeArabicSearch(inv.customerName)} ${normalizeArabicSearch(inv.cashierName)}`,
      };
    }
  }

  search(query: string, filterFn?: (inv: Invoice) => boolean): Invoice[] {
    const cleanQ = normalizeArabicSearch(query);
    if (!cleanQ) {
      if (!filterFn) return this.entries.map((e) => e.invoice);
      const out: Invoice[] = [];
      for (let i = 0; i < this.entries.length; i++) {
        if (filterFn(this.entries[i].invoice)) out.push(this.entries[i].invoice);
      }
      return out;
    }

    const direct = this.numMap.get(cleanQ.replace('#', ''));
    if (direct && (!filterFn || filterFn(direct))) {
      // Collect matching items keeping exact invoice first
      const out: Invoice[] = [direct];
      for (let i = 0; i < this.entries.length; i++) {
        const e = this.entries[i];
        if (e.invoice.id === direct.id) continue;
        if (filterFn && !filterFn(e.invoice)) continue;
        if (e.haystack.includes(cleanQ)) out.push(e.invoice);
      }
      return out;
    }

    const results: Invoice[] = [];
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (filterFn && !filterFn(e.invoice)) continue;
      if (e.haystack.includes(cleanQ)) results.push(e.invoice);
    }
    return results;
  }
}
