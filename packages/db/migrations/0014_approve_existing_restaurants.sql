-- Restaurants that existed before the review step (decision 49) were set up by hand with the
-- founder: they count as checked, so they keep their tablets and orders.
UPDATE "organizations" SET "review_status" = 'approved', "reviewed_at" = now(), "submitted_at" = "created_at";
