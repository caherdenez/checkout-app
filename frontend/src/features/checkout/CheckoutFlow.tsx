import { useEffect, useState } from 'react';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import { useRecoverTransactionQuery } from '../../api/api';
import Modal from '../../components/Modal';
import {
  backToForm,
  paymentCreated,
  resetCheckout,
  saveForm,
} from './checkoutSlice';
import CheckoutModal, { type FormResult } from './CheckoutModal';
import SummaryModal from './SummaryModal';

/**
 * Steps 2 and 3, over the product page. What must not outlive the page (the card token and the
 * accepted contract tokens) is kept here, in component state; the rest of the checkout is in Redux.
 */
export default function CheckoutFlow() {
  const dispatch = useAppDispatch();
  const step = useAppSelector((state) => state.checkout.step);
  const [secured, setSecured] = useState<FormResult | null>(null);

  // After a reload the saved step can be the summary, but the card token was never saved (by design).
  // The payment may already have been sent, so first ask the API for it by idempotency key: if it
  // exists, follow it. Only when there is none, go back to the form (contact and delivery data are
  // still filled in) and ask for the card again.
  const lostCard = step === 'summary' && secured === null;
  const idempotencyKey = useAppSelector(
    (state) => state.checkout.idempotencyKey,
  );
  const recovery = useRecoverTransactionQuery(idempotencyKey!, {
    skip: !lostCard || !idempotencyKey,
  });
  const recoveryError = recovery.error;
  const noOrder =
    recoveryError && 'status' in recoveryError && recoveryError.status === 404;
  useEffect(() => {
    if (!lostCard) return;
    if (recovery.data) {
      dispatch(
        paymentCreated({
          transactionId: recovery.data.id,
          accessKey: recovery.data.accessKey,
        }),
      );
    } else if (noOrder || !idempotencyKey) {
      dispatch(backToForm());
    }
  }, [lostCard, recovery.data, noOrder, idempotencyKey, dispatch]);

  if (step === 'form') {
    return (
      <CheckoutModal
        onCancel={() => dispatch(resetCheckout())}
        onDone={(result) => {
          setSecured(result);
          dispatch(
            saveForm({ customer: result.customer, delivery: result.delivery }),
          );
        }}
      />
    );
  }
  if (step === 'summary' && secured) return <SummaryModal secured={secured} />;
  if (lostCard && idempotencyKey) {
    return (
      <Modal title="Checking your payment" onClose={() => undefined}>
        {recoveryError && !noOrder && !recovery.isFetching ? (
          <>
            <p role="alert">
              We could not check your payment. It may have gone through.
            </p>
            <button type="button" onClick={() => recovery.refetch()}>
              Check again
            </button>
            {/* Never a dead end: leaving forgets this attempt, so say the payment may exist. */}
            <button type="button" onClick={() => dispatch(resetCheckout())}>
              Back to the store
            </button>
          </>
        ) : (
          <p role="status">Looking for your order…</p>
        )}
      </Modal>
    );
  }
  return null;
}
