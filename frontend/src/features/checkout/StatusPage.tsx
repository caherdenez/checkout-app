import { useEffect, useState } from 'react';
import { api, useSyncTransactionQuery } from '../../api/api';
import type { TransactionStatus } from '../../api/types';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import { formatPesos } from '../../lib/format';
import { resetCheckout } from './checkoutSlice';
import {
  GIVE_UP_AFTER_MS,
  POLL_INTERVAL_MS,
  RETURN_AFTER_SECONDS,
  SLOW_POLL_INTERVAL_MS,
} from './statusConfig';
import styles from './StatusPage.module.css';

const FINAL: TransactionStatus[] = ['APPROVED', 'DECLINED', 'VOIDED', 'ERROR'];

const RESULT: Record<
  Exclude<TransactionStatus, 'PENDING'>,
  { tone: 'ok' | 'bad'; title: string; text: string }
> = {
  APPROVED: {
    tone: 'ok',
    title: 'Payment approved',
    text: 'Thank you! Your order is confirmed and will be delivered to your address.',
  },
  DECLINED: {
    tone: 'bad',
    title: 'Payment declined',
    text: 'Your card was not charged. You can try again with another card.',
  },
  VOIDED: {
    tone: 'bad',
    title: 'Payment cancelled',
    text: 'The payment was cancelled and your card was not charged.',
  },
  ERROR: {
    tone: 'bad',
    title: 'We could not complete your payment',
    text: 'Your card was not charged. Please try again.',
  },
};

/** Step 4: the result of the payment. It asks about a pending one until it is resolved, then goes back to the store. */
export default function StatusPage() {
  const dispatch = useAppDispatch();
  const { transactionId, accessKey } = useAppSelector(
    (state) => state.checkout,
  );
  const [gaveUp, setGaveUp] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(RETURN_AFTER_SECONDS);

  const query = { id: transactionId!, accessKey: accessKey! };
  // Reads what is already known (same cache entry) to decide whether to keep asking: once the
  // payment is resolved nothing is asked about it again.
  const known = api.endpoints.syncTransaction.useQueryState(query).data;
  const alreadyResolved = known !== undefined && FINAL.includes(known.status);

  const {
    data: transaction,
    error,
    refetch,
  } = useSyncTransactionQuery(query, {
    pollingInterval: alreadyResolved
      ? 0
      : gaveUp
        ? SLOW_POLL_INTERVAL_MS
        : POLL_INTERVAL_MS,
  });
  const status = transaction?.status;
  const isFinal = status !== undefined && FINAL.includes(status);

  // After a while the message changes and the polling slows down, but it never stops: a late result still shows up and closes the flow.
  useEffect(() => {
    if (isFinal) return;
    const timer = setTimeout(() => setGaveUp(true), GIVE_UP_AFTER_MS);
    return () => clearTimeout(timer);
  }, [isFinal, gaveUp]);

  // The result is known: refresh the product data (its stock changed) and head back to the store.
  useEffect(() => {
    if (!isFinal) return;
    dispatch(api.util.invalidateTags(['Product']));
    const tick = setInterval(
      () => setSecondsLeft((seconds) => seconds - 1),
      1000,
    );
    return () => clearInterval(tick);
  }, [isFinal, dispatch]);

  useEffect(() => {
    if (isFinal && secondsLeft <= 0) dispatch(resetCheckout());
  }, [isFinal, secondsLeft, dispatch]);

  const backToStore = () => dispatch(resetCheckout());
  const notFound =
    error &&
    'status' in error &&
    (error.status === 401 || error.status === 404);

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-live="polite">
        {notFound && (
          <>
            <h1 className={styles.title}>We could not find this order</h1>
            <p>Your session for this payment is no longer valid.</p>
            <button
              type="button"
              className={styles.primary}
              onClick={backToStore}
            >
              Back to the store
            </button>
          </>
        )}

        {!notFound && !isFinal && (
          <>
            <h1 className={styles.title}>
              {gaveUp
                ? 'Your payment is still being processed'
                : 'Processing your payment…'}
            </h1>
            {!gaveUp && (
              <div
                className={styles.spinner}
                role="status"
                aria-label="Processing"
              />
            )}
            <p>
              {gaveUp
                ? 'This is taking longer than usual. Your order is kept; nothing else is needed from you.'
                : 'Please do not close this page. It updates by itself.'}
            </p>
            {error && !gaveUp && (
              <p className={styles.warning}>
                We are having trouble checking the status. Trying again…
              </p>
            )}
            {gaveUp && (
              <button
                type="button"
                className={styles.primary}
                onClick={() => {
                  setGaveUp(false);
                  refetch();
                }}
              >
                Check again
              </button>
            )}
          </>
        )}

        {isFinal && transaction && status !== 'PENDING' && (
          <>
            <h1
              className={`${styles.title} ${RESULT[status].tone === 'ok' ? styles.ok : styles.bad}`}
            >
              {RESULT[status].title}
            </h1>
            <p>{RESULT[status].text}</p>
            <dl className={styles.details}>
              <div>
                <dt>Order</dt>
                <dd>{transaction.reference.slice(0, 8)}</dd>
              </div>
              <div>
                <dt>Units</dt>
                <dd>{transaction.quantity}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd>{formatPesos(transaction.totalInPesos)}</dd>
              </div>
            </dl>
            <button
              type="button"
              className={styles.primary}
              onClick={backToStore}
            >
              Back to the store
            </button>
            <p className={styles.countdown}>
              Returning to the store in {Math.max(secondsLeft, 0)}s
            </p>
          </>
        )}
      </section>
    </main>
  );
}
