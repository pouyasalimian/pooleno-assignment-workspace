import { InvalidFinancialValueError } from '../../errors/domain-error.js';
import {
  FINANCIAL_DECIMAL_PLACES,
  MAX_FINANCIAL_INTEGER_DIGITS,
} from './financial-precision.js';
import { Price } from './price.js';
import { Quantity } from './quantity.js';

describe('financial value objects', () => {
  it('uses exact scaled bigint units and canonical string serialization', () => {
    const price = Price.parse('00123.45000001');
    const quantity = Quantity.parse('2.50000000');

    expect(FINANCIAL_DECIMAL_PLACES).toBe(8);
    expect(price.units).toBe(12_345_000_001n);
    expect(price.key).toBe('12345000001');
    expect(price.toString()).toBe('123.45000001');
    expect(quantity.toString()).toBe('2.5');
    expect(JSON.stringify({ price, quantity })).toBe(
      '{"price":"123.45000001","quantity":"2.5"}',
    );
  });

  it.each(['0', '0.00000000', '-1', '+1', '1e-8', '.5', '1.', ' 1'])(
    'rejects invalid positive decimal %s',
    (value) => {
      expect(() => Price.parse(value)).toThrow(InvalidFinancialValueError);
      expect(() => Quantity.parse(value)).toThrow(InvalidFinancialValueError);
    },
  );

  it('rejects numbers and excess fractional precision without rounding', () => {
    expect(() => Price.parse(1 as unknown as string)).toThrow(
      'must be a decimal string',
    );
    expect(() => Quantity.parse('0.000000001')).toThrow(
      `at most ${FINANCIAL_DECIMAL_PLACES} fractional digits`,
    );
    expect(() => Price.parse('1.000000000')).toThrow(
      `at most ${FINANCIAL_DECIMAL_PLACES} fractional digits`,
    );
    expect(() =>
      Price.parse('1'.repeat(MAX_FINANCIAL_INTEGER_DIGITS + 1)),
    ).toThrow(`at most ${MAX_FINANCIAL_INTEGER_DIGITS} integer digits`);
  });

  it('compares exact units and permits subtraction to zero only', () => {
    const one = Quantity.parse('1');
    const fractional = Quantity.parse('0.00000001');

    expect(one.compareTo(fractional)).toBe(1);
    expect(one.subtract(one).toString()).toBe('0');
    expect(() => fractional.subtract(one)).toThrow(InvalidFinancialValueError);
  });
});
