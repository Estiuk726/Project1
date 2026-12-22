import type { FlightInstance } from '../ports/flight-repository';

/**
 * Parses what a user types as a flight number: 'QR639', 'qr 639', 'QR0639', '6E 1305', 'EK1A'.
 * Returns null when it is not an IATA carrier code followed by 1 to 4 digits and an optional
 * letter. Leading zeros are dropped so 'QR0639' and 'QR639' are the same flight.
 */
export function parseFlightDesignator(
  input: string,
): { carrierIata: string; flightNumber: string } | null {
  const compact = input.replaceAll(/[\s-]/g, '').toUpperCase();
  const match = /^([A-Z0-9]{2})(\d{1,4})([A-Z]?)$/.exec(compact);
  if (!match) return null;
  const [, carrier = '', digits = '', suffix = ''] = match;
  // An all-digit carrier code does not exist in IATA; '12' + '34' is not a flight number.
  if (/^\d\d$/.test(carrier)) return null;
  const number = String(Number(digits));
  if (number === '0') return null;
  return { carrierIata: carrier, flightNumber: `${number}${suffix}` };
}

/** 'QR 639' */
export function flightLabel(flight: Pick<FlightInstance, 'operatingCarrierIata' | 'flightNumber'>) {
  return `${flight.operatingCarrierIata} ${flight.flightNumber}`;
}
