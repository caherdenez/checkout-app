import { ApiProperty } from '@nestjs/swagger';
import type {
  AcceptanceTerms,
  Customer,
  Delivery,
  Product,
  Transaction,
  TransactionStatus,
} from '../../domain/entities';
import { TRANSACTION_STATUSES } from '../../domain/entities';

/**
 * What the API exposes. Responses are built field by field from the domain objects, so internal
 * columns (gateway id, sync counters...) can never leak by adding them to an entity.
 */
export class ProductResponse {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() description!: string;
  @ApiProperty({ description: 'Whole COP pesos' }) priceInPesos!: number;
  @ApiProperty({ description: 'Units available right now' }) stock!: number;
  @ApiProperty() imageUrl!: string;
}

export class TransactionResponse {
  @ApiProperty() id!: string;
  @ApiProperty() reference!: string;
  @ApiProperty({ enum: TRANSACTION_STATUSES }) status!: TransactionStatus;
  @ApiProperty() productId!: string;
  @ApiProperty() customerId!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty({ description: 'Whole COP pesos' }) subtotalInPesos!: number;
  @ApiProperty({ description: 'Base fee, always charged' })
  baseFeeInPesos!: number;
  @ApiProperty() deliveryFeeInPesos!: number;
  @ApiProperty() totalInPesos!: number;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
}

/** Returned when a payment is created: the key that grants access to that purchase's data. */
export class CreatedTransactionResponse extends TransactionResponse {
  @ApiProperty({
    description:
      'Send it as the x-access-key header to read this transaction, its customer and its delivery. Keep it with the checkout; it is the only proof of access.',
  })
  accessKey!: string;
}

export class QuoteResponse {
  @ApiProperty() productId!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty({ description: 'Whole COP pesos' }) unitPriceInPesos!: number;
  @ApiProperty() subtotalInPesos!: number;
  @ApiProperty({ description: 'Base fee, always charged' })
  baseFeeInPesos!: number;
  @ApiProperty() deliveryFeeInPesos!: number;
  @ApiProperty() totalInPesos!: number;
}

export class CustomerResponse {
  @ApiProperty() id!: string;
  @ApiProperty() email!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty() phone!: string;
}

export class DeliveryResponse {
  @ApiProperty() id!: string;
  @ApiProperty() transactionId!: string;
  @ApiProperty() address!: string;
  @ApiProperty() city!: string;
  @ApiProperty() region!: string;
  @ApiProperty() postalCode!: string;
  @ApiProperty({
    description: 'PENDING until the payment is approved, then CONFIRMED',
  })
  status!: string;
}

export class AcceptanceResponse {
  @ApiProperty({
    description:
      'Send it back in POST /transactions once the customer accepted',
  })
  token!: string;
  @ApiProperty({ description: 'Link to the text the customer must read' })
  permalink!: string;
}

export class PaymentTermsResponse {
  @ApiProperty({ type: AcceptanceResponse }) terms!: AcceptanceResponse;
  @ApiProperty({ type: AcceptanceResponse })
  personalDataAuth!: AcceptanceResponse;
}

export const toProductResponse = (p: Product): ProductResponse => ({
  id: p.id,
  name: p.name,
  description: p.description,
  priceInPesos: p.priceInPesos,
  stock: p.stock,
  imageUrl: p.imageUrl,
});

export const toTransactionResponse = (t: Transaction): TransactionResponse => ({
  id: t.id,
  reference: t.reference,
  status: t.status,
  productId: t.productId,
  customerId: t.customerId,
  quantity: t.quantity,
  subtotalInPesos: t.subtotalInPesos,
  baseFeeInPesos: t.baseFeeInPesos,
  deliveryFeeInPesos: t.deliveryFeeInPesos,
  totalInPesos: t.totalInPesos,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
});

export const toCreatedTransactionResponse = (
  t: Transaction,
  accessKey: string,
): CreatedTransactionResponse =>
  Object.assign(new CreatedTransactionResponse(), toTransactionResponse(t), {
    accessKey,
  });

export const toCustomerResponse = (c: Customer): CustomerResponse => ({
  id: c.id,
  email: c.email,
  fullName: c.fullName,
  phone: c.phone,
});

export const toDeliveryResponse = (d: Delivery): DeliveryResponse => ({
  id: d.id,
  transactionId: d.transactionId,
  address: d.address,
  city: d.city,
  region: d.region,
  postalCode: d.postalCode,
  status: d.status,
});

export const toPaymentTermsResponse = (
  a: AcceptanceTerms,
): PaymentTermsResponse => ({
  terms: { token: a.terms.token, permalink: a.terms.permalink },
  personalDataAuth: {
    token: a.personalDataAuth.token,
    permalink: a.personalDataAuth.permalink,
  },
});
