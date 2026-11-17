ALTER TABLE "subscriptions" ADD COLUMN "endpoint_hash" text;--> statement-breakpoint
CREATE INDEX "subscriptions_endpoint_hash_idx" ON "subscriptions" USING btree ("endpoint_hash");