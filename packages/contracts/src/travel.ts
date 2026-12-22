import { z } from 'zod';

const isoDate = z.iso.date();
const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'must be HH:MM' });
const iata = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{3}$/, { error: 'must be a 3-character IATA airport code' });

export const travelPurposeSchema = z.enum([
  'study',
  'work',
  'holiday',
  'visiting_family',
  'returning_home',
  'other',
]);

// ---- Reference data ----------------------------------------------------------------------

export const countrySchema = z.object({ iso2: z.string(), name: z.string() });
export const countriesResponseSchema = z.object({ countries: z.array(countrySchema) });

export const languageSchema = z.object({ code: z.string(), name: z.string() });
export const languagesResponseSchema = z.object({ languages: z.array(languageSchema) });

export const airportSchema = z.object({
  iata: z.string(),
  name: z.string(),
  city: z.string(),
  countryIso2: z.string(),
  tz: z.string(),
});
export const airportSearchQuerySchema = z.object({ q: z.string().trim().min(2).max(60) });
export const airportSearchResponseSchema = z.object({ airports: z.array(airportSchema) });

// ---- Profile (PRD 9.2) -------------------------------------------------------------------

export const updateProfileRequestSchema = z
  .object({
    displayName: z.string().trim().min(1).max(50),
    homeCountry: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable(),
    languages: z
      .array(z.string().regex(/^[a-z]{2}$/))
      .min(1)
      .max(8),
    bio: z.string().max(300).nullable(),
  })
  .partial()
  .strict();
export type UpdateProfileRequest = z.infer<typeof updateProfileRequestSchema>;

// ---- Flights (PRD 9.3, 12) ---------------------------------------------------------------

export const flightSchema = z.object({
  id: z.uuid(),
  carrierIata: z.string(),
  flightNumber: z.string(),
  /** "QR 79" */
  label: z.string(),
  airlineName: z.string().nullable(),
  origin: airportSchema,
  destination: airportSchema,
  /** Local date and time at the origin (PRD 12.3). */
  departureLocalDate: z.string(),
  departureLocalTime: z.string(),
  /** Local date and time at the destination, when known. */
  arrivalLocalDate: z.string().nullable(),
  arrivalLocalTime: z.string().nullable(),
  scheduledDepartureUtc: z.string(),
  scheduledArrivalUtc: z.string().nullable(),
  status: z.enum([
    'scheduled',
    'delayed',
    'departed',
    'landed',
    'cancelled',
    'diverted',
    'unknown',
  ]),
  source: z.enum(['provider', 'user_reported']),
});
export type FlightDto = z.infer<typeof flightSchema>;

export const flightLookupQuerySchema = z.object({
  number: z.string().trim().min(3).max(10),
  date: isoDate,
});
export const flightLookupResponseSchema = z.object({
  flights: z.array(flightSchema),
  providerUnavailable: z.boolean(),
});

export const manualFlightRequestSchema = z.object({
  flightNumber: z.string().trim().min(3).max(10),
  originIata: iata,
  destinationIata: iata,
  departureLocalDate: isoDate,
  departureLocalTime: localTime,
  arrivalLocalDate: isoDate.optional(),
  arrivalLocalTime: localTime.optional(),
});
export const flightResponseSchema = z.object({ flight: flightSchema });

// ---- Trips (PRD 9.4, 8.4) ----------------------------------------------------------------

export const createTripRequestSchema = z.object({
  flightInstanceIds: z.array(z.uuid()).min(1).max(6),
  purpose: travelPurposeSchema,
  visible: z.boolean().default(true),
});

export const tripSchema = z.object({
  id: z.uuid(),
  purpose: travelPurposeSchema,
  finalDestinationCity: z.string(),
  visible: z.boolean(),
  segments: z.array(
    z.object({
      id: z.uuid(),
      position: z.number().int(),
      visibility: z.enum(['visible', 'hidden']),
      flight: flightSchema,
    }),
  ),
});
export type TripDto = z.infer<typeof tripSchema>;

export const tripResponseSchema = z.object({
  trip: tripSchema,
  warnings: z.array(z.string()).optional(),
});
export const tripsResponseSchema = z.object({ trips: z.array(tripSchema) });
export const tripVisibilityRequestSchema = z.object({ visible: z.boolean() });
