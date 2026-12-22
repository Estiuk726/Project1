import type { TravelPurpose } from './journey-repository';
import type { RequestPolicy } from './user-repository';

/** Only fields PRD 9.2 allows other travellers to see before connecting. */
export interface PublicTraveller {
  userId: string;
  displayName: string;
  homeCountry: string | null;
  languages: string[];
  interests: string[];
  bio: string | null;
  hasPhoto: boolean;
}

export interface DiscoveryCandidate extends PublicTraveller {
  requestPolicy: RequestPolicy;
  purpose: TravelPurpose;
  finalDestinationCity: string;
  /** Flight instances of the viewer's journey this candidate is also visibly on. */
  sharedFlightInstanceIds: string[];
  connected: boolean;
}

export interface DiscoveryRepository {
  /**
   * Section 1 candidates (PRD 5.3, 13.1): other users visibly and still discoverably on any of
   * these flight instances, whose journey is visible, who are active, verified and not deleted,
   * with no block in either direction.
   */
  findSameFlight(input: {
    viewerId: string;
    flightInstanceIds: string[];
    now: Date;
  }): Promise<DiscoveryCandidate[]>;
}
