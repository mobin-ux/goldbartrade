import { Module } from '@nestjs/common';
import { HealthModule } from './modules/platform/health/health.module.js';
import { AdaptersModule } from './modules/platform/adapters/adapters.module.js';

@Module({
  imports: [HealthModule, AdaptersModule],
})
export class AppModule {}
