import type { FlightDataProvider } from '@flightmates/domain';

/** Used when no flight data provider is configured: every lookup falls back to manual entry. */
export const unavailableFlightProvider: FlightDataProvider = {
  name: 'none',
  lookup: () => Promise.resolve({ status: 'unavailable' }),
};
