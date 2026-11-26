import { InvalidFinancialValueError } from '../../errors/domain-error.js';

export const FINANCIAL_DECIMAL_PLACES = 8;
const SCALE_FACTOR = 10n ** BigInt(FINANCIAL_DECIMAL_PLACES);

export function parsePositiveUnits(value: string, label: string): bigint {
  if (typeof value !== 'string') {
    throw new InvalidFinancialValueError(`${label} must be a decimal string`);
  }

  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) {
    throw new InvalidFinancialValueError(
      `${label} must be a positive decimal string without signs or exponents`,
    );
  }

  const [, integerPart, fractionPart = ''] = match;
  if (fractionPart.length > FINANCIAL_DECIMAL_PLACES) {
    throw new InvalidFinancialValueError(
      `${label} supports at most ${FINANCIAL_DECIMAL_PLACES} fractional digits`,
    );
  }

  const units =
    BigInt(integerPart) * SCALE_FACTOR +
    BigInt(fractionPart.padEnd(FINANCIAL_DECIMAL_PLACES, '0') || '0');
  if (units <= 0n) {
    throw new InvalidFinancialValueError(`${label} must be greater than zero`);
  }

  return units;
}

export function formatUnits(units: bigint): string {
  const whole = units / SCALE_FACTOR;
  const fraction = (units % SCALE_FACTOR)
    .toString()
    .padStart(FINANCIAL_DECIMAL_PLACES, '0')
    .replace(/0+$/, '');

  return fraction ? `${whole}.${fraction}` : whole.toString();
}
