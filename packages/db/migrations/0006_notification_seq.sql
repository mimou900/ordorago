DROP INDEX "notifications_idempotency_uq";--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "seq" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_idempotency_uq" ON "notifications" USING btree ("order_id","subscription_id","channel","kind","cycle","seq","attempt");