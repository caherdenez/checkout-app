import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { ResultAsync } from 'neverthrow';
import type { DomainError } from '../../domain/errors';

/**
 * The only place a DomainError becomes an HTTP error. Controllers `throw` the result, so the
 * domain and application layers never throw. Messages are fixed: no internals, keys or card data.
 */
export const toHttpException = (error: DomainError): HttpException => {
  switch (error.type) {
    case 'VALIDATION':
      return new BadRequestException(error.message);
    case 'NOT_FOUND':
      return new NotFoundException(`${error.entity} not found`);
    case 'CONFLICT':
      return new ConflictException(error.message);
    case 'OUT_OF_STOCK':
      return new ConflictException('Product is out of stock');
    case 'GATEWAY_ERROR':
      return new BadGatewayException({
        statusCode: 502,
        message: 'Payment gateway error',
        error: 'Bad Gateway',
        ...(error.ambiguous ? {} : { code: 'GATEWAY_REJECTED' }),
      });
    case 'PERSISTENCE_ERROR':
      return new InternalServerErrorException('Internal server error');
  }
};

/**
 * Controllers' bridge to the railway: waits for the use case and throws the HTTP error for a
 * failure. It is the only `throw` in the request path, and it lives outside domain and application.
 */
export const respond = async <T>(
  result: ResultAsync<T, DomainError>,
): Promise<T> => {
  const settled = await result;
  if (settled.isErr()) throw toHttpException(settled.error);
  return settled.value;
};
