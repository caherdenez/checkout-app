import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './all-exceptions.filter';

/** Cross-cutting HTTP hardening, shared by main.ts and the tests. */
export function configureApp(app: INestApplication, corsOrigin?: string) {
  app.use(helmet());
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store'); // responses carry personal data
    next();
  });
  // Without CORS_ORIGIN no cross-origin access is granted at all.
  app.enableCors({ origin: corsOrigin ?? false, methods: ['GET', 'POST'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
}
