import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { OutboxDispatcher } from './outbox-dispatcher.service.js';
import { OutboxModule } from './outbox.module.js';

/**
 * The dispatcher, kept apart from `OutboxModule` because it reads settings, and settings →
 * approvals → outbox would otherwise form an import cycle. The worker runs it in a loop; the API
 * imports it only so tests can dispatch on demand.
 */
@Module({
  imports: [OutboxModule, SettingsModule],
  providers: [OutboxDispatcher],
  exports: [OutboxDispatcher],
})
export class OutboxDispatchModule {}
