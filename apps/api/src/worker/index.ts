import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { WorkerLoopsService } from './worker-loops.service.js';
import { WorkerModule } from './worker.module.js';

export interface RunningWorker {
  /** Loops that started (disabled ones are absent). */
  loops: string[];
  /** Stops loops (waiting for in-flight work), then closes the database pool. */
  close(): Promise<void>;
}

/** Boots the worker application context (no HTTP) and starts its loops. */
export async function bootstrapWorker(): Promise<RunningWorker> {
  // createApplicationContext runs init(): onModuleInit, then onApplicationBootstrap starts the loops.
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const loops = app.get(WorkerLoopsService).runningLoops();
  let closing: Promise<void> | undefined;
  return {
    loops,
    close: () => (closing ??= app.close()),
  };
}
