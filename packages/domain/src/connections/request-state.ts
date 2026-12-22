import { DomainError } from '../accounts/errors';
import type { ConnectionRequestStatus } from '../ports/connection-repository';

export type RequestEvent = 'accept' | 'decline' | 'withdraw' | 'timeout' | 'block';

/**
 * PRD 8.2 state machine. Every transition leaves `pending`; the other states are final.
 *
 *   pending ─accept──▶ accepted     pending ─decline─▶ declined
 *   pending ─withdraw▶ withdrawn    pending ─timeout─▶ expired
 *   pending ─block───▶ cancelled
 */
const TRANSITIONS: Record<RequestEvent, ConnectionRequestStatus> = {
  accept: 'accepted',
  decline: 'declined',
  withdraw: 'withdrawn',
  timeout: 'expired',
  block: 'cancelled',
};

export function nextRequestStatus(
  current: ConnectionRequestStatus,
  event: RequestEvent,
): ConnectionRequestStatus {
  if (current !== 'pending') {
    throw new DomainError('CONFLICT', 'This request has already been answered or has expired.');
  }
  return TRANSITIONS[event];
}

/**
 * What the sender sees (PRD 8.2: declines are silent). A declined request looks pending until
 * it would have expired, then expired.
 */
export function statusSeenBySender(
  status: ConnectionRequestStatus,
  expiresAt: Date,
  now: Date,
): ConnectionRequestStatus {
  if (status !== 'declined') return status;
  return now < expiresAt ? 'pending' : 'expired';
}
