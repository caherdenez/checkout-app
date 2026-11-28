import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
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
    case 'OUT_OF_STOCK':
      return new ConflictException('Product is out of stock');
    case 'GATEWAY_ERROR':
      return new BadGatewayException('Payment gateway error');
    case 'PERSISTENCE_ERROR':
      return new InternalServerErrorException('Internal server error');
  }
};
