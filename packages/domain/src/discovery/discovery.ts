import { DomainError } from '../accounts/errors';
import type { Analytics } from '../ports/analytics';
import type { Clock } from '../ports/clock';
import type {
  DiscoveryCandidate,
  DiscoveryRepository,
  PublicTraveller,
} from '../ports/discovery-repository';
import type { JourneyRepository, TravelPurpose } from '../ports/journey-repository';
import type { AccountView, RequestPolicy } from '../ports/user-repository';
import { RANKING_VERSION, scoreCandidate } from './ranking';

export interface DiscoveryDeps {
  discovery: DiscoveryRepository;
  journeys: JourneyRepository;
  clock: Clock;
  analytics: Analytics;
}

export interface TravellerCard extends PublicTraveller {
  purpose: TravelPurpose;
  finalDestinationCity: string;
  /** Flights of the viewer's trip this traveller is on, for the "On QR 639" tag. */
  sharedFlightInstanceIds: string[];
  reasons: string[];
  /** Whether the viewer passes the traveller's request policy (PRD 13.1). */
  canSayHi: boolean;
}

export interface SameFlightResult {
  journeyId: string;
  section: 'same_flight';
  rankingVersion: string;
  travellers: TravellerCard[];
  /** PRD 13.1: connected users appear in a separate row. */
  connections: TravellerCard[];
}

/** Request policy check. `verified_only` needs a verification badge, which arrives in P1. */
export function passesRequestPolicy(policy: RequestPolicy): boolean {
  return policy === 'everyone';
}

/** PRD 9.1, 13.1: only active, email-verified users take part in discovery. */
export function assertCanUseDiscovery(account: AccountView): void {
  if (!account.emailVerified) {
    throw new DomainError('EMAIL_NOT_VERIFIED', 'Confirm your email to see other travellers.');
  }
  if (account.status !== 'active') {
    throw new DomainError('FORBIDDEN', 'Your account cannot see other travellers right now.');
  }
}

/**
 * PRD 5.3 section 1, "On your flights", for one of the viewer's own trips. Eligibility filters
 * (13.1) run in the repository query; ranking_v1 (13.2) orders what is left.
 */
export async function findSameFlightTravellers(
  deps: DiscoveryDeps,
  account: AccountView,
  journeyId: string,
): Promise<SameFlightResult> {
  assertCanUseDiscovery(account);
  const journey = await deps.journeys.getForUser(account.id, journeyId);
  if (!journey) throw new DomainError('NOT_FOUND', 'Trip not found.');

  const candidates = await deps.discovery.findSameFlight({
    viewerId: account.id,
    flightInstanceIds: journey.segments.map((s) => s.flight.id),
    now: deps.clock.now(),
  });

  const viewer = {
    homeCountry: account.profile.homeCountry,
    languages: account.profile.languages,
    interests: account.profile.interests,
    purpose: journey.purpose,
    finalDestinationCity: journey.finalDestinationCity,
  };
  const toCard = (candidate: DiscoveryCandidate) => {
    const { score, reasons } = scoreCandidate(viewer, candidate);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped from the card
    const { requestPolicy, connected, ...visible } = candidate;
    return {
      score,
      card: { ...visible, reasons, canSayHi: passesRequestPolicy(requestPolicy) },
    };
  };
  const rank = (list: DiscoveryCandidate[]) =>
    list
      .map(toCard)
      .sort((a, b) => b.score - a.score || a.card.displayName.localeCompare(b.card.displayName))
      .map((r) => r.card);

  const travellers = rank(candidates.filter((c) => !c.connected));
  const connections = rank(candidates.filter((c) => c.connected)).map((c) => ({
    ...c,
    canSayHi: false,
  }));

  await deps.analytics.track({
    name: 'flightmates_viewed',
    userId: account.id,
    journeyId,
    section: 'same_flight',
    results: travellers.length,
    rankingVersion: RANKING_VERSION,
  });
  return {
    journeyId,
    section: 'same_flight',
    rankingVersion: RANKING_VERSION,
    travellers,
    connections,
  };
}
