-- ADR 0002: RLS with no policies on every new public table, so the Supabase Data API returns
-- nothing. The app connects as the table owner and is not affected.
ALTER TABLE "countries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "launch_markets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "airports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "airlines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "flight_instances" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "flight_lookups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "journeys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "journey_segments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "flight_participants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connection_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conversation_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "blocks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

-- Keeps updated_at current on every UPDATE (function from 0001).
CREATE TRIGGER "launch_markets_set_updated_at" BEFORE UPDATE ON "launch_markets"
  FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "airports_set_updated_at" BEFORE UPDATE ON "airports"
  FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "airlines_set_updated_at" BEFORE UPDATE ON "airlines"
  FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "flight_instances_set_updated_at" BEFORE UPDATE ON "flight_instances"
  FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "journeys_set_updated_at" BEFORE UPDATE ON "journeys"
  FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "flight_participants_set_updated_at" BEFORE UPDATE ON "flight_participants"
  FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "connection_requests_set_updated_at" BEFORE UPDATE ON "connection_requests"
  FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "connections_set_updated_at" BEFORE UPDATE ON "connections"
  FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();
