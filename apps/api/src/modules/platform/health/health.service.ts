import { Injectable } from '@nestjs/common';
import type { HealthResponse } from '@sharghi/contracts';

@Injectable()
export class HealthService {
  getHealth(): HealthResponse {
    return {
      status: 'ok',
      service: 'api',
      version: process.env['npm_package_version'] ?? '0.0.0',
      time: new Date().toISOString(),
      checks: {
        database: 'skipped',
        cache: 'skipped',
      },
    };
  }
}
