import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import {
  configureApp,
  parseTrustProxy,
} from './infrastructure/http/configure-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app, {
    corsOrigin: process.env.CORS_ORIGIN,
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  });
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
