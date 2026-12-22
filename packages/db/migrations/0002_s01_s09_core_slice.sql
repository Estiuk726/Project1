CREATE TYPE "public"."connection_request_status" AS ENUM('pending', 'accepted', 'declined', 'withdrawn', 'expired', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."connection_status" AS ENUM('active', 'removed', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."country_region" AS ENUM('south_asia', 'europe', 'middle_east', 'other');--> statement-breakpoint
CREATE TYPE "public"."flight_source" AS ENUM('provider', 'user_reported');--> statement-breakpoint
CREATE TYPE "public"."flight_status" AS ENUM('scheduled', 'delayed', 'departed', 'landed', 'cancelled', 'diverted', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."market_role" AS ENUM('origin', 'destination');--> statement-breakpoint
CREATE TYPE "public"."participant_visibility" AS ENUM('visible', 'hidden');--> statement-breakpoint
CREATE TYPE "public"."travel_purpose" AS ENUM('study', 'work', 'holiday', 'visiting_family', 'returning_home', 'other');--> statement-breakpoint
CREATE TABLE "airlines" (
	"iata" char(2) PRIMARY KEY NOT NULL,
	"icao" char(3),
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "airlines_iata_format" CHECK ("airlines"."iata" ~ '^[A-Z0-9]{2}$')
);
--> statement-breakpoint
CREATE TABLE "airports" (
	"iata" char(3) PRIMARY KEY NOT NULL,
	"icao" char(4),
	"name" text NOT NULL,
	"city" text NOT NULL,
	"country_iso2" char(2) NOT NULL,
	"tz" text NOT NULL,
	"latitude" double precision,
	"longitude" double precision,
	"rank" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "airports_iata_format" CHECK ("airports"."iata" ~ '^[A-Z0-9]{3}$')
);
--> statement-breakpoint
CREATE TABLE "blocks" (
	"blocker_id" uuid NOT NULL,
	"blocked_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blocks_blocker_id_blocked_id_pk" PRIMARY KEY("blocker_id","blocked_id"),
	CONSTRAINT "blocks_not_self" CHECK ("blocks"."blocker_id" <> "blocks"."blocked_id")
);
--> statement-breakpoint
CREATE TABLE "connection_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"from_user_id" uuid NOT NULL,
	"to_user_id" uuid NOT NULL,
	"context_flight_instance_id" uuid,
	"note" text,
	"status" "connection_request_status" DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connection_requests_not_self" CHECK ("connection_requests"."from_user_id" <> "connection_requests"."to_user_id"),
	CONSTRAINT "connection_requests_note_length" CHECK (char_length("connection_requests"."note") <= 150)
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_low_id" uuid NOT NULL,
	"user_high_id" uuid NOT NULL,
	"status" "connection_status" DEFAULT 'active' NOT NULL,
	"removed_by" uuid,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connections_pair_order" CHECK ("connections"."user_low_id" < "connections"."user_high_id")
);
--> statement-breakpoint
CREATE TABLE "conversation_members" (
	"conversation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"last_read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_members_conversation_id_user_id_pk" PRIMARY KEY("conversation_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"context_flight_instance_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "countries" (
	"iso2" char(2) PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"region" "country_region" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "countries_iso2_format" CHECK ("countries"."iso2" ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
CREATE TABLE "flight_instances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"operating_carrier_iata" char(2) NOT NULL,
	"flight_number" text NOT NULL,
	"origin_iata" char(3) NOT NULL,
	"destination_iata" char(3) NOT NULL,
	"departure_local_date" date NOT NULL,
	"scheduled_departure_utc" timestamp with time zone NOT NULL,
	"scheduled_arrival_utc" timestamp with time zone,
	"status" "flight_status" DEFAULT 'scheduled' NOT NULL,
	"source" "flight_source" NOT NULL,
	"provider" text,
	"provider_ref" text,
	"last_synced_at" timestamp with time zone,
	"merged_into_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flight_instances_carrier_format" CHECK ("flight_instances"."operating_carrier_iata" ~ '^[A-Z0-9]{2}$'),
	CONSTRAINT "flight_instances_number_format" CHECK ("flight_instances"."flight_number" ~ '^[1-9][0-9]{0,3}[A-Z]?$'),
	CONSTRAINT "flight_instances_route" CHECK ("flight_instances"."origin_iata" <> "flight_instances"."destination_iata")
);
--> statement-breakpoint
CREATE TABLE "flight_lookups" (
	"carrier_iata" char(2) NOT NULL,
	"flight_number" text NOT NULL,
	"departure_local_date" date NOT NULL,
	"provider" text NOT NULL,
	"found" boolean NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "flight_lookups_carrier_iata_flight_number_departure_local_date_pk" PRIMARY KEY("carrier_iata","flight_number","departure_local_date")
);
--> statement-breakpoint
CREATE TABLE "flight_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"flight_instance_id" uuid NOT NULL,
	"journey_segment_id" uuid NOT NULL,
	"visibility" "participant_visibility" DEFAULT 'visible' NOT NULL,
	"discoverable_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journey_segments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"journey_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"flight_instance_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "journey_segments_position_range" CHECK ("journey_segments"."position" between 1 and 6)
);
--> statement-breakpoint
CREATE TABLE "journeys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" "travel_purpose" NOT NULL,
	"final_destination_city" text NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "launch_markets" (
	"country_iso2" char(2) PRIMARY KEY NOT NULL,
	"role" "market_role" NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"sender_id" uuid NOT NULL,
	"client_message_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "messages_body_length" CHECK (char_length("messages"."body") between 1 and 2000)
);
--> statement-breakpoint
ALTER TABLE "airports" ADD CONSTRAINT "airports_country_iso2_countries_iso2_fk" FOREIGN KEY ("country_iso2") REFERENCES "public"."countries"("iso2") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocker_id_users_id_fk" FOREIGN KEY ("blocker_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocked_id_users_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_requests" ADD CONSTRAINT "connection_requests_from_user_id_users_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_requests" ADD CONSTRAINT "connection_requests_to_user_id_users_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_requests" ADD CONSTRAINT "connection_requests_context_flight_instance_id_flight_instances_id_fk" FOREIGN KEY ("context_flight_instance_id") REFERENCES "public"."flight_instances"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_user_low_id_users_id_fk" FOREIGN KEY ("user_low_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_user_high_id_users_id_fk" FOREIGN KEY ("user_high_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_members" ADD CONSTRAINT "conversation_members_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_members" ADD CONSTRAINT "conversation_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_context_flight_instance_id_flight_instances_id_fk" FOREIGN KEY ("context_flight_instance_id") REFERENCES "public"."flight_instances"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_instances" ADD CONSTRAINT "flight_instances_origin_iata_airports_iata_fk" FOREIGN KEY ("origin_iata") REFERENCES "public"."airports"("iata") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_instances" ADD CONSTRAINT "flight_instances_destination_iata_airports_iata_fk" FOREIGN KEY ("destination_iata") REFERENCES "public"."airports"("iata") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_instances" ADD CONSTRAINT "flight_instances_merged_into_id_flight_instances_id_fk" FOREIGN KEY ("merged_into_id") REFERENCES "public"."flight_instances"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_instances" ADD CONSTRAINT "flight_instances_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_participants" ADD CONSTRAINT "flight_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_participants" ADD CONSTRAINT "flight_participants_flight_instance_id_flight_instances_id_fk" FOREIGN KEY ("flight_instance_id") REFERENCES "public"."flight_instances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_participants" ADD CONSTRAINT "flight_participants_journey_segment_id_journey_segments_id_fk" FOREIGN KEY ("journey_segment_id") REFERENCES "public"."journey_segments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journey_segments" ADD CONSTRAINT "journey_segments_journey_id_journeys_id_fk" FOREIGN KEY ("journey_id") REFERENCES "public"."journeys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journey_segments" ADD CONSTRAINT "journey_segments_flight_instance_id_flight_instances_id_fk" FOREIGN KEY ("flight_instance_id") REFERENCES "public"."flight_instances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journeys" ADD CONSTRAINT "journeys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "launch_markets" ADD CONSTRAINT "launch_markets_country_iso2_countries_iso2_fk" FOREIGN KEY ("country_iso2") REFERENCES "public"."countries"("iso2") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_id_users_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "airports_city_lower_idx" ON "airports" USING btree (lower("city"));--> statement-breakpoint
CREATE INDEX "blocks_blocked_idx" ON "blocks" USING btree ("blocked_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connection_requests_one_pending_key" ON "connection_requests" USING btree ("from_user_id","to_user_id") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "connection_requests_to_status_idx" ON "connection_requests" USING btree ("to_user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "connections_pair_key" ON "connections" USING btree ("user_low_id","user_high_id");--> statement-breakpoint
CREATE INDEX "connections_user_high_idx" ON "connections" USING btree ("user_high_id");--> statement-breakpoint
CREATE INDEX "conversation_members_user_idx" ON "conversation_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_connection_key" ON "conversations" USING btree ("connection_id");--> statement-breakpoint
CREATE UNIQUE INDEX "flight_instances_identity_key" ON "flight_instances" USING btree ("operating_carrier_iata","flight_number","origin_iata","departure_local_date");--> statement-breakpoint
CREATE UNIQUE INDEX "flight_participants_user_flight_key" ON "flight_participants" USING btree ("user_id","flight_instance_id");--> statement-breakpoint
CREATE INDEX "flight_participants_flight_idx" ON "flight_participants" USING btree ("flight_instance_id","visibility");--> statement-breakpoint
CREATE UNIQUE INDEX "journey_segments_journey_position_key" ON "journey_segments" USING btree ("journey_id","position");--> statement-breakpoint
CREATE INDEX "journeys_user_id_idx" ON "journeys" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_sender_client_id_key" ON "messages" USING btree ("sender_id","client_message_id");--> statement-breakpoint
CREATE INDEX "messages_conversation_created_idx" ON "messages" USING btree ("conversation_id","created_at","id");--> statement-breakpoint
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_home_country_countries_iso2_fk" FOREIGN KEY ("home_country") REFERENCES "public"."countries"("iso2") ON DELETE restrict ON UPDATE no action;