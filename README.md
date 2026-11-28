# Checkout App

Single-product checkout: product page, card + delivery modal, payment summary, final status.
Backend: NestJS (hexagonal, railway-oriented). Frontend: React + Redux Toolkit.

> Work in progress: this README is extended as the project advances (data model, API docs, coverage, deployment).

## Backend architecture

Ports and adapters. Dependencies only point inwards, and an architecture test
(`backend/src/architecture.spec.ts`) fails the build if `domain/` or `application/` import
`@nestjs`, `drizzle-orm`, `pg` or `infrastructure/`, or if they `throw`.

```mermaid
flowchart LR
  HTTP["HTTP controllers<br/>(thin, map DomainError to status)"] --> UC
  subgraph application
    UC["Use cases<br/>CreateTransaction, Get*"] --> PORTS["Ports<br/>Product / Customer / Transaction /<br/>Delivery repositories, PaymentGateway"]
  end
  subgraph domain
    UC --> DOM["Entities, pricing and stock rules,<br/>DomainError"]
  end
  PORTS -.implemented by.-> DB["Drizzle + PostgreSQL adapters"]
  PORTS -.implemented by.-> GW["HTTP PaymentGateway adapter"]
  COMP["composition.module.ts<br/>(composition root)"] -.binds.-> UC
```

### Railway-oriented use cases

Every use case returns `ResultAsync<T, DomainError>` (neverthrow) and is a chain of `andThen`:
the first failure skips the remaining steps and travels as a typed error. Nothing throws in the
domain or application layers; the HTTP layer is the only place that turns an error into a status.

`CreateTransaction`:

```
validate command
  -> transaction with this idempotency key already exists? return it
  -> product -> stock check -> upsert customer -> amounts (product + base fee + delivery fee)
  -> reserve stock + create PENDING transaction and delivery (one DB transaction)
  -> acceptance token -> payment gateway -> store gateway id / status
                          \__ definitive failure: transaction ERROR, stock released, error returned
                          \__ ambiguous (timeout, 5xx): stays PENDING, resolved later by reference
```

| Error | HTTP |
|---|---|
| `VALIDATION` | 400 |
| `NOT_FOUND` | 404 |
| `OUT_OF_STOCK` | 409 |
| `CONFLICT` (idempotency key reused for a different purchase) | 409 |
| `GATEWAY_ERROR` | 502 |
| `PERSISTENCE_ERROR` | 500 (no details) |

A `DECLINED` payment is a normal result (200 with `status: "DECLINED"`), not an error.

Use case tests run against in-memory fakes (`backend/test/fakes`), without Nest or a database:
one test per exit of the railway.

## Payment acceptance

The gateway requires the customer to accept two contracts before paying: the merchant terms and the
personal data authorization. `GET /payment/terms` (use case `GetPaymentTerms`) returns, for each
one, a token and the link to its text. The frontend shows both with a checkbox each and sends the two
tokens back in `POST /transactions`; the backend forwards them to the gateway. Tokens expire, so they
are never cached. If a token has expired the gateway rejects the payment, the transaction ends in
`ERROR` (stock released) and the client starts a new attempt with a new idempotency key.

## API

Interactive documentation (Swagger UI) at `/docs`, OpenAPI document at `/docs-json`.

| Method | Path | What it does |
|---|---|---|
| GET | `/products`, `/products/:id` | Catalog with the stock available now (stale reservations are released first) |
| GET | `/payment/terms` | The two contracts to accept before paying (token + link each) |
| POST | `/transactions` | Reserves stock and starts the payment. Idempotent by `idempotencyKey` (201 when created, 200 when a retry returns the existing purchase); returns the `accessKey` |
| GET | `/transactions/:id` | Current status; while PENDING it asks the gateway and updates the transaction. Needs `x-access-key` |
| GET | `/customers/:id`, `/deliveries/:id` | The customer / delivery of a payment (delivery id = transaction id). Need `x-access-key` |
| GET | `/health` | Liveness |

Controllers are thin: they call one use case and turn its `Result` into a response through
`respond()`. Responses are built field by field (`responses.ts`), so internal columns never leak.
A malformed id answers 404 like an unknown one. The HTTP tests mount the real controllers and use
cases over in-memory adapters (`backend/test/http-app.ts`): no database, no network.

## Security (backend)

- **Card data:** the card number and CVC never reach the API. Cards are tokenized in the browser;
  the request accepts only a `cardToken`. The global `ValidationPipe` runs with `whitelist` and
  `forbidNonWhitelisted`, so any extra field is a 400 that does not echo the value back, and a token
  that looks like a card number is rejected by the use case. Tests cover both.
- **Errors:** `DomainError` is mapped to HTTP in one place with fixed messages. A global filter turns
  anything unexpected into a generic 500 and neither logs nor returns the raw exception.
- **Headers and access:** Helmet (HSTS, CSP, nosniff, no `X-Powered-By`), `Cache-Control: no-store`,
  CORS limited to `CORS_ORIGIN` (none if unset) and a per-IP rate limit.
- **Access to personal data:** creating a payment returns an `accessKey` (`<transactionId>.<HMAC>`,
  signed with `ACCESS_KEY_SECRET`, nothing stored, the same one on a retry). `GET /transactions/:id`,
  `/customers/:id` and `/deliveries/:id` require it in the `x-access-key` header and only return data
  of the purchase it was issued for: a missing or forged key is a 401, a genuine key of another
  purchase is a 404 identical to a missing record. A delivery has the same id as its transaction.
  The key is a bearer secret, so the frontend keeps it only with the checkout it belongs to.
- **Behind a proxy or load balancer:** set `TRUST_PROXY` (number of hops, or `true`). Without it the
  rate limit sees only the proxy's IP and every user shares one bucket. The app also closes the
  database pool on SIGTERM (shutdown hooks).
- **Pending payments:** a PENDING transaction keeps its stock reserved until `SyncTransactionStatus`
  resolves it. That use case is the only place a payment becomes APPROVED, and it is idempotent.
  Before approving it checks that the gateway's reference, amount and currency match ours; a mismatch
  marks the transaction ERROR and releases the stock. While the gateway still says PENDING each sync
  counts an attempt (at most one per 5 s); after 4 attempts, or 15 minutes, it becomes ERROR and the
  stock is released. A gateway that cannot be reached changes nothing: the next sync tries again.
  There is no background job: `GetProducts` and `GetProduct` first run `ResolveStalePending`, which
  syncs transactions left PENDING for more than 15 minutes (a closed tab), so the stock shown is real.
  The pure rules live in `backend/src/domain/sync-rules.ts`.

## Money

Amounts are whole COP pesos everywhere in the domain and the database (`*_in_pesos`).
Only the payment gateway adapter converts to the gateway's cents (x100), and it rejects any amount
that is not a whole number of pesos instead of rounding it.

## Running locally

```bash
docker compose up -d db        # PostgreSQL
cd backend
cp .env.example .env           # fill DATABASE_URL and the PAYMENT_* values
npm ci
npm run db:migrate && npm run db:seed
npm run test:cov
```
