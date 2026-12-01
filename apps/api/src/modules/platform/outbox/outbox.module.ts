import { Module } from '@nestjs/common';
import { OutboxConsumerRegistry } from './outbox-consumer.registry.js';
import { OutboxService } from './outbox.service.js';

/** Writing events (`OutboxService`) and registering consumers (`OutboxConsumerRegistry`). */
@Module({
  providers: [OutboxService, OutboxConsumerRegistry],
  exports: [OutboxService, OutboxConsumerRegistry],
})
export class OutboxModule {}
