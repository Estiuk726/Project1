import type { ProfileRepository } from '@flightmates/domain';
import { asc, eq } from 'drizzle-orm';
import type { Database } from '../client';
import { countries, userProfiles } from '../schema';

export function createProfileRepository(db: Database): ProfileRepository {
  return {
    async update(userId, update) {
      if (Object.keys(update).length === 0) return;
      await db.update(userProfiles).set(update).where(eq(userProfiles.userId, userId));
    },
    async countryExists(iso2) {
      const [row] = await db
        .select({ iso2: countries.iso2 })
        .from(countries)
        .where(eq(countries.iso2, iso2));
      return row !== undefined;
    },
    listCountries() {
      return db
        .select({ iso2: countries.iso2, name: countries.name })
        .from(countries)
        .orderBy(asc(countries.name));
    },
  };
}
