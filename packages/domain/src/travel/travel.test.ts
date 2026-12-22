import { describe, expect, it } from 'vitest';
import { DomainError } from '../accounts/errors';
import type { FlightInstance } from '../ports/flight-repository';
import { fixedClock } from '../testing';
import { parseFlightDesignator } from './flight-designator';
import { assertBookableDate } from './flights';
import { checkSegmentOrder, discoverableUntil } from './journeys';
import { addDays, localDateIn, zonedTimeToUtc } from './time-zones';

describe('parseFlightDesignator', () => {
  it.each([
    ['QR639', 'QR', '639'],
    ['qr 639', 'QR', '639'],
    ['QR0639', 'QR', '639'],
    ['6E 1305', '6E', '1305'],
    ['EK-1a', 'EK', '1A'],
    ['BG 25', 'BG', '25'],
  ])('%s → %s %s', (input, carrierIata, flightNumber) => {
    expect(parseFlightDesignator(input)).toEqual({ carrierIata, flightNumber });
  });

  it.each(['', 'QR', 'QTR639', '12 34', 'QR 0', 'QR12345', 'QR 63$'])('rejects %j', (input) => {
    expect(parseFlightDesignator(input)).toBeNull();
  });
});

describe('time zones (PRD 12.3)', () => {
  it('converts an after-midnight local departure to the previous UTC day', () => {
    // 01:25 in Doha (UTC+3) on 14 Oct is 22:25 UTC on 13 Oct.
    expect(zonedTimeToUtc('2026-10-14', '01:25', 'Asia/Qatar').toISOString()).toBe(
      '2026-10-13T22:25:00.000Z',
    );
    expect(localDateIn('Asia/Qatar', new Date('2026-10-13T22:25:00Z'))).toBe('2026-10-14');
  });

  it('handles half-hour and quarter-hour offsets', () => {
    expect(zonedTimeToUtc('2026-11-02', '02:10', 'Asia/Kolkata').toISOString()).toBe(
      '2026-11-01T20:40:00.000Z',
    );
    expect(zonedTimeToUtc('2026-11-02', '00:15', 'Asia/Kathmandu').toISOString()).toBe(
      '2026-11-01T18:30:00.000Z',
    );
  });

  it('follows European daylight saving time', () => {
    expect(zonedTimeToUtc('2026-07-01', '12:00', 'Europe/Berlin').toISOString()).toBe(
      '2026-07-01T10:00:00.000Z',
    );
    expect(zonedTimeToUtc('2026-12-01', '12:00', 'Europe/Berlin').toISOString()).toBe(
      '2026-12-01T11:00:00.000Z',
    );
  });

  it('adds days across month ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('assertBookableDate (PRD 10.3)', () => {
  const clock = fixedClock('2026-10-01T09:00:00Z');
  it('allows today and up to 330 days ahead', () => {
    expect(() => {
      assertBookableDate(clock, '2026-10-01');
    }).not.toThrow();
    expect(() => {
      assertBookableDate(clock, addDays('2026-10-01', 330));
    }).not.toThrow();
  });
  it('refuses yesterday and day 331', () => {
    expect(() => {
      assertBookableDate(clock, '2026-09-29');
    }).toThrow(DomainError);
    expect(() => {
      assertBookableDate(clock, addDays('2026-10-01', 331));
    }).toThrow(DomainError);
  });
});

function flight(
  overrides: Partial<FlightInstance> & Pick<FlightInstance, 'scheduledDepartureUtc'>,
): FlightInstance {
  const airport = { iata: 'DOH', name: 'Doha', city: 'Doha', countryIso2: 'QA', tz: 'Asia/Qatar' };
  return {
    id: 'f',
    operatingCarrierIata: 'QR',
    flightNumber: '1',
    airlineName: null,
    origin: airport,
    destination: airport,
    departureLocalDate: '2026-10-14',
    scheduledArrivalUtc: null,
    status: 'scheduled',
    source: 'provider',
    ...overrides,
  };
}

describe('segment order (PRD 9.4)', () => {
  const first = flight({
    scheduledDepartureUtc: new Date('2026-10-13T18:00:00Z'),
    scheduledArrivalUtc: new Date('2026-10-13T21:00:00Z'),
  });

  it('accepts a 30-minute connection', () => {
    expect(
      checkSegmentOrder([
        first,
        flight({ scheduledDepartureUtc: new Date('2026-10-13T21:30:00Z') }),
      ]),
    ).toEqual([]);
  });

  it('refuses a short connection between provider flights', () => {
    expect(() =>
      checkSegmentOrder([
        first,
        flight({ scheduledDepartureUtc: new Date('2026-10-13T21:10:00Z') }),
      ]),
    ).toThrow(DomainError);
  });

  it('only warns for a short connection with a manual flight', () => {
    const warnings = checkSegmentOrder([
      first,
      flight({ scheduledDepartureUtc: new Date('2026-10-13T21:10:00Z'), source: 'user_reported' }),
    ]);
    expect(warnings).toHaveLength(1);
  });

  it('refuses segments out of order even for manual flights', () => {
    expect(() =>
      checkSegmentOrder([
        first,
        flight({
          scheduledDepartureUtc: new Date('2026-10-13T10:00:00Z'),
          source: 'user_reported',
        }),
      ]),
    ).toThrow(DomainError);
  });

  it('keeps a participant discoverable for 48 hours after arrival', () => {
    expect(discoverableUntil(first).toISOString()).toBe('2026-10-15T21:00:00.000Z');
  });
});
