import type { ResultAsync } from 'neverthrow';
import type { DomainError } from '../../domain/errors';
import type {
  Customer,
  CustomerData,
  Delivery,
  DeliveryData,
  NewTransaction,
  Product,
  Transaction,
  TransactionStatus,
} from '../../domain/entities';

export type Res<T> = ResultAsync<T, DomainError>;

export interface ProductRepository {
  findAll(): Res<Product[]>;
  findById(id: string): Res<Product>;
}

export interface CustomerRepository {
  findById(id: string): Res<Customer>;
  upsertByEmail(data: CustomerData): Res<Customer>;
}

export interface DeliveryRepository {
  findById(id: string): Res<Delivery>;
}

export interface TransactionRepository {
  create(data: NewTransaction, delivery: DeliveryData): Res<Transaction>;
  findById(id: string): Res<Transaction>;
  updateStatus(
    id: string,
    status: TransactionStatus,
    gatewayTransactionId?: string,
  ): Res<Transaction>;
  /**
   * One DB transaction: status -> APPROVED, atomic conditional stock decrement
   * (WHERE stock >= qty ... RETURNING), delivery confirmed.
   * Fails with OUT_OF_STOCK when the decrement affects no row.
   */
  approve(id: string): Res<Transaction>;
}

export interface GatewayTransaction {
  gatewayTransactionId: string;
  status: TransactionStatus;
  amountInPesos: number;
}

export interface PaymentGateway {
  /** Fresh token per transaction: they expire, never cache. */
  getAcceptanceToken(): Res<string>;
  /** Amounts are whole COP pesos; the adapter converts to the gateway's cents (x100) and computes the integrity signature. */
  createTransaction(input: {
    reference: string;
    amountInPesos: number;
    currency: string;
    customerEmail: string;
    cardToken: string;
    acceptanceToken: string;
  }): Res<GatewayTransaction>;
  getTransaction(gatewayTransactionId: string): Res<GatewayTransaction>;
}

export const PRODUCT_REPOSITORY = Symbol('ProductRepository');
export const CUSTOMER_REPOSITORY = Symbol('CustomerRepository');
export const DELIVERY_REPOSITORY = Symbol('DeliveryRepository');
export const TRANSACTION_REPOSITORY = Symbol('TransactionRepository');
export const PAYMENT_GATEWAY = Symbol('PaymentGateway');
