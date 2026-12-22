import { describe, expect, it } from 'vitest';
import {
  createAeroDataBoxFlightProvider,
  normalizeAdbFlight,
  parseAdbTime,
} from './aerodatabox-flight-provider';

// Shape of an AeroDataBox "flight status by number" response, trimmed to the fields we read.
const QR79 = {
  number: 'QR 79',
  status: 'Expected',
  codeshareStatus: 'IsOperator',
  isCargo: false,
  airline: { name: 'Qatar', iata: 'QR', icao: 'QTR' },
  departure: {
    airport: {
      icao: 'OTHH',
      iata: 'DOH',
      name: 'Doha Hamad',
      shortName: 'Hamad',
      municipalityName: 'Doha',
      countryCode: 'QA',
      timeZone: 'Asia/Qatar',
    },
    scheduledTime: { utc: '2026-10-13 22:25Z', local: '2026-10-14 01:25+03:00' },
  },
  arrival: {
    airport: {
      icao: 'EDDB',
      iata: 'BER',
      name: 'Berlin Brandenburg',
      municipalityName: 'Berlin',
      countryCode: 'DE',
      timeZone: 'Europe/Berlin',
    },
    scheduledTime: { utc: '2026-10-14 05:00Z', local: '2026-10-14 07:00+02:00' },
  },
};

function fakeFetch(status: number, body?: unknown) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fn = (url: string, init?: RequestInit) => {
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), { status }),
    );
  };
  return { fn: fn as unknown as typeof fetch, calls };
}

const key = { carrierIata: 'QR', flightNumber: '79', departureLocalDate: '2026-10-14' };

describe('AeroDataBox flight provider', () => {
  it('parses both time formats', () => {
    expect(parseAdbTime('2026-10-13 22:25Z')?.toISOString()).toBe('2026-10-13T22:25:00.000Z');
    expect(parseAdbTime('2026-10-14 01:25+03:00')?.toISOString()).toBe('2026-10-13T22:25:00.000Z');
    expect(parseAdbTime('nonsense')).toBeNull();
  });

  it('keeps the local departure date for an after-midnight departure', () => {
    expect(normalizeAdbFlight(QR79)).toEqual({
      operatingCarrierIata: 'QR',
      flightNumber: '79',
      airlineName: 'Qatar',
      origin: {
        iata: 'DOH',
        icao: 'OTHH',
        name: 'Doha Hamad',
        city: 'Doha',
        countryIso2: 'QA',
        tz: 'Asia/Qatar',
      },
      destination: {
        iata: 'BER',
        icao: 'EDDB',
        name: 'Berlin Brandenburg',
        city: 'Berlin',
        countryIso2: 'DE',
        tz: 'Europe/Berlin',
      },
      departureLocalDate: '2026-10-14',
      scheduledDepartureUtc: new Date('2026-10-13T22:25:00Z'),
      scheduledArrivalUtc: new Date('2026-10-14T05:00:00Z'),
      status: 'scheduled',
      isCodeshare: false,
      providerRef: null,
    });
  });

  it('drops cargo and incomplete records', () => {
    expect(normalizeAdbFlight({ ...QR79, isCargo: true })).toBeNull();
    expect(normalizeAdbFlight({ ...QR79, departure: { airport: {} } })).toBeNull();
  });

  it('calls the flight-by-number endpoint with the RapidAPI headers', async () => {
    const { fn, calls } = fakeFetch(200, [QR79]);
    const provider = createAeroDataBoxFlightProvider({ apiKey: 'test-key', fetch: fn });
    const result = await provider.lookup(key);
    expect(result.status).toBe('found');
    expect(calls[0]?.url).toBe(
      'https://aerodatabox.p.rapidapi.com/flights/number/QR79/2026-10-14' +
        '?dateLocalRole=Departure&withAircraftImage=false&withLocation=false',
    );
    expect(calls[0]?.headers).toEqual({
      'x-rapidapi-key': 'test-key',
      'x-rapidapi-host': 'aerodatabox.p.rapidapi.com',
    });
  });

  it.each([
    [204, undefined, 'not_found'],
    [404, { message: 'not found' }, 'not_found'],
    [200, [], 'not_found'],
    [429, { message: 'quota' }, 'unavailable'],
    [500, undefined, 'unavailable'],
    [200, { not: 'an array' }, 'unavailable'],
  ])('maps HTTP %i to %s', async (status, body, expected) => {
    const { fn } = fakeFetch(status, body);
    const provider = createAeroDataBoxFlightProvider({ apiKey: 'k', fetch: fn });
    expect((await provider.lookup(key)).status).toBe(expected);
  });

  it('treats a network failure as unavailable', async () => {
    const provider = createAeroDataBoxFlightProvider({
      apiKey: 'k',
      fetch: () => Promise.reject(new Error('ECONNRESET')),
    });
    expect(await provider.lookup(key)).toEqual({ status: 'unavailable' });
  });
});
