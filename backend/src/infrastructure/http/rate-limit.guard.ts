import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * Fixed-window rate limit per client IP.
 * shortcut: counters live in memory, so the limit is per instance; use a shared store
 * (e.g. Redis) before running several backend instances behind a load balancer.
 * Behind a proxy or CDN, enable Express `trust proxy` so `req.ip` is the client, not the proxy.
 */
export class RateLimitGuard implements CanActivate {
  private readonly windows = new Map<
    string,
    { count: number; resetAt: number }
  >();

  private nextPrune = 0;

  constructor(
    private readonly limit = 60,
    private readonly windowMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const key = http.getRequest<Request>().ip ?? 'unknown';
    const now = this.now();

    let entry = this.windows.get(key);
    if (!entry || entry.resetAt <= now) {
      // Pruning scans the whole map: do it at most once per window, not for every new client.
      if (now >= this.nextPrune) {
        this.prune(now);
        this.nextPrune = now + this.windowMs;
      }
      entry = { count: 0, resetAt: now + this.windowMs };
      this.windows.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > this.limit) {
      http
        .getResponse<Response>()
        .setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
      throw new HttpException(
        'Too many requests',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }

  /** Drops expired windows so the map cannot grow without bound. */
  private prune(now: number) {
    for (const [key, entry] of this.windows) {
      if (entry.resetAt <= now) this.windows.delete(key);
    }
  }
}
