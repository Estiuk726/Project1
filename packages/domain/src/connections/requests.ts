import { DomainError } from '../accounts/errors';
import { assertCanUseDiscovery, passesRequestPolicy } from '../discovery/discovery';
import type { Analytics } from '../ports/analytics';
import type { Clock } from '../ports/clock';
import type {
  ConnectionRepository,
  ConnectionRequestRecord,
  RequestListItem,
} from '../ports/connection-repository';
import type { AccountView } from '../ports/user-repository';
import { nextRequestStatus, statusSeenBySender } from './request-state';

export interface ConnectionDeps {
  connections: ConnectionRepository;
  clock: Clock;
  analytics: Analytics;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** PRD 8.2 */
export const REQUEST_TTL_MS = 14 * DAY_MS;
export const AFTER_LANDING_MS = 2 * DAY_MS;
export const COOLDOWN_MS = 30 * DAY_MS;
export const NOTE_MAX = 150;
/** PRD 10.3 */
export const MAX_PENDING_OUTGOING = 30;

const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|app|me|co|ly|gg|link|xyz)\b)/i;

/** PRD 8.2: plain text, at most 150 characters, no links. Returns null for an empty note. */
export function cleanNote(note: string | null | undefined): string | null {
  const text = (note ?? '').trim();
  if (text === '') return null;
  if (text.length > NOTE_MAX) {
    throw new DomainError('RULE_VIOLATION', `A note is at most ${String(NOTE_MAX)} characters.`);
  }
  if (LINK.test(text)) throw new DomainError('RULE_VIOLATION', 'Notes cannot contain links.');
  return text;
}

/** PRD 8.2: 14 days, or 48 hours after the context flight lands, whichever comes first. */
export function requestExpiry(
  now: Date,
  flight: { departureUtc: Date; arrivalUtc: Date | null },
): Date {
  const landing = flight.arrivalUtc ?? new Date(flight.departureUtc.getTime() + DAY_MS);
  return new Date(Math.min(now.getTime() + REQUEST_TTL_MS, landing.getTime() + AFTER_LANDING_MS));
}

const alreadyAnswered = () =>
  new DomainError('CONFLICT', 'This request has already been answered or has expired.');
const notFound = () => new DomainError('NOT_FOUND', 'That traveller is not available.');

/** PRD 7.1 screen 5, "Say hi". */
export async function sendConnectionRequest(
  deps: ConnectionDeps,
  account: AccountView,
  input: { toUserId: string; flightInstanceId: string; note?: string | null | undefined },
): Promise<ConnectionRequestRecord> {
  assertCanUseDiscovery(account);
  if (input.toUserId === account.id) throw notFound();
  const note = cleanNote(input.note);

  const recipient = await deps.connections.getInteractionUser(input.toUserId);
  if (!recipient?.emailVerified || recipient.status !== 'active') throw notFound();
  // Blocked either way looks the same as a missing user (PRD 10.4: the blocked user is not told).
  if (await deps.connections.isBlockedEitherWay(account.id, recipient.id)) throw notFound();

  const shared = await deps.connections.sharedFlightTimes(
    account.id,
    recipient.id,
    input.flightInstanceId,
  );
  if (!shared) throw notFound();
  if (!passesRequestPolicy(recipient.requestPolicy)) {
    throw new DomainError('FORBIDDEN', 'This traveller is not accepting requests.');
  }
  if (await deps.connections.hasActiveConnection(account.id, recipient.id)) {
    throw new DomainError('CONFLICT', 'You are already connected.');
  }

  const now = deps.clock.now();
  const refusedAt = await deps.connections.lastRefusal(account.id, recipient.id);
  if (refusedAt && now.getTime() - refusedAt.getTime() < COOLDOWN_MS) {
    // Same wording as "already pending" would leak a decline; keep it neutral.
    throw new DomainError('RULE_VIOLATION', 'You can say hi to this traveller again later.');
  }
  if ((await deps.connections.countPendingOutgoing(account.id)) >= MAX_PENDING_OUTGOING) {
    throw new DomainError('LIMIT_REACHED', 'You have too many requests waiting for an answer.');
  }

  const expiresAt = requestExpiry(now, shared);
  if (expiresAt <= now) {
    throw new DomainError('RULE_VIOLATION', 'This flight has already landed.');
  }

  const result = await deps.connections.createRequest({
    fromUserId: account.id,
    toUserId: recipient.id,
    contextFlightInstanceId: input.flightInstanceId,
    note,
    expiresAt,
  });
  if (result.status === 'duplicate_pending') {
    throw new DomainError('CONFLICT', 'You already said hi. Wait for an answer.');
  }
  await deps.analytics.track({
    name: 'request_sent',
    userId: account.id,
    requestId: result.request.id,
  });
  return result.request;
}

/** Incoming pending requests, or the caller's sent requests with declines shown as pending. */
export async function listConnectionRequests(
  deps: ConnectionDeps,
  account: AccountView,
  direction: 'incoming' | 'outgoing',
): Promise<RequestListItem[]> {
  const now = deps.clock.now();
  await deps.connections.expireDue(now);
  const items = await deps.connections.listRequests(account.id, direction);
  if (direction === 'incoming') return items.filter((r) => r.status === 'pending');
  return items
    .map((r) => {
      const status = statusSeenBySender(r.status, r.expiresAt, now);
      // The sender never learns when the other side answered "Not now".
      return { ...r, status, respondedAt: r.status === 'declined' ? null : r.respondedAt };
    })
    .filter((r) => r.status === 'pending' || r.status === 'expired');
}

export type RequestAction = 'accept' | 'decline' | 'withdraw';

/**
 * PRD 8.2. Accept and decline are for the recipient, withdraw for the sender. Anyone else gets
 * NOT_FOUND, so request ids cannot be probed.
 */
export async function respondToConnectionRequest(
  deps: ConnectionDeps,
  account: AccountView,
  requestId: string,
  action: RequestAction,
): Promise<{ status: 'accepted'; conversationId: string } | { status: 'declined' | 'withdrawn' }> {
  const now = deps.clock.now();
  await deps.connections.expireDue(now);
  const request = await deps.connections.getRequest(requestId);
  const allowed =
    request &&
    (action === 'withdraw' ? request.fromUserId === account.id : request.toUserId === account.id);
  if (!request || !allowed) throw new DomainError('NOT_FOUND', 'Request not found.');

  nextRequestStatus(request.status, action);

  if (action === 'accept') {
    assertCanUseDiscovery(account);
    if (await deps.connections.isBlockedEitherWay(request.fromUserId, request.toUserId)) {
      throw new DomainError('NOT_FOUND', 'Request not found.');
    }
    const accepted = await deps.connections.acceptRequest(request.id, now);
    if (!accepted) throw alreadyAnswered(); // answered or expired since it was read
    await deps.analytics.track({ name: 'request_accepted', userId: account.id, requestId });
    return { status: 'accepted', conversationId: accepted.conversationId };
  }

  const status = action === 'decline' ? 'declined' : 'withdrawn';
  if (!(await deps.connections.closeRequest(request.id, status, now))) throw alreadyAnswered();
  return { status };
}
