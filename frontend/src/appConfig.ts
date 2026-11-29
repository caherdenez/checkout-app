/** Build-time configuration. Only public values: the payment public key is meant for the browser. */
export const config = {
  apiUrl: import.meta.env.VITE_API_URL ?? 'http://localhost:3000',
  paymentApiUrl: import.meta.env.VITE_PAYMENT_API_URL ?? '',
  paymentPublicKey: import.meta.env.VITE_PAYMENT_PUBLIC_KEY ?? '',
};
