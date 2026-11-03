ALTER TYPE "public"."notification_kind" ADD VALUE 'correction';--> statement-breakpoint
DROP INDEX "notifications_idempotency_uq";--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "cycle" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "ready_cycle" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recalled_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_idempotency_uq" ON "notifications" USING btree ("order_id","subscription_id","channel","kind","cycle","attempt");