import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { HttpModule } from './infrastructure/http/http.module';
import { RateLimitGuard } from './infrastructure/http/rate-limit.guard';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), HttpModule],
  // 60 requests per minute per IP.
  providers: [
    { provide: APP_GUARD, useFactory: () => new RateLimitGuard(60, 60_000) },
  ],
})
export class AppModule {}
