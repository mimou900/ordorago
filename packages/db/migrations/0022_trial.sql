ALTER TABLE "organizations" ADD COLUMN "trial_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "earlier_org_id" uuid;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "new_owner_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_earlier_org_id_organizations_id_fk" FOREIGN KEY ("earlier_org_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;