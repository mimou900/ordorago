// Allowlist for order_events payloads (Blueprint §10). Each event type has a strict schema:
// an unexpected field is rejected, so personal data (emails, names, phone numbers, push
// endpoints, user agents) cannot end up in the audit log by accident. The database writer
// checks every payload against it before inserting.
import { z } from "zod";
import { CANCEL_REASONS, type OrderEventType } from "./state-machine.ts";

const empty = z.strictObject({});

const schemas: Record<OrderEventType, z.ZodType> = {
  created: z.strictObject({ source: z.enum(["customer", "staff", "pos"]) }),
  ready_requested: z.strictObject({ pendingUntil: z.date() }),
  ready_undone: empty,
  ready: z.strictObject({ cycle: z.number().int().positive() }),
  ready_recalled: z.strictObject({ cycle: z.number().int().positive() }),
  acknowledged: empty,
  collected: empty,
  collected_undone: empty,
  cancelled: z.strictObject({ reason: z.enum(CANCEL_REASONS) }),
  expired: empty,
};

export type PayloadCheck = { ok: true } | { ok: false; error: string };

export function parseOrderEventPayload(type: OrderEventType, payload: unknown): PayloadCheck {
  const schema = Object.hasOwn(schemas, type) ? schemas[type] : undefined;
  if (!schema) return { ok: false, error: `unknown event type ${type}` };
  const result = schema.safeParse(payload);
  return result.success ? { ok: true } : { ok: false, error: z.prettifyError(result.error) };
}
