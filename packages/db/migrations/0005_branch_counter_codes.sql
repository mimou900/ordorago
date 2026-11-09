-- Every branch gets a counter QR code (/r/{code}). New branches get one when they are
-- created; this gives one to branches made before that. 8 characters from the same
-- alphabet as the app (no 0/o, 1/l/i). The unique constraint would stop the migration on a
-- collision, which at 31^8 codes is not a practical concern.
-- The `(b."id" IS NULL)::int * 0` term adds nothing to the series length; it ties the
-- subquery to each branch row, so Postgres draws a new random code per branch instead of
-- evaluating the subquery once and giving every branch the same code.
INSERT INTO "qr_codes" ("branch_id", "kind", "short_code")
SELECT b."id", 'counter', (
  SELECT string_agg(substr('23456789abcdefghjkmnpqrstuvwxyz', 1 + floor(random() * 31)::int, 1), '')
  FROM generate_series(1, 8 + (b."id" IS NULL)::int * 0)
)
FROM "branches" b
WHERE NOT EXISTS (
  SELECT 1 FROM "qr_codes" q WHERE q."branch_id" = b."id" AND q."kind" = 'counter'
);
