import type { FlightKey, FlightStatus, ProviderFlightLeg } from './flight-data-provider';

export interface AirportRef {
  iata: string;
  name: string;
  city: string;
  countryIso2: string;
  /** IANA time zone. */
  tz: string;
}

export interface FlightInstance {
  id: string;
  operatingCarrierIata: string;
  flightNumber: string;
  airlineName: string | null;
  origin: AirportRef;
  destination: AirportRef;
  departureLocalDate: string;
  scheduledDepartureUtc: Date;
  scheduledArrivalUtc: Date | null;
  status: FlightStatus;
  source: 'provider' | 'user_reported';
}

export interface NewUserReportedFlight {
  operatingCarrierIata: string;
  flightNumber: string;
  originIata: string;
  destinationIata: string;
  departureLocalDate: string;
  scheduledDepartureUtc: Date;
  scheduledArrivalUtc: Date | null;
  createdBy: string;
}

export interface FlightRepository {
  /** Instances for a carrier, number and local date (any origin), excluding merged ones. */
  findByNumberAndDate(key: FlightKey): Promise<FlightInstance[]>;
  getById(id: string): Promise<FlightInstance | null>;
  /** The last provider lookup recorded for this key, if any. */
  getLookup(key: FlightKey): Promise<{ found: boolean; fetchedAt: Date } | null>;
  /**
   * In one transaction: adds missing airlines and airports, inserts or updates the instances
   * (a user_reported instance with the same identity key becomes the provider one, PRD 12.5),
   * and records the lookup. Legs whose airports cannot be placed in a time zone are skipped.
   */
  saveProviderLegs(
    key: FlightKey,
    provider: string,
    legs: ProviderFlightLeg[],
    at: Date,
  ): Promise<FlightInstance[]>;
  recordMiss(key: FlightKey, provider: string, at: Date): Promise<void>;
  /** Returns the existing instance when one has the same identity key. */
  createUserReported(flight: NewUserReportedFlight): Promise<FlightInstance>;
  getAirport(iata: string): Promise<AirportRef | null>;
  searchAirports(query: string, limit: number): Promise<AirportRef[]>;
  hasAirline(iata: string): Promise<boolean>;
}
