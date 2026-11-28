import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './infrastructure/http/configure-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app, process.env.CORS_ORIGIN);
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
