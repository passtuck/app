import { deflateRawSync } from 'node:zlib';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { generateKeyPair, importPrivateKey, seal, unseal } from '../src/core/asym.js';
import { decryptBytes, encryptBytes, importAesKey } from '../src/core/cipher.js';
import { importFile, ImportError, parseCsv } from '../src/core/importers.js';
import { isRecoveryKey } from '../src/core/recovery.js';
import { parseTotp, totpCode } from '../src/core/totp.js';

const runs = Number(process.env.PROPERTY_RUNS ?? 200);
const enc = new TextEncoder();

function zipOf(files: [string, Uint8Array][]): Uint8Array {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const nameBuf = Buffer.from(name);
    const data = deflateRawSync(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(content.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cdBuf, eocd]));
}

async function importOrImportError(name: string, bytes: Uint8Array) {
  try {
    const result = await importFile(name, bytes);
    for (const item of result.items) {
      expect(typeof item.name).toBe('string');
      expect(typeof item.notes).toBe('string');
      for (const v of Object.values(item.fields)) expect(typeof v).toBe('string');
    }
  } catch (e) {
    if (!(e instanceof ImportError)) throw e;
  }
}

const csvCell = fc.string({ unit: fc.constantFrom('a', 'b', ',', ';', '"', '\n', '\r', ' ', 'é', '😀') });

function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
}

describe('import never fails with anything but ImportError', () => {
  it('random bytes', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom('export.csv', 'export.json', 'export.zip', 'export.1pux', 'x'), fc.uint8Array({ maxLength: 512 }), importOrImportError),
      { numRuns: runs },
    );
  });

  it('random JSON shaped like known exports', async () => {
    const json = fc.oneof(
      fc.record({ items: fc.array(fc.anything()), folders: fc.anything(), encrypted: fc.anything() }, { requiredKeys: [] }),
      fc.record({ accounts: fc.array(fc.record({ vaults: fc.array(fc.record({ items: fc.array(fc.anything()) }, { requiredKeys: [] })) }, { requiredKeys: [] })) }),
      fc.record({ vaults: fc.dictionary(fc.string(), fc.record({ name: fc.anything(), items: fc.array(fc.anything()) }, { requiredKeys: [] })) }),
      fc.record({ format: fc.constant('passtuck'), items: fc.array(fc.anything()) }),
      fc.anything(),
    );
    await fc.assert(
      fc.asyncProperty(json, async (value) => {
        let text: string;
        try {
          text = JSON.stringify(value) ?? 'null';
        } catch {
          return;
        }
        await importOrImportError('export.json', enc.encode(text));
      }),
      { numRuns: runs },
    );
  });

  it('random CSV', async () => {
    const header = fc.constantFrom('name,url,username,password', 'url,username,password,extra,name,grouping,fav', 'title,url,username,password,notes', 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp');
    await fc.assert(
      fc.asyncProperty(header, fc.array(fc.array(csvCell, { maxLength: 12 }), { maxLength: 8 }), async (h, rows) => {
        await importOrImportError('export.csv', enc.encode(`${h}\n${toCsv(rows)}`));
      }),
      { numRuns: runs },
    );
  });

  it('well-formed and corrupted ZIP archives', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.constantFrom('export.data', 'data.json', 'a.csv', 'x.txt'), fc.uint8Array({ maxLength: 200 })), { minLength: 1, maxLength: 3 }),
        fc.array(fc.tuple(fc.nat(), fc.integer({ min: 0, max: 255 })), { maxLength: 4 }),
        async (files, flips) => {
          const bytes = zipOf(files);
          for (const [at, value] of flips) bytes[at % bytes.length] = value;
          await importOrImportError('export.zip', bytes);
        },
      ),
      { numRuns: runs },
    );
  });
});

describe('CSV parsing', () => {
  it('reads back what a CSV writer produced', () => {
    fc.assert(
      fc.property(fc.array(fc.array(csvCell, { minLength: 1, maxLength: 6 }), { minLength: 1, maxLength: 6 }), (rows) => {
        const parsed = parseCsv(toCsv(rows));
        expect(parsed).toEqual(rows.filter((r) => r.some((c) => c.trim() !== '')));
      }),
      { numRuns: runs },
    );
  });
});

describe('authenticated encryption', () => {
  const key = importAesKey(new Uint8Array(32).fill(7));

  it('round-trips and rejects every single-character change', async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 256 }), fc.string(), fc.nat(), fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/.='), async (data, aad, pos, ch) => {
        const k = await key;
        const payload = await encryptBytes(k, data, aad);
        expect(await decryptBytes(k, payload, aad)).toEqual(data);
        const i = pos % payload.length;
        const tampered = payload.slice(0, i) + ch + payload.slice(i + 1);
        if (tampered === payload) return;
        let out: Uint8Array | null = null;
        try {
          out = await decryptBytes(k, tampered, aad);
        } catch {
          return;
        }
        expect(out).toEqual(data);
      }),
      { numRuns: runs },
    );
  });

  it('binds the ciphertext to its context', async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 64 }), fc.string(), fc.string(), async (data, aad, other) => {
        fc.pre(aad !== other);
        const k = await key;
        const payload = await encryptBytes(k, data, aad);
        await expect(decryptBytes(k, payload, other)).rejects.toThrow();
      }),
      { numRuns: runs },
    );
  });

  it('rejects arbitrary payloads', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 200 }), async (payload) => {
        await expect(decryptBytes(await key, payload, 'x')).rejects.toThrow();
      }),
      { numRuns: runs },
    );
  });
});

describe('sealed keys', () => {
  const recipients = Promise.all(
    [false, true].map(async (pq) => {
      const pair = await generateKeyPair({ pq });
      return { publicKey: pair.publicKey, privateKey: await importPrivateKey(pair.privateKeyPkcs8) };
    }),
  );

  it('round-trips, binds the context and rejects tampering', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(0, 1), fc.uint8Array({ minLength: 1, maxLength: 64 }), fc.string(), fc.nat(), async (which, data, aad, pos) => {
        const r = (await recipients)[which]!;
        const sealed = await seal(r.publicKey, data, aad);
        expect(await unseal(r.privateKey, sealed, aad)).toEqual(data);
        await expect(unseal(r.privateKey, sealed, aad + '!')).rejects.toThrow();
        const i = pos % sealed.length;
        const swap = sealed[i] === 'A' ? 'B' : 'A';
        const tampered = sealed.slice(0, i) + swap + sealed.slice(i + 1);
        let out: Uint8Array | null = null;
        try {
          out = await unseal(r.privateKey, tampered, aad);
        } catch {
          return;
        }
        expect(out).toEqual(data);
      }),
      { numRuns: Math.max(20, runs / 4) },
    );
  });

  it('rejects arbitrary sealed strings', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(0, 1), fc.string({ maxLength: 300 }), async (which, s) => {
        const r = (await recipients)[which]!;
        await expect(unseal(r.privateKey, s, 'x')).rejects.toThrow();
      }),
      { numRuns: runs },
    );
  });
});

describe('TOTP and recovery input', () => {
  it('parseTotp never throws and only returns usable parameters', async () => {
    const input = fc.oneof(
      fc.string(),
      fc.record({
        secret: fc.string(),
        digits: fc.oneof(fc.integer({ min: -5, max: 12 }).map(String), fc.string()),
        period: fc.oneof(fc.integer({ min: -60, max: 120 }).map(String), fc.string()),
        algorithm: fc.constantFrom('SHA1', 'SHA256', 'SHA512', 'MD5', ''),
      }).map((p) => `otpauth://totp/x?${new URLSearchParams(p)}`),
    );
    await fc.assert(
      fc.asyncProperty(input, async (s) => {
        const p = parseTotp(s);
        if (!p) return;
        expect([6, 7, 8]).toContain(p.digits);
        expect(Number.isInteger(p.period) && p.period > 0).toBe(true);
        const code = await totpCode(p, 1_800_000_000_000);
        expect(code).toMatch(new RegExp(`^\\d{${p.digits}}$`));
      }),
      { numRuns: runs },
    );
  });

  it('isRecoveryKey never throws', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (s) => {
        expect(typeof isRecoveryKey(s)).toBe('boolean');
      }),
      { numRuns: runs },
    );
  });
});
