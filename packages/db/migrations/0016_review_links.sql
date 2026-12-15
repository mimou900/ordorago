ALTER TABLE "branches" ADD COLUMN "review_url" text;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "instagram_url" text;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "facebook_url" text;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "tiktok_url" text;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "website_url" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "rating" smallint;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "rated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_rating_range" CHECK ("orders"."rating" is null or "orders"."rating" between 1 and 5);