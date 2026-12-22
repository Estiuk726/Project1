import type { DiscoveryCandidate } from '../ports/discovery-repository';
import type { TravelPurpose } from '../ports/journey-repository';
import { languageName } from '../profile/languages';

/** PRD 13.2: recorded with every discovery response so versions can be compared. */
export const RANKING_VERSION = 'ranking_v1';

export interface RankingViewer {
  homeCountry: string | null;
  languages: string[];
  interests: string[];
  purpose: TravelPurpose;
  finalDestinationCity: string;
}

interface Signal {
  points: number;
  label: string;
}

/**
 * PRD 13.2 ranking_v1 signals that exist in the prototype. Verified badges (P1) score nothing
 * yet. Returns the score and the labels of the top two contributing signals.
 */
export function scoreCandidate(
  viewer: RankingViewer,
  candidate: DiscoveryCandidate,
): { score: number; reasons: string[] } {
  const signals: Signal[] = [];
  if (candidate.sharedFlightInstanceIds.length > 1) {
    signals.push({ points: 30, label: 'Also on your other flight' });
  }
  if (candidate.finalDestinationCity.toLowerCase() === viewer.finalDestinationCity.toLowerCase()) {
    signals.push({ points: 20, label: `Also going to ${candidate.finalDestinationCity}` });
  }
  if (viewer.homeCountry && candidate.homeCountry === viewer.homeCountry) {
    signals.push({ points: 10, label: 'From your home country' });
  }
  const sharedLanguages = candidate.languages.filter((l) => viewer.languages.includes(l));
  // English is shared by almost everyone; it scores but other languages make better labels.
  sharedLanguages.sort((a, b) => Number(a === 'en') - Number(b === 'en'));
  for (const language of sharedLanguages.slice(0, 2)) {
    signals.push({ points: 10, label: `Speaks ${languageName(language)}` });
  }
  const sharedInterests = candidate.interests.filter((i) => viewer.interests.includes(i));
  for (const interest of sharedInterests.slice(0, 3)) {
    signals.push({ points: 5, label: `Likes ${interest}` });
  }
  if (candidate.purpose === viewer.purpose) {
    signals.push({ points: 5, label: purposeReason(candidate.purpose) });
  }
  if (candidate.hasPhoto && candidate.bio && candidate.interests.length >= 3) {
    signals.push({ points: 5, label: 'Complete profile' });
  }

  const score = signals.reduce((sum, s) => sum + s.points, 0);
  // Stable sort keeps the table order for ties.
  const reasons = [...signals]
    .sort((a, b) => b.points - a.points)
    .slice(0, 2)
    .map((s) => s.label);
  return { score, reasons };
}

function purposeReason(purpose: TravelPurpose): string {
  switch (purpose) {
    case 'study':
      return 'Also travelling to study';
    case 'work':
      return 'Also travelling for work';
    case 'holiday':
      return 'Also on holiday';
    case 'visiting_family':
      return 'Also visiting family';
    case 'returning_home':
      return 'Also heading home';
    case 'other':
      return 'Same reason for travel';
  }
}
