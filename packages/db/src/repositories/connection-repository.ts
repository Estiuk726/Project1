import type { ConnectionRepository, RequestListItem } from '@flightmates/domain';
import { and, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database } from '../client';
import {
  blocks,
  connectionRequests,
  connections,
  conversationMembers,
  conversations,
  flightInstances,
  flightParticipants,
  journeySegments,
  journeys,
  userProfiles,
  users,
} from '../schema';
import { uniqueViolationConstraint } from './postgres-errors';

const requestColumns = {
  id: connectionRequests.id,
  fromUserId: connectionRequests.fromUserId,
  toUserId: connectionRequests.toUserId,
  contextFlightInstanceId: connectionRequests.contextFlightInstanceId,
  note: connectionRequests.note,
  status: connectionRequests.status,
  expiresAt: connectionRequests.expiresAt,
  respondedAt: connectionRequests.respondedAt,
  createdAt: connectionRequests.createdAt,
};

/** Fields PRD 9.2 lets other users see. */
export const publicTravellerColumns = {
  userId: userProfiles.userId,
  displayName: userProfiles.displayName,
  homeCountry: userProfiles.homeCountry,
  languages: userProfiles.languages,
  interests: userProfiles.interests,
  bio: userProfiles.bio,
  hasPhoto: sql<boolean>`(${userProfiles.photoKey} is not null)`,
};

/** Connections store the pair in a fixed order (connections_pair_order). */
export function orderedPair(a: string, b: string): { userLowId: string; userHighId: string } {
  return a < b ? { userLowId: a, userHighId: b } : { userLowId: b, userHighId: a };
}

function pairMatches(a: string, b: string) {
  const { userLowId, userHighId } = orderedPair(a, b);
  return and(eq(connections.userLowId, userLowId), eq(connections.userHighId, userHighId));
}

export function createConnectionRepository(db: Database): ConnectionRepository {
  return {
    async getInteractionUser(userId) {
      const [row] = await db
        .select({
          id: users.id,
          status: users.status,
          emailVerifiedAt: users.emailVerifiedAt,
          requestPolicy: userProfiles.requestPolicy,
        })
        .from(users)
        .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
        .where(and(eq(users.id, userId), isNull(users.deletedAt)));
      if (!row) return null;
      const { emailVerifiedAt, ...rest } = row;
      return { ...rest, emailVerified: emailVerifiedAt !== null };
    },

    async isBlockedEitherWay(a, b) {
      const [row] = await db
        .select({ one: sql`1` })
        .from(blocks)
        .where(
          or(
            and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)),
            and(eq(blocks.blockerId, b), eq(blocks.blockedId, a)),
          ),
        )
        .limit(1);
      return row !== undefined;
    },

    async sharedFlightTimes(a, b, flightInstanceId) {
      // The sender is on the flight; the recipient is on it visibly, on a visible trip.
      const rows = await db
        .select({
          userId: flightParticipants.userId,
          visibility: flightParticipants.visibility,
          journeyVisible: journeys.visible,
          departureUtc: flightInstances.scheduledDepartureUtc,
          arrivalUtc: flightInstances.scheduledArrivalUtc,
        })
        .from(flightParticipants)
        .innerJoin(journeySegments, eq(journeySegments.id, flightParticipants.journeySegmentId))
        .innerJoin(journeys, eq(journeys.id, journeySegments.journeyId))
        .innerJoin(flightInstances, eq(flightInstances.id, flightParticipants.flightInstanceId))
        .where(
          and(
            eq(flightParticipants.flightInstanceId, flightInstanceId),
            inArray(flightParticipants.userId, [a, b]),
          ),
        );
      const sender = rows.find((r) => r.userId === a);
      const recipient = rows.find((r) => r.userId === b);
      if (!sender || !recipient) return null;
      if (recipient.visibility !== 'visible' || !recipient.journeyVisible) return null;
      return { departureUtc: sender.departureUtc, arrivalUtc: sender.arrivalUtc };
    },

    async hasActiveConnection(a, b) {
      const [row] = await db
        .select({ id: connections.id })
        .from(connections)
        .where(and(pairMatches(a, b), eq(connections.status, 'active')));
      return row !== undefined;
    },

    async lastRefusal(from, to) {
      const [row] = await db
        .select({
          at: sql<Date>`coalesce(${connectionRequests.respondedAt}, ${connectionRequests.updatedAt})`.mapWith(
            (value: string | Date) => new Date(value),
          ),
        })
        .from(connectionRequests)
        .where(
          and(
            eq(connectionRequests.fromUserId, from),
            eq(connectionRequests.toUserId, to),
            inArray(connectionRequests.status, ['declined', 'expired']),
          ),
        )
        .orderBy(desc(connectionRequests.updatedAt))
        .limit(1);
      return row?.at ?? null;
    },

    async countPendingOutgoing(userId) {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(connectionRequests)
        .where(
          and(eq(connectionRequests.fromUserId, userId), eq(connectionRequests.status, 'pending')),
        );
      return row?.count ?? 0;
    },

    async createRequest(input) {
      try {
        const [row] = await db.insert(connectionRequests).values(input).returning(requestColumns);
        if (!row) throw new Error('Insert into connection_requests returned no row');
        return { status: 'created', request: row };
      } catch (error) {
        if (uniqueViolationConstraint(error) === 'connection_requests_one_pending_key') {
          return { status: 'duplicate_pending' };
        }
        throw error;
      }
    },

    async getRequest(id) {
      const [row] = await db
        .select(requestColumns)
        .from(connectionRequests)
        .where(eq(connectionRequests.id, id));
      return row ?? null;
    },

    async expireDue(now) {
      const rows = await db
        .update(connectionRequests)
        .set({ status: 'expired' })
        .where(and(eq(connectionRequests.status, 'pending'), lt(connectionRequests.expiresAt, now)))
        .returning({ id: connectionRequests.id });
      return rows.length;
    },

    async listRequests(userId, direction): Promise<RequestListItem[]> {
      const mine =
        direction === 'incoming' ? connectionRequests.toUserId : connectionRequests.fromUserId;
      const other =
        direction === 'incoming' ? connectionRequests.fromUserId : connectionRequests.toUserId;
      const rows = await db
        .select({
          ...requestColumns,
          other: publicTravellerColumns,
          carrier: flightInstances.operatingCarrierIata,
          number: flightInstances.flightNumber,
        })
        .from(connectionRequests)
        .innerJoin(userProfiles, eq(userProfiles.userId, other))
        .innerJoin(users, eq(users.id, other))
        .leftJoin(
          flightInstances,
          eq(flightInstances.id, connectionRequests.contextFlightInstanceId),
        )
        .where(and(eq(mine, userId), isNull(users.deletedAt)))
        .orderBy(desc(connectionRequests.createdAt))
        .limit(100);
      return rows.map(({ carrier, number, ...row }) => ({
        ...row,
        flightLabel: carrier && number ? `${carrier} ${number}` : null,
      }));
    },

    async closeRequest(id, status, at) {
      const rows = await db
        .update(connectionRequests)
        .set({ status, respondedAt: at })
        .where(and(eq(connectionRequests.id, id), eq(connectionRequests.status, 'pending')))
        .returning({ id: connectionRequests.id });
      return rows.length > 0;
    },

    async acceptRequest(id, at) {
      return db.transaction(async (tx) => {
        const [request] = await tx
          .update(connectionRequests)
          .set({ status: 'accepted', respondedAt: at })
          .where(and(eq(connectionRequests.id, id), eq(connectionRequests.status, 'pending')))
          .returning(requestColumns);
        if (!request) return null;

        const pair = orderedPair(request.fromUserId, request.toUserId);
        const [connection] = await tx
          .insert(connections)
          .values({ ...pair, status: 'active' })
          .onConflictDoUpdate({
            target: [connections.userLowId, connections.userHighId],
            set: { status: 'active', removedBy: null, removedAt: null },
          })
          .returning({ id: connections.id });
        if (!connection) throw new Error('Upsert into connections returned no row');

        // A reconnected pair keeps its earlier history (PRD 7.2 "see history").
        await tx
          .insert(conversations)
          .values({
            connectionId: connection.id,
            contextFlightInstanceId: request.contextFlightInstanceId,
          })
          .onConflictDoNothing();
        const [conversation] = await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.connectionId, connection.id));
        if (!conversation) throw new Error('Conversation missing after insert');
        await tx
          .insert(conversationMembers)
          .values([
            { conversationId: conversation.id, userId: request.fromUserId },
            { conversationId: conversation.id, userId: request.toUserId },
          ])
          .onConflictDoNothing();

        // A crossing request in the other direction is answered by this acceptance.
        await tx
          .update(connectionRequests)
          .set({ status: 'accepted', respondedAt: at })
          .where(
            and(
              eq(connectionRequests.fromUserId, request.toUserId),
              eq(connectionRequests.toUserId, request.fromUserId),
              eq(connectionRequests.status, 'pending'),
            ),
          );
        return { conversationId: conversation.id };
      });
    },

    async block(blockerId, blockedId, at) {
      await db.transaction(async (tx) => {
        await tx.insert(blocks).values({ blockerId, blockedId }).onConflictDoNothing();
        await tx
          .update(connectionRequests)
          .set({ status: 'cancelled', respondedAt: at })
          .where(
            and(
              eq(connectionRequests.status, 'pending'),
              or(
                and(
                  eq(connectionRequests.fromUserId, blockerId),
                  eq(connectionRequests.toUserId, blockedId),
                ),
                and(
                  eq(connectionRequests.fromUserId, blockedId),
                  eq(connectionRequests.toUserId, blockerId),
                ),
              ),
            ),
          );
        await tx
          .update(connections)
          .set({ status: 'blocked', removedBy: blockerId, removedAt: at })
          .where(pairMatches(blockerId, blockedId));
      });
    },

    async unblock(blockerId, blockedId) {
      const rows = await db
        .delete(blocks)
        .where(and(eq(blocks.blockerId, blockerId), eq(blocks.blockedId, blockedId)))
        .returning({ id: blocks.blockedId });
      return rows.length > 0;
    },

    listBlocked(blockerId) {
      return db
        .select({
          userId: blocks.blockedId,
          displayName: userProfiles.displayName,
          at: blocks.createdAt,
        })
        .from(blocks)
        .innerJoin(userProfiles, eq(userProfiles.userId, blocks.blockedId))
        .where(eq(blocks.blockerId, blockerId))
        .orderBy(desc(blocks.createdAt));
    },
  };
}
