import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';

// Swagger UI ships inline scripts and styles, which Helmet's strict default CSP would block.
// The relaxed policy applies to /docs only; every API route keeps the strict one.
const DOCS_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:";

/** OpenAPI document at /docs-json and the interactive UI at /docs. */
export function setupSwagger(app: INestApplication) {
  app.use('/docs', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Security-Policy', DOCS_CSP);
    next();
  });
  const config = new DocumentBuilder()
    .setTitle('Checkout API')
    .setDescription(
      'Single-product checkout. Amounts are whole COP pesos. Card data never reaches this API: only a client-side card token.',
    )
    .setVersion('1.0')
    .addApiKey(
      { type: 'apiKey', name: 'x-access-key', in: 'header' },
      'checkout-key',
    )
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
}
