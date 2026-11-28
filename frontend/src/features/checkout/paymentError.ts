/** What went wrong, in words for the customer, and whether trying again as is makes sense. */
export function describePaymentError(error: unknown): { message: string; canRetry: boolean } {
  const status = (error as { status?: unknown } | undefined)?.status
  if (status === 409) return { message: 'There are not enough units available anymore. Go back and choose a smaller quantity.', canRetry: false }
  if (status === 400) return { message: 'Some of the data was not accepted. Go back and check it.', canRetry: false }
  if (status === 502) return { message: 'The payment could not be started and your card was not charged. Go back and try again.', canRetry: false }
  return { message: 'We could not reach the store. Your card was not charged. Please try again.', canRetry: true }
}
