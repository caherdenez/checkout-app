import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import type { Request } from 'express';
import { AccessKeys } from './access-keys';

export const ACCESS_KEY_HEADER = 'x-access-key';

type Authorized = Request & { checkoutTransactionId?: string };

/** Requires a valid `x-access-key` and records which transaction it grants access to. */
@Injectable()
export class AccessKeyGuard implements CanActivate {
  constructor(@Inject(AccessKeys) private readonly keys: AccessKeys) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Authorized>();
    const transactionId = this.keys.verify(req.headers[ACCESS_KEY_HEADER]);
    if (!transactionId) {
      throw new UnauthorizedException('A valid access key is required');
    }
    req.checkoutTransactionId = transactionId;
    return true;
  }
}

/** The transaction id the request's access key was issued for (set by AccessKeyGuard). */
export const GrantedTransactionId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string =>
    context.switchToHttp().getRequest<Authorized>().checkoutTransactionId!,
);
