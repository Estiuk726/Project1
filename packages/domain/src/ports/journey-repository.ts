import type { FlightInstance } from './flight-repository';

export type TravelPurpose =
  'study' | 'work' | 'holiday' | 'visiting_family' | 'returning_home' | 'other';

export interface JourneySegmentView {
  id: string;
  position: number;
  visibility: 'visible' | 'hidden';
  flight: FlightInstance;
}

export interface JourneyView {
  id: string;
  userId: string;
  purpose: TravelPurpose;
  finalDestinationCity: string;
  visible: boolean;
  createdAt: Date;
  segments: JourneySegmentView[];
}

export interface NewJourney {
  userId: string;
  purpose: TravelPurpose;
  finalDestinationCity: string;
  visible: boolean;
  segments: { position: number; flightInstanceId: string; discoverableUntil: Date }[];
}

export type CreateJourneyResult =
  | { status: 'created'; journeyId: string }
  /** PRD 15: a user is on a flight instance once, across all their trips. */
  | { status: 'already_on_flight'; flightInstanceId: string };

export interface JourneyRepository {
  /** Creates the journey, its segments and the user's flight participation in one transaction. */
  create(journey: NewJourney): Promise<CreateJourneyResult>;
  /** The user's own journeys, soonest first. */
  listForUser(userId: string): Promise<JourneyView[]>;
  /** A journey only if it belongs to this user. */
  getForUser(userId: string, journeyId: string): Promise<JourneyView | null>;
  setVisibility(userId: string, journeyId: string, visible: boolean): Promise<boolean>;
  delete(userId: string, journeyId: string): Promise<boolean>;
  countFutureFlights(userId: string, now: Date): Promise<number>;
}
