import type { JourneyRepository, JourneyView } from '@flightmates/domain';
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Database } from '../client';
import {
  airlines,
  flightInstances,
  flightParticipants,
  journeySegments,
  journeys,
} from '../schema';
import { flightInstanceColumns, flightJoins } from './flight-repository';
import { uniqueViolationConstraint } from './postgres-errors';

export function createJourneyRepository(db: Database): JourneyRepository {
  async function load(userId: string, journeyIds?: string[]): Promise<JourneyView[]> {
    const rows = await db
      .select()
      .from(journeys)
      .where(
        and(eq(journeys.userId, userId), journeyIds ? inArray(journeys.id, journeyIds) : undefined),
      );
    if (rows.length === 0) return [];
    const segments = await db
      .select({
        ...flightInstanceColumns,
        segmentId: journeySegments.id,
        segmentJourneyId: journeySegments.journeyId,
        segmentPosition: journeySegments.position,
        segmentVisibility: flightParticipants.visibility,
      })
      .from(flightInstances)
      .innerJoin(flightJoins.origin, eq(flightJoins.origin.iata, flightInstances.originIata))
      .innerJoin(
        flightJoins.destination,
        eq(flightJoins.destination.iata, flightInstances.destinationIata),
      )
      .leftJoin(airlines, eq(airlines.iata, flightInstances.operatingCarrierIata))
      .innerJoin(journeySegments, eq(journeySegments.flightInstanceId, flightInstances.id))
      .innerJoin(flightParticipants, eq(flightParticipants.journeySegmentId, journeySegments.id))
      .where(
        inArray(
          journeySegments.journeyId,
          rows.map((r) => r.id),
        ),
      )
      .orderBy(asc(journeySegments.position));
    const views = rows.map((row): JourneyView => ({
      id: row.id,
      userId: row.userId,
      purpose: row.purpose,
      finalDestinationCity: row.finalDestinationCity,
      visible: row.visible,
      createdAt: row.createdAt,
      segments: [],
    }));
    const byId = new Map(views.map((v) => [v.id, v]));
    for (const row of segments) {
      const { segmentId, segmentJourneyId, segmentPosition, segmentVisibility, ...flight } = row;
      byId.get(segmentJourneyId)?.segments.push({
        id: segmentId,
        position: segmentPosition,
        visibility: segmentVisibility,
        flight,
      });
    }
    const firstDeparture = (v: JourneyView) =>
      v.segments[0]?.flight.scheduledDepartureUtc.getTime() ?? 0;
    return views.sort((a, b) => firstDeparture(a) - firstDeparture(b));
  }

  return {
    async create(journey) {
      try {
        const journeyId = await db.transaction(async (tx) => {
          const [row] = await tx
            .insert(journeys)
            .values({
              userId: journey.userId,
              purpose: journey.purpose,
              finalDestinationCity: journey.finalDestinationCity,
              visible: journey.visible,
            })
            .returning({ id: journeys.id });
          if (!row) throw new Error('Insert into journeys returned no row');
          for (const segment of journey.segments) {
            const [seg] = await tx
              .insert(journeySegments)
              .values({
                journeyId: row.id,
                position: segment.position,
                flightInstanceId: segment.flightInstanceId,
              })
              .returning({ id: journeySegments.id });
            if (!seg) throw new Error('Insert into journey_segments returned no row');
            await tx.insert(flightParticipants).values({
              userId: journey.userId,
              flightInstanceId: segment.flightInstanceId,
              journeySegmentId: seg.id,
              discoverableUntil: segment.discoverableUntil,
            });
          }
          return row.id;
        });
        return { status: 'created', journeyId };
      } catch (error) {
        if (uniqueViolationConstraint(error) === 'flight_participants_user_flight_key') {
          const [existing] = await db
            .select({ id: flightParticipants.flightInstanceId })
            .from(flightParticipants)
            .where(
              and(
                eq(flightParticipants.userId, journey.userId),
                inArray(
                  flightParticipants.flightInstanceId,
                  journey.segments.map((s) => s.flightInstanceId),
                ),
              ),
            );
          return {
            status: 'already_on_flight',
            flightInstanceId: existing?.id ?? journey.segments[0]?.flightInstanceId ?? '',
          };
        }
        throw error;
      }
    },

    listForUser(userId) {
      return load(userId);
    },

    async getForUser(userId, journeyId) {
      const [view] = await load(userId, [journeyId]);
      return view ?? null;
    },

    async setVisibility(userId, journeyId, visible) {
      const rows = await db
        .update(journeys)
        .set({ visible })
        .where(and(eq(journeys.id, journeyId), eq(journeys.userId, userId)))
        .returning({ id: journeys.id });
      return rows.length > 0;
    },

    async delete(userId, journeyId) {
      // Segments and participation go with it (ON DELETE CASCADE).
      const rows = await db
        .delete(journeys)
        .where(and(eq(journeys.id, journeyId), eq(journeys.userId, userId)))
        .returning({ id: journeys.id });
      return rows.length > 0;
    },

    async countFutureFlights(userId, now) {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(flightParticipants)
        .innerJoin(flightInstances, eq(flightInstances.id, flightParticipants.flightInstanceId))
        .where(
          and(
            eq(flightParticipants.userId, userId),
            gt(flightInstances.scheduledDepartureUtc, now),
          ),
        );
      return row?.count ?? 0;
    },
  };
}
