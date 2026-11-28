# Backend

NestJS API of the checkout. Setup, configuration, architecture, data model, API, security, tests and
deployment are documented once, in the [root README](../README.md).

```bash
npm ci
npm run db:migrate && npm run db:seed
npm run start:dev      # http://localhost:3000, Swagger UI at /docs
npm run test:cov       # unit and integration tests with coverage
npm run test:e2e       # end to end, on a real PostgreSQL
```
