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
  priceInCents: number;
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
  subtotalInCents: number;
  baseFeeInCents: number;
  deliveryFeeInCents: number;
  totalInCents: number;
}

export interface Transaction extends Amounts {
  id: string;
  reference: string;
  productId: string;
  customerId: string;
  quantity: number;
  status: TransactionStatus;
  gatewayTransactionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export type NewTransaction = Omit<
  Transaction,
  'id' | 'status' | 'gatewayTransactionId' | 'createdAt' | 'updatedAt'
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
