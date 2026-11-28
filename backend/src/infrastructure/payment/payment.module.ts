import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PAYMENT_GATEWAY } from '../../application/ports';
import { HttpPaymentGateway } from './http-payment-gateway';

@Module({
  providers: [
    {
      provide: PAYMENT_GATEWAY,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new HttpPaymentGateway({
          baseUrl: config.getOrThrow<string>('PAYMENT_API_URL'),
          publicKey: config.getOrThrow<string>('PAYMENT_PUBLIC_KEY'),
          privateKey: config.getOrThrow<string>('PAYMENT_PRIVATE_KEY'),
          integritySecret: config.getOrThrow<string>(
            'PAYMENT_INTEGRITY_SECRET',
          ),
          timeoutMs: Number(config.get('PAYMENT_TIMEOUT_MS') ?? 10_000),
        }),
    },
  ],
  exports: [PAYMENT_GATEWAY],
})
export class PaymentModule {}
