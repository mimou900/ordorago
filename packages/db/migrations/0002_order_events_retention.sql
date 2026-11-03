-- order_events stay append-only, with one exception: the retention job (src/retention.ts)
-- may delete rows older than 24 months. It marks its own transaction with the
-- transaction-local setting ordorago.retention_purge = 'on'. UPDATE is never allowed, and
-- the setting does not help with recent rows. Keep 24 months in step with
-- ORDER_EVENTS_RETENTION_MONTHS.
CREATE OR REPLACE FUNCTION "order_events_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('ordorago.retention_purge', true) = 'on'
     AND OLD.created_at < now() - interval '24 months' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'order_events is append-only (% rejected)', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
