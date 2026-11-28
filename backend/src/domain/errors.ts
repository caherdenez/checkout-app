export type DomainError =
  | { type: 'VALIDATION'; message: string }
  | { type: 'NOT_FOUND'; entity: string; id: string }
  | { type: 'OUT_OF_STOCK'; productId: string }
  | { type: 'CONFLICT'; message: string }
  // ambiguous: the outcome is unknown (timeout, network, 5xx): the payment may exist, so do not mark it failed.
  | { type: 'GATEWAY_ERROR'; message: string; ambiguous: boolean }
  | { type: 'PERSISTENCE_ERROR' };

export const DomainError = {
  validation: (message: string): DomainError => ({
    type: 'VALIDATION',
    message,
  }),
  notFound: (entity: string, id: string): DomainError => ({
    type: 'NOT_FOUND',
    entity,
    id,
  }),
  conflict: (message: string): DomainError => ({ type: 'CONFLICT', message }),
  outOfStock: (productId: string): DomainError => ({
    type: 'OUT_OF_STOCK',
    productId,
  }),
  gateway: (message: string, ambiguous = false): DomainError => ({
    type: 'GATEWAY_ERROR',
    message,
    ambiguous,
  }),
  // No details on purpose: persistence errors must never leak to clients.
  persistence: (): DomainError => ({ type: 'PERSISTENCE_ERROR' }),
};
