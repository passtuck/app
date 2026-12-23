import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('window', {});
vi.stubGlobal('location', new URL('https://vault.test/'));

const { submittedItem } = await import('../src/workspace');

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
});
