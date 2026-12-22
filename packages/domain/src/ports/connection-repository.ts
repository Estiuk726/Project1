import type { PublicTraveller } from './discovery-repository';
import type { RequestPolicy, UserStatus } from './user-repository';

export type ConnectionRequestStatus =
  'pending' | 'accepted' | 'declined' | 'withdrawn' | 'expired' | 'cancelled';

export interface ConnectionRequestRecord {
  id: string;
  fromUserId: string;
  toUserId: string;
  contextFlightInstanceId: string | null;
  note: string | null;
  status: ConnectionRequestStatus;
  expiresAt: Date;
  respondedAt: Date | null;
  createdAt: Date;
}

export interface RequestListItem extends ConnectionRequestRecord {
  /** The other user's public card. */
  other: PublicTraveller;
  flightLabel: string | null;
}

export interface InteractionUser {
  id: string;
  status: UserStatus;
  emailVerified: boolean;
  requestPolicy: RequestPolicy;
}

export type CreateRequestResult =
  { status: 'created'; request: ConnectionRequestRecord } | { status: 'duplicate_pending' };

export interface ConnectionRepository {
  /** An active (not deleted) user, or null. */
  getInteractionUser(userId: string): Promise<InteractionUser | null>;
  isBlockedEitherWay(a: string, b: string): Promise<boolean>;
  /** Scheduled arrival (or departure) of the flight if both users are on it, else null. */
  sharedFlightTimes(
    a: string,
    b: string,
    flightInstanceId: string,
  ): Promise<{ departureUtc: Date; arrivalUtc: Date | null } | null>;
  hasActiveConnection(a: string, b: string): Promise<boolean>;
  /** Latest declined or expired request from `from` to `to`, for the 30-day cooldown. */
  lastRefusal(from: string, to: string): Promise<Date | null>;
  countPendingOutgoing(userId: string): Promise<number>;
  createRequest(input: {
    fromUserId: string;
    toUserId: string;
    contextFlightInstanceId: string;
    note: string | null;
    expiresAt: Date;
  }): Promise<CreateRequestResult>;
  getRequest(id: string): Promise<ConnectionRequestRecord | null>;
  /** Marks pending requests past expires_at as expired. Returns how many. */
  expireDue(now: Date): Promise<number>;
  listRequests(userId: string, direction: 'incoming' | 'outgoing'): Promise<RequestListItem[]>;
  /** Moves a pending request to a final state. False if it was no longer pending. */
  closeRequest(
    id: string,
    status: 'declined' | 'withdrawn' | 'expired',
    at: Date,
  ): Promise<boolean>;
  /**
   * In one transaction: request → accepted, connection created or reactivated, conversation and
   * members created if missing. Null if the request was no longer pending.
   */
  acceptRequest(id: string, at: Date): Promise<{ conversationId: string } | null>;
  /**
   * In one transaction (PRD 10.4): records the block, cancels pending requests in both
   * directions, and marks any connection blocked, which closes the conversation.
   */
  block(blockerId: string, blockedId: string, at: Date): Promise<void>;
  unblock(blockerId: string, blockedId: string): Promise<boolean>;
  listBlocked(blockerId: string): Promise<{ userId: string; displayName: string; at: Date }[]>;
}
