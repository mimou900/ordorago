ALTER TABLE "organizations" ADD COLUMN "fix_asked" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "paused_at" timestamp with time zone;