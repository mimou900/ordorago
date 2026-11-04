-- Orders created before recall existed start at ready_cycle 0. Give each one the number of
-- READY commits it really had, so a recall or a second READY on it gets the right cycle.
UPDATE "orders" o
SET "ready_cycle" = c.n
FROM (
  SELECT "order_id", count(*)::integer AS n
  FROM "order_events"
  WHERE "type" = 'ready'
  GROUP BY "order_id"
) c
WHERE c."order_id" = o."id";
