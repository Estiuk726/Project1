// Integration tests for the Phase 2 slice (S-01 to S-09): domain services against real Postgres.
import {
  addManualFlight,
  blockUser,
  createTrip,
  DomainError,
  findSameFlightTravellers,
  getMessages,
  getTrip,
  listConnectionRequests,
  listConversations,
  lookupFlight,
  respondToConnectionRequest,
  sendConnectionRequest,
  sendMessage,
  setTripVisibility,
  unblockUser,
  updateProfile,
  type AccountView,
  type ProviderFlightLeg,
} from '@flightmates/domain';
import {
  FakeFlightDataProvider,
  MutableClock,
  RecordingAnalytics,
  RecordingLogger,
} from '@flightmates/domain/testing';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createConnectionRepository } from '../repositories/connection-repository';
import { createConversationRepository } from '../repositories/conversation-repository';
import { createDiscoveryRepository } from '../repositories/discovery-repository';
import { createFlightRepository } from '../repositories/flight-repository';
import { createJourneyRepository } from '../repositories/journey-repository';
import { createProfileRepository } from '../repositories/profile-repository';
import { createUserRepository } from '../repositories/user-repository';
import { flightParticipants, users } from '../schema';
import { seedReferenceData } from '../seed/reference-data';
import { createTestDatabase, testDatabaseUrl } from '../testing/test-database';

const serverUrl = testDatabaseUrl();

const airport = (iata: string, city: string, countryIso2: string, tz: string) => ({
  iata,
  icao: null,
  name: `${city} Airport`,
  city,
  countryIso2,
  tz,
});

/** QR 79 DOH → BER leaves at 01:25 Doha time: the local date is a day after the UTC date. */
const QR79: ProviderFlightLeg = {
  operatingCarrierIata: 'QR',
  flightNumber: '79',
  airlineName: 'Qatar Airways',
  origin: airport('DOH', 'Doha', 'QA', 'Asia/Qatar'),
  destination: airport('BER', 'Berlin', 'DE', 'Europe/Berlin'),
  departureLocalDate: '2026-10-14',
  scheduledDepartureUtc: new Date('2026-10-13T22:25:00Z'),
  scheduledArrivalUtc: new Date('2026-10-14T05:00:00Z'),
  status: 'scheduled',
  isCodeshare: false,
  providerRef: 'fake-qr79',
};

describe.skipIf(!serverUrl)('core slice (integration)', () => {
  let t: Awaited<ReturnType<typeof createTestDatabase>>;
  let clock: MutableClock;
  let provider: FakeFlightDataProvider;
  let analytics: RecordingAnalytics;
  let deps: ReturnType<typeof buildDeps>;

  function buildDeps() {
    return {
      users: createUserRepository(t.db),
      flights: createFlightRepository(t.db),
      journeys: createJourneyRepository(t.db),
      profiles: createProfileRepository(t.db),
      discovery: createDiscoveryRepository(t.db),
      connections: createConnectionRepository(t.db),
      conversations: createConversationRepository(t.db),
      flightData: provider,
      clock,
      analytics,
      logger: new RecordingLogger(),
    };
  }

  beforeAll(async () => {
    t = await createTestDatabase(serverUrl ?? '');
    await seedReferenceData(t.db);
  });

  afterAll(async () => {
    await t.drop();
  });

  beforeEach(() => {
    clock = new MutableClock('2026-10-01T09:00:00Z');
    provider = new FakeFlightDataProvider();
    provider.flights.set('QR 79 2026-10-14', { status: 'found', legs: [QR79] });
    analytics = new RecordingAnalytics();
    deps = buildDeps();
  });

  async function makeUser(
    name: string,
    options: { verified?: boolean; status?: 'active' | 'suspended' } = {},
  ): Promise<AccountView> {
    const authId = `auth-${randomUUID()}`;
    const created = await deps.users.createWithProfile({
      authProviderId: authId,
      email: `${authId}@example.com`,
      dateOfBirth: '2002-01-01',
      displayName: name,
    });
    if (created.status !== 'created') throw new Error('user not created');
    if (options.verified ?? true) await deps.users.markEmailVerified(authId, clock.now());
    if (options.status) {
      await t.db.update(users).set({ status: options.status }).where(eq(users.id, created.userId));
    }
    const account = await deps.users.getAccountView(authId);
    if (!account) throw new Error('account missing');
    return account;
  }

  async function qr79(): Promise<string> {
    const { flights } = await lookupFlight(deps, { flightNumber: 'QR 079', date: '2026-10-14' });
    const id = flights[0]?.id;
    if (!id) throw new Error('QR 79 not found');
    return id;
  }

  async function tripOn(account: AccountView, flightId: string, visible = true) {
    const { journey } = await createTrip(deps, account.id, {
      flightInstanceIds: [flightId],
      purpose: 'study',
      visible,
    });
    return journey;
  }

  const code = (promise: Promise<unknown>) =>
    promise.then(
      () => 'ok',
      (error: unknown) => (error instanceof DomainError ? error.code : String(error)),
    );

  describe('S-01 reference data', () => {
    it('seeds market airports with IANA time zones and the launch markets', async () => {
      const [row] = await t.sql<{ tz: string; country_iso2: string }[]>`
        select tz, country_iso2 from airports where iata = 'DAC'`;
      expect(row).toEqual({ tz: 'Asia/Dhaka', country_iso2: 'BD' });
      const markets = await t.sql<{ role: string; count: number }[]>`
        select role, count(*)::int as count from launch_markets group by role order by role`;
      expect(markets).toEqual([
        { role: 'origin', count: 5 },
        { role: 'destination', count: 32 },
      ]);
    });

    it('is idempotent', async () => {
      await expect(seedReferenceData(t.db)).resolves.toMatchObject({
        countries: 248,
        airlines: 65,
      });
    });
  });

  describe('S-02 flight lookup', () => {
    it('hits the provider once for the same flight and date', async () => {
      const first = await lookupFlight(deps, { flightNumber: 'qr79', date: '2026-10-14' });
      const second = await lookupFlight(deps, { flightNumber: 'QR 0079', date: '2026-10-14' });
      expect(provider.calls).toHaveLength(1);
      expect(second.flights.map((f) => f.id)).toEqual(first.flights.map((f) => f.id));
    });

    it('keeps the local departure date for an after-midnight departure', async () => {
      const id = await qr79();
      const flight = await deps.flights.getById(id);
      expect(flight).toMatchObject({
        departureLocalDate: '2026-10-14',
        origin: { iata: 'DOH', tz: 'Asia/Qatar' },
        destination: { city: 'Berlin' },
        source: 'provider',
      });
      expect(flight?.scheduledDepartureUtc.toISOString()).toBe('2026-10-13T22:25:00.000Z');
    });

    it('remembers a miss and reports an unavailable provider without failing', async () => {
      await lookupFlight(deps, { flightNumber: 'EK 9', date: '2026-10-20' });
      await lookupFlight(deps, { flightNumber: 'EK 9', date: '2026-10-20' });
      expect(provider.calls).toHaveLength(1);

      provider.down = true;
      const outcome = await lookupFlight(deps, { flightNumber: 'TK 711', date: '2026-10-20' });
      expect(outcome).toEqual({ flights: [], providerUnavailable: true });
    });

    it('refuses past dates and dates more than 330 days ahead', async () => {
      expect(await code(lookupFlight(deps, { flightNumber: 'QR79', date: '2026-09-29' }))).toBe(
        'RULE_VIOLATION',
      );
      expect(await code(lookupFlight(deps, { flightNumber: 'QR79', date: '2027-09-01' }))).toBe(
        'RULE_VIOLATION',
      );
    });
  });

  describe('S-03 manual flights', () => {
    it('stores a user_reported flight in the origin time zone and shares it by identity key', async () => {
      const a = await makeUser('Manual A');
      const b = await makeUser('Manual B');
      const input = {
        flightNumber: 'BG 25',
        originIata: 'dac',
        destinationIata: 'LHR',
        departureLocalDate: '2026-11-02',
        departureLocalTime: '00:40',
      };
      const first = await addManualFlight(deps, a.id, input);
      const second = await addManualFlight(deps, b.id, input);
      expect(second.id).toBe(first.id);
      expect(first.source).toBe('user_reported');
      // 00:40 in Dhaka (UTC+6) is 18:40 UTC the day before.
      expect(first.scheduledDepartureUtc.toISOString()).toBe('2026-11-01T18:40:00.000Z');
    });

    it('becomes the provider flight when the provider later knows it', async () => {
      const user = await makeUser('Merger');
      const manual = await addManualFlight(deps, user.id, {
        flightNumber: 'QR 81',
        originIata: 'DOH',
        destinationIata: 'MUC',
        departureLocalDate: '2026-10-20',
        departureLocalTime: '02:00',
      });
      await tripOn(user, manual.id);
      provider.flights.set('QR 81 2026-10-20', {
        status: 'found',
        legs: [
          {
            ...QR79,
            flightNumber: '81',
            destination: airport('MUC', 'Munich', 'DE', 'Europe/Berlin'),
            departureLocalDate: '2026-10-20',
            scheduledDepartureUtc: new Date('2026-10-19T23:05:00Z'),
            scheduledArrivalUtc: new Date('2026-10-20T05:30:00Z'),
          },
        ],
      });
      const { flights } = await lookupFlight(deps, { flightNumber: 'QR81', date: '2026-10-20' });
      expect(flights).toHaveLength(1);
      expect(flights[0]).toMatchObject({ id: manual.id, source: 'provider' });
      expect(flights[0]?.scheduledDepartureUtc.toISOString()).toBe('2026-10-19T23:05:00.000Z');
    });
  });

  describe('S-04 profile', () => {
    it('updates the minimum profile and emits profile_completed once', async () => {
      const user = await makeUser('Nadia');
      await updateProfile(deps, user, { homeCountry: 'BD', languages: ['bn', 'en'] });
      const after = await deps.users.getAccountView(
        (
          await t.sql<
            { a: string }[]
          >`select auth_provider_id as a from users where id = ${user.id}`
        )[0]?.a ?? '',
      );
      expect(after?.profile).toMatchObject({ homeCountry: 'BD', languages: ['bn', 'en'] });
      expect(analytics.events).toContainEqual({ name: 'profile_completed', userId: user.id });
      expect(await code(updateProfile(deps, user, { homeCountry: 'ZZ' }))).toBe('RULE_VIOLATION');
      expect(await code(updateProfile(deps, user, { languages: ['xx'] }))).toBe('RULE_VIOLATION');
    });
  });

  describe('S-05 trips', () => {
    it('creates the trip, segment and participation together', async () => {
      const user = await makeUser('Rafi');
      const journey = await tripOn(user, await qr79());
      expect(journey).toMatchObject({ finalDestinationCity: 'Berlin', visible: true });
      expect(journey.segments).toHaveLength(1);
      const [participation] = await t.db
        .select()
        .from(flightParticipants)
        .where(eq(flightParticipants.userId, user.id));
      // 48 hours after the scheduled arrival.
      expect(participation?.discoverableUntil.toISOString()).toBe('2026-10-16T05:00:00.000Z');
    });

    it('rolls back the whole trip when the user is already on one of its flights', async () => {
      const user = await makeUser('Twice');
      const flightId = await qr79();
      await tripOn(user, flightId);
      expect(await code(tripOn(user, flightId))).toBe('CONFLICT');
      const [row] = await t.sql<{ count: number }[]>`
        select count(*)::int as count from journeys where user_id = ${user.id}`;
      expect(row?.count).toBe(1);
    });

    it('never shows a trip to another user', async () => {
      const owner = await makeUser('Owner');
      const other = await makeUser('Other');
      const journey = await tripOn(owner, await qr79());
      expect(await code(getTrip(deps, other.id, journey.id))).toBe('NOT_FOUND');
      expect(await code(setTripVisibility(deps, other.id, journey.id, false))).toBe('NOT_FOUND');
    });
  });

  describe('S-06 to S-09 discovery, requests, messages and blocks', () => {
    it('applies every eligibility filter in discovery', async () => {
      const flightId = await qr79();
      const viewer = await makeUser('Viewer');
      const viewerTrip = await tripOn(viewer, flightId);
      const visible = await makeUser('Visible');
      await tripOn(visible, flightId);
      const hiddenTrip = await makeUser('HiddenTrip');
      await tripOn(hiddenTrip, flightId, false);
      const hiddenSegment = await makeUser('HiddenSegment');
      await tripOn(hiddenSegment, flightId);
      await t.db
        .update(flightParticipants)
        .set({ visibility: 'hidden' })
        .where(eq(flightParticipants.userId, hiddenSegment.id));
      const unverified = await makeUser('Unverified', { verified: false });
      await tripOn(unverified, flightId);
      const suspended = await makeUser('Suspended');
      await tripOn(suspended, flightId);
      await t.db.update(users).set({ status: 'suspended' }).where(eq(users.id, suspended.id));
      const blocker = await makeUser('Blocker');
      await tripOn(blocker, flightId);
      await blockUser(deps, blocker, viewer.id);
      const blocked = await makeUser('Blocked');
      await tripOn(blocked, flightId);
      await blockUser(deps, viewer, blocked.id);
      const deleted = await makeUser('Deleted');
      await tripOn(deleted, flightId);
      await t.db.update(users).set({ deletedAt: clock.now() }).where(eq(users.id, deleted.id));

      const result = await findSameFlightTravellers(deps, viewer, viewerTrip.id);
      const names = result.travellers.map((c) => c.displayName);
      expect(names).toContain('Visible');
      for (const excluded of [
        'Viewer',
        'HiddenTrip',
        'HiddenSegment',
        'Unverified',
        'Suspended',
        'Blocker',
        'Blocked',
        'Deleted',
      ]) {
        expect(names).not.toContain(excluded);
      }
      expect(result.rankingVersion).toBe('ranking_v1');
      // PRD 9.2: nothing private in a card.
      const card = result.travellers.find((c) => c.displayName === 'Visible');
      expect(Object.keys(card ?? {}).sort()).toEqual(
        [
          'bio',
          'canSayHi',
          'displayName',
          'finalDestinationCity',
          'hasPhoto',
          'homeCountry',
          'interests',
          'languages',
          'purpose',
          'reasons',
          'sharedFlightInstanceIds',
          'userId',
        ].sort(),
      );
    });

    it('drops travellers 48 hours after landing and refuses unverified viewers', async () => {
      const flightId = await qr79();
      const viewer = await makeUser('Late viewer');
      const trip = await tripOn(viewer, flightId);
      const other = await makeUser('Late other');
      await tripOn(other, flightId);
      clock.set('2026-10-16T05:00:01Z');
      const result = await findSameFlightTravellers(deps, viewer, trip.id);
      expect(result.travellers.map((c) => c.userId)).not.toContain(other.id);

      const unverified = await makeUser('No code', { verified: false });
      expect(await code(findSameFlightTravellers(deps, unverified, trip.id))).toBe(
        'EMAIL_NOT_VERIFIED',
      );
    });

    it('runs the request → accept → message loop, idempotently', async () => {
      const flightId = await qr79();
      const ayesha = await makeUser('Ayesha');
      await tripOn(ayesha, flightId);
      const bilal = await makeUser('Bilal');
      const bilalTrip = await tripOn(bilal, flightId);

      const request = await sendConnectionRequest(deps, ayesha, {
        toUserId: bilal.id,
        flightInstanceId: flightId,
        note: 'Hi! Also flying to Berlin for uni.',
      });
      expect(request.expiresAt.toISOString()).toBe('2026-10-15T09:00:00.000Z');
      expect(
        await code(
          sendConnectionRequest(deps, ayesha, { toUserId: bilal.id, flightInstanceId: flightId }),
        ),
      ).toBe('CONFLICT');

      const incoming = await listConnectionRequests(deps, bilal, 'incoming');
      expect(incoming.map((r) => r.id)).toEqual([request.id]);
      expect(incoming[0]?.other.displayName).toBe('Ayesha');
      expect(incoming[0]?.flightLabel).toBe('QR 79');

      // Only the recipient can accept; the sender gets NOT_FOUND, not a hint.
      expect(await code(respondToConnectionRequest(deps, ayesha, request.id, 'accept'))).toBe(
        'NOT_FOUND',
      );
      const stranger = await makeUser('Stranger');
      expect(await code(respondToConnectionRequest(deps, stranger, request.id, 'withdraw'))).toBe(
        'NOT_FOUND',
      );

      const accepted = await respondToConnectionRequest(deps, bilal, request.id, 'accept');
      if (accepted.status !== 'accepted') throw new Error('not accepted');
      expect(await code(respondToConnectionRequest(deps, bilal, request.id, 'decline'))).toBe(
        'CONFLICT',
      );

      // Connected travellers move to their own row.
      const discovery = await findSameFlightTravellers(deps, bilal, bilalTrip.id);
      expect(discovery.travellers.map((c) => c.userId)).not.toContain(ayesha.id);
      expect(discovery.connections.map((c) => c.userId)).toContain(ayesha.id);

      const clientMessageId = randomUUID();
      const sent = await sendMessage(deps, ayesha, accepted.conversationId, {
        clientMessageId,
        body: 'Salam! Which terminal?',
      });
      const retried = await sendMessage(deps, ayesha, accepted.conversationId, {
        clientMessageId,
        body: 'Salam! Which terminal?',
      });
      expect(retried).toEqual({ created: false, message: sent.message });
      await sendMessage(deps, bilal, accepted.conversationId, {
        clientMessageId: randomUUID(),
        body: 'Hamad, see you at the gate',
      });

      const history = await getMessages(deps, ayesha, accepted.conversationId, null);
      expect(history.messages.map((m) => m.body)).toEqual([
        'Hamad, see you at the gate',
        'Salam! Which terminal?',
      ]);
      const [summary] = await listConversations(deps, ayesha);
      expect(summary).toMatchObject({ open: true, flightLabel: 'QR 79' });

      // Not a member: indistinguishable from a missing conversation.
      expect(await code(getMessages(deps, stranger, accepted.conversationId, null))).toBe(
        'NOT_FOUND',
      );
      expect(
        await code(
          sendMessage(deps, stranger, accepted.conversationId, {
            clientMessageId: randomUUID(),
            body: 'hi',
          }),
        ),
      ).toBe('NOT_FOUND');
      expect(analytics.events.map((e) => e.name)).toEqual(
        expect.arrayContaining(['request_sent', 'request_accepted', 'message_sent']),
      );
    });

    it('pages message history with a cursor', async () => {
      const flightId = await qr79();
      const a = await makeUser('Pager A');
      await tripOn(a, flightId);
      const b = await makeUser('Pager B');
      await tripOn(b, flightId);
      const request = await sendConnectionRequest(deps, a, {
        toUserId: b.id,
        flightInstanceId: flightId,
      });
      const accepted = await respondToConnectionRequest(deps, b, request.id, 'accept');
      if (accepted.status !== 'accepted') throw new Error('not accepted');
      for (let i = 0; i < 35; i++) {
        await sendMessage(deps, a, accepted.conversationId, {
          clientMessageId: randomUUID(),
          body: `message ${String(i)}`,
        });
      }
      const page1 = await getMessages(deps, b, accepted.conversationId, null);
      expect(page1.messages).toHaveLength(30);
      const page2 = await getMessages(deps, b, accepted.conversationId, page1.nextCursor);
      expect(page2.messages).toHaveLength(5);
      expect(page2.nextCursor).toBeNull();
      expect(page2.messages.at(-1)?.body).toBe('message 0');
    });

    it('keeps declines silent and enforces the 30-day cooldown after expiry', async () => {
      const flightId = await qr79();
      const sender = await makeUser('Sender');
      await tripOn(sender, flightId);
      const receiver = await makeUser('Receiver');
      await tripOn(receiver, flightId);
      const request = await sendConnectionRequest(deps, sender, {
        toUserId: receiver.id,
        flightInstanceId: flightId,
      });
      await respondToConnectionRequest(deps, receiver, request.id, 'decline');
      const [seen] = await listConnectionRequests(deps, sender, 'outgoing');
      expect(seen).toMatchObject({ id: request.id, status: 'pending', respondedAt: null });

      clock.set('2026-10-15T09:00:01Z');
      const [expired] = await listConnectionRequests(deps, sender, 'outgoing');
      expect(expired?.status).toBe('expired');
      expect(
        await code(
          sendConnectionRequest(deps, sender, {
            toUserId: receiver.id,
            flightInstanceId: flightId,
          }),
        ),
      ).toBe('RULE_VIOLATION');
    });

    it('rejects notes with links and requests to travellers on other flights', async () => {
      const flightId = await qr79();
      const a = await makeUser('Linker');
      await tripOn(a, flightId);
      const b = await makeUser('Linked');
      await tripOn(b, flightId);
      expect(
        await code(
          sendConnectionRequest(deps, a, {
            toUserId: b.id,
            flightInstanceId: flightId,
            note: 'see www.example.com',
          }),
        ),
      ).toBe('RULE_VIOLATION');
      const elsewhere = await makeUser('Elsewhere');
      expect(
        await code(
          sendConnectionRequest(deps, a, { toUserId: elsewhere.id, flightInstanceId: flightId }),
        ),
      ).toBe('NOT_FOUND');
    });

    it('expires pending requests when they time out', async () => {
      const flightId = await qr79();
      const a = await makeUser('Timeout A');
      await tripOn(a, flightId);
      const b = await makeUser('Timeout B');
      await tripOn(b, flightId);
      const request = await sendConnectionRequest(deps, a, {
        toUserId: b.id,
        flightInstanceId: flightId,
      });
      clock.set('2026-10-15T09:00:01Z');
      expect(await listConnectionRequests(deps, b, 'incoming')).toEqual([]);
      expect(await code(respondToConnectionRequest(deps, b, request.id, 'accept'))).toBe(
        'CONFLICT',
      );
    });

    it('a block cancels requests, closes the conversation and hides both ways', async () => {
      const flightId = await qr79();
      const a = await makeUser('Block A');
      const aTrip = await tripOn(a, flightId);
      const b = await makeUser('Block B');
      const bTrip = await tripOn(b, flightId);
      const first = await sendConnectionRequest(deps, a, {
        toUserId: b.id,
        flightInstanceId: flightId,
      });
      const accepted = await respondToConnectionRequest(deps, b, first.id, 'accept');
      if (accepted.status !== 'accepted') throw new Error('not accepted');
      const c = await makeUser('Block C');
      await tripOn(c, flightId);
      const pending = await sendConnectionRequest(deps, c, {
        toUserId: b.id,
        flightInstanceId: flightId,
      });

      await blockUser(deps, b, c.id);
      expect((await deps.connections.getRequest(pending.id))?.status).toBe('cancelled');

      await blockUser(deps, a, b.id);
      for (const [viewer, trip, other] of [
        [a, aTrip, b],
        [b, bTrip, a],
      ] as const) {
        const result = await findSameFlightTravellers(deps, viewer, trip.id);
        expect([...result.travellers, ...result.connections].map((x) => x.userId)).not.toContain(
          other.id,
        );
        expect(await listConversations(deps, viewer)).toEqual([]);
        expect(await code(getMessages(deps, viewer, accepted.conversationId, null))).toBe(
          'NOT_FOUND',
        );
        expect(
          await code(
            sendMessage(deps, viewer, accepted.conversationId, {
              clientMessageId: randomUUID(),
              body: 'hello?',
            }),
          ),
        ).toBe('NOT_FOUND');
        expect(
          await code(
            sendConnectionRequest(deps, viewer, { toUserId: other.id, flightInstanceId: flightId }),
          ),
        ).toBe('NOT_FOUND');
      }

      // After unblocking, the old conversation stays closed until they connect again.
      await unblockUser(deps, a, b.id);
      const history = await getMessages(deps, a, accepted.conversationId, null);
      expect(history.open).toBe(false);
      const [{ count } = { count: -1 }] = await t.db.execute<{ count: number }>(
        sql`select count(*)::int as count from blocks`,
      );
      expect(count).toBeGreaterThanOrEqual(1);
    });
  });
});
