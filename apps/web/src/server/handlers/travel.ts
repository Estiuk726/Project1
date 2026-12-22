import {
  airportSearchQuerySchema,
  airportSearchResponseSchema,
  countriesResponseSchema,
  createTripRequestSchema,
  flightLookupQuerySchema,
  flightLookupResponseSchema,
  flightResponseSchema,
  languagesResponseSchema,
  manualFlightRequestSchema,
  tripResponseSchema,
  tripsResponseSchema,
  tripVisibilityRequestSchema,
  updateProfileRequestSchema,
} from '@flightmates/contracts';
import {
  addManualFlight,
  createTrip,
  deleteTrip,
  getTrip,
  LANGUAGES,
  listCountries,
  listTrips,
  lookupFlight,
  searchAirports,
  setTripVisibility,
  updateProfile,
} from '@flightmates/domain';
import type { AppDeps } from '../app-deps';
import {
  handleErrors,
  isUuid,
  json,
  notFound,
  parseBody,
  parseQuery,
  rejectCrossSite,
} from '../http';
import { withSession } from '../session';
import { toFlightDto, toTripDto } from './dto';

function noStore(response: Response): Response {
  response.headers.set('cache-control', 'no-store');
  return response;
}

/** PATCH /api/v1/me: the caller's own profile (PRD 9.2). */
export function handleUpdateProfile(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const blocked = rejectCrossSite(request);
    if (blocked) return blocked;
    return withSession(request, deps, async (auth) => {
      const body = await parseBody(request, updateProfileRequestSchema);
      if (!body.ok) return body.response;
      await updateProfile(deps, auth.account, body.data);
      return new Response(null, { status: 204 });
    });
  });
}

/** GET /api/v1/reference/countries */
export function handleListCountries(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const countries = await listCountries(deps);
    const response = json(countriesResponseSchema.parse({ countries }));
    response.headers.set('cache-control', 'public, max-age=86400');
    return response;
  });
}

/** GET /api/v1/reference/languages */
export function handleListLanguages(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, () => {
    const languages = Object.entries(LANGUAGES).map(([code, name]) => ({ code, name }));
    const response = json(languagesResponseSchema.parse({ languages }));
    response.headers.set('cache-control', 'public, max-age=86400');
    return Promise.resolve(response);
  });
}

/** GET /api/v1/airports/search?q= (manual flight entry). Signed-in users only. */
export function handleSearchAirports(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, () =>
    withSession(request, deps, async () => {
      const query = parseQuery(request, airportSearchQuerySchema);
      if (!query.ok) return query.response;
      const airports = await searchAirports(deps, query.data.q);
      return json(airportSearchResponseSchema.parse({ airports }));
    }),
  );
}

/** GET /api/v1/flights/lookup?number&date (PRD 16). */
export function handleFlightLookup(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, () =>
    withSession(request, deps, async () => {
      const query = parseQuery(request, flightLookupQuerySchema);
      if (!query.ok) return query.response;
      const outcome = await lookupFlight(deps, {
        flightNumber: query.data.number,
        date: query.data.date,
      });
      return noStore(
        json(
          flightLookupResponseSchema.parse({
            flights: outcome.flights.map(toFlightDto),
            providerUnavailable: outcome.providerUnavailable,
          }),
        ),
      );
    }),
  );
}

/** POST /api/v1/flights/manual (PRD 9.3, 12.5). */
export function handleManualFlight(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const blocked = rejectCrossSite(request);
    if (blocked) return blocked;
    return withSession(request, deps, async (auth) => {
      const body = await parseBody(request, manualFlightRequestSchema);
      if (!body.ok) return body.response;
      const flight = await addManualFlight(deps, auth.account.id, body.data);
      return json(flightResponseSchema.parse({ flight: toFlightDto(flight) }), 201);
    });
  });
}

/** GET /api/v1/journeys: the caller's trips. */
export function handleListTrips(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, () =>
    withSession(request, deps, async (auth) => {
      const trips = await listTrips(deps, auth.account.id);
      return noStore(json(tripsResponseSchema.parse({ trips: trips.map(toTripDto) })));
    }),
  );
}

/** POST /api/v1/journeys (PRD 7.1 screen 3). */
export function handleCreateTrip(request: Request, deps: AppDeps): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const blocked = rejectCrossSite(request);
    if (blocked) return blocked;
    return withSession(request, deps, async (auth) => {
      const body = await parseBody(request, createTripRequestSchema);
      if (!body.ok) return body.response;
      const { journey, warnings } = await createTrip(deps, auth.account.id, body.data);
      return json(tripResponseSchema.parse({ trip: toTripDto(journey), warnings }), 201);
    });
  });
}

/** GET /api/v1/journeys/{id}: owner only, 404 for anyone else. */
export function handleGetTrip(request: Request, deps: AppDeps, id: string): Promise<Response> {
  return handleErrors(request, deps, () =>
    withSession(request, deps, async (auth) => {
      if (!isUuid(id)) return notFound();
      const journey = await getTrip(deps, auth.account.id, id);
      return noStore(json(tripResponseSchema.parse({ trip: toTripDto(journey) })));
    }),
  );
}

/** DELETE /api/v1/journeys/{id} */
export function handleDeleteTrip(request: Request, deps: AppDeps, id: string): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const blocked = rejectCrossSite(request);
    if (blocked) return blocked;
    return withSession(request, deps, async (auth) => {
      if (!isUuid(id)) return notFound();
      await deleteTrip(deps, auth.account.id, id);
      return new Response(null, { status: 204 });
    });
  });
}

/** PATCH /api/v1/journeys/{id}/visibility (PRD 8.4). */
export function handleTripVisibility(
  request: Request,
  deps: AppDeps,
  id: string,
): Promise<Response> {
  return handleErrors(request, deps, async () => {
    const blocked = rejectCrossSite(request);
    if (blocked) return blocked;
    return withSession(request, deps, async (auth) => {
      if (!isUuid(id)) return notFound();
      const body = await parseBody(request, tripVisibilityRequestSchema);
      if (!body.ok) return body.response;
      const journey = await setTripVisibility(deps, auth.account.id, id, body.data.visible);
      return json(tripResponseSchema.parse({ trip: toTripDto(journey) }));
    });
  });
}
