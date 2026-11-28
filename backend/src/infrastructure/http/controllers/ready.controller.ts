import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { READINESS, type Readiness } from '../../readiness';

@ApiTags('health')
@Controller('ready')
export class ReadyController {
  constructor(@Inject(READINESS) private readonly readiness: Readiness) {}

  /** Readiness: the database answers and the migrations are applied. Use it for load balancer checks. */
  @Get()
  @ApiOkResponse({ description: 'This instance can serve traffic' })
  @ApiServiceUnavailableResponse({
    description: 'The database is unreachable or not migrated',
  })
  async check() {
    if (!(await this.readiness.isReady())) {
      throw new ServiceUnavailableException('Not ready');
    }
    return { status: 'ready' };
  }
}
