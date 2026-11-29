import type { IncomingMessage, ServerResponse } from 'node:http';

export function httpLoggerOptions(
  environment?: string,
  configuredLevel?: string,
) {
  const production = environment === 'production';
  return {
    level: configuredLevel?.trim() || (production ? 'info' : 'debug'),
    customLogLevel(
      this: void,
      _req: IncomingMessage,
      res: ServerResponse,
      error?: Error,
    ) {
      if (error || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers.x-access-key',
        'req.headers.x-idempotency-key',
      ],
      censor: '[REDACTED]',
    },
    transport: production
      ? undefined
      : {
          target: 'pino-pretty',
          options: {
            colorize: true,
            singleLine: true,
            translateTime: 'SYS:standard',
          },
        },
  };
}
