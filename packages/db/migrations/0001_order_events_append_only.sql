-- order_events is the audit log and the source of every metric: rows are never changed or
-- removed. This trigger rejects UPDATE and DELETE for every role that writes through SQL.
CREATE FUNCTION "order_events_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'order_events is append-only (% rejected)', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "order_events_no_update_or_delete"
BEFORE UPDATE OR DELETE ON "order_events"
FOR EACH ROW EXECUTE FUNCTION "order_events_append_only"();
