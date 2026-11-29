/** How often a pending payment is asked about, and how long we keep asking before saying "check later". */
export const POLL_INTERVAL_MS = 3000;
export const GIVE_UP_AFTER_MS = 120_000;
/** After that, a pending payment is still asked about, but slowly: it may be resolved much later. */
export const SLOW_POLL_INTERVAL_MS = 30_000;
/** After a final result the customer is taken back to the store by itself. */
export const RETURN_AFTER_SECONDS = 10;
