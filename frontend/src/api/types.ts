/** Shapes of the backend API (see the Swagger document at /docs). Amounts are whole COP pesos. */
export type TransactionStatus =
  'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR';

export interface Product {
  id: string;
  name: string;
  description: string;
  priceInPesos: number;
  stock: number;
  imageUrl: string;
}

export interface Quote {
  productId: string;
  quantity: number;
  unitPriceInPesos: number;
  subtotalInPesos: number;
  baseFeeInPesos: number;
  deliveryFeeInPesos: number;
  totalInPesos: number;
}

export interface Acceptance {
  token: string;
  permalink: string;
}

export interface PaymentTerms {
  terms: Acceptance;
  personalDataAuth: Acceptance;
}

export interface Customer {
  email: string;
  fullName: string;
  phone: string;
}

export interface Delivery {
  address: string;
  city: string;
  region: string;
  postalCode: string;
}

export interface CreateTransactionBody {
  idempotencyKey: string;
  productId: string;
  quantity: number;
  cardToken: string;
  acceptanceToken: string;
  personalDataAuthToken: string;
  customer: Customer;
  delivery: Delivery;
}

export interface Transaction {
  id: string;
  reference: string;
  status: TransactionStatus;
  productId: string;
  customerId: string;
  quantity: number;
  subtotalInPesos: number;
  baseFeeInPesos: number;
  deliveryFeeInPesos: number;
  totalInPesos: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreatedTransaction extends Transaction {
  accessKey: string;
}
