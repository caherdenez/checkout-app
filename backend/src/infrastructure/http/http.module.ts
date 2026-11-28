import { Module } from '@nestjs/common';
import { CompositionModule } from '../../composition.module';
import { CustomersController } from './controllers/customers.controller';
import { DeliveriesController } from './controllers/deliveries.controller';
import { HealthController } from './controllers/health.controller';
import { PaymentController } from './controllers/payment.controller';
import { ProductsController } from './controllers/products.controller';
import { TransactionsController } from './controllers/transactions.controller';

/** Shared with the HTTP tests, which mount the same controllers over in-memory adapters. */
export const HTTP_CONTROLLERS = [
  HealthController,
  ProductsController,
  PaymentController,
  TransactionsController,
  CustomersController,
  DeliveriesController,
];

@Module({ imports: [CompositionModule], controllers: HTTP_CONTROLLERS })
export class HttpModule {}
