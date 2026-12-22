/** A flight as the user names it: marketing or operating number plus local departure date. */
export interface FlightKey {
  /** Two-character IATA airline code, e.g. 'QR' or '6E'. */
  carrierIata: string;
  /** Digits with an optional letter suffix, no leading zeros, e.g. '639'. */
  flightNumber: string;
  /** Scheduled departure date in the origin airport's time zone (PRD 12.3), YYYY-MM-DD. */
  departureLocalDate: string;
}

export type FlightStatus =
  'scheduled' | 'delayed' | 'departed' | 'landed' | 'cancelled' | 'diverted' | 'unknown';

/** An airport as a provider describes it; used to add airports missing from reference data. */
export interface ProviderAirport {
  iata: string;
  icao: string | null;
  name: string;
  city: string;
  countryIso2: string | null;
  tz: string | null;
}

/** One operated leg, normalized. Provider types never leave the adapter. */
export interface ProviderFlightLeg {
  operatingCarrierIata: string;
  flightNumber: string;
  airlineName: string | null;
  origin: ProviderAirport;
  destination: ProviderAirport;
  departureLocalDate: string;
  scheduledDepartureUtc: Date;
  scheduledArrivalUtc: Date | null;
  status: FlightStatus;
  /** True when the number asked for is a codeshare and this leg is the marketed one (C-02). */
  isCodeshare: boolean;
  providerRef: string | null;
}

export type ProviderLookupResult =
  | { status: 'found'; legs: ProviderFlightLeg[] }
  | { status: 'not_found' }
  /** Provider down, quota spent or not configured. Never blocks core features (PRD 12.6). */
  | { status: 'unavailable' };

/** PRD 12.1: one adapter now; the interface allows a second one later. */
export interface FlightDataProvider {
  readonly name: string;
  lookup(key: FlightKey): Promise<ProviderLookupResult>;
}
