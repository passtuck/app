import { describe, expect, it } from 'vitest';
import { cardSummary, detectBrand, expiryState, formatCardNumber, formatExpiry, luhnValid, maskedCardNumber, normalizeExpiry } from '../src/core/index.js';

describe('банківські картки', () => {
  it('визначає платіжну систему', () => {
    expect(detectBrand('4111 1111 1111 1111')).toBe('visa');
    expect(detectBrand('5500 0000 0000 0004')).toBe('mastercard');
    expect(detectBrand('2221000000000009')).toBe('mastercard');
    expect(detectBrand('378282246310005')).toBe('amex');
    expect(detectBrand('6759649826438453')).toBe('maestro');
    expect(detectBrand('6212345678901232')).toBe('unionpay');
    expect(detectBrand('9804 0000 0000 0000')).toBe('prostir');
    expect(detectBrand('')).toBe('other');
  });

  it('групує номер і маскує його', () => {
    expect(formatCardNumber('4111111111111111')).toBe('4111 1111 1111 1111');
    expect(formatCardNumber('378282246310005')).toBe('3782 822463 10005');
    expect(formatCardNumber('41a1-11')).toBe('4111 1');
    expect(maskedCardNumber('1111', 'visa')).toBe('•••• •••• •••• 1111');
    expect(cardSummary('4111 1111 1111 1111')).toEqual({ brand: 'visa', last4: '1111' });
  });

  it('перевіряє контрольну суму Луна', () => {
    expect(luhnValid('4111 1111 1111 1111')).toBe(true);
    expect(luhnValid('4111 1111 1111 1112')).toBe(false);
    expect(luhnValid('1234')).toBe(false);
  });

  it('форматує й оцінює термін дії', () => {
    expect(formatExpiry('7')).toBe('07/');
    expect(formatExpiry('1229')).toBe('12/29');
    expect(formatExpiry('13')).toBe('12/');
    expect(formatExpiry('12', '12/')).toBe('12');
    expect(normalizeExpiry('7', '2029')).toBe('07/29');
    const now = new Date(2026, 10, 29);
    expect(expiryState('10/26', now)).toBe('expired');
    expect(expiryState('12/26', now)).toBe('soon');
    expect(expiryState('07/29', now)).toBe('valid');
    expect(expiryState('nope', now)).toBeNull();
  });
});
