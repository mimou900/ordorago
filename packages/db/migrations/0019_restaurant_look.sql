ALTER TABLE "organizations" ADD COLUMN "food_kind" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "dish" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "tint" text;--> statement-breakpoint
CREATE INDEX "orders_branch_day_idx" ON "orders" USING btree ("branch_id","service_date");