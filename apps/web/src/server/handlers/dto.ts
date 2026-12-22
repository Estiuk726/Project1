import type { FlightDto, TripDto } from '@flightmates/contracts';
import type { FlightInstance, JourneyView, MessageRecord } from '@flightmates/domain';
import { flightLabel, localDateIn, localTimeIn } from '@flightmates/domain';

/** Times shown in the airport's own time zone (PRD 12.3). */
export function toFlightDto(flight: FlightInstance): FlightDto {
  const arrival = flight.scheduledArrivalUtc;
  return {
    id: flight.id,
    carrierIata: flight.operatingCarrierIata,
    flightNumber: flight.flightNumber,
    label: flightLabel(flight),
    airlineName: flight.airlineName,
    origin: flight.origin,
    destination: flight.destination,
    departureLocalDate: flight.departureLocalDate,
    departureLocalTime: localTimeIn(flight.origin.tz, flight.scheduledDepartureUtc),
    arrivalLocalDate: arrival ? localDateIn(flight.destination.tz, arrival) : null,
    arrivalLocalTime: arrival ? localTimeIn(flight.destination.tz, arrival) : null,
    scheduledDepartureUtc: flight.scheduledDepartureUtc.toISOString(),
    scheduledArrivalUtc: arrival?.toISOString() ?? null,
    status: flight.status,
    source: flight.source,
  };
}

export function toTripDto(journey: JourneyView): TripDto {
  return {
    id: journey.id,
    purpose: journey.purpose,
    finalDestinationCity: journey.finalDestinationCity,
    visible: journey.visible,
    segments: journey.segments.map((s) => ({
      id: s.id,
      position: s.position,
      visibility: s.visibility,
      flight: toFlightDto(s.flight),
    })),
  };
}

export function toMessageDto(message: MessageRecord, viewerId: string) {
  return {
    id: message.id,
    clientMessageId: message.clientMessageId,
    body: message.body,
    fromMe: message.senderId === viewerId,
    createdAt: message.createdAt.toISOString(),
  };
}
