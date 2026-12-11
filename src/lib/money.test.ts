import { describe, expect, it } from 'vitest';
import { formatMoney, parsePriceToCents, splitEvenly } from './money';

describe('money', () => {
  it('parses european price formats into cents', () => {
    expect(parsePriceToCents('1.299,00 €')).toBe(129900);
    expect(parsePriceToCents('12,5')).toBe(1250);
    expect(parsePriceToCents('19.99')).toBe(1999);
    expect(parsePriceToCents('')).toBeNull();
    expect(parsePriceToCents(null)).toBeNull();
  });

  it('splits without losing a cent', () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(splitEvenly(1000, 4)).toEqual([250, 250, 250, 250]);
    expect(splitEvenly(1, 3)).toEqual([1, 0, 0]);
  });

  it('always sums back to the total', () => {
    for (let total = 0; total <= 500; total += 7) {
      for (let people = 1; people <= 12; people += 1) {
        const sum = splitEvenly(total, people).reduce((a, b) => a + b, 0);
        expect(sum).toBe(total);
      }
    }
  });

  it('formats per locale', () => {
    expect(formatMoney(123456, 'es-ES').replace(/\u00a0/g, ' ')).toBe('1234,56 €');
    expect(formatMoney(123456, 'en-GB')).toContain('1,234.56');
  });
});
