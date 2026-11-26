import { InvalidFinancialValueError } from '../../errors/domain-error.js';
import { formatUnits, parsePositiveUnits } from './financial-precision.js';

export class Quantity {
  private constructor(readonly units: bigint) {}

  static parse(value: string): Quantity {
    return new Quantity(parsePositiveUnits(value, 'Quantity'));
  }

  static zero(): Quantity {
    return new Quantity(0n);
  }

  get isZero(): boolean {
    return this.units === 0n;
  }

  compareTo(other: Quantity): -1 | 0 | 1 {
    if (this.units < other.units) return -1;
    if (this.units > other.units) return 1;
    return 0;
  }

  subtract(other: Quantity): Quantity {
    const result = this.units - other.units;
    if (result < 0n) {
      throw new InvalidFinancialValueError(
        'Quantity subtraction cannot produce a negative value',
      );
    }
    return new Quantity(result);
  }

  toString(): string {
    return formatUnits(this.units);
  }

  toJSON(): string {
    return this.toString();
  }
}
