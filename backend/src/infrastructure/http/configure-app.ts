import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { Express, NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './all-exceptions.filter';

export interface HttpOptions {
  /** Single allowed browser origin; without it no cross-origin access is granted. */
  corsOrigin?: string;
  /** Express `trust proxy` value; see parseTrustProxy. */
  trustProxy?: boolean | number | string;
}

/**
 * TRUST_PROXY env -> Express `trust proxy`. "true" trusts every hop, a number trusts that many
 * hops, anything else is passed through (e.g. "loopback" or a CIDR). Unset means no proxy.
 */
export const parseTrustProxy = (raw?: string): boolean | number | string => {
  if (!raw || raw === 'false') return false;
  if (raw === 'true') return true;
  return /^\d+$/.test(raw) ? Number(raw) : raw;
};

/** Cross-cutting HTTP hardening, shared by main.ts and the tests. */
export function configureApp(app: INestApplication, options: HttpOptions = {}) {
  // Behind a proxy or CDN `req.ip` is the proxy's, which would put every user in one rate-limit bucket.
  (app.getHttpAdapter().getInstance() as Express).set(
    'trust proxy',
    options.trustProxy ?? false,
  );
  // Lets Nest run onApplicationShutdown (closes the DB pool) on SIGTERM/SIGINT.
  app.enableShutdownHooks();
  app.use(helmet());
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store'); // responses carry personal data
    next();
  });
  app.enableCors({
    origin: options.corsOrigin ?? false,
    methods: ['GET', 'POST'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
}
