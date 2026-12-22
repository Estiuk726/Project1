import { DomainError } from '../accounts/errors';
import type { Analytics } from '../ports/analytics';
import type { Clock } from '../ports/clock';
import type { FlightInstance, FlightRepository } from '../ports/flight-repository';
import type { JourneyRepository, JourneyView, TravelPurpose } from '../ports/journey-repository';
import { flightLabel } from './flight-designator';
import { assertBookableDate } from './flights';

export interface JourneyDeps {
  journeys: JourneyRepository;
  flights: FlightRepository;
  clock: Clock;
  analytics: Analytics;
}

/** PRD 9.4 */
export const MAX_SEGMENTS = 6;
/** PRD 9.4: minimum connection time between segments. */
export const MIN_CONNECTION_MINUTES = 30;
/** PRD 10.3 */
export const MAX_FUTURE_FLIGHTS = 8;
/** PRD 8.4: participation leaves discovery 48 hours after scheduled arrival. */
export const DISCOVERABLE_AFTER_ARRIVAL_MS = 48 * 60 * 60 * 1000;
/** Used when a manual flight has no arrival time: assume it lands within a day. */
const ASSUMED_FLIGHT_MS = 24 * 60 * 60 * 1000;

export function discoverableUntil(
  flight: Pick<FlightInstance, 'scheduledDepartureUtc' | 'scheduledArrivalUtc'>,
): Date {
  const arrival =
    flight.scheduledArrivalUtc ??
    new Date(flight.scheduledDepartureUtc.getTime() + ASSUMED_FLIGHT_MS);
  return new Date(arrival.getTime() + DISCOVERABLE_AFTER_ARRIVAL_MS);
}

export interface CreateTripInput {
  flightInstanceIds: string[];
  purpose: TravelPurpose;
  visible: boolean;
}

/**
 * Checks segment order (PRD 9.4). Returns warnings for short connections that involve a manual
 * flight; throws for provider flights, whose times are known to be right.
 */
export function checkSegmentOrder(flights: FlightInstance[]): string[] {
  const warnings: string[] = [];
  for (let i = 1; i < flights.length; i++) {
    const previous = flights[i - 1];
    const next = flights[i];
    if (!previous || !next) continue;
    const previousEnd = previous.scheduledArrivalUtc ?? previous.scheduledDepartureUtc;
    const gapMinutes = (next.scheduledDepartureUtc.getTime() - previousEnd.getTime()) / 60000;
    if (gapMinutes >= MIN_CONNECTION_MINUTES) continue;
    const manual = previous.source === 'user_reported' || next.source === 'user_reported';
    const message =
      `${flightLabel(next)} leaves less than ${String(MIN_CONNECTION_MINUTES)} minutes after ` +
      `${flightLabel(previous)} arrives.`;
    if (!manual || gapMinutes < 0) throw new DomainError('RULE_VIOLATION', message);
    warnings.push(message);
  }
  return warnings;
}

/**
 * PRD 7.1 screen 3, 9.4, 8.4. Creates a trip from 1 to 6 flights in travel order. The trip, its
 * segments and the traveller's participation on each flight are written in one transaction.
 */
export async function createTrip(
  deps: JourneyDeps,
  userId: string,
  input: CreateTripInput,
): Promise<{ journey: JourneyView; warnings: string[] }> {
  const ids = input.flightInstanceIds;
  if (ids.length < 1 || ids.length > MAX_SEGMENTS) {
    throw new DomainError('RULE_VIOLATION', `A trip has 1 to ${String(MAX_SEGMENTS)} flights.`);
  }
  if (new Set(ids).size !== ids.length) {
    throw new DomainError('RULE_VIOLATION', 'The same flight is in the trip twice.');
  }

  const flights: FlightInstance[] = [];
  for (const id of ids) {
    const flight = await deps.flights.getById(id);
    if (!flight) throw new DomainError('NOT_FOUND', 'That flight was not found.');
    assertBookableDate(deps.clock, flight.departureLocalDate);
    flights.push(flight);
  }
  const warnings = checkSegmentOrder(flights);

  const now = deps.clock.now();
  const future = await deps.journeys.countFutureFlights(userId, now);
  if (future + flights.length > MAX_FUTURE_FLIGHTS) {
    throw new DomainError(
      'LIMIT_REACHED',
      `You can have up to ${String(MAX_FUTURE_FLIGHTS)} upcoming flights.`,
    );
  }

  const last = flights[flights.length - 1];
  if (!last) throw new DomainError('RULE_VIOLATION', 'A trip needs at least one flight.');
  const result = await deps.journeys.create({
    userId,
    purpose: input.purpose,
    // PRD 9.4 and Q3: the city of the last segment's destination airport.
    finalDestinationCity: last.destination.city,
    visible: input.visible,
    segments: flights.map((flight, index) => ({
      position: index + 1,
      flightInstanceId: flight.id,
      discoverableUntil: discoverableUntil(flight),
    })),
  });
  if (result.status === 'already_on_flight') {
    const flight = flights.find((f) => f.id === result.flightInstanceId);
    throw new DomainError(
      'CONFLICT',
      `${flight ? flightLabel(flight) : 'That flight'} is already in one of your trips.`,
    );
  }

  const journey = await deps.journeys.getForUser(userId, result.journeyId);
  if (!journey) throw new Error('Created journey not found');
  await deps.analytics.track({
    name: 'trip_added',
    userId,
    journeyId: journey.id,
    segments: flights.length,
  });
  return { journey, warnings };
}

export function listTrips(deps: Pick<JourneyDeps, 'journeys'>, userId: string) {
  return deps.journeys.listForUser(userId);
}

/** Only the owner can see a trip; anyone else gets NOT_FOUND. */
export async function getTrip(
  deps: Pick<JourneyDeps, 'journeys'>,
  userId: string,
  journeyId: string,
): Promise<JourneyView> {
  const journey = await deps.journeys.getForUser(userId, journeyId);
  if (!journey) throw new DomainError('NOT_FOUND', 'Trip not found.');
  return journey;
}

/** PRD 8.4: "Show me to other travellers". */
export async function setTripVisibility(
  deps: Pick<JourneyDeps, 'journeys'>,
  userId: string,
  journeyId: string,
  visible: boolean,
): Promise<JourneyView> {
  if (!(await deps.journeys.setVisibility(userId, journeyId, visible))) {
    throw new DomainError('NOT_FOUND', 'Trip not found.');
  }
  return getTrip(deps, userId, journeyId);
}

export async function deleteTrip(
  deps: Pick<JourneyDeps, 'journeys'>,
  userId: string,
  journeyId: string,
): Promise<void> {
  if (!(await deps.journeys.delete(userId, journeyId))) {
    throw new DomainError('NOT_FOUND', 'Trip not found.');
  }
}
