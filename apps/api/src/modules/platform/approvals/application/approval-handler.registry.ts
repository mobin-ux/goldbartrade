import { Injectable } from '@nestjs/common';
import type { ApprovalHandler } from '../domain/approval.types.js';

/** Command-type -> handler. Feature modules register their handlers on module init. */
@Injectable()
export class ApprovalHandlerRegistry {
  private readonly handlers = new Map<string, ApprovalHandler>();

  register(type: string, handler: ApprovalHandler): void {
    if (this.handlers.has(type)) {
      throw new Error(`Approval handler already registered for ${type}`);
    }
    this.handlers.set(type, handler);
  }

  get(type: string): ApprovalHandler | undefined {
    return this.handlers.get(type);
  }

  /** Test helper. */
  unregister(type: string): void {
    this.handlers.delete(type);
  }
}
