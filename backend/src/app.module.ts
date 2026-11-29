import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { httpLoggerOptions } from './infrastructure/http/http-logger';
import { HttpModule } from './infrastructure/http/http.module';
import { RateLimitGuard } from './infrastructure/http/rate-limit.guard';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        pinoHttp: httpLoggerOptions(
          config.get<string>('NODE_ENV'),
          config.get<string>('LOG_LEVEL'),
        ),
      }),
    }),
    HttpModule,
  ],
  // 60 requests per minute per IP.
  providers: [
    { provide: APP_GUARD, useFactory: () => new RateLimitGuard(60, 60_000) },
  ],
})
export class AppModule {}
