import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import {
  configureApp,
  parseTrustProxy,
} from './infrastructure/http/configure-app';
import { setupSwagger } from './infrastructure/http/setup-swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  configureApp(app, {
    corsOrigin: process.env.CORS_ORIGIN,
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  });
  setupSwagger(app);
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
