# Frontend

React single page app of the checkout (Vite, TypeScript, Redux Toolkit + RTK Query, CSS Modules).
Setup, API, security, tests and deployment are documented in the [root README](../README.md); this
file only covers what is specific to the frontend.

```bash
cp .env.example .env.local   # VITE_API_URL, VITE_PAYMENT_API_URL, VITE_PAYMENT_PUBLIC_KEY
npm ci
npm run dev                  # http://localhost:5173 (the backend must allow this origin in CORS_ORIGIN)
npm run test:cov             # Jest + Testing Library, coverage threshold 80%
npm run lint && npm run build
```

## The five screens

1. **Product** (`features/product`): the catalog with price, description and the units left.
2. **Card and delivery** (`features/checkout/CheckoutModal`): a dialog over a dimmed backdrop. Visa and
   Mastercard are detected while typing; the card is validated in the browser (Luhn, expiry, CVC).
3. **Summary** (`features/checkout/SummaryModal`): a sheet over the backdrop with the product, base fee,
   delivery fee and total, and the Pay button.
4. **Final status** (`features/checkout/StatusPage`): polls the payment until it is resolved.
5. Back to **Product**, with the stock refreshed.

## State

- **Redux** holds the checkout (`features/checkout/checkoutSlice.ts`): step, product, quantity,
  contact and delivery data, idempotency key, transaction id and access key. It is persisted with
  `redux-persist` through a **whitelist** (only that slice), so a reload lands on the same step.
- **RTK Query** (`api/api.ts`) holds server data. The acceptance terms are never cached (their tokens expire).
- The **card number, expiry and CVC** live only in the card form's component state: never in Redux,
  never persisted, never sent to our API. The browser asks the payment gateway for a token with the
  PUBLIC key and only that token travels on.

## What a reload does

| Where the customer was | After a reload |
|---|---|
| Product page | the same |
| Card and delivery | the form, with contact and delivery data saved earlier (the card is empty) |
| Summary | back to the form, with the data kept: the card token is deliberately not saved |
| Final status | keeps following the same payment with its access key |

## Layout

Mobile first (the base styles target an iPhone SE, 375 px); wider screens only add: one product column
on a phone, two on a tablet, three on a desktop. Touch targets are at least 44 px, inputs use 16 px text
(no zoom on iOS), images sit in a fixed-ratio box (nothing jumps or overflows) and a broken image shows a
placeholder.

## Build and serve

`Dockerfile` builds the static site and serves it with nginx (non-root) with a strict Content Security
Policy, HSTS, `nosniff`, `frame-ancestors 'none'`, a referrer and a permissions policy, long caching for
hashed assets and no caching for the page. The `VITE_*` values are compiled in (build arguments), so
they must be public ones: **never put a secret in them**.

```bash
docker build -t checkout-web \
  --build-arg VITE_API_URL=https://api.example.com \
  --build-arg VITE_PAYMENT_API_URL=https://<gateway>/v1 \
  --build-arg VITE_PAYMENT_PUBLIC_KEY=<public key> frontend
```
