import { DomainError } from '../accounts/errors';
import type { Clock } from '../ports/clock';
import type { FlightDataProvider, FlightKey } from '../ports/flight-data-provider';
import type { AirportRef, FlightInstance, FlightRepository } from '../ports/flight-repository';
import type { Logger } from '../ports/logger';
import { parseFlightDesignator } from './flight-designator';
import { addDays, localDateIn, zonedTimeToUtc } from './time-zones';

export interface FlightDeps {
  flights: FlightRepository;
  flightData: FlightDataProvider;
  clock: Clock;
  logger: Logger;
}

/** PRD 10.3: flights must depart within the next 330 days and not in the past. */
export const MAX_DAYS_AHEAD = 330;
/** A lookup that found nothing is retried after this long, in case schedules were published. */
export const MISS_RETRY_MS = 6 * 60 * 60 * 1000;

/**
 * The earliest local departure date still allowed. Uses the latest time zone on Earth (UTC-12)
 * so a flight that has not yet left its origin today is never refused.
 */
function earliestDate(clock: Clock): string {
  return localDateIn('Etc/GMT+12', clock.now());
}

export function assertBookableDate(clock: Clock, date: string): void {
  if (date < earliestDate(clock)) {
    throw new DomainError('RULE_VIOLATION', 'That date is in the past.');
  }
  if (date > addDays(clock.today(), MAX_DAYS_AHEAD)) {
    throw new DomainError(
      'RULE_VIOLATION',
      `Flights can be added up to ${String(MAX_DAYS_AHEAD)} days ahead.`,
    );
  }
}

export interface FlightLookupOutcome {
  flights: FlightInstance[];
  /** True when the provider could not be asked; the user can add the flight by hand. */
  providerUnavailable: boolean;
}

/**
 * PRD 9.3, 12.2. Looks up a flight by number and local departure date. A (number, date) pair
 * reaches the provider once: found flights are stored and shared by every user, and misses are
 * remembered for a few hours.
 */
export async function lookupFlight(
  deps: FlightDeps,
  input: { flightNumber: string; date: string },
): Promise<FlightLookupOutcome> {
  const designator = parseFlightDesignator(input.flightNumber);
  if (!designator) {
    throw new DomainError('RULE_VIOLATION', 'Enter a flight number like QR 639.');
  }
  assertBookableDate(deps.clock, input.date);
  const key: FlightKey = { ...designator, departureLocalDate: input.date };

  const stored = await deps.flights.findByNumberAndDate(key);
  const lookup = await deps.flights.getLookup(key);
  const now = deps.clock.now();
  const missIsFresh =
    lookup !== null && !lookup.found && now.getTime() - lookup.fetchedAt.getTime() < MISS_RETRY_MS;
  if (lookup?.found || missIsFresh) {
    return { flights: stored, providerUnavailable: false };
  }

  const result = await deps.flightData.lookup(key);
  switch (result.status) {
    case 'unavailable':
      deps.logger.warn('flight_lookup.provider_unavailable', { provider: deps.flightData.name });
      return { flights: stored, providerUnavailable: true };
    case 'not_found':
      await deps.flights.recordMiss(key, deps.flightData.name, now);
      return { flights: stored, providerUnavailable: false };
    case 'found': {
      const saved = await deps.flights.saveProviderLegs(
        key,
        deps.flightData.name,
        result.legs,
        now,
      );
      return { flights: saved, providerUnavailable: false };
    }
  }
}

export interface ManualFlightInput {
  flightNumber: string;
  originIata: string;
  destinationIata: string;
  /** Local date and time at the origin. */
  departureLocalDate: string;
  departureLocalTime: string;
  /** Optional local arrival date and time at the destination. */
  arrivalLocalDate?: string | undefined;
  arrivalLocalTime?: string | undefined;
}

async function requireAirport(flights: FlightRepository, iata: string): Promise<AirportRef> {
  const airport = await flights.getAirport(iata.toUpperCase());
  if (!airport) throw new DomainError('RULE_VIOLATION', `We don't know the airport ${iata}.`);
  return airport;
}

/**
 * PRD 9.3, 12.5. Manual entry when the provider has no data. Stored as `user_reported` under the
 * same identity key, so two travellers who type the same flight meet, and a later provider
 * lookup takes the instance over.
 */
export async function addManualFlight(
  deps: Pick<FlightDeps, 'flights' | 'clock'>,
  userId: string,
  input: ManualFlightInput,
): Promise<FlightInstance> {
  const designator = parseFlightDesignator(input.flightNumber);
  if (!designator) {
    throw new DomainError('RULE_VIOLATION', 'Enter a flight number like QR 639.');
  }
  assertBookableDate(deps.clock, input.departureLocalDate);
  const origin = await requireAirport(deps.flights, input.originIata);
  const destination = await requireAirport(deps.flights, input.destinationIata);
  if (origin.iata === destination.iata) {
    throw new DomainError('RULE_VIOLATION', 'Origin and destination must be different.');
  }

  const departure = zonedTimeToUtc(input.departureLocalDate, input.departureLocalTime, origin.tz);
  let arrival: Date | null = null;
  if (input.arrivalLocalDate && input.arrivalLocalTime) {
    arrival = zonedTimeToUtc(input.arrivalLocalDate, input.arrivalLocalTime, destination.tz);
    const hours = (arrival.getTime() - departure.getTime()) / 3_600_000;
    if (hours <= 0 || hours > 20) {
      throw new DomainError('RULE_VIOLATION', 'Arrival must be after departure, within 20 hours.');
    }
  }

  return deps.flights.createUserReported({
    operatingCarrierIata: designator.carrierIata,
    flightNumber: designator.flightNumber,
    originIata: origin.iata,
    destinationIata: destination.iata,
    departureLocalDate: input.departureLocalDate,
    scheduledDepartureUtc: departure,
    scheduledArrivalUtc: arrival,
    createdBy: userId,
  });
}

export async function searchAirports(
  deps: Pick<FlightDeps, 'flights'>,
  query: string,
): Promise<AirportRef[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  return deps.flights.searchAirports(q, 10);
}
