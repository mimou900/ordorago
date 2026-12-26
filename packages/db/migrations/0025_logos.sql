CREATE TABLE "logos" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"id" uuid NOT NULL,
	"url" text NOT NULL,
	"png" "bytea" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "logos_id_unique" UNIQUE("id")
);
--> statement-breakpoint
ALTER TABLE "logos" ADD CONSTRAINT "logos_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;