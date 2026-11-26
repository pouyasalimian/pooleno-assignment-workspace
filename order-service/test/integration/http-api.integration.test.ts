import { Module, ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { OrderBookRegistry } from '../../src/application/orders/order-book-registry.js';
import { PlaceOrderUseCase } from '../../src/application/orders/place-order.use-case.js';
import {
  ORDER_REPOSITORY,
  TRADE_REPOSITORY,
} from '../../src/application/ports/persistence.tokens.js';
import { OrderSide } from '../../src/domain/order/enums/order-side.js';
import { OrderType } from '../../src/domain/order/enums/order-type.js';
import { Order } from '../../src/domain/order/order.js';
import { MarketSymbol } from '../../src/domain/order/value-objects/market-symbol.js';
import { Price } from '../../src/domain/order/value-objects/price.js';
import { Quantity } from '../../src/domain/order/value-objects/quantity.js';
import { OrderBookController } from '../../src/presentation/orders/order-book.controller.js';
import { OrdersController } from '../../src/presentation/orders/orders.controller.js';
import { HttpErrorFilter } from '../../src/presentation/shared/http-error.filter.js';
import { TradesController } from '../../src/presentation/trades/trades.controller.js';

const market = MarketSymbol.parse('BTC-USD');
const httpIntegrationDescribe =
  process.env.RUN_HTTP_API_TESTS === '1' ? describe : describe.skip;
const orderId = randomUUID();
const sampleOrder = Order.create({
  id: orderId,
  market,
  side: OrderSide.BUY,
  type: OrderType.LIMIT,
  price: Price.parse('100'),
  quantity: Quantity.parse('2'),
});

const orders = {
  findById: async (id: string) => (id === orderId ? sampleOrder : null),
  findPage: async () => [sampleOrder],
  count: async () => 1,
};
const trades = {
  findPage: async () => [],
  count: async () => 0,
};
const placeOrder = {
  execute: async () => ({
    order: sampleOrder,
    trades: [],
    eventId: randomUUID(),
  }),
};

@Module({
  controllers: [OrdersController, OrderBookController, TradesController],
  providers: [
    OrderBookRegistry,
    { provide: PlaceOrderUseCase, useValue: placeOrder },
    { provide: ORDER_REPOSITORY, useValue: orders },
    { provide: TRADE_REPOSITORY, useValue: trades },
  ],
})
class HttpApiTestModule {}

httpIntegrationDescribe('HTTP API', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [HttpApiTestModule],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new HttpErrorFilter());
    await app.init();
  });

  afterAll(async () => app?.close());

  it('accepts a valid order request and returns committed order semantics', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .send({
        market: 'BTC-USD',
        side: 'BUY',
        type: 'LIMIT',
        price: '100.5',
        quantity: '2',
      })
      .expect(201);
    expect(response.body).toMatchObject({
      accepted: true,
      order: { id: orderId, market: 'BTC-USD', price: '100', quantity: '2' },
    });
    expect(response.body.eventId).toEqual(expect.any(String));
  });

  it('rejects invalid payloads and unknown properties with a consistent 400 response', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .send({
        market: 'btc-usd',
        side: 'BUY',
        type: 'LIMIT',
        price: '1e3',
        quantity: '0',
        extra: true,
      })
      .expect(400);
    expect(response.body).toMatchObject({
      statusCode: 400,
      error: 'Bad Request',
      path: '/api/v1/orders',
    });
  });

  it('serves order detail, paginated lists, order-book snapshot, and trades', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/orders/${orderId}`)
      .expect(200, {
        id: orderId,
        market: 'BTC-USD',
        side: 'BUY',
        type: 'LIMIT',
        price: '100',
        quantity: '2',
        remainingQuantity: '2',
        status: 'OPEN',
        createdAt: sampleOrder.createdAt.toISOString(),
        updatedAt: sampleOrder.updatedAt.toISOString(),
      });
    await request(app.getHttpServer())
      .get('/api/v1/orders?page=1&limit=10')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
        });
        expect(body.items).toHaveLength(1);
      });
    await request(app.getHttpServer())
      .get('/api/v1/order-book/BTC-USD')
      .expect(200, {
        market: 'BTC-USD',
        bids: [],
        asks: [],
      });
    await request(app.getHttpServer())
      .get('/api/v1/trades?page=1&limit=10')
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ total: 0, items: [] }),
      );
  });

  it('returns 404 for missing orders and 400 for malformed ids', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/orders/${randomUUID()}`)
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/v1/orders/not-a-uuid')
      .expect(400);
  });
});
