import type { DiscoveryCandidate, DiscoveryRepository } from '@flightmates/domain';
import { sql } from 'drizzle-orm';
import type { Database } from '../client';

interface CandidateRow extends Record<string, unknown> {
  user_id: string;
  display_name: string;
  home_country: string | null;
  languages: string[];
  interests: string[];
  bio: string | null;
  has_photo: boolean;
  request_policy: DiscoveryCandidate['requestPolicy'];
  purpose: DiscoveryCandidate['purpose'];
  final_destination_city: string;
  shared_flight_instance_ids: string[];
  connected: boolean;
}

export function createDiscoveryRepository(db: Database): DiscoveryRepository {
  return {
    async findSameFlight({ viewerId, flightInstanceIds, now }) {
      if (flightInstanceIds.length === 0) return [];
      const ids = sql.join(
        flightInstanceIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      );
      // PRD 13.1 eligibility filters, every one in this WHERE clause.
      const rows = await db.execute<CandidateRow>(sql`
        select
          u.id as user_id,
          p.display_name,
          p.home_country,
          p.languages,
          p.interests,
          p.bio,
          (p.photo_key is not null) as has_photo,
          p.request_policy,
          j.purpose,
          j.final_destination_city,
          array_agg(distinct fp.flight_instance_id) as shared_flight_instance_ids,
          exists (
            select 1 from connections c
            where c.status = 'active'
              and c.user_low_id = least(u.id, ${viewerId}::uuid)
              and c.user_high_id = greatest(u.id, ${viewerId}::uuid)
          ) as connected
        from flight_participants fp
        join journey_segments js on js.id = fp.journey_segment_id
        join journeys j on j.id = js.journey_id
        join users u on u.id = fp.user_id
        join user_profiles p on p.user_id = u.id
        where fp.flight_instance_id in (${ids})
          and fp.user_id <> ${viewerId}::uuid
          and fp.visibility = 'visible'
          and fp.discoverable_until > ${now.toISOString()}::timestamptz
          and j.visible
          and u.status = 'active'
          and u.email_verified_at is not null
          and u.deleted_at is null
          and not exists (
            select 1 from blocks b
            where (b.blocker_id = ${viewerId}::uuid and b.blocked_id = u.id)
               or (b.blocker_id = u.id and b.blocked_id = ${viewerId}::uuid)
          )
        group by u.id, p.user_id, j.id
      `);
      // One row per candidate: a user with two visible trips on these flights is merged.
      const byUser = new Map<string, DiscoveryCandidate>();
      for (const r of rows) {
        const existing = byUser.get(r.user_id);
        if (existing) {
          existing.sharedFlightInstanceIds = [
            ...new Set([...existing.sharedFlightInstanceIds, ...r.shared_flight_instance_ids]),
          ];
          continue;
        }
        byUser.set(r.user_id, {
          userId: r.user_id,
          displayName: r.display_name,
          homeCountry: r.home_country,
          languages: r.languages,
          interests: r.interests,
          bio: r.bio,
          hasPhoto: r.has_photo,
          requestPolicy: r.request_policy,
          purpose: r.purpose,
          finalDestinationCity: r.final_destination_city,
          sharedFlightInstanceIds: r.shared_flight_instance_ids,
          connected: r.connected,
        });
      }
      return [...byUser.values()];
    },
  };
}
