CREATE TABLE "billing" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"plan" text NOT NULL,
	"term" text NOT NULL,
	"chosen_at" timestamp with time zone NOT NULL,
	"free_days" boolean NOT NULL,
	"payment_method_id" text,
	"card_brand" text,
	"card_last4" text,
	"subscription_id" text,
	"subscribed_for" text,
	"status" text,
	"period_ends_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"stops_at_end" boolean DEFAULT false NOT NULL,
	"lease_until" timestamp with time zone,
	"lease_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_subscription_id_unique" UNIQUE("subscription_id")
);
--> statement-breakpoint
CREATE TABLE "stripe_events" (
	"id" text PRIMARY KEY NOT NULL,
	"handled_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "billing" ADD CONSTRAINT "billing_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;