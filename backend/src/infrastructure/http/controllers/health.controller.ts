import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

@ApiTags('health')
@Controller('health')
export class HealthController {
  /** Liveness only: the process is up. It does not touch the database or the gateway. */
  @Get()
  @ApiOkResponse({ description: 'The service is running' })
  check() {
    return { status: 'ok' };
  }
}
