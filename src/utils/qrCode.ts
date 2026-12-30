import QRCode from 'qrcode';

export interface EgyptianEInvoiceQrInput {
  sellerName: string;
  taxNumber: string;
  timestampIso: string;
  totalWithVat: number;
  vatAmount: number;
  invoiceUuid?: string;
}

function encodeUtf8Bytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function encodeTlvField(tag: number, value: string): Uint8Array {
  const valBytes = encodeUtf8Bytes(value);
  const clampedLen = Math.min(255, valBytes.length);
  const out = new Uint8Array(2 + clampedLen);
  out[0] = tag & 0xff;
  out[1] = clampedLen & 0xff;
  out.set(valBytes.subarray(0, clampedLen), 2);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Generates an ETA-compatible TLV Base64 QR payload:
 * Tag 1: Seller / Store Name
 * Tag 2: Tax Registration Number
 * Tag 3: ISO 8601 Invoice Timestamp
 * Tag 4: Total Amount Including VAT
 * Tag 5: VAT Amount
 * Tag 6: Optional Internal E-Invoice Reference UUID
 */
export function buildEgyptianEInvoiceQrPayload(
  input: EgyptianEInvoiceQrInput
): string {
  const fields: Uint8Array[] = [
    encodeTlvField(1, (input.sellerName || 'المتجر').trim()),
    encodeTlvField(2, (input.taxNumber || '000-000-000').trim()),
    encodeTlvField(3, input.timestampIso || new Date().toISOString()),
    encodeTlvField(4, Number(input.totalWithVat || 0).toFixed(2)),
    encodeTlvField(5, Number(input.vatAmount || 0).toFixed(2)),
  ];
  if (input.invoiceUuid) {
    fields.push(encodeTlvField(6, input.invoiceUuid));
  }
  const totalLen = fields.reduce((s, f) => s + f.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const field of fields) {
    merged.set(field, offset);
    offset += field.length;
  }
  return bytesToBase64(merged);
}

export function decodeTlvBase64QrPayload(
  b64: string
): Record<number, string> {
  const bytes = base64ToBytes(b64);
  const decoder = new TextDecoder();
  const result: Record<number, string> = {};
  let i = 0;
  while (i + 1 < bytes.length) {
    const tag = bytes[i];
    const len = bytes[i + 1];
    const start = i + 2;
    const end = Math.min(bytes.length, start + len);
    result[tag] = decoder.decode(bytes.subarray(start, end));
    i = end;
  }
  return result;
}

export function generateEInvoiceUuid(invoiceId: string, invoiceNumber: number): string {
  const cleanId = (invoiceId || `inv-${invoiceNumber}`)
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .padEnd(12, '0')
    .slice(0, 12);
  const numHex = Math.max(0, Math.floor(invoiceNumber))
    .toString(16)
    .toUpperCase()
    .padStart(8, '0');
  return `EG-${numHex}-${cleanId.slice(0, 4)}-${cleanId.slice(4, 8)}-${cleanId.slice(8, 12)}`;
}

export async function generateQrDataUrl(
  content: string,
  size = 180
): Promise<string> {
  return QRCode.toDataURL(content || ' ', {
    width: size,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

export async function generateQrSvg(
  content: string,
  size = 180
): Promise<string> {
  return QRCode.toString(content || ' ', {
    type: 'svg',
    width: size,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}
