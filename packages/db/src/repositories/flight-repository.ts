import type {
  AirportRef,
  FlightInstance,
  FlightKey,
  FlightRepository,
  ProviderAirport,
} from '@flightmates/domain';
import { isValidTimeZone } from '@flightmates/domain';
import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../client';
import { airlines, airports, flightInstances, flightLookups } from '../schema';

type Executor = Pick<Database, 'select' | 'insert' | 'update'>;

const origin = alias(airports, 'origin');
const destination = alias(airports, 'destination');

const airportColumnsOf = (a: typeof airports | typeof origin | typeof destination) => ({
  iata: a.iata,
  name: a.name,
  city: a.city,
  countryIso2: a.countryIso2,
  tz: a.tz,
});
const airportColumns = airportColumnsOf(airports);

/** Columns for a full FlightInstance; join with `withAirports`. */
export const flightInstanceColumns = {
  id: flightInstances.id,
  operatingCarrierIata: flightInstances.operatingCarrierIata,
  flightNumber: flightInstances.flightNumber,
  airlineName: airlines.name,
  origin: airportColumnsOf(origin),
  destination: airportColumnsOf(destination),
  departureLocalDate: flightInstances.departureLocalDate,
  scheduledDepartureUtc: flightInstances.scheduledDepartureUtc,
  scheduledArrivalUtc: flightInstances.scheduledArrivalUtc,
  status: flightInstances.status,
  source: flightInstances.source,
};

/** Base query for flight instances with their airports and airline name. */
export function selectFlights(db: Executor) {
  return db
    .select(flightInstanceColumns)
    .from(flightInstances)
    .innerJoin(origin, eq(origin.iata, flightInstances.originIata))
    .innerJoin(destination, eq(destination.iata, flightInstances.destinationIata))
    .leftJoin(airlines, eq(airlines.iata, flightInstances.operatingCarrierIata));
}

/** The same joins for a query that selects extra columns next to `flightInstanceColumns`. */
export const flightJoins = { origin, destination };

function keyMatches(key: FlightKey) {
  return and(
    eq(flightInstances.operatingCarrierIata, key.carrierIata),
    eq(flightInstances.flightNumber, key.flightNumber),
    eq(flightInstances.departureLocalDate, key.departureLocalDate),
    isNull(flightInstances.mergedIntoId),
  );
}

/** Adds an airport the provider knows but the seed did not have. False if it cannot be placed. */
async function ensureAirport(tx: Executor, airport: ProviderAirport): Promise<boolean> {
  const [existing] = await tx
    .select({ iata: airports.iata })
    .from(airports)
    .where(eq(airports.iata, airport.iata));
  if (existing) return true;
  if (!airport.tz || !isValidTimeZone(airport.tz) || !airport.countryIso2) return false;
  await tx
    .insert(airports)
    .values({
      iata: airport.iata,
      icao: airport.icao,
      name: airport.name,
      city: airport.city || airport.name,
      countryIso2: airport.countryIso2,
      tz: airport.tz,
    })
    .onConflictDoNothing();
  return true;
}

export function createFlightRepository(db: Database): FlightRepository {
  const byIds = async (ids: string[]): Promise<FlightInstance[]> => {
    if (ids.length === 0) return [];
    return selectFlights(db)
      .where(or(...ids.map((id) => eq(flightInstances.id, id))))
      .orderBy(asc(flightInstances.scheduledDepartureUtc));
  };

  return {
    findByNumberAndDate(key) {
      return selectFlights(db)
        .where(keyMatches(key))
        .orderBy(asc(flightInstances.scheduledDepartureUtc));
    },

    async getById(id) {
      const [row] = await selectFlights(db).where(eq(flightInstances.id, id));
      return row ?? null;
    },

    async getLookup(key) {
      const [row] = await db
        .select({ found: flightLookups.found, fetchedAt: flightLookups.fetchedAt })
        .from(flightLookups)
        .where(
          and(
            eq(flightLookups.carrierIata, key.carrierIata),
            eq(flightLookups.flightNumber, key.flightNumber),
            eq(flightLookups.departureLocalDate, key.departureLocalDate),
          ),
        );
      return row ?? null;
    },

    async saveProviderLegs(key, provider, legs, at) {
      const ids = await db.transaction(async (tx) => {
        const saved: string[] = [];
        for (const leg of legs) {
          if (!(await ensureAirport(tx, leg.origin))) continue;
          if (!(await ensureAirport(tx, leg.destination))) continue;
          if (leg.airlineName) {
            await tx
              .insert(airlines)
              .values({ iata: leg.operatingCarrierIata, name: leg.airlineName })
              .onConflictDoNothing();
          }
          const values = {
            operatingCarrierIata: leg.operatingCarrierIata,
            flightNumber: leg.flightNumber,
            originIata: leg.origin.iata,
            destinationIata: leg.destination.iata,
            departureLocalDate: leg.departureLocalDate,
            scheduledDepartureUtc: leg.scheduledDepartureUtc,
            scheduledArrivalUtc: leg.scheduledArrivalUtc,
            status: leg.status,
            source: 'provider' as const,
            provider,
            providerRef: leg.providerRef,
            lastSyncedAt: at,
          };
          // PRD 12.5: a user_reported instance with the same identity key becomes this one,
          // so everyone already on it stays matched.
          const [row] = await tx
            .insert(flightInstances)
            .values(values)
            .onConflictDoUpdate({
              target: [
                flightInstances.operatingCarrierIata,
                flightInstances.flightNumber,
                flightInstances.originIata,
                flightInstances.departureLocalDate,
              ],
              set: {
                destinationIata: values.destinationIata,
                scheduledDepartureUtc: values.scheduledDepartureUtc,
                scheduledArrivalUtc: values.scheduledArrivalUtc,
                status: values.status,
                source: values.source,
                provider: values.provider,
                providerRef: values.providerRef,
                lastSyncedAt: values.lastSyncedAt,
              },
            })
            .returning({ id: flightInstances.id });
          if (row) saved.push(row.id);
        }
        await tx
          .insert(flightLookups)
          .values({ ...key, provider, found: saved.length > 0, fetchedAt: at })
          .onConflictDoUpdate({
            target: [
              flightLookups.carrierIata,
              flightLookups.flightNumber,
              flightLookups.departureLocalDate,
            ],
            set: { provider, found: saved.length > 0, fetchedAt: at },
          });
        return saved;
      });
      return byIds(ids);
    },

    async recordMiss(key, provider, at) {
      await db
        .insert(flightLookups)
        .values({ ...key, provider, found: false, fetchedAt: at })
        .onConflictDoUpdate({
          target: [
            flightLookups.carrierIata,
            flightLookups.flightNumber,
            flightLookups.departureLocalDate,
          ],
          set: { provider, found: false, fetchedAt: at },
        });
    },

    async createUserReported(flight) {
      const [inserted] = await db
        .insert(flightInstances)
        .values({ ...flight, source: 'user_reported', status: 'scheduled' })
        .onConflictDoNothing()
        .returning({ id: flightInstances.id });
      if (inserted) {
        const [row] = await byIds([inserted.id]);
        if (row) return row;
      }
      const [existing] = await selectFlights(db).where(
        and(
          eq(flightInstances.operatingCarrierIata, flight.operatingCarrierIata),
          eq(flightInstances.flightNumber, flight.flightNumber),
          eq(flightInstances.originIata, flight.originIata),
          eq(flightInstances.departureLocalDate, flight.departureLocalDate),
        ),
      );
      if (!existing) throw new Error('Flight instance neither inserted nor found');
      return existing;
    },

    async getAirport(iata) {
      const [row] = await db.select(airportColumns).from(airports).where(eq(airports.iata, iata));
      return row ?? null;
    },

    async searchAirports(query, limit): Promise<AirportRef[]> {
      const q = query.trim();
      const pattern = `${q.replaceAll(/[%_\\]/g, '')}%`;
      return db
        .select(airportColumns)
        .from(airports)
        .where(
          or(
            eq(airports.iata, q.toUpperCase()),
            ilike(airports.city, pattern),
            ilike(airports.name, `%${pattern}`),
          ),
        )
        .orderBy(
          desc(sql`${airports.iata} = ${q.toUpperCase()}`),
          desc(airports.rank),
          asc(airports.city),
        )
        .limit(limit);
    },

    async hasAirline(iata) {
      const [row] = await db
        .select({ iata: airlines.iata })
        .from(airlines)
        .where(eq(airlines.iata, iata));
      return row !== undefined;
    },
  };
}
