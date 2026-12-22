/** Core-loop events from PRD 18.1. Carry IDs only, never personal data. */
export type AnalyticsEvent =
  | { name: 'signup_completed'; userId: string }
  | { name: 'email_verified'; userId: string }
  | { name: 'profile_completed'; userId: string }
  | { name: 'trip_added'; userId: string; journeyId: string; segments: number }
  | {
      name: 'flightmates_viewed';
      userId: string;
      journeyId: string;
      section: 'same_flight';
      results: number;
      rankingVersion: string;
    }
  | { name: 'request_sent'; userId: string; requestId: string }
  | { name: 'request_accepted'; userId: string; requestId: string }
  | { name: 'message_sent'; userId: string; conversationId: string };

export interface Analytics {
  track(event: AnalyticsEvent): Promise<void>;
}
