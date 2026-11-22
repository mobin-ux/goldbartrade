import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import type pg from 'pg';
import { createKysely, type Db } from './kysely.js';
import { createPool } from './pool.js';
import { KYSELY, PG_POOL } from './tokens.js';

@Global()
@Module({
  providers: [
    { provide: PG_POOL, useFactory: (): pg.Pool => createPool() },
    { provide: KYSELY, useFactory: (pool: pg.Pool): Db => createKysely(pool), inject: [PG_POOL] },
  ],
  exports: [PG_POOL, KYSELY],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  async onApplicationShutdown(): Promise<void> {
    // Destroying Kysely ends the underlying pool.
    await this.db.destroy();
  }
}
