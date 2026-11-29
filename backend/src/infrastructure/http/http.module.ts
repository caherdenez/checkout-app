import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CompositionModule } from '../../composition.module';
import { AccessKeyGuard } from './access-key.guard';
import { AccessKeys } from './access-keys';
import { CustomersController } from './controllers/customers.controller';
import { DeliveriesController } from './controllers/deliveries.controller';
import { HealthController } from './controllers/health.controller';
import { PaymentController } from './controllers/payment.controller';
import { ProductsController } from './controllers/products.controller';
import { QuoteController } from './controllers/quote.controller';
import { ReadyController } from './controllers/ready.controller';
import { TransactionsController } from './controllers/transactions.controller';

/** Shared with the HTTP tests, which mount the same controllers over in-memory adapters. */
export const HTTP_CONTROLLERS = [
  HealthController,
  ReadyController,
  ProductsController,
  QuoteController,
  PaymentController,
  TransactionsController,
  CustomersController,
  DeliveriesController,
];

@Module({
  imports: [CompositionModule],
  controllers: HTTP_CONTROLLERS,
  providers: [
    {
      provide: AccessKeys,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new AccessKeys(config.get<string>('ACCESS_KEY_SECRET') ?? ''),
    },
    AccessKeyGuard,
  ],
})
export class HttpModule {}
