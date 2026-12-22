import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import type { Database } from '../client';
import { airlines, airports, countries, launchMarkets } from '../schema';
import { SEED_AIRLINES } from './airlines';

const seedDir = new URL('../../seed/', import.meta.url);

type CountryRow = [
  iso2: string,
  name: string,
  region: 'south_asia' | 'europe' | 'middle_east' | 'other',
];
type AirportRow = [
  iata: string,
  icao: string | null,
  name: string,
  city: string,
  countryIso2: string,
  tz: string,
  latitude: number,
  longitude: number,
  rank: number,
];

/** PRD 5.1: origin countries. */
export const ORIGIN_COUNTRIES = ['BD', 'IN', 'PK', 'NP', 'LK'] as const;

/** PRD 5.1: destination region is the EU and EEA, the United Kingdom and Switzerland. */
export const DESTINATION_COUNTRIES = [
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
  'IS',
  'LI',
  'NO',
  'GB',
  'CH',
] as const;

function readJson(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name, seedDir), 'utf8'));
}

const CHUNK = 500;

/**
 * Loads countries, launch markets, airports and airlines. Idempotent: existing rows are
 * updated, so it is safe to run on every deploy. Launch market rows keep their `enabled` flag.
 */
export async function seedReferenceData(db: Database): Promise<{
  countries: number;
  airports: number;
  airlines: number;
}> {
  const countryRows = readJson('countries.json') as CountryRow[];
  const airportRows = readJson('airports.json') as AirportRow[];

  await db.transaction(async (tx) => {
    await tx
      .insert(countries)
      .values(countryRows.map(([iso2, name, region]) => ({ iso2, name, region })))
      .onConflictDoUpdate({
        target: countries.iso2,
        set: { name: sql`excluded.name`, region: sql`excluded.region` },
      });

    await tx
      .insert(launchMarkets)
      .values([
        ...ORIGIN_COUNTRIES.map((iso2) => ({ countryIso2: iso2, role: 'origin' as const })),
        ...DESTINATION_COUNTRIES.map((iso2) => ({
          countryIso2: iso2,
          role: 'destination' as const,
        })),
      ])
      .onConflictDoUpdate({ target: launchMarkets.countryIso2, set: { role: sql`excluded.role` } });

    for (let i = 0; i < airportRows.length; i += CHUNK) {
      await tx
        .insert(airports)
        .values(
          airportRows
            .slice(i, i + CHUNK)
            .map(([iata, icao, name, city, countryIso2, tz, latitude, longitude, rank]) => ({
              iata,
              icao,
              name,
              city,
              countryIso2,
              tz,
              latitude,
              longitude,
              rank,
            })),
        )
        .onConflictDoUpdate({
          target: airports.iata,
          set: {
            icao: sql`excluded.icao`,
            name: sql`excluded.name`,
            city: sql`excluded.city`,
            countryIso2: sql`excluded.country_iso2`,
            tz: sql`excluded.tz`,
            latitude: sql`excluded.latitude`,
            longitude: sql`excluded.longitude`,
            rank: sql`excluded.rank`,
          },
        });
    }

    await tx
      .insert(airlines)
      .values(SEED_AIRLINES.map(([iata, icao, name]) => ({ iata, icao, name })))
      .onConflictDoUpdate({
        target: airlines.iata,
        set: { icao: sql`excluded.icao`, name: sql`excluded.name` },
      });
  });

  return {
    countries: countryRows.length,
    airports: airportRows.length,
    airlines: SEED_AIRLINES.length,
  };
}
