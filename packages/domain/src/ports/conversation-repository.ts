import type { PublicTraveller } from './discovery-repository';

export interface ConversationSummary {
  id: string;
  other: PublicTraveller;
  open: boolean;
  flightLabel: string | null;
  lastMessage: { body: string; senderId: string; createdAt: Date } | null;
  unread: boolean;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  senderId: string;
  clientMessageId: string;
  body: string;
  createdAt: Date;
}

export interface ConversationAccess {
  id: string;
  otherUserId: string;
  /** False once the connection is removed or blocked (PRD 8.3, 10.4). */
  open: boolean;
}

export interface MessagePage {
  messages: MessageRecord[];
  /** Pass as `before` to get older messages; null when there are none. */
  nextCursor: string | null;
}

export interface ConversationRepository {
  listForUser(userId: string): Promise<ConversationSummary[]>;
  /** The conversation only if this user is a member. */
  getForMember(conversationId: string, userId: string): Promise<ConversationAccess | null>;
  /** Newest first. */
  listMessages(
    conversationId: string,
    options: { before: string | null; limit: number },
  ): Promise<MessagePage>;
  /** Idempotent on (sender, clientMessageId): a retry returns the first message. */
  insertMessage(input: {
    conversationId: string;
    senderId: string;
    clientMessageId: string;
    body: string;
  }): Promise<{ created: boolean; message: MessageRecord }>;
  markRead(conversationId: string, userId: string, at: Date): Promise<void>;
}
