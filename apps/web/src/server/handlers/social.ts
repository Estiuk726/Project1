import {
  blockRequestSchema,
  blocksResponseSchema,
  connectionRequestSchema,
  conversationsResponseSchema,
  createConnectionRequestSchema,
  discoveryQuerySchema,
  discoveryResponseSchema,
  messageResponseSchema,
  messagesQuerySchema,
  messagesResponseSchema,
  requestActionResponseSchema,
  requestListQuerySchema,
  requestListResponseSchema,
  sendMessageRequestSchema,
} from '@flightmates/contracts';
import {
  blockUser,
  findSameFlightTravellers,
  getMessages,
  listBlockedUsers,
  listConnectionRequests,
  listConversations,
  respondToConnectionRequest,
  sendConnectionRequest,
  sendMessage,
  unblockUser,
  type RequestAction,
} from '@flightmates/domain';
import type { AppDeps } from '../app-deps';
import {
  handleErrors,
  isUuid,
  json,
  notFound,
  parseBody,
  parseQuery,
  rejectCrossSite,
} from '../http';
import { withSession } from '../session';
import { toMessageDto } from './dto';

function noStore(response: Response): Response {
  response.headers.set('cache-control', 'no-store');
  return response;
}

/** GET /api/v1/discovery?journeyId&section=same_flight (PRD 9.5). */
export function handleDiscovery(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, () =>
    withSession(request, deps, async (auth) => {
      const query = parseQuery(request, discoveryQuerySchema);
      if (!query.ok) return query.response;
      const result = await findSameFlightTravellers(deps, auth.account, query.data.journeyId);
      // Parsing through the contract drops anything PRD 9.2 does not allow.
      return noStore(json(discoveryResponseSchema.parse(result)));
    }),
  );
}

/** POST /api/v1/connection-requests ("Say hi"). */
export function handleCreateConnectionRequest(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const blocked = rejectCrossSite(request);
    if (blocked) return blocked;
    return withSession(request, deps, async (auth) => {
      const body = await parseBody(request, createConnectionRequestSchema);
      if (!body.ok) return body.response;
      const created = await sendConnectionRequest(deps, auth.account, body.data);
      return json(
        connectionRequestSchema.parse({
          ...created,
          expiresAt: created.expiresAt.toISOString(),
          createdAt: created.createdAt.toISOString(),
        }),
        201,
      );
    });
  });
}

/** GET /api/v1/connection-requests?direction=incoming|outgoing */
export function handleListConnectionRequests(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, () =>
    withSession(request, deps, async (auth) => {
      const query = parseQuery(request, requestListQuerySchema);
      if (!query.ok) return query.response;
      const items = await listConnectionRequests(deps, auth.account, query.data.direction);
      return noStore(
        json(
          requestListResponseSchema.parse({
            requests: items.map((r) => ({
              ...r,
              expiresAt: r.expiresAt.toISOString(),
              createdAt: r.createdAt.toISOString(),
            })),
          }),
        ),
      );
    }),
  );
}

/** POST /api/v1/connection-requests/{id}/accept|decline|withdraw (PRD 8.2). */
export function handleConnectionRequestAction(
  request: Request,
  deps: AppDeps,
  id: string,
  action: RequestAction,
): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const blocked = rejectCrossSite(request);
    if (blocked) return blocked;
    return withSession(request, deps, async (auth) => {
      if (!isUuid(id)) return notFound();
      const result = await respondToConnectionRequest(deps, auth.account, id, action);
      return json(requestActionResponseSchema.parse(result));
    });
  });
}

/** GET /api/v1/conversations (PRD 7.1 screen 6). */
export function handleListConversations(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, () =>
    withSession(request, deps, async (auth) => {
      const conversations = await listConversations(deps, auth.account);
      return noStore(
        json(
          conversationsResponseSchema.parse({
            conversations: conversations.map((c) => ({
              ...c,
              lastMessage: c.lastMessage && {
                body: c.lastMessage.body,
                fromMe: c.lastMessage.senderId === auth.account.id,
                createdAt: c.lastMessage.createdAt.toISOString(),
              },
            })),
          }),
        ),
      );
    }),
  );
}

/** GET /api/v1/conversations/{id}/messages?before= */
export function handleListMessages(request: Request, deps: AppDeps, id: string): Promise<Response> {
  return handleErrors(request, deps, () =>
    withSession(request, deps, async (auth) => {
      if (!isUuid(id)) return notFound();
      const query = parseQuery(request, messagesQuerySchema);
      if (!query.ok) return query.response;
      const page = await getMessages(deps, auth.account, id, query.data.before ?? null);
      return noStore(
        json(
          messagesResponseSchema.parse({
            messages: page.messages.map((m) => toMessageDto(m, auth.account.id)),
            nextCursor: page.nextCursor,
            open: page.open,
          }),
        ),
      );
    }),
  );
}

/** POST /api/v1/conversations/{id}/messages: idempotent on clientMessageId. */
export function handleSendMessage(request: Request, deps: AppDeps, id: string): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const blocked = rejectCrossSite(request);
    if (blocked) return blocked;
    return withSession(request, deps, async (auth) => {
      if (!isUuid(id)) return notFound();
      const body = await parseBody(request, sendMessageRequestSchema);
      if (!body.ok) return body.response;
      const result = await sendMessage(deps, auth.account, id, body.data);
      return json(
        messageResponseSchema.parse({ message: toMessageDto(result.message, auth.account.id) }),
        result.created ? 201 : 200,
      );
    });
  });
}

/** POST /api/v1/blocks (PRD 10.4). */
export function handleBlock(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const blocked = rejectCrossSite(request);
    if (blocked) return blocked;
    return withSession(request, deps, async (auth) => {
      const body = await parseBody(request, blockRequestSchema);
      if (!body.ok) return body.response;
      await blockUser(deps, auth.account, body.data.userId);
      return new Response(null, { status: 204 });
    });
  });
}

/** GET /api/v1/blocks */
export function handleListBlocks(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, () =>
    withSession(request, deps, async (auth) => {
      const blocked = await listBlockedUsers(deps, auth.account);
      return noStore(
        json(
          blocksResponseSchema.parse({
            blocked: blocked.map((b) => ({ ...b, at: b.at.toISOString() })),
          }),
        ),
      );
    }),
  );
}

/** DELETE /api/v1/blocks/{userId} */
export function handleUnblock(request: Request, deps: AppDeps, userId: string): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const blocked = rejectCrossSite(request);
    if (blocked) return blocked;
    return withSession(request, deps, async (auth) => {
      if (!isUuid(userId)) return notFound();
      await unblockUser(deps, auth.account, userId);
      return new Response(null, { status: 204 });
    });
  });
}
