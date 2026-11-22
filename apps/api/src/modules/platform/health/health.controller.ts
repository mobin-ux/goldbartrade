import { Controller, Get, Inject } from '@nestjs/common';
import type { HealthResponse } from '@sharghi/contracts';
import { HealthService } from './health.service.js';

@Controller(['health', 'v1/health'])
export class HealthController {
  constructor(@Inject(HealthService) private readonly health: HealthService) {}

  @Get()
  getHealth(): HealthResponse {
    return this.health.getHealth();
  }
}
