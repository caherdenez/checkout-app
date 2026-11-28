import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

/**
 * Last line of defence. HTTP errors keep their (already safe) body; anything else is a generic
 * 500. The raw exception message is never sent nor logged, since it could carry card or key data.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Http');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      res.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    this.logger.error(
      `Unhandled ${exception instanceof Error ? exception.name : 'error'}`,
    );
    res.status(500).json({ statusCode: 500, message: 'Internal server error' });
  }
}
