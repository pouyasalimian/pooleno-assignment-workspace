import { formatUnits, parsePositiveUnits } from './financial-precision.js';

export class Price {
  private constructor(readonly units: bigint) {}

  static parse(value: string): Price {
    return new Price(parsePositiveUnits(value, 'Price'));
  }

  compareTo(other: Price): -1 | 0 | 1 {
    if (this.units < other.units) return -1;
    if (this.units > other.units) return 1;
    return 0;
  }

  /** Canonical scaled-integer key for price-level maps. */
  get key(): string {
    return this.units.toString();
  }

  toString(): string {
    return formatUnits(this.units);
  }

  toJSON(): string {
    return this.toString();
  }
}
