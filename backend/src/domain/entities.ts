export const TRANSACTION_STATUSES = [
  'PENDING',
  'APPROVED',
  'DECLINED',
  'VOIDED',
  'ERROR',
] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export const isFinalStatus = (status: TransactionStatus): boolean =>
  status !== 'PENDING';

export interface Product {
  id: string;
  name: string;
  description: string;
  priceInPesos: number;
  stock: number;
  imageUrl: string;
}

export interface Customer {
  id: string;
  email: string;
  fullName: string;
  phone: string;
}
export type CustomerData = Omit<Customer, 'id'>;

export interface Amounts {
  subtotalInPesos: number;
  baseFeeInPesos: number;
  deliveryFeeInPesos: number;
  totalInPesos: number;
}

export interface Transaction extends Amounts {
  id: string;
  reference: string;
  productId: string;
  customerId: string;
  quantity: number;
  status: TransactionStatus;
  gatewayTransactionId: string | null;
  /** Times the sync found it still PENDING at the gateway (see sync-rules). */
  syncAttempts: number;
  lastSyncAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export type NewTransaction = Omit<
  Transaction,
  | 'id'
  | 'customerId'
  | 'status'
  | 'gatewayTransactionId'
  | 'syncAttempts'
  | 'lastSyncAt'
  | 'createdAt'
  | 'updatedAt'
>;

export interface Delivery {
  id: string;
  transactionId: string;
  address: string;
  city: string;
  region: string;
  postalCode: string;
  status: string;
}
export type DeliveryData = Omit<Delivery, 'id' | 'transactionId' | 'status'>;

/** A contract the customer must explicitly accept before paying: token + the text to show. */
export interface Acceptance {
  token: string;
  permalink: string;
}

/** The two acceptances the gateway requires: merchant terms and personal data authorization. */
export interface AcceptanceTerms {
  terms: Acceptance;
  personalDataAuth: Acceptance;
}

/** What the payment gateway reports about a payment (amounts in whole pesos). */
export interface GatewayTransaction {
  gatewayTransactionId: string;
  reference: string;
  status: TransactionStatus;
  amountInPesos: number;
  currency: string;
}
