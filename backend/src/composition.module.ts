import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CUSTOMER_REPOSITORY,
  DELIVERY_REPOSITORY,
  PAYMENT_GATEWAY,
  PRODUCT_REPOSITORY,
  TRANSACTION_REPOSITORY,
  type CustomerRepository,
  type DeliveryRepository,
  type PaymentGateway,
  type ProductRepository,
  type TransactionRepository,
} from './application/ports';
import { CreateTransaction } from './application/use-cases/create-transaction';
import { QuoteTransaction } from './application/use-cases/quote-transaction';
import { ResolveStalePending } from './application/use-cases/resolve-stale-pending';
import { SyncTransactionStatus } from './application/use-cases/sync-transaction-status';
import {
  GetCustomer,
  GetDelivery,
  GetTransaction,
  RecoverTransaction,
  GetPaymentTerms,
  GetProduct,
  GetProducts,
} from './application/use-cases/queries';
import { PaymentModule } from './infrastructure/payment/payment.module';
import { PersistenceModule } from './infrastructure/persistence/persistence.module';

// Fees in whole COP pesos, configurable per environment. One source for the quote and the payment.
const fee = (config: ConfigService, key: string, fallback: number) => {
  const value = Number(config.get(key) ?? fallback);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${key} must be a non-negative integer (pesos)`);
  }
  return value;
};

/** Composition root: the only place that binds use cases to the ports' adapters. */
@Module({
  imports: [PersistenceModule, PaymentModule],
  providers: [
    {
      provide: CreateTransaction,
      inject: [
        PRODUCT_REPOSITORY,
        CUSTOMER_REPOSITORY,
        DELIVERY_REPOSITORY,
        TRANSACTION_REPOSITORY,
        PAYMENT_GATEWAY,
        ConfigService,
      ],
      useFactory: (
        products: ProductRepository,
        customers: CustomerRepository,
        deliveries: DeliveryRepository,
        transactions: TransactionRepository,
        gateway: PaymentGateway,
        config: ConfigService,
      ) =>
        new CreateTransaction(
          products,
          customers,
          deliveries,
          transactions,
          gateway,
          {
            baseFeeInPesos: fee(config, 'BASE_FEE_IN_PESOS', 3_000),
            deliveryFeeInPesos: fee(config, 'DELIVERY_FEE_IN_PESOS', 8_000),
          },
        ),
    },
    {
      provide: SyncTransactionStatus,
      inject: [TRANSACTION_REPOSITORY, PAYMENT_GATEWAY],
      useFactory: (t: TransactionRepository, g: PaymentGateway) =>
        new SyncTransactionStatus(t, g),
    },
    {
      provide: ResolveStalePending,
      inject: [TRANSACTION_REPOSITORY, SyncTransactionStatus],
      useFactory: (t: TransactionRepository, sync: SyncTransactionStatus) =>
        new ResolveStalePending(t, sync),
    },
    {
      provide: GetProducts,
      inject: [PRODUCT_REPOSITORY, ResolveStalePending],
      useFactory: (r: ProductRepository, stale: ResolveStalePending) =>
        new GetProducts(r, stale),
    },
    {
      provide: GetProduct,
      inject: [PRODUCT_REPOSITORY, ResolveStalePending],
      useFactory: (r: ProductRepository, stale: ResolveStalePending) =>
        new GetProduct(r, stale),
    },
    {
      provide: GetCustomer,
      inject: [CUSTOMER_REPOSITORY, TRANSACTION_REPOSITORY],
      useFactory: (c: CustomerRepository, t: TransactionRepository) =>
        new GetCustomer(c, t),
    },
    {
      provide: QuoteTransaction,
      inject: [PRODUCT_REPOSITORY, ConfigService],
      useFactory: (products: ProductRepository, config: ConfigService) =>
        new QuoteTransaction(products, {
          baseFeeInPesos: fee(config, 'BASE_FEE_IN_PESOS', 3_000),
          deliveryFeeInPesos: fee(config, 'DELIVERY_FEE_IN_PESOS', 8_000),
        }),
    },
    {
      provide: GetPaymentTerms,
      inject: [PAYMENT_GATEWAY],
      useFactory: (g: PaymentGateway) => new GetPaymentTerms(g),
    },
    {
      provide: GetTransaction,
      inject: [TRANSACTION_REPOSITORY],
      useFactory: (t: TransactionRepository) => new GetTransaction(t),
    },
    {
      provide: RecoverTransaction,
      inject: [TRANSACTION_REPOSITORY],
      useFactory: (t: TransactionRepository) => new RecoverTransaction(t),
    },
    {
      provide: GetDelivery,
      inject: [DELIVERY_REPOSITORY],
      useFactory: (r: DeliveryRepository) => new GetDelivery(r),
    },
  ],
  exports: [
    CreateTransaction,
    QuoteTransaction,
    SyncTransactionStatus,
    GetPaymentTerms,
    GetProducts,
    GetProduct,
    GetCustomer,
    GetDelivery,
    GetTransaction,
    RecoverTransaction,
  ],
})
export class CompositionModule {}
