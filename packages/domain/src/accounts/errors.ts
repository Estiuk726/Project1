export type DomainErrorCode =
  | 'UNDERAGE'
  | 'INVALID_CODE'
  | 'RATE_LIMITED'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_NOT_VERIFIED'
  | 'UNAUTHENTICATED'
  /** Well-formed input that breaks a product rule (e.g. a flight in the past). */
  | 'RULE_VIOLATION'
  /** Missing, or not visible to the caller. Never reveals which. */
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'LIMIT_REACHED';

/** An expected failure the API maps to a 4xx response. */
export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
