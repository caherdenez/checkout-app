/** What went wrong, in words for the customer, and whether trying again as is makes sense. */
export function describePaymentError(error: unknown): {
  message: string;
  canRetry: boolean;
} {
  const { status, data } =
    (error as { status?: unknown; data?: { code?: unknown } } | undefined) ??
    {};
  if (status === 409)
    return {
      message:
        'There are not enough units available anymore. Go back and choose a smaller quantity.',
      canRetry: false,
    };
  if (status === 400)
    return {
      message: 'Some of the data was not accepted. Go back and check it.',
      canRetry: false,
    };
  if (status === 502 && data?.code === 'GATEWAY_REJECTED')
    return {
      message:
        'The payment could not be started and your card was not charged. Go back and try again.',
      canRetry: false,
    };
  // The answer may have been lost after the payment was made: never claim that nothing was charged.
  return {
    message:
      'We could not confirm the result of your payment. It may have gone through. Press Pay to check: you will not be charged twice.',
    canRetry: true,
  };
}
