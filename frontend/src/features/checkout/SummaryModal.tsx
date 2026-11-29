import { useRef, useState } from 'react';
import {
  api,
  useGetProductQuery,
  useGetQuoteQuery,
  useCreateTransactionMutation,
} from '../../api/api';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import Modal from '../../components/Modal';
import { formatPesos } from '../../lib/format';
import {
  backToForm,
  paymentCreated,
  renewIdempotencyKey,
  resetCheckout,
} from './checkoutSlice';
import type { FormResult } from './CheckoutModal';
import { describePaymentError } from './paymentError';
import styles from './SummaryModal.module.css';

const BRAND_NAME = { visa: 'Visa', mastercard: 'Mastercard' } as const;

interface Props {
  secured: FormResult;
}

/** Step 3: the summary, in a sheet over the backdrop, with the button that actually pays. */
export default function SummaryModal({ secured }: Props) {
  const dispatch = useAppDispatch();
  const checkout = useAppSelector((state) => state.checkout);
  const { productId, quantity, idempotencyKey } = checkout;

  const product = useGetProductQuery(productId!);
  const quote = useGetQuoteQuery({ productId: productId!, quantity });
  const [createTransaction, { error }] = useCreateTransactionMutation();
  const submitting = useRef(false);
  const [isSubmitting, setSubmitting] = useState(false);
  const problem = error ? describePaymentError(error) : null;
  const canGoBack = !isSubmitting && !problem?.canRetry;
  const goBack = () => {
    if (!submitting.current && canGoBack) dispatch(backToForm());
  };

  const pay = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setSubmitting(true);
    // The acceptance tokens expire: the ones from the form may be old by now, so ask for fresh ones
    // right before paying. If that request fails, the ones the customer already accepted are used.
    try {
      const request = dispatch(
        api.endpoints.getPaymentTerms.initiate(undefined, {
          forceRefetch: true,
        }),
      );
      const fresh = await request.unwrap().catch(() => null);
      request.unsubscribe();
      const result = await createTransaction({
        idempotencyKey: idempotencyKey!,
        productId: productId!,
        quantity,
        cardToken: secured.cardToken,
        acceptanceToken: fresh?.terms.token ?? secured.acceptanceToken,
        personalDataAuthToken:
          fresh?.personalDataAuth.token ?? secured.personalDataAuthToken,
        customer: secured.customer,
        delivery: secured.delivery,
      });
      if (result.data) {
        dispatch(
          paymentCreated({
            transactionId: result.data.id,
            accessKey: result.data.accessKey,
          }),
        );
        return;
      }
      // Only a known refusal is final for this key. An uncertain outcome keeps the attempt open.
      if (!describePaymentError(result.error).canRetry)
        dispatch(renewIdempotencyKey());
    } finally {
      submitting.current = false;
      setSubmitting(false);
    }
  };

  const amounts = quote.data;

  return (
    <Modal title="Review your order" onClose={goBack}>
      <div className={styles.summary}>
        <p className={styles.product}>{product.data?.name ?? 'Loading…'}</p>

        {quote.isLoading && <p role="status">Calculating the total…</p>}
        {quote.isError && (
          <div role="alert" className={styles.error}>
            <p>
              {quote.error &&
              'status' in quote.error &&
              quote.error.status === 409
                ? 'There are not enough units available.'
                : 'We could not calculate the total.'}
            </p>
            <button
              type="button"
              className={styles.secondary}
              onClick={goBack}
              disabled={!canGoBack}
            >
              Go back
            </button>
          </div>
        )}

        {amounts && (
          <dl className={styles.amounts}>
            <div>
              <dt>
                Product ({amounts.quantity} ×{' '}
                {formatPesos(amounts.unitPriceInPesos)})
              </dt>
              <dd>{formatPesos(amounts.subtotalInPesos)}</dd>
            </div>
            <div>
              <dt>Base fee</dt>
              <dd>{formatPesos(amounts.baseFeeInPesos)}</dd>
            </div>
            <div>
              <dt>Delivery</dt>
              <dd>{formatPesos(amounts.deliveryFeeInPesos)}</dd>
            </div>
            <div className={styles.total}>
              <dt>Total</dt>
              <dd>{formatPesos(amounts.totalInPesos)}</dd>
            </div>
          </dl>
        )}

        <p className={styles.detail}>
          Card: {BRAND_NAME[secured.brand]} ending in {secured.last4}
        </p>
        <p className={styles.detail}>
          Delivery to: {secured.delivery.address}, {secured.delivery.city}
        </p>

        {problem && (
          <p role="alert" className={styles.error}>
            {problem.message}
          </p>
        )}
        {/* An uncertain result blocks Back (same attempt, same key), but the customer can always leave. */}
        {problem?.canRetry && !isSubmitting && (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => dispatch(resetCheckout())}
          >
            Back to the store
          </button>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            onClick={goBack}
            disabled={!canGoBack}
          >
            Back
          </button>
          <button
            type="button"
            className={styles.primary}
            onClick={pay}
            disabled={isSubmitting || !amounts || problem?.canRetry === false}
          >
            {isSubmitting
              ? 'Processing…'
              : amounts
                ? `Pay ${formatPesos(amounts.totalInPesos)}`
                : 'Pay'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
