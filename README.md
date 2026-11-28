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
