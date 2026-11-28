import { ResultAsync } from 'neverthrow';
import { DomainError } from '../../domain/errors';

/** Carries a DomainError out of a DB transaction callback so it rolls back. */
export class Rollback extends Error {
  constructor(readonly error: DomainError) {
    super(error.type);
  }
}

const toDomainError = (e: unknown): DomainError =>
  e instanceof Rollback ? e.error : DomainError.persistence();

export const run = <T>(work: () => Promise<T>): ResultAsync<T, DomainError> =>
  ResultAsync.fromPromise(work(), toDomainError);

/** Fails with NOT_FOUND when the query returned no row. */
export const one = <T>(entity: string, id: string, rows: T[]): T => {
  const row = rows[0];
  if (!row) throw new Rollback(DomainError.notFound(entity, id));
  return row;
};
