# Checkout App

Single-product checkout paid by card against a payment gateway sandbox: product page, card and
delivery modal, payment summary, final status, back to the product with the stock updated.

- **Backend** (`backend/`): NestJS + TypeScript, hexagonal architecture, railway-oriented use cases, PostgreSQL.
- **Frontend** (`frontend/`): React + Vite + TypeScript, Redux Toolkit + RTK Query, CSS Modules. Mobile first.

| | URL |
|---|---|
| Frontend | https://checkout-web-linf.onrender.com |
| API | https://checkout-api-linf.onrender.com |
| Swagger UI | https://checkout-api-linf.onrender.com/docs |

Deployed on Render (API and frontend, `render.yaml`) with PostgreSQL on Neon, against the gateway
**sandbox**.

> **Cold start: the first visit can take about a minute.** Both services run on Render's free plan,
> which stops them after 15 minutes without traffic. The first request after that wakes them up:
> the page, and then the catalog, may take up to a minute each to appear. Nothing is wrong and no
> data is lost; once awake, the app answers immediately. To warm it up first, open
> https://checkout-api-linf.onrender.com/ready and wait for `{"status":"ready"}`. The database
> (Neon) also scales to zero and resumes on its own within a second or two.

## Contents

[Running locally](#running-locally) · [Configuration](#configuration) · [Architecture](#backend-architecture) · [Frontend](#frontend) ·
[Data model](#data-model) · [API](#api) · [Payment flow](#payment-flow) · [Security](#security) ·
[Testing and coverage](#testing-and-coverage) · [Deployment](#deployment) · [Decisions and trade-offs](#decisions-and-trade-offs) · [Next steps](#next-steps-outside-this-iteration)

## Running locally

Requirements: Node.js 22+, Docker.

```bash
docker compose up -d db              # PostgreSQL on :5432
cd backend
cp .env.example .env                 # then fill it in, see Configuration
npm ci
npm run db:migrate && npm run db:seed
npm run start:dev                    # http://localhost:3000, Swagger UI at /docs
```

The frontend (second terminal; `frontend/.env.example` lists its three variables):

```bash
cd frontend
cp .env.example .env.local           # VITE_API_URL, VITE_PAYMENT_API_URL, VITE_PAYMENT_PUBLIC_KEY (public values only)
npm ci
npm run dev                          # http://localhost:5173 (set CORS_ORIGIN=http://localhost:5173 in the backend)
```

Everything in Docker (database, API image and static site; the API migrates and seeds on start):

```bash
export VITE_PAYMENT_API_URL=<gateway url> VITE_PAYMENT_PUBLIC_KEY=<public key>   # compiled into the site
docker compose --profile app up --build  # site on http://localhost:8080, API on :3000
```

## Configuration

Environment variables of the backend (`backend/.env.example` lists the names, never the values):

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `PAYMENT_API_URL` | yes | Gateway base URL (must be `https`, except localhost). Use the URL of the same environment as the keys |
| `PAYMENT_PUBLIC_KEY` | yes | Public key: reads the contracts the customer must accept |
| `PAYMENT_PRIVATE_KEY` | yes | Private key: creates and reads payments. Backend only |
| `PAYMENT_INTEGRITY_SECRET` | yes | Signs each payment request. Backend only |
| `PAYMENT_EVENTS_SECRET` | no | Reserved for events (webhooks are not used) |
| `PAYMENT_TIMEOUT_MS` | no | Gateway call timeout, 1000 to 60000 (default 10000) |
| `LOG_LEVEL` | no | Pino level. Unset or blank uses `debug` in development and `info` in production |
| `ACCESS_KEY_SECRET` | yes | Signs the per-checkout access keys, at least 32 characters (`openssl rand -base64 48`) |
| `CORS_ORIGIN` | no | The one browser origin allowed to call the API (none if unset) |
| `TRUST_PROXY` | no | Set behind a proxy or load balancer: number of hops, or `true` |
| `BASE_FEE_IN_PESOS`, `DELIVERY_FEE_IN_PESOS` | no | Fees added to every payment (defaults 3000 and 8000) |
| `PORT` | no | Listening port (default 3000) |
| `RUN_MIGRATIONS`, `SEED_ON_START` | no | Container only: migrate on start (default `true`), insert the demo products (default `false`) |

Invalid or missing values stop the app at startup with a clear message; nothing fails later at request time.

## Backend architecture

Ports and adapters. Dependencies only point inwards, and an architecture test
(`backend/src/architecture.spec.ts`) fails the build if `domain/` or `application/` import
`@nestjs`, `drizzle-orm`, `pg` or `infrastructure/`, or if they `throw`. The guard inspects
TypeScript syntax (including side-effect imports, re-exports, dynamic imports and `require`),
and tests its own detection rules. It is a guardrail, not a proof of every architectural property.

```mermaid
flowchart LR
  HTTP["HTTP controllers<br/>(thin, map DomainError to status)"] --> UC
  subgraph application
    UC["Use cases<br/>CreateTransaction, SyncTransactionStatus,<br/>ResolveStalePending, Get*"] --> PORTS["Ports<br/>Product / Customer / Transaction /<br/>Delivery repositories, PaymentGateway"]
  end
  subgraph domain
    UC --> DOM["Entities, pricing and stock rules,<br/>sync rules, DomainError"]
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
  -> transaction with this idempotency key already exists? same purchase (product, quantity, customer and delivery): return it, anything different: 409
  -> product -> stock check -> amounts (product + base fee + delivery fee)
  -> ONE DB transaction: reserve stock + store the customer snapshot + create PENDING transaction and delivery
  -> payment gateway (with the two accepted tokens) -> verify its answer -> store gateway id / status
        |__ definitive failure (4xx): transaction ERROR, stock released, error returned
        |__ ambiguous (timeout, 5xx) or inconsistent answer: stays PENDING, resolved later by reference
```

`SyncTransactionStatus` (the only place a payment becomes APPROVED, idempotent):

```
find -> already final? return it untouched
     -> ask the gateway (by gateway id, or by reference if none was stored)
     -> verify reference, amount and currency (mismatch: ERROR, never approved)
     -> APPROVED: approve | DECLINED / VOIDED / ERROR: close it and release the stock
        PENDING at the gateway: stays PENDING with the stock kept (it may still be charged)
        unknown to the gateway: count an attempt; after 4 attempts or 15 minutes: ERROR + release
     gateway unreachable: change nothing, try again on the next sync
```

| Error | HTTP |
|---|---|
| `VALIDATION` | 400 |
| `NOT_FOUND` | 404 |
| `OUT_OF_STOCK` | 409 |
| `CONFLICT` (idempotency key reused for a different purchase) | 409 |
| `GATEWAY_ERROR` | 502 |
| `PERSISTENCE_ERROR` | 500 (no details) |

A `DECLINED` payment is a normal result (201 with `status: "DECLINED"`), not an error.

Use case tests run against in-memory fakes (`backend/test/fakes`), without Nest or a database:
one test per exit of each railway.

### Money

Amounts are whole COP pesos everywhere in the domain and the database (`*_in_pesos`).
Only the payment gateway adapter converts to the gateway's cents (x100), and it rejects any amount
that is not a whole number of pesos instead of rounding it.

## Frontend

Five screens: **1** product (price, description and units left) -> **2** card and delivery in a dialog
over a dimmed backdrop -> **3** summary in a sheet over the backdrop -> **4** final status ->
**5** product again with the stock updated. Details in [frontend/README.md](frontend/README.md).

- **State:** Redux Toolkit holds the checkout (step, product, contact and delivery data, idempotency
  key, transaction id, access key) and `redux-persist` saves it in `sessionStorage` through a whitelist, so a reload
  continues where the customer was and closing the tab forgets it. If the page reloads while a payment
  was being sent, the idempotency key recovers it (`GET /transactions/recover`) instead of asking again. RTK Query holds the server data; the acceptance terms are never cached.
- **Card data:** Visa and Mastercard are detected while typing and the card is validated in the browser
  (Luhn, expiry valid through the last day of the month, CVC). The card number and CVC live only in the form's
  state and go only to the payment gateway, with the public key, to obtain a token; the backend receives the token.
- **Payment:** the summary shows the amounts from `GET /quote`, the same ones the payment is created with.
  Paying sends the card token and both accepted contract tokens with a per-attempt idempotency key. The
  status page polls every 3 s until the payment is resolved, then refreshes the products and returns to the store.
- **Layout:** mobile first (375 px base), one product column on a phone, two on a tablet, three on a desktop;
  44 px touch targets, fixed-ratio image boxes, no horizontal overflow.

## Data model

```mermaid
erDiagram
  products ||--o{ transactions : "bought in"
  customers ||--o{ transactions : "makes"
  transactions ||--|| deliveries : "ships as"
  products {
    uuid id PK
    text name
    text description
    int price_in_pesos
    int stock "CHECK >= 0"
    text image_url
  }
  customers {
    uuid id PK
    text email "one row per purchase (snapshot)"
    text full_name
    text phone
  }
  transactions {
    uuid id PK
    text reference UK "the client's idempotency key"
    uuid product_id FK
    uuid customer_id FK
    int quantity "CHECK > 0"
    int subtotal_in_pesos
    int base_fee_in_pesos
    int delivery_fee_in_pesos
    int total_in_pesos
    text status "PENDING APPROVED DECLINED VOIDED ERROR"
    text gateway_transaction_id
    int sync_attempts
    timestamptz last_sync_at
    timestamptz created_at
    timestamptz updated_at
  }
  deliveries {
    uuid id PK "same value as transaction_id"
    uuid transaction_id FK,UK
    text address
    text city
    text region
    text postal_code
    text status "PENDING CONFIRMED"
  }
```

Migrations are in `backend/drizzle/` (Drizzle Kit). The stock of a product already includes the
units reserved by PENDING payments; a reservation is given back when the payment is declined, voided
or fails. Products are seeded (`npm run db:seed`, idempotent); there is no endpoint to create them.

## API

Interactive documentation (Swagger UI) at `/docs`, OpenAPI document at `/docs-json`.

| Method | Path | What it does |
|---|---|---|
| GET | `/products`, `/products/:id` | Catalog with the stock available now |
| GET | `/quote?productId=&quantity=` | What a purchase would cost (product, base fee, delivery fee, total): the exact amounts the payment will use. Read only |
| GET | `/payment/terms` | The two contracts to accept before paying (token + link each) |
| POST | `/transactions` | Reserves stock and starts the payment. Idempotent by `idempotencyKey` (201 when created, 200 when a retry returns the existing purchase); returns the `accessKey` |
| GET | `/transactions/recover` | Finds the purchase started with the `x-idempotency-key` header (lost response, reload) and returns it with its `accessKey`; 404 when none |
| GET | `/transactions/:id` | The transaction as stored. A pure read: no gateway call, no changes. Needs `x-access-key` |
| POST | `/transactions/:id/sync` | Reconciles a PENDING transaction with the gateway (may approve, decline, release stock, confirm the delivery) and returns it. Needs `x-access-key` |
| GET | `/customers/:id`, `/deliveries/:id` | The customer / delivery of a payment (delivery id = transaction id). Need `x-access-key` |
| GET | `/health` | Liveness: the process is up |
| GET | `/ready` | Readiness: PostgreSQL answers and the schema exists (503 otherwise) |

Controllers are thin: they call one use case and turn its `Result` into a response through
`respond()`. Responses are built field by field (`responses.ts`), so internal columns never leak.
A malformed id answers 404 like an unknown one. The HTTP tests mount the real controllers and use
cases over in-memory adapters (`backend/test/http-app.ts`): no database, no network.

## Payment flow

1. The browser tokenizes the card with the gateway's public key. **The card number and CVC never reach this API.**
2. The browser reads `GET /payment/terms` and shows the two contracts; the customer accepts both.
   Each document opens in the checkout if its server allows the browser to fetch the PDF. Otherwise
   (the sandbox's document host sends no CORS headers), the customer opens it in a new tab or copies
   the official link; the checkout and its data stay as they were. The gateway requires both
   acceptances; their tokens expire, so they are never cached.
3. `POST /transactions` with the card token, the two acceptance tokens, the customer, the delivery and a
   fresh `idempotencyKey` (a UUID generated once per checkout attempt). The stock is reserved and the
   payment starts. The response carries the `accessKey`.
4. The browser polls `POST /transactions/:id/sync` with that key. While PENDING each call asks the gateway;
   when it answers APPROVED the transaction is approved and the delivery confirmed. There are no
   webhooks: the sandbox account is shared.
5. The browser goes back to the product page, whose stock is already up to date.

If the gateway definitively rejects the request (for example, an expired acceptance token), the
transaction ends in `ERROR`, the stock is released, and the API returns `502` with
`code: GATEWAY_REJECTED`. A network failure or a proxy `502` without this code does not establish
whether a charge occurred: the client keeps the same idempotency key. On reload, if recovery fails
temporarily, the client offers a status check rather than asking for the card again.

## Security

- **Card data:** only a client-side card token is accepted. The global `ValidationPipe` runs with
  `whitelist` and `forbidNonWhitelisted`, so any extra field (a card number, a CVC) is a 400 that does
  not echo the value back, and a token that looks like a card number is rejected by the use case.
- **Access to personal data:** creating a payment returns an `accessKey` (`<transactionId>.<HMAC>`,
  signed with `ACCESS_KEY_SECRET`, nothing stored, the same one on a retry). `GET /transactions/:id`, `POST /transactions/:id/sync`,
  `/customers/:id` and `/deliveries/:id` require it in the `x-access-key` header and only return data
  of the purchase it was issued for: a missing or forged key is a 401, a genuine key of another
  purchase is a 404 identical to a missing record. The key is a bearer secret, so the frontend keeps
  it only with the checkout it belongs to.
- **Errors:** `DomainError` is mapped to HTTP in one place with fixed messages. A global filter turns
  anything unexpected into a generic 500 and neither logs nor returns the raw exception. Gateway error
  messages never include keys, URLs or response bodies.
- **Logs:** colored in development and JSON in production. HTTP 4xx are warnings and 5xx are errors.
  Checkout result logs include the internal transaction ID and status, not card tokens or checkout keys.
- **Headers and abuse:** Helmet (HSTS, CSP, nosniff, no `X-Powered-By`), `Cache-Control: no-store`, CORS
  limited to `CORS_ORIGIN`, and a per-IP rate limit. Behind a proxy set `TRUST_PROXY`, otherwise every
  user shares the proxy's bucket.
- **Secrets:** only in environment variables; the repository holds names, never values. The gateway
  URL must be `https`, and the adapter never follows redirects with the private key.
- **Database:** `CHECK` constraints on stock, quantity and statuses; amounts and stock updates are
  atomic (`UPDATE ... WHERE stock >= qty`).

## Testing and coverage

| Suite | What | Command |
|---|---|---|
| Unit and integration | 285 tests: domain, use cases over in-memory fakes, HTTP over in-memory adapters, repositories on real PostgreSQL, the gateway adapter over HTTP (nock) | `npm run test:cov` |
| Frontend | 176 tests (Jest + Testing Library + jsdom): card validation, contract preview, store and persistence, API client, screens, and checkout with reload against a mocked API | `cd frontend && npm run test:cov` |
| End to end | 13 tests: the whole app (`AppModule`) on real PostgreSQL, the gateway answered over HTTP: catalog, terms, create, retry, approve, decline, out of stock, gateway rejection, access control | `npm run test:e2e` |

Coverage (Jest, enforced at 80% in each project and in CI; `frontend/src/lib/card.ts`, the card validation, at 100%):

| | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| Backend | 100% | 94.13% | 100% | 100% |
| Frontend | 97.60% | 98.64% | 96.55% | 98.91% |

Latest QA (2026-11-29): Chrome passed a mobile (375 × 667) approval with a reload during the payment
request, and a desktop (1440 × 900) decline with stock unchanged. Both used simulated HTTP responses;
the real backend and PostgreSQL were verified separately by the API end-to-end suite. These results
do not replace a smoke test of the deployed app against the gateway sandbox.

**Sandbox smoke test.** `scripts/sandbox-smoke.mjs` runs the whole payment against a running API and
the real gateway sandbox, with the gateway's published test cards (`4242…` approved, `4111…` declined):
terms, card token (public key, browser-side call), `POST /transactions`, `POST /transactions/:id/sync`
until final, delivery and stock. It needs Node 22 and only public values (`PAYMENT_API_URL`,
`PAYMENT_PUBLIC_KEY`, or `frontend/.env.local`), and refuses to run outside the sandbox.

```bash
node scripts/sandbox-smoke.mjs                               # deployed API
API_URL=http://localhost:3000 node scripts/sandbox-smoke.mjs  # local API
```

Exit code 0 means every check passed, 1 a failure, and 3 that the shared sandbox left a payment
`PENDING` (the app keeps its stock reserved and resolves it later; run it again). Each run buys one
unit, of the product with the most stock.

Also in CI on every pull request: lint, type check (including tests), build, and the frontend tests, lint and build.
The tests need PostgreSQL (`DATABASE_URL`); they create and migrate a separate `<database>_test` database.

## Deployment

The backend is one Docker image (`backend/Dockerfile`), configured only through environment
variables, so it runs on any provider. It does not depend on a specific cloud.

1. Provide a PostgreSQL database and set the variables in [Configuration](#configuration).
2. Start the image. By default its entrypoint applies the migrations first (`RUN_MIGRATIONS=false` if
   you run `node dist/infrastructure/persistence/migrate.js` as a separate release step instead) and,
   with `SEED_ON_START=true`, inserts the demo products if missing.
3. Check `GET /ready`; the image also declares a Docker `HEALTHCHECK` on it.
4. Serve it over HTTPS (load balancer, CDN or reverse proxy) and set `TRUST_PROXY` and `CORS_ORIGIN`.

The frontend is a static site (`frontend/Dockerfile`: build, then nginx as a non-root user) with a
strict Content Security Policy, HSTS, `nosniff`, `frame-ancestors 'none'` and long caching for hashed assets.
The three `VITE_*` values are public and compiled in. Point `CORS_ORIGIN` of the API at the site's origin.

`render.yaml` is a ready Render Blueprint for the API and the frontend; PostgreSQL is an external
free database (Neon), because Render's free one is deleted after 30 days. Create the database, then
New > Blueprint on this repository and fill in the variables it asks for (the secrets are not in the
repository). `VITE_API_URL` and `CORS_ORIGIN` point at each other: use the exact HTTPS frontend origin
for `CORS_ORIGIN` and the HTTPS API base URL for `VITE_API_URL`, set them once both services have
their URLs, then redeploy the frontend (its values are build arguments, compiled in).

On the free plan both services sleep after 15 minutes without traffic: the first request after that
takes about a minute while they start again (see the cold start note at the top). A paid instance
does not sleep.

The backend image was built and run for real against an empty database: it migrated, seeded, answered
`/ready`, ran as a non-root user and reported `healthy`.

### Release checklist

- [x] Merge the reviewed changes after GitHub CI passes; deploy the same commit.
- [x] Verify the deployed API returns `200` on `/ready` and `/docs` opens without sign-in.
- [x] Run one approved and one declined payment against the deployed API **in sandbox only**
  (`node scripts/sandbox-smoke.mjs`, 2026-11-29): APPROVED with delivery CONFIRMED and stock -1;
  DECLINED with stock unchanged. Order recovery after a reload is covered by the frontend tests and
  the Chrome QA above.
- [x] Add the public frontend, API and Swagger URLs at the top of this README.
- [x] Check a second browser: the deployed app in Chrome (including its mobile mode) and Firefox.

## Decisions and trade-offs

Each of these was chosen on purpose. The cost is stated next to the benefit.

| Decision | Why | Trade-off accepted |
|---|---|---|
| **Stock is reserved when the payment is created**, not when it is approved | A payment is never started for a unit that is no longer there, and two customers can never pay for the last unit. | A unit is held while its payment is pending. An unpaid reservation is released when the gateway reports a failure, or when the gateway has no such payment after 4 checks or 15 minutes. |
| **A payment the gateway still reports as `PENDING` keeps its stock** | It may still be charged: releasing the unit could sell it twice. The shared sandbox does keep some payments pending for minutes. | Such a payment holds its unit until the gateway decides. The status page keeps checking and says so. |
| **Stale reservations are reconciled when the catalog is read** | No extra process to run or pay for; it also works on a host that sleeps when idle, because the first visit wakes it and triggers the check. | Reconciliation happens on traffic (at most once a minute, in the background, never delaying a read), not on a clock. |
| **The browser polls the status** instead of receiving gateway events | Works without registering a webhook URL in the gateway account, which is shared by every candidate and must not be modified. | A few extra requests while a payment is pending (every 3 s, then every 30 s after 2 minutes). |
| **The rate limiter keeps its counters in memory** | One instance is deployed; no extra infrastructure. | The limit is per instance. A shared store is needed before running several. |
| **Reusing an idempotency key with different data is refused (`409`)** | A retry can never be mistaken for a different purchase, and a changed address is never silently ignored. | The client must start a new attempt (new key) to change the order. |

## Next steps (outside this iteration)

These were identified and designed, but left for a later iteration because of the delivery time and
because some depend on resources this test does not provide. None of them changes the current
behavior, which is complete and tested.

1. **Scheduled reconciliation.** Run `ResolveStalePending` on a timer (for example `@nestjs/schedule`,
   every minute) in addition to catalog reads. *Left out because* on the free hosting plan the instance
   sleeps when idle and a timer would not run then; the read-triggered reconciliation already covers that
   case. Worth adding on an always-on instance.
2. **Gateway webhooks.** A `POST /webhooks/payment` endpoint that verifies the event signature with
   `PAYMENT_EVENTS_SECRET`, applies the same `SyncTransactionStatus` idempotently, and keeps polling as a
   fallback. *Left out because* receiving events requires setting this app's URL in the gateway account,
   which is shared between candidates and must not be modified; it could be tested but not used here.
3. **Cross-browser end-to-end suite in CI.** A Playwright smoke test (Chromium, Firefox and WebKit; phone
   and desktop sizes) over the built app: product, form, summary, status and back. *Left out because of
   time.* Today the UI is covered by 176 jsdom tests, the API end to end on real PostgreSQL, a manual
   check in a real browser, and `scripts/sandbox-smoke.mjs` against the real sandbox.
4. **Shared rate-limit store** (for example Redis) when the API runs on more than one instance.
