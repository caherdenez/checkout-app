import type { ResultAsync } from 'neverthrow';
import type { DomainError } from '../../domain/errors';
import type {
  AcceptanceTerms,
  GatewayTransaction,
  Customer,
  CustomerData,
  Delivery,
  DeliveryData,
  NewTransaction,
  Product,
  Transaction,
  TransactionStatus,
} from '../../domain/entities';

export type { GatewayTransaction };

export type Res<T> = ResultAsync<T, DomainError>;

/** Request a best-effort background reconciliation without blocking a catalog read. */
export interface StaleReconciliationTrigger {
  trigger(): void;
}

export interface ProductRepository {
  findAll(): Res<Product[]>;
  findById(id: string): Res<Product>;
}

export interface CustomerRepository {
  findById(id: string): Res<Customer>;
}

export interface DeliveryRepository {
  findById(id: string): Res<Delivery>;
}

export interface TransactionRepository {
  /**
   * One DB transaction: reserves stock (UPDATE ... WHERE stock >= qty), creates the customer
   * snapshot of this purchase (never shared between purchases), creates the PENDING transaction and its delivery. OUT_OF_STOCK / NOT_FOUND
   * (product) leave nothing behind: no customer is stored or changed for a purchase that never was.
   */
  create(
    data: NewTransaction,
    customer: CustomerData,
    delivery: DeliveryData,
  ): Res<Transaction>;
  findById(id: string): Res<Transaction>;
  /** null when no transaction has that reference (used for idempotent retries). */
  findByReference(reference: string): Res<Transaction | null>;
  /**
   * PENDING -> `status` (never APPROVED: use approve()) only; final rows are returned untouched. DECLINED/VOIDED/ERROR release
   * the reserved stock in the same DB transaction, exactly once.
   */
  updateStatus(
    id: string,
    status: TransactionStatus,
    gatewayTransactionId?: string,
  ): Res<Transaction>;
  /**
   * Counts one sync attempt on a PENDING transaction, at most once per `minIntervalMs`
   * (atomic). Final or too-recent rows are returned unchanged.
   */
  registerSyncAttempt(
    id: string,
    now: Date,
    minIntervalMs: number,
  ): Res<Transaction>;
  /** Up to `limit` PENDING transactions created before `olderThan`, in random order. */
  findStalePending(olderThan: Date, limit: number): Res<Transaction[]>;
  /** PENDING -> APPROVED and delivery CONFIRMED (stores the gateway id when given). Stock was reserved by create(). Idempotent. */
  approve(id: string, gatewayTransactionId?: string): Res<Transaction>;
}

export interface PaymentGateway {
  /** The two contracts to show the customer. Tokens expire: fetch fresh ones, never cache. */
  getAcceptance(): Res<AcceptanceTerms>;
  /**
   * Amounts are whole COP pesos; the adapter converts to the gateway's cents (x100), signs the
   * request and never sees card data (only the client-side card token).
   * GATEWAY_ERROR.ambiguous = true means the payment may exist: look it up by reference.
   */
  createTransaction(input: {
    reference: string;
    amountInPesos: number;
    currency: string;
    customerEmail: string;
    cardToken: string;
    /** Tokens of the two contracts the customer accepted. */
    acceptanceToken: string;
    personalDataAuthToken: string;
  }): Res<GatewayTransaction>;
  getTransaction(gatewayTransactionId: string): Res<GatewayTransaction>;
  /** null when the gateway has no transaction for that reference. */
  findByReference(reference: string): Res<GatewayTransaction | null>;
}

export const PRODUCT_REPOSITORY = Symbol('ProductRepository');
export const CUSTOMER_REPOSITORY = Symbol('CustomerRepository');
export const DELIVERY_REPOSITORY = Symbol('DeliveryRepository');
export const TRANSACTION_REPOSITORY = Symbol('TransactionRepository');
export const PAYMENT_GATEWAY = Symbol('PaymentGateway');
