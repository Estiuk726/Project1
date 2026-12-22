import { describe, expect, it } from 'vitest';
import type { DiscoveryCandidate } from '../ports/discovery-repository';
import { scoreCandidate, type RankingViewer } from './ranking';

const viewer: RankingViewer = {
  homeCountry: 'BD',
  languages: ['bn', 'en'],
  interests: [],
  purpose: 'study',
  finalDestinationCity: 'Berlin',
};

function candidate(overrides: Partial<DiscoveryCandidate> = {}): DiscoveryCandidate {
  return {
    userId: 'u',
    displayName: 'Ayesha',
    homeCountry: 'PK',
    languages: ['ur'],
    interests: [],
    bio: null,
    hasPhoto: false,
    requestPolicy: 'everyone',
    purpose: 'work',
    finalDestinationCity: 'Munich',
    sharedFlightInstanceIds: ['f1'],
    connected: false,
    ...overrides,
  };
}

describe('ranking_v1 (PRD 13.2)', () => {
  it('scores nothing for a traveller with nothing in common beyond the flight', () => {
    expect(scoreCandidate(viewer, candidate())).toEqual({ score: 0, reasons: [] });
  });

  it('adds up the signals and labels the top two', () => {
    const result = scoreCandidate(
      viewer,
      candidate({
        homeCountry: 'BD',
        languages: ['en', 'bn'],
        purpose: 'study',
        finalDestinationCity: 'berlin',
        sharedFlightInstanceIds: ['f1', 'f2'],
      }),
    );
    // 30 other segment + 20 city + 10 country + 2 × 10 languages + 5 purpose
    expect(result.score).toBe(85);
    expect(result.reasons).toEqual(['Also on your other flight', 'Also going to berlin']);
  });

  it('prefers a non-English shared language in labels', () => {
    const result = scoreCandidate(viewer, candidate({ languages: ['en', 'bn'] }));
    expect(result.reasons[0]).toBe('Speaks Bengali');
  });
});
