import { DomainError } from '../accounts/errors';
import type { Analytics } from '../ports/analytics';
import type { Clock } from '../ports/clock';
import type { ConnectionRepository } from '../ports/connection-repository';
import type {
  ConversationRepository,
  ConversationSummary,
  MessagePage,
  MessageRecord,
} from '../ports/conversation-repository';
import type { AccountView } from '../ports/user-repository';

export interface MessagingDeps {
  conversations: ConversationRepository;
  connections: Pick<ConnectionRepository, 'isBlockedEitherWay'>;
  clock: Clock;
  analytics: Analytics;
}

export const MESSAGE_MAX = 2000;
export const PAGE_SIZE = 30;

const notFound = () => new DomainError('NOT_FOUND', 'Conversation not found.');

/** Member check plus the two-way block check (PRD 10.4, 19). */
async function openFor(deps: MessagingDeps, conversationId: string, userId: string) {
  const conversation = await deps.conversations.getForMember(conversationId, userId);
  if (!conversation) throw notFound();
  if (await deps.connections.isBlockedEitherWay(userId, conversation.otherUserId)) throw notFound();
  return conversation;
}

/** PRD 7.1 screen 6. Conversations with a blocked user are left out. */
export function listConversations(
  deps: MessagingDeps,
  account: AccountView,
): Promise<ConversationSummary[]> {
  return deps.conversations.listForUser(account.id);
}

export async function getMessages(
  deps: MessagingDeps,
  account: AccountView,
  conversationId: string,
  before: string | null,
): Promise<MessagePage & { open: boolean; otherUserId: string }> {
  const conversation = await openFor(deps, conversationId, account.id);
  const page = await deps.conversations.listMessages(conversationId, { before, limit: PAGE_SIZE });
  await deps.conversations.markRead(conversationId, account.id, deps.clock.now());
  return { ...page, open: conversation.open, otherUserId: conversation.otherUserId };
}

/**
 * PRD 9.7. Only between active connections. `clientMessageId` makes retries safe: sending the
 * same id twice returns the first message.
 */
export async function sendMessage(
  deps: MessagingDeps,
  account: AccountView,
  conversationId: string,
  input: { clientMessageId: string; body: string },
): Promise<{ created: boolean; message: MessageRecord }> {
  const body = input.body.trim();
  if (body.length < 1 || body.length > MESSAGE_MAX) {
    throw new DomainError('RULE_VIOLATION', `Messages are 1 to ${String(MESSAGE_MAX)} characters.`);
  }
  const conversation = await openFor(deps, conversationId, account.id);
  if (!conversation.open) throw new DomainError('FORBIDDEN', 'This conversation is closed.');
  if (account.status !== 'active') {
    throw new DomainError('FORBIDDEN', 'Your account cannot send messages right now.');
  }

  const result = await deps.conversations.insertMessage({
    conversationId,
    senderId: account.id,
    clientMessageId: input.clientMessageId,
    body,
  });
  if (result.created) {
    await deps.analytics.track({ name: 'message_sent', userId: account.id, conversationId });
  }
  return result;
}
