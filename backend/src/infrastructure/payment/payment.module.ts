import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PAYMENT_GATEWAY } from '../../application/ports';
import { HttpPaymentGateway } from './http-payment-gateway';

const DEFAULT_TIMEOUT_MS = 10_000;

/** A bad value would make every payment call fail at once or hang for minutes: fail at boot instead. */
const timeoutMs = (raw?: string): number => {
  const value =
    raw === undefined || raw === '' ? DEFAULT_TIMEOUT_MS : Number(raw);
  if (!Number.isInteger(value) || value < 1_000 || value > 60_000) {
    throw new Error(
      'PAYMENT_TIMEOUT_MS must be an integer between 1000 and 60000',
    );
  }
  return value;
};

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
          timeoutMs: timeoutMs(config.get<string>('PAYMENT_TIMEOUT_MS')),
        });
      },
    },
  ],
  exports: [PAYMENT_GATEWAY],
})
export class PaymentModule {}
