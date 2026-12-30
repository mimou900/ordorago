CREATE TABLE "arrivals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"service_date" date NOT NULL,
	"number" text NOT NULL,
	"key" text,
	"address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rings_at" timestamp with time zone,
	"order_id" uuid,
	"accepted_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	CONSTRAINT "arrivals_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "arrivals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "arrivals" ADD CONSTRAINT "arrivals_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arrivals" ADD CONSTRAINT "arrivals_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "arrivals_waiting_number_uq" ON "arrivals" USING btree ("branch_id","number","service_date") WHERE "arrivals"."order_id" is null and "arrivals"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "arrivals_branch_day_idx" ON "arrivals" USING btree ("branch_id","service_date");--> statement-breakpoint
CREATE INDEX "arrivals_order_id_idx" ON "arrivals" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "arrivals_created_at_idx" ON "arrivals" USING btree ("created_at");