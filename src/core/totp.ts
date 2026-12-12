import { buf } from './encoding.js';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export interface TotpParams {
  secret: string;
  digits: number;
  period: number;
  algorithm: 'SHA-1' | 'SHA-256' | 'SHA-512';
}

export function base32Decode(input: string): Uint8Array {
  const clean = input.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error('Invalid base32');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function parseTotp(input: string): TotpParams | null {
  const s = input.trim();
  if (!s) return null;
  try {
    if (s.toLowerCase().startsWith('otpauth://')) {
      const url = new URL(s);
      if (url.host.toLowerCase() !== 'totp') return null;
      const secret = url.searchParams.get('secret') ?? '';
      const algo = (url.searchParams.get('algorithm') ?? 'SHA1').toUpperCase().replace('SHA', 'SHA-');
      const params: TotpParams = {
        secret: secret.toUpperCase().replace(/\s/g, ''),
        digits: Number(url.searchParams.get('digits') ?? 6),
        period: Number(url.searchParams.get('period') ?? 30),
        algorithm: (['SHA-1', 'SHA-256', 'SHA-512'].includes(algo) ? algo : 'SHA-1') as TotpParams['algorithm'],
      };
      const key = base32Decode(params.secret);
      return key.length > 0 && [6, 7, 8].includes(params.digits) && params.period > 0 ? params : null;
    }
    const secret = s.toUpperCase().replace(/[\s-]/g, '');
    if (base32Decode(secret).length < 10) return null;
    return { secret, digits: 6, period: 30, algorithm: 'SHA-1' };
  } catch {
    return null;
  }
}

export async function totpCode(p: TotpParams, timeMs = Date.now()): Promise<string> {
  const counter = Math.floor(timeMs / 1000 / p.period);
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setUint32(4, counter >>> 0);
  new DataView(msg.buffer).setUint32(0, Math.floor(counter / 0x1_0000_0000));
  const key = await crypto.subtle.importKey('raw', buf(base32Decode(p.secret)), { name: 'HMAC', hash: p.algorithm }, false, [
    'sign',
  ]);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const offset = mac[mac.length - 1]! & 0x0f;
  const bin =
    ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(bin % 10 ** p.digits).padStart(p.digits, '0');
}

export const totpRemaining = (p: TotpParams, timeMs = Date.now()) => p.period - (Math.floor(timeMs / 1000) % p.period);
