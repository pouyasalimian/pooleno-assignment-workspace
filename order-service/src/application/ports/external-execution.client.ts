export interface ExternalExecutionRequest {
  orderId: string;
  market: string;
  side: 'BUY' | 'SELL';
  type: 'LIMIT';
  price: string;
  quantity: string;
}

export interface ExternalExecutionResult {
  externalReference: string;
}

export interface ExternalExecutionClient {
  execute(
    idempotencyKey: string,
    request: ExternalExecutionRequest,
  ): Promise<ExternalExecutionResult>;
}
