import { describe, expect, it } from 'vitest';
import { DomainError } from '../accounts/errors';
import { nextRequestStatus, statusSeenBySender, type RequestEvent } from './request-state';
import { cleanNote, requestExpiry } from './requests';

describe('connection request state machine (PRD 8.2)', () => {
  it.each([
    ['accept', 'accepted'],
    ['decline', 'declined'],
    ['withdraw', 'withdrawn'],
    ['timeout', 'expired'],
    ['block', 'cancelled'],
  ] as const)('pending --%s--> %s', (event, next) => {
    expect(nextRequestStatus('pending', event)).toBe(next);
  });

  const finals = ['accepted', 'declined', 'withdrawn', 'expired', 'cancelled'] as const;
  const events: RequestEvent[] = ['accept', 'decline', 'withdraw', 'timeout', 'block'];
  it.each(finals.flatMap((status) => events.map((event) => [status, event] as const)))(
    '%s --%s--> refused',
    (status, event) => {
      expect(() => nextRequestStatus(status, event)).toThrow(DomainError);
    },
  );

  it('shows a decline to the sender as pending, then expired', () => {
    const expiresAt = new Date('2026-10-15T00:00:00Z');
    expect(statusSeenBySender('declined', expiresAt, new Date('2026-10-14T00:00:00Z'))).toBe(
      'pending',
    );
    expect(statusSeenBySender('declined', expiresAt, new Date('2026-10-16T00:00:00Z'))).toBe(
      'expired',
    );
    expect(statusSeenBySender('accepted', expiresAt, new Date('2026-10-16T00:00:00Z'))).toBe(
      'accepted',
    );
  });
});

describe('request notes (PRD 8.2)', () => {
  it('trims and keeps plain text up to 150 characters', () => {
    expect(cleanNote('  Hi! Same flight to Berlin.  ')).toBe('Hi! Same flight to Berlin.');
    expect(cleanNote('x'.repeat(150))).toHaveLength(150);
    expect(cleanNote('   ')).toBeNull();
    expect(cleanNote(undefined)).toBeNull();
  });
  it.each(['x'.repeat(151), 'https://evil.test', 'add me on www.site.com', 'insta.me/me'])(
    'refuses %j',
    (note) => {
      expect(() => cleanNote(note)).toThrow(DomainError);
    },
  );
});

describe('request expiry (PRD 8.2)', () => {
  const now = new Date('2026-10-01T09:00:00Z');
  it('is 14 days when the flight lands later than that', () => {
    const flight = { departureUtc: new Date('2026-12-01T00:00:00Z'), arrivalUtc: null };
    expect(requestExpiry(now, flight).toISOString()).toBe('2026-10-15T09:00:00.000Z');
  });
  it('is 48 hours after landing when that comes first', () => {
    const flight = {
      departureUtc: new Date('2026-10-02T00:00:00Z'),
      arrivalUtc: new Date('2026-10-02T06:00:00Z'),
    };
    expect(requestExpiry(now, flight).toISOString()).toBe('2026-10-04T06:00:00.000Z');
  });
});
