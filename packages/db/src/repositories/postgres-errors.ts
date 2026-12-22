const UNIQUE_VIOLATION = '23505';

/** Finds the Postgres unique violation in a driver error or its cause (Drizzle wraps them). */
export function uniqueViolationConstraint(error: unknown): string | undefined {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    const pg = current as Error & { code?: unknown; constraint_name?: unknown };
    if (pg.code === UNIQUE_VIOLATION && typeof pg.constraint_name === 'string') {
      return pg.constraint_name;
    }
  }
  return undefined;
}
