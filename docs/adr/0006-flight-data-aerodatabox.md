# ADR 0006: Flight data from AeroDataBox, manual entry as the fallback

- Status: Proposed (founder decision D-flight-provider, PRD 12.1; replaces the Phase 0 test in P0-2 for the prototype only)
- Date: 2026-12-22
- Decides: ticket S-02 adapter choice for the prototype

## Context

PRD 12.1 asks for one adapter behind a `FlightDataProvider` port, chosen after testing 2 or 3 providers on schedule horizon, market coverage, codeshares, status updates, terms and cost. That test (P0-2) has not been run. The founder asked for a working prototype using free flight data sources.

Free options checked on 2026-12-22 (third-party summaries; the providers' own pages were not reachable from the build environment):

| Provider      | Free tier                               | Future schedules on free tier        | Notes                                                       |
| ------------- | --------------------------------------- | ------------------------------------ | ----------------------------------------------------------- |
| AeroDataBox   | about 600 API units a month on RapidAPI | Yes (flight by number and date)      | Returns local and UTC times and IANA time zones per airport |
| Aviationstack | 100 requests a month, HTTP only         | No (future flights are paid)         | Non-commercial use                                          |
| AirLabs       | Free plan with limited queries          | Unclear                              | Personal use                                                |
| OpenSky       | Free                                    | No schedules (live and history only) | Not usable for booking-ahead lookups                        |

## Decision

- Build the AeroDataBox adapter (`packages/adapters/src/flights/aerodatabox-flight-provider.ts`), called through RapidAPI with `AERODATABOX_API_KEY`. Without a key, every lookup returns `unavailable` and the app offers manual entry (PRD 9.3, 12.5, 12.6).
- Each (carrier, number, local date) reaches the provider once; results and misses are stored (`flight_instances`, `flight_lookups`). Misses are retried after 6 hours.
- Reference data (airports with IANA time zones, countries) comes from OurAirports (public domain) and mwgg/Airports (MIT) for time zones, built by `pnpm --filter @flightmates/db db:reference-data` and loaded by `pnpm db:seed`. Airlines are a short curated list; carriers the provider returns are added on first sight.

## Consequences

- The free tier covers a prototype and a small beta (roughly a few hundred new flight lookups a month). Real launch volume needs a paid plan or another provider; P0-2 must still compare terms (caching and display rights), codeshare data and cost before beta.
- Codeshares (C-02) are not resolved yet: a codeshare number is stored under the number asked for.
- Status sync (PRD 12.6, P1) is not built; `last_synced_at` is recorded for it.
