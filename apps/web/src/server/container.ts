import {
  createAeroDataBoxFlightProvider,
  createDevAuthProvider,
  createJsonLogger,
  createSentryErrorTracker,
  createSupabaseAuthProvider,
  noopAnalytics,
  noopErrorTracker,
  unavailableFlightProvider,
} from '@flightmates/adapters';
import {
  createConnectionRepository,
  createConversationRepository,
  createDatabase,
  createDiscoveryRepository,
  createFlightRepository,
  createJourneyRepository,
  createProfileRepository,
  createUserRepository,
} from '@flightmates/db';
import { systemClock } from '@flightmates/domain';
import { serverEnv } from '../env';
import type { AppDeps } from './app-deps';
import type { RouteDeps } from './http';

let deps: AppDeps | undefined;

/** Composition root: wires domain services to real adapters. Server only. */
export function appDeps(): AppDeps {
  if (!deps) {
    const env = serverEnv();
    const { db } = createDatabase(env.DATABASE_URL);
    const logger = createJsonLogger();
    if (env.AUTH_PROVIDER === 'dev') {
      logger.warn('auth.dev_provider_enabled', { scope: 'local development only' });
    }
    deps = {
      authProvider:
        env.AUTH_PROVIDER === 'dev'
          ? createDevAuthProvider()
          : createSupabaseAuthProvider({
              url: env.SUPABASE_URL,
              anonKey: env.SUPABASE_ANON_KEY,
              serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
            }),
      users: createUserRepository(db),
      flights: createFlightRepository(db),
      flightData: env.AERODATABOX_API_KEY
        ? createAeroDataBoxFlightProvider({ apiKey: env.AERODATABOX_API_KEY })
        : unavailableFlightProvider,
      journeys: createJourneyRepository(db),
      profiles: createProfileRepository(db),
      discovery: createDiscoveryRepository(db),
      connections: createConnectionRepository(db),
      conversations: createConversationRepository(db),
      clock: systemClock,
      analytics: noopAnalytics,
      logger,
      errorTracker: env.SENTRY_DSN
        ? createSentryErrorTracker({
            dsn: env.SENTRY_DSN,
            environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
          })
        : noopErrorTracker,
    };
  }
  return deps;
}

/** The account routes' dependencies (F-05, F-05b). */
export function accountDeps(): RouteDeps {
  return appDeps();
}
