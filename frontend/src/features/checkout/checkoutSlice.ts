import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { Customer, Delivery } from '../../api/types';

/** 1 product, 2 card + delivery, 3 summary, 4 final status. (5 is the product page again.) */
export type Step = 'product' | 'form' | 'summary' | 'status';

/**
 * Everything here is persisted (see store.ts), so it must be safe to keep in sessionStorage:
 * NEVER a card number, expiry or CVC. Those live in component state and die with the page.
 */
export interface CheckoutState {
  step: Step;
  productId: string | null;
  quantity: number;
  customer: Customer;
  delivery: Delivery;
  /** One per checkout attempt: a retry of the same purchase can never charge twice. */
  idempotencyKey: string | null;
  transactionId: string | null;
  /** Proof of access to this purchase's data; sent as x-access-key. */
  accessKey: string | null;
}

export const emptyCustomer: Customer = { email: '', fullName: '', phone: '' };
export const emptyDelivery: Delivery = {
  address: '',
  city: '',
  region: '',
  postalCode: '',
};

export const initialState: CheckoutState = {
  step: 'product',
  productId: null,
  quantity: 1,
  customer: emptyCustomer,
  delivery: emptyDelivery,
  idempotencyKey: null,
  transactionId: null,
  accessKey: null,
};

const checkoutSlice = createSlice({
  name: 'checkout',
  initialState,
  reducers: {
    /** The customer chose to pay: opens the card + delivery step with a fresh idempotency key. */
    startCheckout: {
      reducer: (
        state,
        action: PayloadAction<{
          productId: string;
          quantity: number;
          idempotencyKey: string;
        }>,
      ) => {
        state.step = 'form';
        state.productId = action.payload.productId;
        state.quantity = action.payload.quantity;
        state.idempotencyKey = action.payload.idempotencyKey;
        state.transactionId = null;
        state.accessKey = null;
      },
      // Reducers must be pure: the random key is generated here, once, before the action exists.
      prepare: (productId: string, quantity: number) => ({
        payload: { productId, quantity, idempotencyKey: crypto.randomUUID() },
      }),
    },
    /**
     * After a payment the gateway definitively refused, the same key would only return that failed
     * purchase: a new attempt needs a new key. (A network error keeps the key: retrying is then safe.)
     */
    renewIdempotencyKey: {
      reducer: (state, action: PayloadAction<string>) => {
        state.idempotencyKey = action.payload;
      },
      prepare: () => ({ payload: crypto.randomUUID() }),
    },
    saveForm: (
      state,
      action: PayloadAction<{ customer: Customer; delivery: Delivery }>,
    ) => {
      state.customer = action.payload.customer;
      state.delivery = action.payload.delivery;
      state.step = 'summary';
    },
    backToForm: (state) => {
      state.step = 'form';
    },
    paymentCreated: (
      state,
      action: PayloadAction<{ transactionId: string; accessKey: string }>,
    ) => {
      state.transactionId = action.payload.transactionId;
      state.accessKey = action.payload.accessKey;
      state.step = 'status';
    },
    /** Back to the product page; the personal data typed so far is forgotten. */
    resetCheckout: () => initialState,
  },
});

export const {
  startCheckout,
  renewIdempotencyKey,
  saveForm,
  backToForm,
  paymentCreated,
  resetCheckout,
} = checkoutSlice.actions;
export default checkoutSlice.reducer;
