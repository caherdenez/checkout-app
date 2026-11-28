import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PAYMENT_GATEWAY } from '../../application/ports';
import { HttpPaymentGateway } from './http-payment-gateway';

@Module({
  providers: [
    {
      provide: PAYMENT_GATEWAY,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        // Empty values must fail at boot too, not only missing ones.
        const required = (key: string) => {
          const value = config.get<string>(key);
          if (!value) throw new Error(`${key} is required`);
          return value;
        };
        return new HttpPaymentGateway({
          baseUrl: required('PAYMENT_API_URL'),
          publicKey: required('PAYMENT_PUBLIC_KEY'),
          privateKey: required('PAYMENT_PRIVATE_KEY'),
          integritySecret: required('PAYMENT_INTEGRITY_SECRET'),
          timeoutMs: Number(config.get('PAYMENT_TIMEOUT_MS') ?? 10_000),
        });
      },
    },
  ],
  exports: [PAYMENT_GATEWAY],
})
export class PaymentModule {}
