// Loads reference data (countries, launch markets, airports, airlines). Usage: pnpm db:seed
// Idempotent; the staging deploy runs it after migrations.
import { createDatabase } from '../src/client';
import { seedReferenceData } from '../src/seed/reference-data';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const { db, close } = createDatabase(databaseUrl);
try {
  const counts = await seedReferenceData(db);
  console.log(
    `Seeded ${String(counts.countries)} countries, ${String(counts.airports)} airports, ` +
      `${String(counts.airlines)} airlines.`,
  );
} finally {
  await close();
}
