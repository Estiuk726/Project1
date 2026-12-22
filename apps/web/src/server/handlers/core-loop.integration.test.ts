// The PRD 19 end-to-end loop over the HTTP handlers, with real Postgres and a fake auth and
// flight provider: signup → add trip → discover → request → accept → message → history.
import {
  createConnectionRepository,
  createConversationRepository,
  createDiscoveryRepository,
  createFlightRepository,
  createJourneyRepository,
  createProfileRepository,
  createUserRepository,
} from '@flightmates/db';
import { createTestDatabase, seedReferenceData, testDatabaseUrl } from '@flightmates/db/testing';
import {
  FakeAuthProvider,
  FakeFlightDataProvider,
  MutableClock,
  RecordingAnalytics,
  RecordingErrorTracker,
  RecordingLogger,
} from '@flightmates/domain/testing';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDeps } from '../app-deps';
import { handleSignup, handleVerifyEmail } from './auth';
import {
  handleBlock,
  handleConnectionRequestAction,
  handleCreateConnectionRequest,
  handleDiscovery,
  handleListConnectionRequests,
  handleListConversations,
  handleListMessages,
  handleSendMessage,
} from './social';
import {
  handleCreateTrip,
  handleFlightLookup,
  handleGetTrip,
  handleManualFlight,
  handleUpdateProfile,
} from './travel';

const BASE = 'https://flightmates.app';
const serverUrl = testDatabaseUrl();

class Browser {
  private jar = new Map<string, string>();
  async send(
    handler: (request: Request) => Promise<Response>,
    path: string,
    init: { method?: string; body?: unknown } = {},
  ) {
    const headers = new Headers({ origin: BASE });
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    const cookies = [...this.jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');
    if (cookies) headers.set('cookie', cookies);
    const response = await handler(
      new Request(`${BASE}${path}`, {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
    for (const header of response.headers.getSetCookie()) {
      const [pair = ''] = header.split(';');
      const index = pair.indexOf('=');
      const value = decodeURIComponent(pair.slice(index + 1));
      if (value) this.jar.set(pair.slice(0, index).trim(), value);
    }
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as never };
  }
}

describe.skipIf(!serverUrl)('core loop over HTTP (integration)', () => {
  let t: Awaited<ReturnType<typeof createTestDatabase>>;
  let deps: AppDeps;
  const provider = new FakeFlightDataProvider();

  beforeAll(async () => {
    t = await createTestDatabase(serverUrl ?? '');
    await seedReferenceData(t.db);
    deps = {
      authProvider: new FakeAuthProvider('loop-'),
      users: createUserRepository(t.db),
      flights: createFlightRepository(t.db),
      flightData: provider,
      journeys: createJourneyRepository(t.db),
      profiles: createProfileRepository(t.db),
      discovery: createDiscoveryRepository(t.db),
      connections: createConnectionRepository(t.db),
      conversations: createConversationRepository(t.db),
      clock: new MutableClock('2026-10-01T09:00:00Z'),
      analytics: new RecordingAnalytics(),
      logger: new RecordingLogger(),
      errorTracker: new RecordingErrorTracker(),
    };
  });

  afterAll(async () => {
    await t.drop();
  });

  async function signUpAndVerify(firstName: string, email: string) {
    const browser = new Browser();
    const signup = await browser.send((r) => handleSignup(r, deps), '/api/v1/auth/signup', {
      body: { firstName, email, password: 'correct horse battery', dateOfBirth: '2003-04-05' },
    });
    expect(signup.status).toBe(202);
    const verify = await browser.send(
      (r) => handleVerifyEmail(r, deps),
      '/api/v1/auth/verify-email',
      { body: { email, code: FakeAuthProvider.CODE } },
    );
    expect(verify.status).toBe(200);
    const profile = await browser.send((r) => handleUpdateProfile(r, deps), '/api/v1/me', {
      method: 'PATCH',
      body: { homeCountry: 'BD', languages: ['bn', 'en'] },
    });
    expect(profile.status).toBe(204);
    return browser;
  }

  it('lets two travellers on the same flight find each other and chat', async () => {
    const nadia = await signUpAndVerify('Nadia', 'nadia@example.com');
    const imran = await signUpAndVerify('Imran', 'imran@example.com');

    // The provider knows nothing: Nadia adds the flight by hand; Imran's lookup then finds it.
    provider.down = true;
    const manual = await nadia.send((r) => handleManualFlight(r, deps), '/api/v1/flights/manual', {
      body: {
        flightNumber: 'BG 25',
        originIata: 'DAC',
        destinationIata: 'LHR',
        departureLocalDate: '2026-11-02',
        departureLocalTime: '00:40',
        arrivalLocalDate: '2026-11-02',
        arrivalLocalTime: '06:10',
      },
    });
    expect(manual.status).toBe(201);
    const flight = (manual.body as { flight: { id: string; departureLocalTime: string } }).flight;
    expect(flight.departureLocalTime).toBe('00:40');

    const lookup = await imran.send(
      (r) => handleFlightLookup(r, deps),
      '/api/v1/flights/lookup?number=bg25&date=2026-11-02',
    );
    expect(lookup.body).toMatchObject({ providerUnavailable: true, flights: [{ id: flight.id }] });

    const nadiaTrip = await nadia.send((r) => handleCreateTrip(r, deps), '/api/v1/journeys', {
      body: { flightInstanceIds: [flight.id], purpose: 'study' },
    });
    expect(nadiaTrip.status).toBe(201);
    const imranTrip = await imran.send((r) => handleCreateTrip(r, deps), '/api/v1/journeys', {
      body: { flightInstanceIds: [flight.id], purpose: 'study', visible: true },
    });
    const imranTripId = (imranTrip.body as { trip: { id: string } }).trip.id;
    const nadiaTripId = (nadiaTrip.body as { trip: { id: string } }).trip.id;

    // IDOR: Nadia cannot read Imran's trip, or run discovery from it.
    expect(
      (await nadia.send((r) => handleGetTrip(r, deps, imranTripId), `/api/v1/journeys/x`)).status,
    ).toBe(404);
    expect(
      (
        await nadia.send(
          (r) => handleDiscovery(r, deps),
          `/api/v1/discovery?journeyId=${imranTripId}`,
        )
      ).status,
    ).toBe(404);

    const discovery = await imran.send(
      (r) => handleDiscovery(r, deps),
      `/api/v1/discovery?journeyId=${imranTripId}&section=same_flight`,
    );
    const travellers = (discovery.body as { travellers: Record<string, unknown>[] }).travellers;
    expect(travellers.map((c) => c.displayName)).toEqual(['Nadia']);
    const card = travellers[0] ?? {};
    for (const hidden of ['email', 'dateOfBirth', 'surname', 'phone', 'seat']) {
      expect(card).not.toHaveProperty(hidden);
    }
    expect(JSON.stringify(discovery.body)).not.toContain('nadia@example.com');

    const hi = await imran.send(
      (r) => handleCreateConnectionRequest(r, deps),
      '/api/v1/connection-requests',
      { body: { toUserId: card.userId, flightInstanceId: flight.id, note: 'Same flight!' } },
    );
    expect(hi.status).toBe(201);
    const requestId = (hi.body as { id: string }).id;

    const incoming = await nadia.send(
      (r) => handleListConnectionRequests(r, deps),
      '/api/v1/connection-requests?direction=incoming',
    );
    expect(incoming.body).toMatchObject({
      requests: [{ id: requestId, note: 'Same flight!', flightLabel: 'BG 25' }],
    });
    const imranUserId = (incoming.body as { requests: { other: { userId: string } }[] }).requests[0]
      ?.other.userId;

    // Imran cannot accept his own request.
    expect(
      (
        await imran.send(
          (r) => handleConnectionRequestAction(r, deps, requestId, 'accept'),
          `/api/v1/connection-requests/${requestId}/accept`,
          { body: {} },
        )
      ).status,
    ).toBe(404);
    const accepted = await nadia.send(
      (r) => handleConnectionRequestAction(r, deps, requestId, 'accept'),
      `/api/v1/connection-requests/${requestId}/accept`,
      { body: {} },
    );
    const conversationId = (accepted.body as { conversationId: string }).conversationId;

    const clientMessageId = randomUUID();
    const send = () =>
      nadia.send(
        (r) => handleSendMessage(r, deps, conversationId),
        `/api/v1/conversations/${conversationId}/messages`,
        { body: { clientMessageId, body: 'Hi Imran! See you at the gate.' } },
      );
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(200); // retry, no duplicate

    const history = await imran.send(
      (r) => handleListMessages(r, deps, conversationId),
      `/api/v1/conversations/${conversationId}/messages`,
    );
    expect(history.body).toMatchObject({
      open: true,
      messages: [{ body: 'Hi Imran! See you at the gate.', fromMe: false }],
    });
    const list = await imran.send((r) => handleListConversations(r, deps), '/api/v1/conversations');
    expect(list.body).toMatchObject({
      conversations: [
        { id: conversationId, flightLabel: 'BG 25', other: { displayName: 'Nadia' } },
      ],
    });

    // A third user can neither read nor post.
    const stranger = await signUpAndVerify('Stranger', 'stranger@example.com');
    expect(
      (
        await stranger.send(
          (r) => handleListMessages(r, deps, conversationId),
          `/api/v1/conversations/${conversationId}/messages`,
        )
      ).status,
    ).toBe(404);

    // Block: the conversation and discovery disappear for both.
    const block = await nadia.send((r) => handleBlock(r, deps), '/api/v1/blocks', {
      body: { userId: imranUserId },
    });
    expect(block.status).toBe(204);
    expect(
      (
        await imran.send(
          (r) => handleListMessages(r, deps, conversationId),
          `/api/v1/conversations/${conversationId}/messages`,
        )
      ).status,
    ).toBe(404);
    const after = await nadia.send(
      (r) => handleDiscovery(r, deps),
      `/api/v1/discovery?journeyId=${nadiaTripId}`,
    );
    expect(after.body).toMatchObject({ travellers: [], connections: [] });
  });
});
