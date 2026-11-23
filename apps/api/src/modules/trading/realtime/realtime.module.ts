import { Module } from '@nestjs/common';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { EventBus } from './event-bus.js';
import { CustomerStreamController, StaffStreamController } from './stream.controller.js';
import { StreamRelay } from './stream-relay.service.js';

/** Server-sent events (P3-11, ADR 0008): in-process bus fed from committed rows. */
@Module({
  imports: [IdentityModule],
  controllers: [CustomerStreamController, StaffStreamController],
  providers: [EventBus, StreamRelay],
  exports: [EventBus, StreamRelay],
})
export class RealtimeModule {}
