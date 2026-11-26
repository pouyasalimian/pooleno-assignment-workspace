import { InvalidMarketSymbolError } from '../../errors/domain-error.js';

const MARKET_SYMBOL_PATTERN = /^[A-Z0-9]{2,12}-[A-Z0-9]{2,12}$/;

export class MarketSymbol {
  private constructor(readonly value: string) {}

  static parse(value: string): MarketSymbol {
    if (typeof value !== 'string' || !MARKET_SYMBOL_PATTERN.test(value)) {
      throw new InvalidMarketSymbolError(String(value));
    }

    const [base, quote] = value.split('-');
    if (base === quote) {
      throw new InvalidMarketSymbolError(value);
    }

    return new MarketSymbol(value);
  }

  toString(): string {
    return this.value;
  }

  toJSON(): string {
    return this.value;
  }
}
