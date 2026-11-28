export const READINESS = Symbol('Readiness');

/** Can this instance serve traffic right now? (the database answers and is migrated) */
export interface Readiness {
  isReady(): Promise<boolean>;
}
