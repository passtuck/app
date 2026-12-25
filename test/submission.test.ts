import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('window', {});
vi.stubGlobal('location', new URL('https://vault.test/'));

const { importSubmission, submittedId, submittedItem } = await import('../src/workspace');
const { api } = await import('../src/api');

describe('entries received by a request link', () => {
  it('shows a bank card like one typed by hand and keeps the number secret', () => {
    const { meta, secret } = submittedItem({ type: 'card', name: 'Office', fields: { cardholder: 'ANN', cardNumber: '4111 1111 1111 1111', expiry: '09/29', cvv: '123' } }, 'call me');
    expect(meta).toMatchObject({ type: 'card', name: 'Office', card: { brand: 'visa', last4: '1111' }, fields: { cardholder: 'ANN', expiry: '09/29' }, hasNotes: true });
    expect(meta.secretKeys).toEqual(['cardNumber', 'cvv']);
    expect(JSON.stringify(meta)).not.toContain('4111');
    expect(secret).toEqual({ fields: { cardNumber: '4111 1111 1111 1111', cvv: '123' }, notes: 'call me' });
  });

  it('rates a received password', () => {
    expect(submittedItem({ type: 'login', name: '', fields: { username: 'ann', password: '123456' } }).meta.strength).toEqual({ password: 'weak' });
  });

  it('does not add entries twice when an interrupted import is repeated', async () => {
    const there: string[] = [];
    let failAt = 2;
    vi.spyOn(api, 'items').mockImplementation(async () => there.map((id) => ({ id })) as never);
    const close = vi.spyOn(api, 'closeRequest').mockResolvedValue({ ok: true } as never);
    vi.spyOn(api, 'createItem').mockImplementation(async (_t, _p, body) => {
      if (--failAt === 0) throw new Error('offline');
      there.push(body.id);
      return { ok: true };
    });
    const project = { id: 'p', key: { key: await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) } } as never;
    const row = { id: 'r', submission: 'sealed' } as never;
    const data = { items: ['a', 'b', 'c'].map((name) => ({ type: 'login', name, fields: {} })) } as never;
    const go = () => importSubmission({ token: 't' } as never, project, row, data, new Set());
    await expect(go()).rejects.toThrow('offline');
    expect(close).not.toHaveBeenCalled();
    await go();
    expect(there).toHaveLength(3);
    expect(new Set(there).size).toBe(3);
    expect(close).toHaveBeenCalledOnce();
  });

  it('names entries the same way as the desktop program', async () => {
    expect(await submittedId('sealed', 0)).toBe('e5097b51-472f-403f-b6e6-87adca6e35fb');
    expect(await submittedId('sealed', 1)).toBe('94f2187a-a209-4137-96b1-ecd32ca1896b');
  });
});
