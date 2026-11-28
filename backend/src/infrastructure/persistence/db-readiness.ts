import { sql } from 'drizzle-orm';
import type { Readiness } from '../readiness';
import type { Db } from './database';

/** Ready = PostgreSQL answers and the schema exists (a missing migration is not ready). */
export class DbReadiness implements Readiness {
  constructor(private readonly db: Pick<Db, 'execute'>) {}

  async isReady(): Promise<boolean> {
    try {
      await this.db.execute(sql`SELECT 1 FROM transactions LIMIT 1`);
      return true;
    } catch {
      return false;
    }
  }
}
