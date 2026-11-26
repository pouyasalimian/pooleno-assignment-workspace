export abstract class DomainError extends Error {
  protected constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidMarketSymbolError extends DomainError {
  constructor(value: string) {
    super(`Invalid market symbol: ${value}`);
  }
}

export class InvalidFinancialValueError extends DomainError {
  constructor(message: string) {
    super(message);
  }
}

export class OrderInvariantError extends DomainError {
  constructor(message: string) {
    super(message);
  }
}
