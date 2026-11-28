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
import {
  GetCustomer,
  GetDelivery,
  GetPaymentTerms,
  GetProduct,
  GetProducts,
} from './application/use-cases/queries';
import { PaymentModule } from './infrastructure/payment/payment.module';
import { PersistenceModule } from './infrastructure/persistence/persistence.module';

// Fees in whole COP pesos, configurable per environment.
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
        TRANSACTION_REPOSITORY,
        PAYMENT_GATEWAY,
        ConfigService,
      ],
      useFactory: (
        products: ProductRepository,
        customers: CustomerRepository,
        transactions: TransactionRepository,
        gateway: PaymentGateway,
        config: ConfigService,
      ) =>
        new CreateTransaction(products, customers, transactions, gateway, {
          baseFeeInPesos: fee(config, 'BASE_FEE_IN_PESOS', 3_000),
          deliveryFeeInPesos: fee(config, 'DELIVERY_FEE_IN_PESOS', 8_000),
        }),
    },
    {
      provide: GetProducts,
      inject: [PRODUCT_REPOSITORY],
      useFactory: (r: ProductRepository) => new GetProducts(r),
    },
    {
      provide: GetProduct,
      inject: [PRODUCT_REPOSITORY],
      useFactory: (r: ProductRepository) => new GetProduct(r),
    },
    {
      provide: GetCustomer,
      inject: [CUSTOMER_REPOSITORY],
      useFactory: (r: CustomerRepository) => new GetCustomer(r),
    },
    {
      provide: GetPaymentTerms,
      inject: [PAYMENT_GATEWAY],
      useFactory: (g: PaymentGateway) => new GetPaymentTerms(g),
    },
    {
      provide: GetDelivery,
      inject: [DELIVERY_REPOSITORY],
      useFactory: (r: DeliveryRepository) => new GetDelivery(r),
    },
  ],
  exports: [
    CreateTransaction,
    GetPaymentTerms,
    GetProducts,
    GetProduct,
    GetCustomer,
    GetDelivery,
  ],
})
export class CompositionModule {}
