import { InvalidMarketSymbolError } from '../../errors/domain-error.js';
import { MarketSymbol } from './market-symbol.js';

describe('MarketSymbol', () => {
  it('accepts and serializes a canonical base-quote symbol', () => {
    const market = MarketSymbol.parse('BTC-USD');

    expect(market.toString()).toBe('BTC-USD');
    expect(JSON.stringify(market)).toBe('"BTC-USD"');
  });

  it.each([
    'btc-USD',
    'BTC_USD',
    'BTC-USD-PERP',
    'B-USD',
    'BTC-BTC',
    ' BTC-USD',
  ])('rejects invalid market symbol %s', (value) => {
    expect(() => MarketSymbol.parse(value)).toThrow(InvalidMarketSymbolError);
  });
});
