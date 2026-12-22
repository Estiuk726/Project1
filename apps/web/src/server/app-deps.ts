import type {
  ConnectionRepository,
  ConversationRepository,
  DiscoveryRepository,
  FlightDataProvider,
  FlightRepository,
  JourneyRepository,
  ProfileRepository,
} from '@flightmates/domain';
import type { RouteDeps } from './http';

/** Everything the Phase 2 routes need, on top of the account routes' dependencies. */
export type AppDeps = RouteDeps & {
  flights: FlightRepository;
  flightData: FlightDataProvider;
  journeys: JourneyRepository;
  profiles: ProfileRepository;
  discovery: DiscoveryRepository;
  connections: ConnectionRepository;
  conversations: ConversationRepository;
};
