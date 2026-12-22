import { z } from 'zod';
import { travelPurposeSchema } from './travel';

/** PRD 9.2: the only fields of another user any response may carry before connecting. */
export const publicTravellerSchema = z.object({
  userId: z.uuid(),
  displayName: z.string(),
  homeCountry: z.string().nullable(),
  languages: z.array(z.string()),
  interests: z.array(z.string()),
  bio: z.string().nullable(),
  hasPhoto: z.boolean(),
});

// ---- Discovery (PRD 5.3, 9.5, 13) --------------------------------------------------------

export const discoveryQuerySchema = z.object({
  journeyId: z.uuid(),
  // Sections 2 and 3 arrive in C-05.
  section: z.literal('same_flight').default('same_flight'),
});

export const travellerCardSchema = publicTravellerSchema.extend({
  purpose: travelPurposeSchema,
  finalDestinationCity: z.string(),
  sharedFlightInstanceIds: z.array(z.uuid()),
  reasons: z.array(z.string()),
  canSayHi: z.boolean(),
});

export const discoveryResponseSchema = z.object({
  journeyId: z.uuid(),
  section: z.literal('same_flight'),
  rankingVersion: z.string(),
  travellers: z.array(travellerCardSchema),
  connections: z.array(travellerCardSchema),
});

// ---- Connection requests (PRD 8.2, 9.6) --------------------------------------------------

export const createConnectionRequestSchema = z.object({
  toUserId: z.uuid(),
  flightInstanceId: z.uuid(),
  note: z.string().max(150).nullable().optional(),
});

export const connectionRequestSchema = z.object({
  id: z.uuid(),
  status: z.enum(['pending', 'accepted', 'declined', 'withdrawn', 'expired', 'cancelled']),
  note: z.string().nullable(),
  expiresAt: z.string(),
  createdAt: z.string(),
});

export const connectionRequestListItemSchema = connectionRequestSchema.extend({
  other: publicTravellerSchema,
  flightLabel: z.string().nullable(),
});

export const requestListQuerySchema = z.object({
  direction: z.enum(['incoming', 'outgoing']).default('incoming'),
});
export const requestListResponseSchema = z.object({
  requests: z.array(connectionRequestListItemSchema),
});
export const requestActionResponseSchema = z.object({
  status: z.enum(['accepted', 'declined', 'withdrawn']),
  conversationId: z.uuid().optional(),
});

// ---- Conversations and messages (PRD 9.7) ------------------------------------------------

export const conversationSummarySchema = z.object({
  id: z.uuid(),
  other: publicTravellerSchema,
  open: z.boolean(),
  flightLabel: z.string().nullable(),
  lastMessage: z
    .object({ body: z.string(), fromMe: z.boolean(), createdAt: z.string() })
    .nullable(),
  unread: z.boolean(),
});
export const conversationsResponseSchema = z.object({
  conversations: z.array(conversationSummarySchema),
});

export const messageSchema = z.object({
  id: z.uuid(),
  clientMessageId: z.uuid(),
  body: z.string(),
  fromMe: z.boolean(),
  createdAt: z.string(),
});
export const messagesQuerySchema = z.object({ before: z.string().max(100).optional() });
export const messagesResponseSchema = z.object({
  messages: z.array(messageSchema),
  nextCursor: z.string().nullable(),
  open: z.boolean(),
});
export const sendMessageRequestSchema = z.object({
  clientMessageId: z.uuid(),
  body: z.string().min(1).max(2000),
});
export const messageResponseSchema = z.object({ message: messageSchema });

// ---- Blocks (PRD 10.4) -------------------------------------------------------------------

export const blockRequestSchema = z.object({ userId: z.uuid() });
export const blocksResponseSchema = z.object({
  blocked: z.array(z.object({ userId: z.uuid(), displayName: z.string(), at: z.string() })),
});
