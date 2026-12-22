import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  date,
  doublePrecision,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// PRD Section 15. Every public table gets RLS enabled in a migration (ADR 0002).

export const userStatus = pgEnum('user_status', ['active', 'restricted', 'suspended', 'banned']);

export const userRole = pgEnum('user_role', ['user', 'admin']);

export const requestPolicy = pgEnum('request_policy', ['everyone', 'verified_only', 'nobody']);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  // Kept current by the set_updated_at trigger.
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    authProviderId: text('auth_provider_id').notNull(),
    email: text('email').notNull(),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    // PRD 9.1: private. The 18+ rule is enforced in the domain at signup.
    dateOfBirth: date('date_of_birth').notNull(),
    status: userStatus('status').notNull().default('active'),
    role: userRole('role').notNull().default('user'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    // Serves: resolving the signed-in user from the auth provider's session.
    uniqueIndex('users_auth_provider_id_key').on(t.authProviderId),
    // Serves: duplicate-signup check. Case-insensitive so A@x.com and a@x.com collide.
    uniqueIndex('users_email_lower_key').on(sql`lower(${t.email})`),
  ],
);

export const userProfiles = pgTable(
  'user_profiles',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    displayName: text('display_name').notNull(),
    photoKey: text('photo_key'),
    // ISO 3166-1 alpha-2. Null until onboarding step 2.
    homeCountry: char('home_country', { length: 2 }).references(() => countries.iso2, {
      onDelete: 'restrict',
    }),
    bio: text('bio'),
    // ISO 639-1 codes, e.g. 'bn', 'en'.
    languages: text('languages')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    interests: text('interests')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    showAge: boolean('show_age').notNull().default(false),
    showUniversity: boolean('show_university').notNull().default(false),
    requestPolicy: requestPolicy('request_policy').notNull().default('everyone'),
    ...timestamps,
  },
  (t) => [
    check('user_profiles_display_name_length', sql`char_length(${t.displayName}) between 1 and 50`),
    check('user_profiles_home_country_format', sql`${t.homeCountry} ~ '^[A-Z]{2}$'`),
    check('user_profiles_bio_length', sql`char_length(${t.bio}) <= 300`),
    check('user_profiles_interests_max', sql`cardinality(${t.interests}) <= 5`),
  ],
);

// ---------------------------------------------------------------------------------------------
// S-01: reference data (PRD 5.1, 8.1, 15). Natural keys (ISO and IATA codes) because these rows
// are identified by their codes everywhere, including provider responses.

export const countryRegion = pgEnum('country_region', [
  'south_asia',
  'europe',
  'middle_east',
  'other',
]);

export const marketRole = pgEnum('market_role', ['origin', 'destination']);

export const countries = pgTable(
  'countries',
  {
    iso2: char('iso2', { length: 2 }).primaryKey(),
    name: text('name').notNull(),
    region: countryRegion('region').notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [check('countries_iso2_format', sql`${t.iso2} ~ '^[A-Z]{2}$'`)],
);

/** PRD 5.1: the launch market is configuration, not code. */
export const launchMarkets = pgTable('launch_markets', {
  countryIso2: char('country_iso2', { length: 2 })
    .primaryKey()
    .references(() => countries.iso2, { onDelete: 'cascade' }),
  role: marketRole('role').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  ...timestamps,
});

export const airports = pgTable(
  'airports',
  {
    iata: char('iata', { length: 3 }).primaryKey(),
    icao: char('icao', { length: 4 }),
    name: text('name').notNull(),
    city: text('city').notNull(),
    countryIso2: char('country_iso2', { length: 2 })
      .notNull()
      .references(() => countries.iso2, { onDelete: 'restrict' }),
    // IANA time zone, e.g. 'Asia/Dhaka'. Flight dates are local dates at the origin (PRD 12.3).
    tz: text('tz').notNull(),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    // Larger airports first in search results.
    rank: smallint('rank').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    check('airports_iata_format', sql`${t.iata} ~ '^[A-Z0-9]{3}$'`),
    // Serves: airport search by city on the manual flight entry screen.
    index('airports_city_lower_idx').on(sql`lower(${t.city})`),
  ],
);

export const airlines = pgTable(
  'airlines',
  {
    iata: char('iata', { length: 2 }).primaryKey(),
    icao: char('icao', { length: 3 }),
    name: text('name').notNull(),
    ...timestamps,
  },
  (t) => [check('airlines_iata_format', sql`${t.iata} ~ '^[A-Z0-9]{2}$'`)],
);

// ---------------------------------------------------------------------------------------------
// S-02 / S-03: flight instances (PRD 8.5, 12).

export const flightStatus = pgEnum('flight_status', [
  'scheduled',
  'delayed',
  'departed',
  'landed',
  'cancelled',
  'diverted',
  'unknown',
]);

export const flightSource = pgEnum('flight_source', ['provider', 'user_reported']);

export const flightInstances = pgTable(
  'flight_instances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    operatingCarrierIata: char('operating_carrier_iata', { length: 2 }).notNull(),
    // Digits with an optional letter suffix, no carrier prefix and no leading zeros: '639'.
    flightNumber: text('flight_number').notNull(),
    originIata: char('origin_iata', { length: 3 })
      .notNull()
      .references(() => airports.iata, { onDelete: 'restrict' }),
    destinationIata: char('destination_iata', { length: 3 })
      .notNull()
      .references(() => airports.iata, { onDelete: 'restrict' }),
    departureLocalDate: date('departure_local_date').notNull(),
    scheduledDepartureUtc: timestamp('scheduled_departure_utc', { withTimezone: true }).notNull(),
    scheduledArrivalUtc: timestamp('scheduled_arrival_utc', { withTimezone: true }),
    status: flightStatus('status').notNull().default('scheduled'),
    source: flightSource('source').notNull(),
    provider: text('provider'),
    providerRef: text('provider_ref'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    // Set on a user_reported instance once a provider instance with the same key replaces it.
    mergedIntoId: uuid('merged_into_id').references((): AnyPgColumn => flightInstances.id, {
      onDelete: 'set null',
    }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    // PRD 12.3 identity key. Serves: lookup by flight number and date.
    uniqueIndex('flight_instances_identity_key').on(
      t.operatingCarrierIata,
      t.flightNumber,
      t.originIata,
      t.departureLocalDate,
    ),
    check('flight_instances_carrier_format', sql`${t.operatingCarrierIata} ~ '^[A-Z0-9]{2}$'`),
    check('flight_instances_number_format', sql`${t.flightNumber} ~ '^[1-9][0-9]{0,3}[A-Z]?$'`),
    check('flight_instances_route', sql`${t.originIata} <> ${t.destinationIata}`),
  ],
);

/**
 * PRD 12.2: one provider call per (flight number, date). Remembers lookups that found nothing
 * too, so repeated misses do not spend the provider quota.
 */
export const flightLookups = pgTable(
  'flight_lookups',
  {
    carrierIata: char('carrier_iata', { length: 2 }).notNull(),
    flightNumber: text('flight_number').notNull(),
    departureLocalDate: date('departure_local_date').notNull(),
    provider: text('provider').notNull(),
    found: boolean('found').notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.carrierIata, t.flightNumber, t.departureLocalDate] })],
);

// ---------------------------------------------------------------------------------------------
// S-05: journeys (trips) and participation (PRD 8.4, 9.4).

export const travelPurpose = pgEnum('travel_purpose', [
  'study',
  'work',
  'holiday',
  'visiting_family',
  'returning_home',
  'other',
]);

export const participantVisibility = pgEnum('participant_visibility', ['visible', 'hidden']);

export const journeys = pgTable(
  'journeys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: travelPurpose('purpose').notNull(),
    finalDestinationCity: text('final_destination_city').notNull(),
    visible: boolean('visible').notNull().default(true),
    ...timestamps,
  },
  // Serves: the Trips tab (a user's own journeys).
  (t) => [index('journeys_user_id_idx').on(t.userId)],
);

export const journeySegments = pgTable(
  'journey_segments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    journeyId: uuid('journey_id')
      .notNull()
      .references(() => journeys.id, { onDelete: 'cascade' }),
    position: smallint('position').notNull(),
    flightInstanceId: uuid('flight_instance_id')
      .notNull()
      .references(() => flightInstances.id, { onDelete: 'restrict' }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    uniqueIndex('journey_segments_journey_position_key').on(t.journeyId, t.position),
    check('journey_segments_position_range', sql`${t.position} between 1 and 6`),
  ],
);

export const flightParticipants = pgTable(
  'flight_participants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    flightInstanceId: uuid('flight_instance_id')
      .notNull()
      .references(() => flightInstances.id, { onDelete: 'restrict' }),
    journeySegmentId: uuid('journey_segment_id')
      .notNull()
      .references(() => journeySegments.id, { onDelete: 'cascade' }),
    visibility: participantVisibility('visibility').notNull().default('visible'),
    // PRD 8.4: 48 hours after scheduled arrival.
    discoverableUntil: timestamp('discoverable_until', { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [
    // PRD 15: a user is on a flight once.
    uniqueIndex('flight_participants_user_flight_key').on(t.userId, t.flightInstanceId),
    // Serves: discovery section 1 (who else is on this flight instance).
    index('flight_participants_flight_idx').on(t.flightInstanceId, t.visibility),
  ],
);

// ---------------------------------------------------------------------------------------------
// S-07 to S-09: requests, connections, conversations, messages, blocks (PRD 8.2, 8.3, 9.6, 9.7).

export const connectionRequestStatus = pgEnum('connection_request_status', [
  'pending',
  'accepted',
  'declined',
  'withdrawn',
  'expired',
  'cancelled',
]);

export const connectionStatus = pgEnum('connection_status', ['active', 'removed', 'blocked']);

export const connectionRequests = pgTable(
  'connection_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fromUserId: uuid('from_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toUserId: uuid('to_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contextFlightInstanceId: uuid('context_flight_instance_id').references(
      () => flightInstances.id,
      { onDelete: 'set null' },
    ),
    note: text('note'),
    status: connectionRequestStatus('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    // PRD 8.2: only one pending request per ordered pair.
    uniqueIndex('connection_requests_one_pending_key')
      .on(t.fromUserId, t.toUserId)
      .where(sql`status = 'pending'`),
    // Serves: the incoming requests list on the Chats tab.
    index('connection_requests_to_status_idx').on(t.toUserId, t.status),
    check('connection_requests_not_self', sql`${t.fromUserId} <> ${t.toUserId}`),
    check('connection_requests_note_length', sql`char_length(${t.note}) <= 150`),
  ],
);

export const connections = pgTable(
  'connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // The pair is stored in a fixed order so (a, b) and (b, a) are the same row.
    userLowId: uuid('user_low_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userHighId: uuid('user_high_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: connectionStatus('status').notNull().default('active'),
    removedBy: uuid('removed_by').references(() => users.id, { onDelete: 'set null' }),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('connections_pair_key').on(t.userLowId, t.userHighId),
    // Serves: listing a user's connections and conversations from the high side.
    index('connections_user_high_idx').on(t.userHighId),
    check('connections_pair_order', sql`${t.userLowId} < ${t.userHighId}`),
  ],
);

export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connections.id, { onDelete: 'cascade' }),
    // The flight the two met on, shown as the conversation's label.
    contextFlightInstanceId: uuid('context_flight_instance_id').references(
      () => flightInstances.id,
      { onDelete: 'set null' },
    ),
    createdAt: timestamps.createdAt,
  },
  (t) => [uniqueIndex('conversations_connection_key').on(t.connectionId)],
);

export const conversationMembers = pgTable(
  'conversation_members',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.userId] }),
    // Serves: the Chats tab (a user's conversations).
    index('conversation_members_user_idx').on(t.userId),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientMessageId: uuid('client_message_id').notNull(),
    body: text('body').notNull(),
    createdAt: timestamps.createdAt,
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    // PRD 16: a retried send does not create a second message.
    uniqueIndex('messages_sender_client_id_key').on(t.senderId, t.clientMessageId),
    // Serves: paginated history, newest first.
    index('messages_conversation_created_idx').on(t.conversationId, t.createdAt, t.id),
    check('messages_body_length', sql`char_length(${t.body}) between 1 and 2000`),
  ],
);

export const blocks = pgTable(
  'blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    // Serves: the reverse direction of the two-way block check.
    index('blocks_blocked_idx').on(t.blockedId),
    check('blocks_not_self', sql`${t.blockerId} <> ${t.blockedId}`),
  ],
);
