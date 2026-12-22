import type { ConversationRepository, ConversationSummary } from '@flightmates/domain';
import { and, desc, eq, lt, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../client';
import {
  blocks,
  connections,
  conversationMembers,
  conversations,
  flightInstances,
  messages,
  userProfiles,
} from '../schema';
import { publicTravellerColumns } from './connection-repository';

const me = alias(conversationMembers, 'me');
const them = alias(conversationMembers, 'them');

const messageColumns = {
  id: messages.id,
  conversationId: messages.conversationId,
  senderId: messages.senderId,
  clientMessageId: messages.clientMessageId,
  body: messages.body,
  createdAt: messages.createdAt,
};

/** Cursor = "<created_at ISO>|<id>" of the oldest message on the previous page. */
function decodeCursor(cursor: string | null): { at: Date; id: string } | null {
  if (!cursor) return null;
  const [at, id] = cursor.split('|');
  const date = new Date(at ?? '');
  if (!id || Number.isNaN(date.getTime()) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return { at: date, id };
}

export function createConversationRepository(db: Database): ConversationRepository {
  return {
    async listForUser(userId) {
      const lastMessage = db
        .select({
          conversationId: messages.conversationId,
          body: messages.body,
          senderId: messages.senderId,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(sql`${messages.deletedAt} is null`)
        .orderBy(messages.conversationId, desc(messages.createdAt))
        .as('last_message');

      const rows = await db
        .selectDistinctOn([conversations.id], {
          id: conversations.id,
          other: publicTravellerColumns,
          open: sql<boolean>`(${connections.status} = 'active')`,
          carrier: flightInstances.operatingCarrierIata,
          number: flightInstances.flightNumber,
          lastBody: lastMessage.body,
          lastSenderId: lastMessage.senderId,
          lastAt: lastMessage.createdAt,
          lastReadAt: me.lastReadAt,
        })
        .from(conversations)
        .innerJoin(me, and(eq(me.conversationId, conversations.id), eq(me.userId, userId)))
        .innerJoin(them, and(eq(them.conversationId, conversations.id), ne(them.userId, userId)))
        .innerJoin(userProfiles, eq(userProfiles.userId, them.userId))
        .innerJoin(connections, eq(connections.id, conversations.connectionId))
        .leftJoin(flightInstances, eq(flightInstances.id, conversations.contextFlightInstanceId))
        .leftJoin(lastMessage, eq(lastMessage.conversationId, conversations.id))
        .where(
          // PRD 10.4: a conversation with a blocked user disappears for both.
          sql`not exists (
            select 1 from ${blocks}
            where (${blocks.blockerId} = ${userId} and ${blocks.blockedId} = ${them.userId})
               or (${blocks.blockerId} = ${them.userId} and ${blocks.blockedId} = ${userId})
          )`,
        )
        .orderBy(conversations.id, desc(lastMessage.createdAt));

      const summaries = rows.map((r): ConversationSummary => ({
        id: r.id,
        other: r.other,
        open: r.open,
        flightLabel: r.carrier && r.number ? `${r.carrier} ${r.number}` : null,
        lastMessage:
          r.lastBody !== null && r.lastSenderId !== null && r.lastAt !== null
            ? { body: r.lastBody, senderId: r.lastSenderId, createdAt: r.lastAt }
            : null,
        unread:
          r.lastAt !== null &&
          r.lastSenderId !== userId &&
          (r.lastReadAt === null || r.lastReadAt < r.lastAt),
      }));
      const at = (s: ConversationSummary) => s.lastMessage?.createdAt.getTime() ?? 0;
      return summaries.sort((a, b) => at(b) - at(a));
    },

    async getForMember(conversationId, userId) {
      const [row] = await db
        .select({
          id: conversations.id,
          otherUserId: them.userId,
          status: connections.status,
        })
        .from(conversations)
        .innerJoin(me, and(eq(me.conversationId, conversations.id), eq(me.userId, userId)))
        .innerJoin(them, and(eq(them.conversationId, conversations.id), ne(them.userId, userId)))
        .innerJoin(connections, eq(connections.id, conversations.connectionId))
        .where(eq(conversations.id, conversationId));
      if (!row) return null;
      return { id: row.id, otherUserId: row.otherUserId, open: row.status === 'active' };
    },

    async listMessages(conversationId, { before, limit }) {
      const cursor = decodeCursor(before);
      const rows = await db
        .select(messageColumns)
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            sql`${messages.deletedAt} is null`,
            cursor
              ? or(
                  lt(messages.createdAt, cursor.at),
                  and(eq(messages.createdAt, cursor.at), lt(messages.id, cursor.id)),
                )
              : undefined,
          ),
        )
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        messages: page,
        nextCursor:
          rows.length > limit && last ? `${last.createdAt.toISOString()}|${last.id}` : null,
      };
    },

    async insertMessage(input) {
      const [inserted] = await db
        .insert(messages)
        .values(input)
        .onConflictDoNothing({ target: [messages.senderId, messages.clientMessageId] })
        .returning(messageColumns);
      if (inserted) return { created: true, message: inserted };
      const [existing] = await db
        .select(messageColumns)
        .from(messages)
        .where(
          and(
            eq(messages.senderId, input.senderId),
            eq(messages.clientMessageId, input.clientMessageId),
          ),
        );
      // A reused client id in another conversation is not this message.
      if (!existing || existing.conversationId !== input.conversationId) {
        throw new Error('client_message_id reused for a different conversation');
      }
      return { created: false, message: existing };
    },

    async markRead(conversationId, userId, at) {
      await db
        .update(conversationMembers)
        .set({ lastReadAt: at })
        .where(
          and(
            eq(conversationMembers.conversationId, conversationId),
            eq(conversationMembers.userId, userId),
          ),
        );
    },
  };
}
