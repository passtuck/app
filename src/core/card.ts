export type CardBrand = 'visa' | 'mastercard' | 'amex' | 'maestro' | 'unionpay' | 'jcb' | 'discover' | 'prostir' | 'other';

const BRANDS: { brand: CardBrand; re: RegExp }[] = [
  { brand: 'prostir', re: /^9804/ },
  { brand: 'amex', re: /^3[47]/ },
  { brand: 'jcb', re: /^35(2[89]|[3-8])/ },
  { brand: 'unionpay', re: /^62/ },
  { brand: 'discover', re: /^6(011|4[4-9]|5)/ },
  { brand: 'mastercard', re: /^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/ },
  { brand: 'maestro', re: /^(50|5[6-9]|6)/ },
  { brand: 'visa', re: /^4/ },
];

export const cardDigits = (value: string) => value.replace(/\D/g, '');

export function detectBrand(number: string): CardBrand {
  const digits = cardDigits(number);
  if (!digits) return 'other';
  return BRANDS.find((b) => b.re.test(digits))?.brand ?? 'other';
}

function groups(brand: CardBrand, length: number): number[] {
  if (brand === 'amex') return [4, 6, 5];
  if (length > 16) return [4, 4, 4, 4, length - 16];
  return [4, 4, 4, 4];
}

export function formatCardNumber(value: string): string {
  const digits = cardDigits(value).slice(0, 19);
  const parts: string[] = [];
  let i = 0;
  for (const size of groups(detectBrand(digits), digits.length)) {
    if (i >= digits.length) break;
    parts.push(digits.slice(i, i + size));
    i += size;
  }
  return parts.join(' ');
}

export function maskedCardNumber(last4: string, brand: CardBrand): string {
  if (brand === 'amex') return `•••• •••••• •${last4}`;
  return `•••• •••• •••• ${last4}`;
}

export function luhnValid(value: string): boolean {
  const digits = cardDigits(value);
  if (digits.length < 12 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export function formatExpiry(value: string, previous = ''): string {
  let digits = cardDigits(value).slice(0, 4);
  if (digits.length === 1 && Number(digits) > 1) digits = `0${digits}`;
  if (digits.length >= 2 && Number(digits.slice(0, 2)) > 12) digits = `12${digits.slice(2)}`;
  if (digits.length >= 2 && digits.slice(0, 2) === '00') digits = `01${digits.slice(2)}`;
  const deleting = value.length < previous.length;
  if (digits.length > 2 || (digits.length === 2 && !deleting)) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return digits;
}

export function normalizeExpiry(month: string | number | null | undefined, year: string | number | null | undefined): string {
  const m = cardDigits(String(month ?? '')).slice(0, 2);
  const y = cardDigits(String(year ?? ''));
  if (!m || !y) return '';
  return `${m.padStart(2, '0')}/${y.slice(-2)}`;
}

export function expiryState(expiry: string, now = new Date()): 'valid' | 'soon' | 'expired' | null {
  const m = /^(\d{2})\/(\d{2})$/.exec(expiry.trim());
  if (!m) return null;
  const month = Number(m[1]);
  const year = 2000 + Number(m[2]);
  if (month < 1 || month > 12) return null;
  const end = new Date(year, month, 1);
  if (end <= now) return 'expired';
  const soon = new Date(now.getFullYear(), now.getMonth() + 2, 1);
  return end <= soon ? 'soon' : 'valid';
}

export function cardSummary(number: string): { brand: CardBrand; last4: string } | null {
  const digits = cardDigits(number);
  if (digits.length < 4) return null;
  return { brand: detectBrand(digits), last4: digits.slice(-4) };
}
