import { Controller, Get } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOkResponse, ApiTags } from '@nestjs/swagger';

@ApiTags('health')
@Controller()
export class HealthController {
  /** Liveness only: the process is up. It does not touch the database or the gateway. */
  @Get('health')
  @ApiOkResponse({ description: 'The service is running' })
  check() {
    return { status: 'ok' };
  }

  /**
   * The bare host answers with where to go instead of a 404, under the strict API headers (a
   * redirect to /docs would land on Swagger UI's relaxed CSP).
   */
  @Get()
  @ApiExcludeEndpoint()
  root() {
    return { name: 'Checkout API', docs: '/docs', health: '/health' };
  }
}
