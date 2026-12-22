import type {
  FlightDataProvider,
  FlightKey,
  FlightStatus,
  ProviderAirport,
  ProviderFlightLeg,
  ProviderLookupResult,
} from '@flightmates/domain';
import { parseFlightDesignator } from '@flightmates/domain';

export interface AeroDataBoxConfig {
  apiKey: string;
  /** RapidAPI host. Default: aerodatabox.p.rapidapi.com */
  host?: string;
  timeoutMs?: number;
  /** Injected in tests. Defaults to the global fetch. */
  fetch?: typeof fetch;
}

// Only the fields we read. Provider types stay inside this file (CLAUDE.md).
interface AdbAirport {
  iata?: string;
  icao?: string;
  name?: string;
  shortName?: string;
  municipalityName?: string;
  countryCode?: string;
  timeZone?: string;
}

interface AdbMovement {
  airport?: AdbAirport;
  scheduledTime?: { utc?: string; local?: string };
}

interface AdbFlight {
  number?: string;
  status?: string;
  codeshareStatus?: string;
  isCargo?: boolean;
  airline?: { name?: string; iata?: string };
  departure?: AdbMovement;
  arrival?: AdbMovement;
}

const STATUS: Record<string, FlightStatus> = {
  Expected: 'scheduled',
  CheckIn: 'scheduled',
  Boarding: 'scheduled',
  GateClosed: 'scheduled',
  Departed: 'departed',
  EnRoute: 'departed',
  Approaching: 'departed',
  Delayed: 'delayed',
  Arrived: 'landed',
  Canceled: 'cancelled',
  CanceledUncertain: 'cancelled',
  Diverted: 'diverted',
};

/** AeroDataBox writes times as "2026-10-13 22:25Z" or "2026-10-14 01:25+03:00". */
export function parseAdbTime(value: string | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value.trim().replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? null : date;
}

function toAirport(airport: AdbAirport | undefined): ProviderAirport | null {
  const iata = airport?.iata?.toUpperCase();
  if (!airport || !iata || !/^[A-Z0-9]{3}$/.test(iata)) return null;
  const icao = airport.icao?.toUpperCase();
  return {
    iata,
    icao: icao && /^[A-Z]{4}$/.test(icao) ? icao : null,
    name: airport.name ?? airport.shortName ?? iata,
    city: airport.municipalityName ?? airport.shortName ?? airport.name ?? iata,
    countryIso2: airport.countryCode?.toUpperCase() ?? null,
    tz: airport.timeZone ?? null,
  };
}

/** Normalizes one AeroDataBox flight. Returns null for cargo or incomplete records. */
export function normalizeAdbFlight(flight: AdbFlight): ProviderFlightLeg | null {
  if (flight.isCargo) return null;
  const designator = parseFlightDesignator(flight.number ?? '');
  const origin = toAirport(flight.departure?.airport);
  const destination = toAirport(flight.arrival?.airport);
  const departureUtc = parseAdbTime(flight.departure?.scheduledTime?.utc);
  const departureLocal = flight.departure?.scheduledTime?.local?.trim();
  if (!designator || !origin || !destination || !departureUtc || !departureLocal) return null;
  // PRD 12.3: the date as printed at the origin, never derived from UTC.
  const departureLocalDate = departureLocal.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(departureLocalDate)) return null;
  return {
    operatingCarrierIata: designator.carrierIata,
    flightNumber: designator.flightNumber,
    airlineName: flight.airline?.name ?? null,
    origin,
    destination,
    departureLocalDate,
    scheduledDepartureUtc: departureUtc,
    scheduledArrivalUtc: parseAdbTime(flight.arrival?.scheduledTime?.utc),
    status: STATUS[flight.status ?? ''] ?? 'unknown',
    isCodeshare: flight.codeshareStatus === 'IsCodeshared',
    providerRef: null,
  };
}

/**
 * AeroDataBox through RapidAPI (PRD 12.1, ADR 0006). Flight status by number and local date
 * covers schedules months ahead. Any transport, quota or server problem is `unavailable`, so
 * users can still add the flight by hand (PRD 12.6).
 */
export function createAeroDataBoxFlightProvider(config: AeroDataBoxConfig): FlightDataProvider {
  const host = config.host ?? 'aerodatabox.p.rapidapi.com';
  const doFetch = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? 8000;

  return {
    name: 'aerodatabox',
    async lookup(key: FlightKey): Promise<ProviderLookupResult> {
      const number = encodeURIComponent(`${key.carrierIata}${key.flightNumber}`);
      const url =
        `https://${host}/flights/number/${number}/${key.departureLocalDate}` +
        '?dateLocalRole=Departure&withAircraftImage=false&withLocation=false';
      let response: Response;
      try {
        response = await doFetch(url, {
          headers: { 'x-rapidapi-key': config.apiKey, 'x-rapidapi-host': host },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return { status: 'unavailable' };
      }
      if (response.status === 204 || response.status === 404) return { status: 'not_found' };
      if (!response.ok) return { status: 'unavailable' };

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        return { status: 'unavailable' };
      }
      if (!Array.isArray(body)) return { status: 'unavailable' };
      const legs = (body as AdbFlight[])
        .map(normalizeAdbFlight)
        .filter((leg): leg is ProviderFlightLeg => leg !== null)
        .filter((leg) => leg.departureLocalDate === key.departureLocalDate);
      return legs.length > 0 ? { status: 'found', legs } : { status: 'not_found' };
    },
  };
}
