import { Injectable } from '@nestjs/common';

@Injectable()
export class OrderBookReadiness {
  private restored = false;

  markRestored(): void {
    this.restored = true;
  }

  isReady(): boolean {
    return this.restored;
  }
}
